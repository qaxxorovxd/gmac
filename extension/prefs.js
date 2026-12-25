/* exported init, fillPreferencesWindow */
'use strict';

const { Adw, Gdk, Gio, GLib, Gtk } = imports.gi;

const ExtensionUtils = imports.misc.extensionUtils;

const FEATURES = [
    ['fullscreen-spaces', 'Fullscreen Spaces', 'A fullscreen window gets its own desktop'],
    ['gestures', 'Touchpad Gestures', '3 or 4 fingers: up for all windows, down for App Exposé; 4 fingers left or right to switch desktops'],
    ['app-expose', 'App Exposé', 'All windows of the current application'],
    ['spotlight', 'Spotlight', 'Search apps, files and the web, or calculate'],
    ['stage-manager', 'Stage Manager', 'Keep other windows in a strip on the left'],
    ['top-bar', 'Top Bar Buttons', 'Logo menu, Stage Manager and Spotlight'],
];

const SHORTCUTS = [
    ['spotlight-shortcut', 'Spotlight'],
    ['app-expose-shortcut', 'App Exposé'],
    ['stage-manager-shortcut', 'Stage Manager on or off'],
];

function init() {
}

function createSwitchRow(settings, key, title, subtitle) {
    const row = new Adw.ActionRow({ title, subtitle });
    const toggle = new Gtk.Switch({ valign: Gtk.Align.CENTER });
    settings.bind(key, toggle, 'active', Gio.SettingsBindFlags.DEFAULT);
    row.add_suffix(toggle);
    row.activatable_widget = toggle;
    return row;
}

function askShortcut(parent, title, callback) {
    const dialog = new Gtk.Window({
        title,
        modal: true,
        transient_for: parent,
        resizable: false,
        default_width: 380,
        default_height: 160,
        child: new Gtk.Label({
            label: 'Press the new shortcut\n\nEsc cancels, Backspace turns the shortcut off',
            justify: Gtk.Justification.CENTER,
        }),
    });

    const controller = new Gtk.EventControllerKey();
    controller.connect('key-pressed', (_controller, keyval, _keycode, state) => {
        const mask = state & Gtk.accelerator_get_default_mod_mask();

        if (mask === 0 && keyval === Gdk.KEY_Escape) {
            dialog.close();
        } else if (mask === 0 && keyval === Gdk.KEY_BackSpace) {
            callback([]);
            dialog.close();
        } else if (mask !== 0 && Gtk.accelerator_valid(keyval, mask)) {
            callback([Gtk.accelerator_name(keyval, mask)]);
            dialog.close();
        }
        return true;
    });
    dialog.add_controller(controller);
    dialog.present();
}

function createShortcutRow(window, settings, key, title) {
    const row = new Adw.ActionRow({ title });
    const label = new Gtk.ShortcutLabel({
        disabled_text: 'Off',
        valign: Gtk.Align.CENTER,
    });
    const update = () => (label.accelerator = settings.get_strv(key)[0] ?? '');
    settings.connect(`changed::${key}`, update);
    update();

    const button = new Gtk.Button({
        label: 'Change',
        valign: Gtk.Align.CENTER,
    });
    button.connect('clicked', () => {
        askShortcut(window, title, value => settings.set_strv(key, value));
    });

    row.add_suffix(label);
    row.add_suffix(button);
    row.activatable_widget = button;
    return row;
}

function fillPreferencesWindow(window) {
    const settings = ExtensionUtils.getSettings();
    window._settings = settings; // keeps the bindings alive

    const page = new Adw.PreferencesPage();

    const features = new Adw.PreferencesGroup({ title: 'Features' });
    for (const [key, title, subtitle] of FEATURES)
        features.add(createSwitchRow(settings, key, title, subtitle));
    page.add(features);

    const stage = new Adw.PreferencesGroup({ title: 'Stage Manager' });
    stage.add(createSwitchRow(settings, 'stage-group-by-app',
        'Group by Application', 'New windows join the group of their application'));
    page.add(stage);

    const shortcuts = new Adw.PreferencesGroup({ title: 'Shortcuts' });
    for (const [key, title] of SHORTCUTS)
        shortcuts.add(createShortcutRow(window, settings, key, title));
    page.add(shortcuts);

    const quickLook = new Adw.PreferencesGroup({ title: 'Quick Look' });
    const installed = GLib.find_program_in_path('sushi') !== null ||
        GLib.file_test('/usr/share/dbus-1/services/org.gnome.NautilusPreviewer.service',
            GLib.FileTest.EXISTS);
    quickLook.add(new Adw.ActionRow({
        title: installed ? 'Ready' : 'Not installed',
        subtitle: installed
            ? 'Select a file in Files and press Space'
            : 'Install it with: sudo apt install gnome-sushi',
    }));
    page.add(quickLook);

    window.add(page);
}
