/* exported preview */
'use strict';

const { Gio, GLib } = imports.gi;

const Main = imports.ui.main;

/**
 * Opens the system previewer (gnome-sushi), the same one that Files opens
 * when Space is pressed on a selected file.
 *
 * @param {string} uri - file to preview
 */
function preview(uri) {
    Gio.DBus.session.call(
        'org.gnome.NautilusPreviewer',
        '/org/gnome/NautilusPreviewer',
        'org.gnome.NautilusPreviewer2',
        'ShowFile',
        new GLib.Variant('(ssb)', [uri, '', false]),
        null, Gio.DBusCallFlags.NONE, -1, null,
        (connection, result) => {
            try {
                connection.call_finish(result);
            } catch (e) {
                logError(e, 'GMac: Quick Look failed');
                Main.notify('Quick Look',
                    'Could not open the preview. Is the gnome-sushi package installed?');
            }
        });
}
