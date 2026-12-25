/* exported FullscreenSpaces */
'use strict';

const { GLib, Meta } = imports.gi;

// Long enough for the shell's own fullscreen resize animation to finish.
const SETTLE_TIME = 280;
const CLEANUP_TIME = 500;

function workspaceExists(workspace) {
    const manager = global.workspace_manager;
    for (let i = 0; i < manager.n_workspaces; i++) {
        if (manager.get_workspace_by_index(i) === workspace)
            return true;
    }
    return false;
}

function isAppWindow(win) {
    return win.window_type === Meta.WindowType.NORMAL &&
        !win.is_override_redirect() &&
        !win.is_on_all_workspaces() &&
        win.get_transient_for() === null;
}

/**
 * Moves a window that goes fullscreen to a new workspace next to its own one,
 * and brings it back when it leaves fullscreen or is closed.
 */
var FullscreenSpaces = class {
    constructor() {
        this._windows = new Set();
        this._timeouts = new Set();

        global.display.connectObject('window-created', (_display, win) => {
            this._track(win);
            // Games and video players may be fullscreen from the start.
            this._queueSync(win);
        }, this);

        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            this._track(win);
            // It left fullscreen while the extension was off.
            if (win._gmacOrigin && !win.is_fullscreen())
                this._queueSync(win);
        }
    }

    destroy() {
        global.display.disconnectObject(this);
        for (const win of this._windows)
            win.disconnectObject(this);
        this._windows.clear();

        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
    }

    _later(delay, callback) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._timeouts.delete(id);
            callback();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(id);
    }

    _track(win) {
        if (this._windows.has(win))
            return;

        this._windows.add(win);
        win.connectObject(
            'notify::fullscreen', () => this._queueSync(win),
            'unmanaging', () => this._onUnmanaging(win), this);
    }

    _queueSync(win) {
        this._later(SETTLE_TIME, () => {
            if (!this._windows.has(win))
                return;

            if (win.is_fullscreen())
                this._enter(win);
            else
                this._leave(win);
        });
    }

    _enter(win) {
        // The origin is kept on the window itself, so it survives the
        // extension being switched off while the screen is locked.
        if (win._gmacOrigin || !isAppWindow(win))
            return;

        const origin = win.get_workspace();
        const hasCompany = origin.list_windows().some(w =>
            w !== win && isAppWindow(w) && !w.skip_taskbar);
        if (!hasCompany)
            return; // It already has the workspace to itself.

        const manager = global.workspace_manager;
        const time = global.display.get_current_time_roundtrip();
        const wasActive = origin.active;

        const space = manager.append_new_workspace(false, time);
        if (!space)
            return;
        manager.reorder_workspace(space, origin.index() + 1);

        win._gmacOrigin = origin;
        win.change_workspace(space);
        if (wasActive)
            space.activate_with_focus(win, time);
    }

    _leave(win) {
        const origin = win._gmacOrigin;
        if (!origin)
            return;
        delete win._gmacOrigin;

        const space = win.get_workspace();
        if (!space || space === origin || !workspaceExists(origin))
            return;

        const wasActive = space.active;
        win.change_workspace(origin);
        if (wasActive)
            origin.activate_with_focus(win, global.display.get_current_time_roundtrip());
        this._cleanUp(space);
    }

    _onUnmanaging(win) {
        this._windows.delete(win);
        win.disconnectObject(this);

        const origin = win._gmacOrigin;
        if (!origin)
            return;
        delete win._gmacOrigin;

        const space = win.get_workspace();
        if (!space || space === origin)
            return;

        this._later(50, () => {
            if (!workspaceExists(space) || !this._isEmpty(space))
                return;
            if (space.active && workspaceExists(origin))
                origin.activate(global.display.get_current_time_roundtrip());
            this._cleanUp(space);
        });
    }

    _isEmpty(space) {
        return !space.list_windows().some(w => !w.is_on_all_workspaces());
    }

    _cleanUp(space) {
        // The shell removes empty dynamic workspaces on its own.
        if (Meta.prefs_get_dynamic_workspaces())
            return;

        this._later(CLEANUP_TIME, () => {
            if (workspaceExists(space) && !space.active && this._isEmpty(space)) {
                global.workspace_manager.remove_workspace(space,
                    global.display.get_current_time_roundtrip());
            }
        });
    }
};
