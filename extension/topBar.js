/* exported TopBar */
'use strict';

const { Clutter, Gio, GObject, Shell, St } = imports.gi;

const GnomeSession = imports.misc.gnomeSession;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const SystemActions = imports.misc.systemActions;
const Util = imports.misc.util;

const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();

const SOFTWARE_APPS = [
    'snap-store_ubuntu-software.desktop',
    'org.gnome.Software.desktop',
];

/** A top bar button that does one thing when it is clicked. */
const ActionButton = GObject.registerClass(
class GMacActionButton extends PanelMenu.Button {
    _init(name, gicon, callback) {
        super._init(0.5, name, true);
        this._callback = callback;
        this.add_child(new St.Icon({ gicon, style_class: 'system-status-icon' }));
    }

    vfunc_event(event) {
        const type = event.type();
        const clicked = type === Clutter.EventType.TOUCH_END ||
            (type === Clutter.EventType.BUTTON_RELEASE &&
                event.get_button() === Clutter.BUTTON_PRIMARY);
        if (clicked)
            this._callback();
        return Clutter.EVENT_PROPAGATE;
    }

    vfunc_key_release_event(event) {
        if (event.keyval !== Clutter.KEY_Return && event.keyval !== Clutter.KEY_space)
            return Clutter.EVENT_PROPAGATE;
        this._callback();
        return Clutter.EVENT_STOP;
    }
});

/** The logo menu in the left corner: this computer, settings and power. */
const LogoMenu = GObject.registerClass(
class GMacLogoMenu extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Main Menu', false);

        // Drawn by the icon theme, so it matches the other icons.
        this.add_child(new St.Icon({
            icon_name: 'start-here-symbolic',
            fallback_icon_name: 'view-app-grid-symbolic',
            style_class: 'system-status-icon',
        }));

        this.menu.addAction('About This Computer',
            () => Util.spawn(['gnome-control-center', 'info-overview']));
        this._addSeparator();
        this.menu.addAction('System Settings…',
            () => Util.spawn(['gnome-control-center']));

        const appSystem = Shell.AppSystem.get_default();
        const software = SOFTWARE_APPS.map(id => appSystem.lookup_app(id)).find(app => app);
        if (software)
            this.menu.addAction('App Store…', () => software.activate());
        this._addSeparator();

        this._forceQuit = new PopupMenu.PopupSubMenuMenuItem('Force Quit');
        this.menu.addMenuItem(this._forceQuit);
        this._addSeparator();

        const actions = SystemActions.getDefault();
        this._addSystemAction('Sleep', 'can-suspend', () => actions.activateSuspend());
        this._addSystemAction('Restart…', 'can-restart', () => actions.activateRestart());
        this._addSystemAction('Shut Down…', 'can-power-off', () => actions.activatePowerOff());
        this._addSeparator();
        this._addSystemAction('Lock Screen', 'can-lock-screen', () => actions.activateLockScreen());
        // Asks for confirmation, like Restart and Shut Down.
        this.menu.addAction('Log Out…',
            () => new GnomeSession.SessionManager().LogoutRemote(0));

        this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (!isOpen)
                return;
            actions.forceUpdate();
            this._updateForceQuit();
        });
    }

    _addSeparator() {
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    }

    _addSystemAction(title, property, callback) {
        const item = this.menu.addAction(title, callback);
        SystemActions.getDefault().bind_property(property, item, 'visible',
            GObject.BindingFlags.SYNC_CREATE);
    }

    _updateForceQuit() {
        const apps = Shell.AppSystem.get_default().get_running()
            .filter(app => app.get_windows().some(w => !w.skip_taskbar))
            .sort((a, b) => a.get_name().localeCompare(b.get_name()));

        this._forceQuit.menu.removeAll();
        for (const app of apps) {
            this._forceQuit.menu.addAction(app.get_name(), () => {
                for (const win of app.get_windows())
                    win.kill();
            });
        }
        this._forceQuit.setSensitive(apps.length > 0);
    }
});

/** Adds the logo menu, the Stage Manager switch and the Spotlight button. */
var TopBar = class {
    constructor(settings, toggleSpotlight) {
        this._settings = settings;
        this._buttons = [];

        this._add('gmac-logo-menu', new LogoMenu(), 0, 'left');

        this._stageButton = new ActionButton('Stage Manager',
            Gio.icon_new_for_string(`${Me.path}/icons/gmac-stage-symbolic.svg`), () => {
                settings.set_boolean('stage-manager', !settings.get_boolean('stage-manager'));
            });
        this._spotlightButton = new ActionButton('Spotlight',
            new Gio.ThemedIcon({ name: 'edit-find-symbolic' }), () => {
                if (Main.overview.visible)
                    Main.overview.focusSearch();
                else
                    toggleSpotlight();
            });

        // Directly left of the system menu, after any app indicators.
        const system = Main.panel.statusArea.aggregateMenu?.container;
        const index = system ? Main.panel._rightBox.get_children().indexOf(system) : 0;
        this._add('gmac-stage-manager', this._stageButton, Math.max(0, index), 'right');
        this._add('gmac-spotlight', this._spotlightButton, Math.max(0, index) + 1, 'right');

        this._settingsIds = [
            settings.connect('changed::stage-manager', () => this._sync()),
            settings.connect('changed::spotlight', () => this._sync()),
        ];
        this._sync();
    }

    destroy() {
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._buttons.forEach(button => button.destroy());
        this._buttons = [];
    }

    _add(role, button, position, box) {
        this._buttons.push(button);
        Main.panel.addToStatusArea(role, button, position, box);
    }

    _sync() {
        // The same highlight the theme gives an open menu.
        if (this._settings.get_boolean('stage-manager'))
            this._stageButton.add_style_pseudo_class('checked');
        else
            this._stageButton.remove_style_pseudo_class('checked');
        this._spotlightButton.visible = this._settings.get_boolean('spotlight');
    }
};
