/* exported init */
'use strict';

const { Meta, Shell, St } = imports.gi;

const ExtensionUtils = imports.misc.extensionUtils;
const Main = imports.ui.main;
const PopupMenu = imports.ui.popupMenu;

const Me = ExtensionUtils.getCurrentExtension();
const { AppExpose } = Me.imports.appExpose;
const { DockMagnifier } = Me.imports.dockMagnifier;
const { FullscreenSpaces } = Me.imports.fullscreenSpaces;
const { Gestures } = Me.imports.gestures;
const { LockScreen } = Me.imports.lockScreen;
const { ShakeCursor } = Me.imports.shakeCursor;
const { Spotlight } = Me.imports.spotlight;
const { StageManager } = Me.imports.stageManager;
const { Theme, removeAppStyles } = Me.imports.theme;
const { TopBar } = Me.imports.topBar;

// The only thing that runs while the screen is locked. Everything else could
// give access to files and windows without a password.
const LOCKED_FEATURE = 'lock-screen';

class Extension {
    enable() {
        this._keybindings = [];
        this._settings = ExtensionUtils.getSettings();
        this._features = new Map();

        // App Exposé comes before the gestures, which drive it.
        this._factories = new Map([
            [LOCKED_FEATURE, () => new LockScreen()],
            ['theme', () => new Theme(this._settings)],
            ['app-expose', () => new AppExpose()],
            ['gestures', () => new Gestures(() => this._features.get('app-expose') ?? null)],
            ['fullscreen-spaces', () => new FullscreenSpaces()],
            ['spotlight', () => new Spotlight(this._settings)],
            ['stage-manager', () => new StageManager(this._settings)],
            ['dock-magnifier', () => new DockMagnifier(this._settings)],
            ['shake-cursor', () => new ShakeCursor()],
            ['top-bar', () => new TopBar(this._settings,
                () => this._features.get('spotlight')?.toggle())],
        ]);

        this._settingsIds = [];
        for (const key of this._factories.keys()) {
            this._settingsIds.push(
                this._settings.connect(`changed::${key}`, () => this._syncFeature(key)));
        }

        Main.sessionMode.connectObject('updated', () => this._syncSession(), this);
        this._syncSession();
    }

    _syncSession() {
        const locked = Main.sessionMode.isLocked;
        if (locked === this._locked)
            return;
        this._locked = locked;

        if (locked) {
            this._removeControls();
            for (const key of [...this._features.keys()].reverse())
                this._syncFeature(key);
        } else {
            for (const key of this._factories.keys())
                this._syncFeature(key);
            this._addKeybindings();
            this._addMenuItem();
        }
    }

    _removeControls() {
        this._removeMenuItem();
        for (const name of this._keybindings)
            Main.wm.removeKeybinding(name);
        this._keybindings = [];
    }

    disable() {
        Main.sessionMode.disconnectObject(this);
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._settingsIds = [];

        this._removeControls();
        this._locked = undefined;

        for (const key of [...this._features.keys()].reverse())
            this._stopFeature(key);

        this._features = null;
        this._factories = null;
        this._settings = null;
    }

    _syncFeature(key) {
        const enabled = this._settings.get_boolean(key);
        const wanted = enabled && (!this._locked || key === LOCKED_FEATURE);
        if (wanted === this._features.has(key))
            return;

        if (!wanted) {
            this._stopFeature(key);
            // Apps keep their look while the screen is locked.
            if (key === 'theme' && !enabled)
                removeAppStyles();
            return;
        }

        // One failing feature must not take the others down with it.
        try {
            this._features.set(key, this._factories.get(key)());
        } catch (e) {
            logError(e, `GMac: could not start ${key}`);
        }
    }

    _stopFeature(key) {
        const feature = this._features.get(key);
        this._features.delete(key);
        try {
            feature.destroy();
        } catch (e) {
            logError(e, `GMac: could not stop ${key}`);
        }
    }

    _addKeybindings() {
        const modes = Shell.ActionMode.NORMAL | Shell.ActionMode.POPUP;

        const add = (name, callback) => {
            Main.wm.addKeybinding(name, this._settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, modes, callback);
            this._keybindings.push(name);
        };

        add('spotlight-shortcut', () => this._features.get('spotlight')?.toggle());
        add('app-expose-shortcut', () => this._features.get('app-expose')?.toggle());
        add('stage-manager-shortcut', () => {
            this._settings.set_boolean('stage-manager',
                !this._settings.get_boolean('stage-manager'));
        });
    }

    _addMenuItem() {
        const aggregate = Main.panel.statusArea.aggregateMenu;
        if (!aggregate)
            return;

        const item = new PopupMenu.PopupSwitchMenuItem('Stage Manager',
            this._settings.get_boolean('stage-manager'));
        item.insert_child_at_index(new St.Icon({
            icon_name: 'view-dual-symbolic',
            style_class: 'popup-menu-icon',
        }), 1);
        item.connect('toggled', (_item, state) => {
            this._settings.set_boolean('stage-manager', state);
        });
        this._menuSettingsId = this._settings.connect('changed::stage-manager', () => {
            item.setToggleState(this._settings.get_boolean('stage-manager'));
        });

        const index = aggregate.menu._getMenuItems().indexOf(aggregate._nightLight?.menu);
        aggregate.menu.addMenuItem(item, index < 0 ? undefined : index + 1);
        this._menuItem = item;
    }

    _removeMenuItem() {
        if (!this._menuItem)
            return;

        this._settings.disconnect(this._menuSettingsId);
        this._menuItem.destroy();
        this._menuItem = null;
    }
}

function init() {
    return new Extension();
}
