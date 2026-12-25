/* exported StageManager */
'use strict';

const { Clutter, GLib, Graphene, Meta, Shell, St } = imports.gi;

const DND = imports.ui.dnd;
const Main = imports.ui.main;
const PopupMenu = imports.ui.popupMenu;

const THUMB_WIDTH = 140;
const THUMB_HEIGHT = 96;
const THUMB_SPACING = 18;
const STRIP_PADDING = 10;
const ICON_SIZE = 32;
const MAX_CLONES = 3;
const CLONE_OFFSET = 8;
const SYNC_DELAY = 60;
const WORKSPACE_SYNC_DELAY = 300;
const HOVER_TIME = 120;

/**
 * Splits the windows of the primary monitor into groups. One group is on
 * stage; the others are minimized and shown as live previews on the left.
 *
 * All events only queue _sync(), which compares the real windows with the
 * groups and fixes the difference. That keeps the state right no matter who
 * opened, closed, moved or minimized a window.
 */
var StageManager = class {
    constructor(settings) {
        this._settings = settings;
        this._stages = new Map(); // workspace -> { groups, active }
        this._hidden = new Set(); // windows minimized by us, not by the user
        this._homes = new Map(); // window -> group it was last part of
        this._windows = new Set();
        this._syncId = 0;
        this._dragging = false;
        this._strut = null;
        this._stripKey = null;

        const { scaleFactor } = St.ThemeContext.get_for_stage(global.stage);
        this._scale = scaleFactor;

        this._strip = new St.BoxLayout({
            vertical: true,
            style_class: 'gmac-stage-strip',
            visible: false,
        });
        Main.layoutManager.addChrome(this._strip);

        global.display.connectObject(
            'window-created', (_d, win) => this._track(win),
            'notify::focus-window', () => this._queueSync(),
            'grab-op-end', (_d, win, op) => this._onGrabOpEnd(win, op),
            'in-fullscreen-changed', () => this._updateVisibility(),
            'workareas-changed', () => this._relayout(), this);
        global.workspace_manager.connectObject(
            'active-workspace-changed', () => {
                this._updateVisibility();
                this._queueSync(WORKSPACE_SYNC_DELAY);
            }, this);
        Main.layoutManager.connectObject(
            'monitors-changed', () => {
                this._stripKey = null;
                this._queueSync();
            }, this);
        Main.overview.connectObject(
            'showing', () => this._updateVisibility(),
            'hidden', () => {
                this._updateVisibility();
                this._queueSync();
            }, this);

        for (const actor of global.get_window_actors())
            this._track(actor.meta_window);
        this._queueSync();
    }

    destroy() {
        if (this._syncId)
            GLib.source_remove(this._syncId);
        this._syncId = 0;

        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        for (const win of this._windows)
            win.disconnectObject(this);

        // Give back every window we put away.
        for (const win of this._hidden) {
            if (this._windows.has(win))
                win.unminimize();
        }

        this._endDrag();
        this._setStrut(0);
        this._strip.destroy();
        this._windows.clear();
        this._hidden.clear();
        this._homes.clear();
        this._stages.clear();
    }

    // Window tracking

    _track(win) {
        if (this._windows.has(win))
            return;

        this._windows.add(win);
        win.connectObject(
            'unmanaged', () => this._untrack(win),
            'workspace-changed', () => this._queueSync(),
            'notify::minimized', () => this._queueSync(),
            'notify::skip-taskbar', () => this._queueSync(), this);
        this._queueSync();
    }

    _untrack(win) {
        win.disconnectObject(this);
        this._windows.delete(win);
        this._hidden.delete(win);
        this._homes.delete(win);
        this._queueSync();
    }

    _isStageWindow(win) {
        return win.window_type === Meta.WindowType.NORMAL &&
            !win.skip_taskbar &&
            !win.is_override_redirect() &&
            !win.is_on_all_workspaces() &&
            win.get_transient_for() === null &&
            win.get_monitor() === Main.layoutManager.primaryIndex &&
            win.get_compositor_private() !== null;
    }

    _getApp(win) {
        return Shell.WindowTracker.get_default().get_window_app(win);
    }

    // Groups

    _getStage() {
        const workspace = global.workspace_manager.get_active_workspace();
        let stage = this._stages.get(workspace);
        if (!stage) {
            stage = { groups: [], active: null };
            this._stages.set(workspace, stage);
        }
        return stage;
    }

    _pruneStages() {
        const manager = global.workspace_manager;
        const alive = new Set();
        for (let i = 0; i < manager.n_workspaces; i++)
            alive.add(manager.get_workspace_by_index(i));
        for (const workspace of this._stages.keys()) {
            if (!alive.has(workspace))
                this._stages.delete(workspace);
        }
    }

    _queueSync(delay = SYNC_DELAY) {
        if (this._syncId)
            GLib.source_remove(this._syncId);
        this._syncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._syncId = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync() {
        if (Main.overview.visible)
            return; // 'hidden' queues another one

        this._pruneStages();
        const stage = this._getStage();
        const windows = global.workspace_manager.get_active_workspace()
            .list_windows()
            .filter(w => this._windows.has(w) && this._isStageWindow(w))
            .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());

        // Forget windows that are gone.
        for (const group of stage.groups)
            group.windows = group.windows.filter(w => windows.includes(w));

        // Find a group for windows that are new here. Empty groups are still
        // around, so a window coming back from fullscreen finds its old one.
        const known = new Set(stage.groups.flatMap(g => g.windows));
        for (const win of windows) {
            if (!known.has(win))
                this._assign(stage, win);
        }

        const focus = global.display.focus_window?.find_root_ancestor() ?? null;
        const focusGroup = stage.groups.find(g => g.windows.includes(focus));
        // Something else, like the dock, brought back a window we put away.
        const wokenGroup = stage.groups.find(g => g !== stage.active &&
            g.windows.some(w => this._hidden.has(w) && !w.minimized));

        let next = focusGroup ?? wokenGroup ?? stage.active;
        if (!next || next.windows.length === 0 ||
            next.windows.every(w => w.minimized && !this._hidden.has(w))) {
            const topmost = global.display.sort_windows_by_stacking(windows)
                .reverse().find(w => !w.minimized);
            next = stage.groups.find(g => g.windows.includes(topmost)) ?? null;
        }

        this._setActive(stage, next);
        this._apply(stage);
        this._pruneGroups(stage);
        this._updateStrip(stage);
    }

    _assign(stage, win) {
        let group = this._homes.get(win);
        if (!group || !stage.groups.includes(group)) {
            group = null;
            if (this._settings.get_boolean('stage-group-by-app')) {
                const app = this._getApp(win);
                group = stage.groups.find(g =>
                    g.windows.some(w => this._getApp(w) === app));
            }
        }
        if (!group) {
            group = { windows: [] };
            stage.groups.push(group);
        }
        group.windows.push(win);
        this._homes.set(win, group);
    }

    _pruneGroups(stage) {
        // Keep an empty group while one of its windows lives elsewhere.
        const homes = new Set(this._homes.values());
        stage.groups = stage.groups.filter(g => g.windows.length > 0 || homes.has(g));
        if (stage.active && !stage.groups.includes(stage.active))
            stage.active = null;
    }

    _setActive(stage, group) {
        if (stage.active === group)
            return;

        // The group leaving the stage takes the place of the one entering it.
        const from = stage.groups.indexOf(stage.active);
        const to = stage.groups.indexOf(group);
        if (from >= 0 && to >= 0) {
            stage.groups[from] = group;
            stage.groups[to] = stage.active;
        }
        stage.active = group;
    }

    _apply(stage) {
        for (const win of stage.active?.windows ?? []) {
            if (this._hidden.delete(win) && win.minimized)
                win.unminimize();
        }

        // Nothing is on stage, so there is nothing to make room for.
        if (!stage.active)
            return;

        for (const group of stage.groups) {
            if (group === stage.active)
                continue;
            for (const win of group.windows) {
                if (win.minimized)
                    continue;
                this._aimMinimizeAnimation(win);
                this._hidden.add(win);
                win.minimize();
            }
        }
    }

    _aimMinimizeAnimation(win) {
        const monitor = Main.layoutManager.primaryMonitor;
        const slot = this._lastSlot;
        win.set_icon_geometry(new Meta.Rectangle({
            x: Math.round(slot?.x ?? this._getDockEdge(monitor)),
            y: Math.round(slot?.y ?? monitor.y + monitor.height / 2),
            width: THUMB_WIDTH * this._scale,
            height: THUMB_HEIGHT * this._scale,
        }));
    }

    // User actions

    _activateGroup(group, slot = null) {
        this._lastSlot = slot;

        const stage = this._getStage();
        if (!stage.groups.includes(group) || group.windows.length === 0)
            return;

        // A click asks for the whole group, also the parts minimized by hand.
        this._setActive(stage, group);
        for (const win of group.windows) {
            this._hidden.delete(win);
            if (win.minimized)
                win.unminimize();
        }
        this._focusGroup(group);
        this._apply(stage);
        this._updateStrip(stage);
        this._lastSlot = null;
    }

    _focusGroup(group) {
        const [latest] = [...group.windows].sort((a, b) => b.user_time - a.user_time);
        if (latest)
            Main.activateWindow(latest);
    }

    _mergeIntoActive(group) {
        const stage = this._getStage();
        if (!stage.groups.includes(group))
            return;
        if (!stage.active || stage.active === group) {
            this._activateGroup(group);
            return;
        }

        for (const win of group.windows) {
            stage.active.windows.push(win);
            this._homes.set(win, stage.active);
            this._hidden.delete(win);
            if (win.minimized)
                win.unminimize();
        }
        this._focusGroup(group);
        group.windows = [];
        stage.groups = stage.groups.filter(g => g !== group);
        this._updateStrip(stage);
    }

    _splitGroup(group) {
        const stage = this._getStage();
        const index = stage.groups.indexOf(group);
        if (index < 0)
            return;

        const pieces = group.windows.splice(1).map(win => {
            const piece = { windows: [win] };
            this._homes.set(win, piece);
            return piece;
        });
        stage.groups.splice(index + 1, 0, ...pieces);
        this._apply(stage);
        this._updateStrip(stage);
    }

    _onGrabOpEnd(win, op) {
        if (!win || op !== Meta.GrabOp.MOVING || !this._strip.visible)
            return;

        const [x] = global.get_pointer();
        const { x: left, width } = this._strip;
        if (x < left || x > left + width)
            return;

        // Dropped on the strip: take the window off the stage.
        const stage = this._getStage();
        const active = stage.active;
        if (!active || !active.windows.includes(win))
            return;

        if (active.windows.length > 1) {
            active.windows = active.windows.filter(w => w !== win);
            const group = { windows: [win] };
            this._homes.set(win, group);
            stage.groups.push(group);
            this._focusGroup(active);
        } else {
            const other = stage.groups.find(g => g !== active && g.windows.length > 0);
            if (!other)
                return;
            this._activateGroup(other);
        }
        this._queueSync();
    }

    // Strip

    _getDockEdge(monitor) {
        // A fixed dock on the left also reserves space; stay right of it.
        let edge = monitor.x;
        for (const { actor, affectsStruts } of Main.layoutManager._trackedActors) {
            if (!affectsStruts || actor === this._strut || !actor.visible)
                continue;
            const [x, y] = actor.get_transformed_position();
            const [width, height] = actor.get_transformed_size();
            const isLeftDock = x <= monitor.x && x + width > monitor.x &&
                width < monitor.width / 3 && height > monitor.height / 4 &&
                y >= monitor.y && y < monitor.y + monitor.height;
            if (isLeftDock)
                edge = Math.max(edge, Math.round(x + width));
        }
        return edge;
    }

    _setStrut(width) {
        const monitor = Main.layoutManager.primaryMonitor;
        if (width === 0 || !monitor) {
            this._strut?.destroy();
            this._strut = null;
            return;
        }

        if (!this._strut) {
            this._strut = new St.Widget({ reactive: false });
            this._strut.set_position(monitor.x, monitor.y);
            this._strut.set_size(width, monitor.height);
            Main.layoutManager.addChrome(this._strut, {
                affectsStruts: true,
                affectsInputRegion: false,
            });
            this._clearStripArea(monitor.x + width);
            return;
        }
        this._strut.set_position(monitor.x, monitor.y);
        this._strut.set_size(width, monitor.height);
    }

    _clearStripArea(edge) {
        // Maximized windows follow the strut; move the others out of the way.
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const right = area.x + area.width;
        for (const group of this._getStage().groups) {
            for (const win of group.windows) {
                const frame = win.get_frame_rect();
                if (win.get_maximized() || win.is_fullscreen() || frame.x >= edge)
                    continue;
                const x = Math.max(edge, Math.min(edge + 12, right - frame.width));
                win.move_frame(true, x, frame.y);
            }
        }
    }

    _updateStrip(stage) {
        if (this._dragging)
            return;

        const groups = stage.groups.filter(g => g !== stage.active && g.windows.length > 0);
        const key = groups.map(g =>
            g.windows.map(w => w.get_stable_sequence()).join(',')).join('|');

        if (key !== this._stripKey) {
            this._stripKey = key;
            this._strip.destroy_all_children();

            const monitor = Main.layoutManager.primaryMonitor;
            const slotHeight = (THUMB_HEIGHT + THUMB_SPACING) * this._scale;
            const room = monitor ? Math.floor(monitor.height * 0.9 / slotHeight) : 0;
            for (const group of groups.slice(0, Math.max(1, room)))
                this._strip.add_child(this._createThumbnail(group));
        }

        this._relayout();
        this._updateVisibility();
    }

    _relayout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;

        if (this._strip.get_n_children() === 0) {
            this._setStrut(0);
            return;
        }

        const edge = this._getDockEdge(monitor);
        const width = (THUMB_WIDTH + 2 * STRIP_PADDING) * this._scale;
        this._setStrut(edge - monitor.x + width);

        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const [, height] = this._strip.get_preferred_height(width);
        this._strip.set_width(width);
        this._strip.set_position(edge,
            Math.round(workArea.y + Math.max(0, (workArea.height - height) / 2)));
    }

    _updateVisibility() {
        const monitor = Main.layoutManager.primaryMonitor;
        this._strip.visible = !!monitor && !monitor.inFullscreen &&
            !Main.overview.visible && this._strip.get_n_children() > 0;
    }

    _createThumbnail(group) {
        const width = THUMB_WIDTH * this._scale;
        const height = THUMB_HEIGHT * this._scale;

        const button = new St.Button({
            width,
            height,
            track_hover: true,
            can_focus: true,
            button_mask: St.ButtonMask.ONE,
            pivot_point: new Graphene.Point({ x: 0.5, y: 0.5 }),
            accessible_name: group.windows.map(w => w.get_title()).join(', '),
        });
        const content = new St.Widget({ width, height });
        button.set_child(content);

        // Most recently used window in front.
        const windows = [...group.windows]
            .sort((a, b) => a.user_time - b.user_time).slice(-MAX_CLONES);
        const spread = CLONE_OFFSET * this._scale * (windows.length - 1);
        windows.forEach((win, i) => {
            const source = win.get_compositor_private();
            const rect = win.get_buffer_rect();
            if (!source || rect.width === 0 || rect.height === 0)
                return;

            const scale = Math.min(
                (width - spread) / rect.width, (height - spread) / rect.height);
            const cloneWidth = rect.width * scale;
            const cloneHeight = rect.height * scale;
            const offset = CLONE_OFFSET * this._scale * i;
            content.add_child(new Clutter.Clone({
                source,
                x: Math.round((width - spread - cloneWidth) / 2 + offset),
                y: Math.round((height - spread - cloneHeight) / 2 + offset),
                width: Math.round(cloneWidth),
                height: Math.round(cloneHeight),
            }));
        });

        const apps = [...new Set(group.windows.map(w => this._getApp(w)))]
            .filter(app => app !== null).slice(0, MAX_CLONES);
        apps.forEach((app, i) => {
            const icon = app.create_icon_texture(ICON_SIZE);
            icon.set_position(
                Math.round(i * ICON_SIZE * 0.7 * this._scale),
                height - ICON_SIZE * this._scale);
            content.add_child(icon);
        });

        const getSlot = () => {
            const [x, y] = button.get_transformed_position();
            return { x, y };
        };

        button.connect('notify::hover', () => {
            const scale = button.hover ? 1.06 : 1;
            button.ease({
                scale_x: scale,
                scale_y: scale,
                duration: HOVER_TIME,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        });
        button.connect('clicked', () => {
            const [, , modifiers] = global.get_pointer();
            // The strip is rebuilt by these, so let the click finish first.
            const slot = getSlot();
            if (modifiers & Clutter.ModifierType.SHIFT_MASK)
                this._runSoon(() => this._mergeIntoActive(group));
            else
                this._runSoon(() => this._activateGroup(group, slot));
        });
        button.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_SECONDARY)
                return Clutter.EVENT_PROPAGATE;
            this._openMenu(button, group);
            return Clutter.EVENT_STOP;
        });

        this._makeDraggable(button, group);
        return button;
    }

    _runSoon(callback) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            if (this._windows.size > 0)
                callback();
            return GLib.SOURCE_REMOVE;
        });
    }

    _openMenu(button, group) {
        if (!button._gmacMenu) {
            const menu = new PopupMenu.PopupMenu(button, 0.5, St.Side.LEFT);
            menu.addAction('Add to Current Stage',
                () => this._runSoon(() => this._mergeIntoActive(group)));
            if (group.windows.length > 1) {
                menu.addAction('Separate Windows',
                    () => this._runSoon(() => this._splitGroup(group)));
            }
            menu.addAction('Close', () => {
                for (const win of [...group.windows])
                    win.delete(global.get_current_time());
            });
            menu.actor.hide();
            Main.uiGroup.add_actor(menu.actor);

            const manager = new PopupMenu.PopupMenuManager(button);
            manager.addMenu(menu);
            button._gmacMenu = menu;
            button._gmacMenuManager = manager;
            button.connect('destroy', () => menu.destroy());
        }
        button._gmacMenu.open();
    }

    _makeDraggable(button, group) {
        button._delegate = {
            getDragActor: () => new Clutter.Clone({
                source: button,
                width: button.width,
                height: button.height,
            }),
            getDragActorSource: () => button,
            gmacGroup: group,
        };

        const draggable = DND.makeDraggable(button);
        draggable.connect('drag-begin', () => {
            button.fake_release();
            this._dragging = true;
            // Windows are the drop target, for the time of the drag only.
            global.window_group._delegate = {
                acceptDrop: source => {
                    if (source?.gmacGroup !== group)
                        return false;
                    this._runSoon(() => this._mergeIntoActive(group));
                    return true;
                },
            };
        });
        draggable.connect('drag-end', () => {
            this._endDrag();
            this._queueSync();
        });
    }

    _endDrag() {
        if (!this._dragging)
            return;
        this._dragging = false;
        delete global.window_group._delegate;
    }
};
