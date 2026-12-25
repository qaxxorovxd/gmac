/* exported Spotlight */
'use strict';

const { Clutter, Gio, GLib, Pango, Shell, St } = imports.gi;

const AppDisplay = imports.ui.appDisplay;
const Main = imports.ui.main;
const RemoteSearch = imports.ui.remoteSearch;
const SystemActions = imports.misc.systemActions;
const Util = imports.misc.util;

const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const { calculate } = Me.imports.calculator;
const { FileSearch } = Me.imports.fileSearch;
const QuickLook = Me.imports.quickLook;

const WIDTH = 600;
const ICON_SIZE = 32;
const SEARCH_DELAY = 150;
const FADE_TIME = 100;
const MAX_APPS = 6;
const MAX_FILES = 6;
const MAX_PROVIDER_RESULTS = 3;

// Covered by our own calculator and file search.
const SKIPPED_PROVIDERS = [
    'org.gnome.Calculator.desktop',
    'org.gnome.Nautilus.desktop',
];

function openUri(uri) {
    const context = global.create_app_launch_context(0, -1);
    Gio.AppInfo.launch_default_for_uri_async(uri, context, null, (_source, result) => {
        try {
            Gio.AppInfo.launch_default_for_uri_finish(result);
        } catch (e) {
            Main.notify('Spotlight', `Could not open it: ${e.message}`);
        }
    });
}

function showInFiles(uri) {
    Gio.DBus.session.call(
        'org.freedesktop.FileManager1',
        '/org/freedesktop/FileManager1',
        'org.freedesktop.FileManager1',
        'ShowItems',
        new GLib.Variant('(ass)', [[uri], '']),
        null, Gio.DBusCallFlags.NONE, -1, null,
        (connection, result) => {
            try {
                connection.call_finish(result);
            } catch (e) {
                logError(e, 'GMac: could not show the file');
            }
        });
}

function copyText(text) {
    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
}

/**
 * A search window in the middle of the screen. It uses the style classes of
 * the shell's menus and entries, so it looks like whatever theme is active.
 */
