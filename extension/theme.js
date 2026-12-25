/* exported Theme, removeAppStyles */
'use strict';

const { GdkPixbuf, Gio, GLib, St } = imports.gi;
const ByteArray = imports.byteArray;

const Main = imports.ui.main;

const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const { Glass } = Me.imports.glass;
const { createPalette } = Me.imports.palette;
const { shellStyle, gtk3Style, gtk4Style } = Me.imports.styles;

const SAMPLE_WIDTH = 96;
const UPDATE_DELAY = 100;
const IMPORT_LINE = '@import url("gmac.css");';

function getToolkitFolder(version) {
    return GLib.build_filenamev([GLib.get_user_config_dir(), `gtk-${version}.0`]);
}

function readText(path) {
    try {
        return ByteArray.toString(GLib.file_get_contents(path)[1]);
    } catch (e) {
        return '';
    }
}

/** Adds our file to the user's gtk.css and keeps what is already there. */
function writeAppStyle(version, style) {
    const folder = getToolkitFolder(version);
    GLib.mkdir_with_parents(folder, 0o755);
    GLib.file_set_contents(`${folder}/gmac.css`, style);

    const main = `${folder}/gtk.css`;
    const current = readText(main);
    if (!current.includes(IMPORT_LINE)) // has to come before other rules
        GLib.file_set_contents(main, `${IMPORT_LINE}\n${current}`);
}

/** Puts applications back to the system's own look. */
function removeAppStyles() {
    for (const version of [3, 4]) {
        const folder = getToolkitFolder(version);
        const main = `${folder}/gtk.css`;
        const current = readText(main);
        if (current.includes(IMPORT_LINE)) {
            const rest = current.replace(`${IMPORT_LINE}\n`, '').replace(IMPORT_LINE, '');
            if (rest.trim() === '')
                GLib.unlink(main);
            else
                GLib.file_set_contents(main, rest);
        }
        GLib.unlink(`${folder}/gmac.css`);
    }
}

