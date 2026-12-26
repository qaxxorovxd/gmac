/* exported init, fillPreferencesWindow */
'use strict';

const { Adw, Gdk, Gio, GLib, Gtk } = imports.gi;

const ExtensionUtils = imports.misc.extensionUtils;

const FEATURES = [
    ['theme', 'Glass Theme', 'Translucent windows and top bar in the colors of your wallpaper'],
    ['lock-screen', 'Lock Screen', 'Large clock at the top, your picture and password at the bottom'],
    ['fullscreen-spaces', 'Fullscreen Spaces', 'A fullscreen window gets its own desktop'],
    ['gestures', 'Touchpad Gestures', '3 or 4 fingers: up for all windows, down for App Exposé; 4 fingers left or right to switch desktops'],
    ['app-expose', 'App Exposé', 'All windows of the current application'],
    ['spotlight', 'Spotlight', 'Search apps, files and the web, or calculate'],
    ['stage-manager', 'Stage Manager', 'Keep other windows in a strip on the left'],
    ['dock-magnifier', 'Dock Magnification', 'Icons in the dock grow below the pointer'],
    ['shake-cursor', 'Shake to Find Pointer', 'Move the mouse quickly back and forth to enlarge the pointer'],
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

function createPercentRow(settings, key, title, subtitle, lowest) {
    const row = new Adw.ActionRow({ title, subtitle });
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({
            lower: lowest,
            upper: 100,
            step_increment: 5,
            page_increment: 10,
        }),
        digits: 0,
        draw_value: true,
        value_pos: Gtk.PositionType.LEFT,
        width_request: 200,
        valign: Gtk.Align.CENTER,
    });
    settings.bind(key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    row.add_suffix(scale);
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

    const theme = new Adw.PreferencesGroup({
        title: 'Glass Theme',
        description: 'Open apps take on new colors the next time they start',
    });
    theme.add(createPercentRow(settings, 'theme-opacity', 'Opacity',
        'Windows and the top bar', 30));
    theme.add(createPercentRow(settings, 'other-windows-opacity', 'Other Apps',
        'Browsers and other apps that draw their own background', 50));
    page.add(theme);

    const dock = new Adw.PreferencesGroup({ title: 'Dock' });
    dock.add(createPercentRow(settings, 'dock-magnification', 'Magnification',
        'How much larger the icon below the pointer gets', 10));
    page.add(dock);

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