var Spotlight = class {
    constructor(settings) {
        this._settings = settings;
        this._overlay = null;
        this._grab = null;
        this._fileSearch = new FileSearch();
        this._appProvider = new AppDisplay.AppSearchProvider();
        this._remoteProviders = null;
        this._cancellable = null;
        this._delayId = 0;
        this._sections = new Map();
        this._rows = [];
        this._selected = -1;

        // The list of providers is read again the next time it is needed.
        this._searchSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.search-providers',
        });
        this._searchSettings.connectObject('changed',
            () => (this._remoteProviders = null), this);
        Shell.AppSystem.get_default().connectObject('installed-changed',
            () => (this._remoteProviders = null), this);
        Main.layoutManager.connectObject('monitors-changed', () => this.close(), this);
    }

    destroy() {
        this._searchSettings.disconnectObject(this);
        Shell.AppSystem.get_default().disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this.close(false);
        this._remoteProviders = null;
    }

    toggle() {
        if (this._overlay)
            this.close();
        else if (Main.actionMode === Shell.ActionMode.NORMAL)
            this.open();
    }

    open() {
        const monitor = Main.layoutManager.currentMonitor;
        const { scaleFactor } = St.ThemeContext.get_for_stage(global.stage);

        this._overlay = new St.Widget({
            reactive: true,
            width: global.screen_width,
            height: global.screen_height,
        });
        this._overlay.connect('button-press-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });

        const width = Math.min(WIDTH * scaleFactor, monitor.width - 40);
        const popup = new St.BoxLayout({
            style_class: 'popup-menu',
            reactive: true,
            width,
            x: Math.round(monitor.x + (monitor.width - width) / 2),
            y: Math.round(monitor.y + monitor.height * 0.2),
        });
        popup.connect('button-press-event', () => Clutter.EVENT_STOP);
        const box = new St.BoxLayout({
            style_class: 'popup-menu-content',
            vertical: true,
            x_expand: true,
        });
        popup.add_child(box);
        this._overlay.add_child(popup);

        this._entry = new St.Entry({
            style_class: 'gmac-spotlight-entry',
            hint_text: 'Search apps, files, or calculate…',
            can_focus: true,
            x_expand: true,
            primary_icon: new St.Icon({
                icon_name: 'edit-find-symbolic',
                style_class: 'popup-menu-icon',
            }),
        });
        this._entry.clutter_text.connect('text-changed', () => this._onTextChanged());
        this._entry.clutter_text.connect('key-press-event',
            (_a, event) => this._onKeyPress(event));
        box.add_child(this._entry);

        const maxHeight = Math.round(monitor.height * 0.55 / scaleFactor);
        this._scroll = new St.ScrollView({
            style_class: 'gmac-spotlight-results',
            style: `max-height: ${maxHeight}px;`,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            visible: false,
        });
        this._list = new St.BoxLayout({ vertical: true, x_expand: true });
        this._scroll.add_actor(this._list);
        box.add_child(this._scroll);

        Main.uiGroup.add_child(this._overlay);

        const grab = Main.pushModal(this._overlay, {
            actionMode: Shell.ActionMode.POPUP,
        });
        if (grab.get_seat_state() !== Clutter.GrabState.ALL) {
            Main.popModal(grab);
            this._overlay.destroy();
            this._overlay = null;
            return;
        }
        this._grab = grab;
        this._entry.grab_key_focus();

        this._overlay.opacity = 0;
        this._overlay.ease({
            opacity: 255,
            duration: FADE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    close(animate = true) {
        this._cancelSearch();
        if (!this._overlay)
            return;

        const overlay = this._overlay;
        this._overlay = null;
        this._sections.clear();
        this._rows = [];
        this._selected = -1;

        Main.popModal(this._grab);
        this._grab = null;

        if (!animate) {
            overlay.destroy();
            return;
        }
        overlay.reactive = false;
        overlay.ease({
            opacity: 0,
            duration: FADE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => overlay.destroy(),
        });
    }

    // Searching

    _cancelSearch() {
        if (this._delayId)
            GLib.source_remove(this._delayId);
        this._delayId = 0;
        this._cancellable?.cancel();
        this._cancellable = null;
        this._fileSearch.cancel();
    }

    _onTextChanged() {
        if (!this._overlay)
            return;

        this._cancelSearch();
        this._sections.clear();
        this._selected = -1;

        const text = this._entry.get_text().trim();
        if (text === '') {
            this._render();
            return;
        }

        const terms = text.split(/\s+/);

        // The order here is the order on screen.
        this._sections.set('calculator', { title: 'Calculator', results: this._calculate(text) });
        this._sections.set('apps', { title: 'Applications', results: this._searchApps(terms) });
        this._sections.set('files', { title: 'Files', results: [] });
        for (const provider of this._getRemoteProviders()) {
            this._sections.set(provider.id, {
                title: provider.appInfo.get_name(),
                results: [],
            });
        }
        this._sections.set('web', { title: 'Web', results: [this._createWebResult(text)] });
        this._render();

        this._delayId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SEARCH_DELAY, () => {
            this._delayId = 0;
            this._searchSlowSources(terms);
            return GLib.SOURCE_REMOVE;
        });
    }

    _setResults(id, results) {
        const section = this._sections.get(id);
        if (!section || results.length === 0)
            return;
        section.results = results;
        this._render();
    }

    _calculate(text) {
        const value = calculate(text);
        if (value === null)
            return [];
        return [{
            id: 'calculator',
            name: `= ${value}`,
            description: 'Press Enter to copy',
            createIcon: size => new St.Icon({
                icon_name: 'accessories-calculator',
                icon_size: size,
            }),
            activate: () => copyText(value),
        }];
    }

    _searchApps(terms) {
        let ids = [];
        this._appProvider.getInitialResultSet(terms, results => (ids = results), null);

        let metas = [];
        this._appProvider.getResultMetas(ids.slice(0, MAX_APPS), m => (metas = m));

        return metas.map(meta => ({
            id: `app:${meta.id}`,
            name: meta.name,
            createIcon: meta.createIcon,
            activate: newWindow => {
                if (!meta.id.endsWith('.desktop')) {
                    SystemActions.getDefault().activateAction(meta.id);
                    return;
                }
                const app = Shell.AppSystem.get_default().lookup_app(meta.id);
                if (newWindow && app?.can_open_new_window())
                    app.open_new_window(-1);
                else
                    app?.activate();
            },
        }));
    }

    _createWebResult(text) {
        return {
            id: 'web',
            name: `Search the web for “${text}”`,
            createIcon: size => new St.Icon({
                icon_name: 'web-browser',
                fallback_icon_name: 'edit-find-symbolic',
                icon_size: size,
            }),
            activate: () => {
                const query = GLib.uri_escape_string(text, null, false);
                // A function, since "$" is special in a replacement string.
                openUri(this._settings.get_string('web-search-url').replace('%s', () => query));
            },
        };
    }

    _getRemoteProviders() {
        if (!this._remoteProviders) {
            this._remoteProviders = [];
            RemoteSearch.loadRemoteSearchProviders(this._searchSettings, providers => {
                this._remoteProviders = providers.filter(p =>
                    !SKIPPED_PROVIDERS.includes(p.id));
            });
        }
        return this._remoteProviders;
    }

    _searchSlowSources(terms) {
        // One letter would match almost every file.
        if (terms.join('').length >= 2) {
            this._fileSearch.search(terms, MAX_FILES, files => {
                this._setResults('files', files.map(f => this._createFileResult(f)));
            });
        }

        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;

        for (const provider of this._getRemoteProviders()) {
            provider.getInitialResultSet(terms, ids => {
                if (cancellable.is_cancelled() || !ids?.length)
                    return;

                const shown = provider.filterResults(ids, MAX_PROVIDER_RESULTS);
                provider.getResultMetas(shown, metas => {
                    if (cancellable.is_cancelled())
                        return;
                    this._setResults(provider.id,
                        metas.map(m => this._createRemoteResult(provider, m, terms)));
                }, cancellable);
            }, cancellable);
        }
    }

    _createFileResult(file) {
        const home = GLib.get_home_dir();
        const folder = GLib.path_get_dirname(file.path);
        const uri = Gio.File.new_for_path(file.path).get_uri();
        const type = file.isFolder
            ? 'inode/directory' : Gio.content_type_guess(file.name, null)[0];

        return {
            id: `file:${file.path}`,
            name: file.name,
            description: folder.startsWith(home) ? `~${folder.slice(home.length)}` : folder,
            uri,
            createIcon: size => new St.Icon({
                gicon: Gio.content_type_get_icon(type),
                icon_size: size,
            }),
            activate: inFolder => (inFolder ? showInFiles(uri) : openUri(uri)),
        };
    }

    _createRemoteResult(provider, meta, terms) {
        return {
            id: `${provider.id}:${meta.id}`,
            name: meta.name,
            description: meta.description,
            createIcon: size => meta.createIcon(size) ?? new St.Icon({
                gicon: provider.appInfo.get_icon(),
                icon_size: size,
            }),
            activate: () => {
                provider.activateResult(meta.id, terms);
                if (meta.clipboardText)
                    copyText(meta.clipboardText);
            },
        };
    }

    // Results list

    _render() {
        if (!this._overlay)
            return;

        // Keep what the user moved to; otherwise stay on the first result.
        const selectedId = this._selected > 0 ? this._rows[this._selected]?.result.id : null;

        this._list.destroy_all_children();
        this._rows = [];
        this._selected = -1;

        for (const { title, results } of this._sections.values()) {
            if (results.length === 0)
                continue;
            this._list.add_child(new St.Label({
                style_class: 'gmac-spotlight-heading',
                text: title,
            }));
            for (const result of results)
                this._addRow(result);
        }

        this._scroll.visible = this._rows.length > 0;
        const index = this._rows.findIndex(r => r.result.id === selectedId);
        this._select(Math.max(0, index), index > 0);
    }

    _addRow(result) {
        const actor = new St.BoxLayout({
            style_class: 'popup-menu-item',
            reactive: true,
            x_expand: true,
        });
        actor.add_child(result.createIcon(ICON_SIZE));

        const labels = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const name = new St.Label({ text: result.name ?? '' });
        name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        labels.add_child(name);
        if (result.description) {
            const description = new St.Label({
                style_class: 'gmac-spotlight-description',
                text: result.description.replace(/\s*\n\s*/g, ' '),
                opacity: 180,
            });
            description.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
            labels.add_child(description);
        }
        actor.add_child(labels);

        const row = { actor, result };
        // Motion, not hover: rows that appear under a resting pointer
        // must not take the selection away from the keyboard.
        actor.connect('motion-event', () => {
            this._select(this._rows.indexOf(row), false);
            return Clutter.EVENT_PROPAGATE;
        });
        actor.connect('button-release-event', (_a, event) => {
            const ctrl = event.get_state() & Clutter.ModifierType.CONTROL_MASK;
            this._activate(row, !!ctrl);
            return Clutter.EVENT_STOP;
        });

        this._rows.push(row);
        this._list.add_child(actor);
    }

    _select(index, scroll = true) {
        if (index === this._selected || index < 0 || index >= this._rows.length)
            return;

        // Theme colours for a highlighted menu item.
        this._rows[this._selected]?.actor.remove_style_pseudo_class('focus');
        this._selected = index;
        const { actor } = this._rows[index];
        actor.add_style_pseudo_class('focus');
        if (scroll && index > 0)
            Util.ensureActorVisibleInScrollView(this._scroll, actor);
        else if (scroll)
            this._scroll.vscroll.adjustment.value = 0;
    }

    _activate(row, alternative = false) {
        if (!row)
            return;
        // Close first, so that the opened window can take the focus.
        this.close();
        try {
            row.result.activate(alternative);
        } catch (e) {
            logError(e, 'GMac: could not open the result');
        }
    }

    _onKeyPress(event) {
        const ctrl = (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const last = this._rows.length - 1;

        switch (event.get_key_symbol()) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
            this._activate(this._rows[this._selected], ctrl);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
        case Clutter.KEY_Tab:
            this._select(this._selected >= last ? 0 : this._selected + 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
        case Clutter.KEY_ISO_Left_Tab:
            this._select(this._selected <= 0 ? last : this._selected - 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_y:
        case Clutter.KEY_Y: {
            const uri = this._rows[this._selected]?.result.uri;
            if (!ctrl || !uri)
                break;
            this.close();
            QuickLook.preview(uri);
            return Clutter.EVENT_STOP;
        }
        }
        return Clutter.EVENT_PROPAGATE;
    }
};