/** Colours the shell, the apps and the window backdrops from the wallpaper. */
var Theme = class {
    constructor(settings) {
        this._settings = settings;
        this._glass = new Glass();
        this._cancellable = null;
        this._updateId = 0;
        this._dockId = 0;

        const cache = GLib.build_filenamev([GLib.get_user_cache_dir(), 'gmac']);
        GLib.mkdir_with_parents(cache, 0o755);
        this._shellFile = Gio.File.new_for_path(`${cache}/shell.css`);

        this._background = new Gio.Settings({ schema_id: 'org.gnome.desktop.background' });
        this._interface = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        const update = () => this._queueUpdate();
        this._background.connectObject('changed', update, this);
        this._interface.connectObject(
            'changed::color-scheme', update,
            'changed::gtk-theme', update, this);
        settings.connectObject(
            'changed::theme-opacity', update,
            'changed::other-windows-opacity', update, this);

        // The dock is built again when monitors or its settings change.
        Main.uiGroup.connectObject('actor-added', () => this._queueClearDock(), this);

        this._update();
        this._clearDock();
    }

    destroy() {
        if (this._updateId)
            GLib.source_remove(this._updateId);
        if (this._dockId)
            GLib.source_remove(this._dockId);
        this._cancellable?.cancel();

        this._background.disconnectObject(this);
        this._interface.disconnectObject(this);
        this._settings.disconnectObject(this);
        Main.uiGroup.disconnectObject(this);

        this._getShellTheme().unload_stylesheet(this._shellFile);
        this._clearDock(255);
        this._glass.destroy();
    }

    _getShellTheme() {
        return St.ThemeContext.get_for_stage(global.stage).get_theme();
    }

    _queueUpdate() {
        // Settings changes both pictures and the style in quick succession.
        if (this._updateId)
            GLib.source_remove(this._updateId);
        this._updateId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, UPDATE_DELAY, () => {
            this._updateId = 0;
            this._update();
            return GLib.SOURCE_REMOVE;
        });
    }

    _isDark() {
        return this._interface.get_string('color-scheme') === 'prefer-dark' ||
            this._interface.get_string('gtk-theme').toLowerCase().endsWith('-dark');
    }

    _getWallpaper(dark) {
        const preferDark = this._interface.get_string('color-scheme') === 'prefer-dark';
        const uri = this._background.get_string(
            dark && preferDark ? 'picture-uri-dark' : 'picture-uri');
        if (!uri || this._background.get_string('picture-options') === 'none')
            return null;

        const file = Gio.File.new_for_uri(uri);
        if (!uri.endsWith('.xml'))
            return file;

        // A slideshow: its first picture stands for all of them.
        const match = /<(?:file|from)>\s*([^<\s][^<]*?)\s*</.exec(readText(file.get_path()));
        return match ? Gio.File.new_for_path(match[1]) : null;
    }

    _update() {
        this._cancellable?.cancel();
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;

        const dark = this._isDark();
        const file = this._getWallpaper(dark);
        if (!file) {
            this._applyPlainColor(dark);
            return;
        }

        const fail = e => {
            if (cancellable.is_cancelled())
                return;
            logError(e, 'GMac: could not read the wallpaper');
            this._applyPlainColor(dark);
        };

        // Decoding a 4K picture takes a while, so it runs in the background.
        file.read_async(GLib.PRIORITY_DEFAULT, cancellable, (_file, result) => {
            let stream;
            try {
                stream = file.read_finish(result);
            } catch (e) {
                fail(e);
                return;
            }
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                stream, SAMPLE_WIDTH, -1, true, cancellable, (_source, pixbufResult) => {
                    try {
                        const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(pixbufResult);
                        if (!cancellable.is_cancelled())
                            this._apply(this._getPixels(pixbuf), pixbuf.get_width(), dark);
                    } catch (e) {
                        fail(e);
                    }
                });
        });
    }

    /**
     * The text editor paints its text in the colours of its own scheme, which
     * can only be read on glass when both are light or both are dark.
     */
    _editorMatches(dark) {
        const id = 'org.gnome.gedit.preferences.editor';
        if (!Gio.SettingsSchemaSource.get_default().lookup(id, true))
            return false;
        const scheme = new Gio.Settings({ schema_id: id }).get_string('scheme');
        return /dark|oblivion|cobalt/i.test(scheme) === dark;
    }

    _applyPlainColor(dark) {
        const match = /^#(..)(..)(..)$/.exec(this._background.get_string('primary-color'));
        const color = match ? match.slice(1).map(v => parseInt(v, 16)) : [60, 64, 72];
        this._apply(Array.from({ length: 16 * 9 }, () => color), 16, dark);
    }

    _getPixels(pixbuf) {
        const data = pixbuf.get_pixels();
        const stride = pixbuf.get_rowstride();
        const channels = pixbuf.get_n_channels();
        const colors = [];
        for (let y = 0; y < pixbuf.get_height(); y++) {
            for (let x = 0; x < pixbuf.get_width(); x++) {
                const at = y * stride + x * channels;
                colors.push([data[at], data[at + 1], data[at + 2]]);
            }
        }
        return colors;
    }

    _apply(colors, width, dark) {
        const palette = createPalette(colors, width, dark,
            this._settings.get_int('theme-opacity') / 100);

        GLib.file_set_contents(this._shellFile.get_path(), shellStyle(palette));
        const theme = this._getShellTheme();
        theme.unload_stylesheet(this._shellFile);
        theme.load_stylesheet(this._shellFile);

        writeAppStyle(3, gtk3Style(palette, this._editorMatches(dark)));
        writeAppStyle(4, gtk4Style(palette));

        this._glass.setPalette(palette,
            this._settings.get_int('other-windows-opacity') / 100);
    }

    // Dock

    _queueClearDock() {
        if (this._dockId)
            return;
        this._dockId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            this._dockId = 0;
            this._clearDock();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearDock(opacity = 0) {
        // The dock colours its background with inline styles, which a style
        // sheet cannot override.
        const visit = actor => {
            if (actor instanceof St.Widget && actor.has_style_class_name('dash-background'))
                actor.opacity = opacity;
            else
                actor.get_children().forEach(visit);
        };
        Main.uiGroup.get_children()
            .filter(actor => actor.name === 'dashtodockContainer')
            .forEach(visit);
    }
};
