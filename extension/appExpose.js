/* exported AppExpose */
'use strict';

const { Clutter, Graphene, Meta, Shell, St } = imports.gi;

const Main = imports.ui.main;

const ANIMATION_TIME = 250;
const FADE_TIME = 150;
const PADDING = 48;
const SPACING = 32;
const CAPTION_SPACE = 48;
const SELECTED_GROWTH = 1.04;

function lerp(from, to, progress) {
    return from + (to - from) * progress;
}

/** Finds the row count that lets the windows be drawn as large as possible. */
function computeGrid(sizes, area) {
    let best = null;
    for (let rows = 1; rows <= sizes.length; rows++) {
        const columns = Math.ceil(sizes.length / rows);
        const width = (area.width - SPACING * (columns - 1)) / columns;
        const height = (area.height - SPACING * (rows - 1)) / rows - CAPTION_SPACE;
        if (width <= 0 || height <= 0)
            continue;

        const scales = sizes.map(s => Math.min(1, width / s.width, height / s.height));
        const score = sizes.reduce((sum, s, i) =>
            sum + s.width * s.height * scales[i] * scales[i], 0);
        if (!best || score > best.score)
            best = { rows, columns, width, height, scales, score };
    }
    return best;
}

/** Shows every window of the current application side by side. */
var AppExpose = class {
    constructor() {
        this._overlay = null;
        this._grab = null;
        this._tiles = [];
        this._selected = -1;
        this._progress = 0;

        Main.layoutManager.connectObject('monitors-changed', () => this._destroyOverlay(), this);
        Main.overview.connectObject('showing', () => this._destroyOverlay(), this);
    }

    destroy() {
        Main.layoutManager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._destroyOverlay();
    }

    get visible() {
        return this._overlay !== null;
    }

    toggle() {
        if (this.visible)
            this.close();
        else if (Main.actionMode === Shell.ActionMode.NORMAL && this._build())
            this._open();
    }

    close(win = null) {
        if (!this._overlay)
            return;

        this._releaseGrab();
        if (win)
            Main.activateWindow(win);

        // Zoom back only when the window really is where it would land.
        const tile = this._tiles.find(t => t.win === win);
        if (tile && !tile.onScreen) {
            this._overlay.reactive = false;
            this._overlay.ease({
                opacity: 0,
                duration: FADE_TIME,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this._destroyOverlay(),
            });
            return;
        }

        if (tile)
            this._overlay.set_child_above_sibling(tile.item, null);
        this._animateTo(0, () => this._destroyOverlay());
    }

    // Touchpad interface

    gestureBegin() {
        if (this._overlay)
            return true;
        if (Main.actionMode !== Shell.ActionMode.NORMAL)
            return false;
        return this._build();
    }

    gestureUpdate(delta) {
        if (this._overlay)
            this._setProgress(Math.clamp(this._progress + delta, 0, 1));
    }

    gestureEnd(velocity) {
        if (!this._overlay)
            return;

        const open = Math.abs(velocity) > 2 ? velocity > 0 : this._progress > 0.5;
        if (open)
            this._open();
        else
            this.close();
    }

    // Internals

    _getWindows() {
        const tracker = Shell.WindowTracker.get_default();
        const focus = global.display.focus_window;
        const app = tracker.focus_app ?? (focus ? tracker.get_window_app(focus) : null);
        if (!app)
            return [];

        const windows = app.get_windows().filter(w =>
            !w.skip_taskbar && w.get_compositor_private() !== null);
        return global.display.sort_windows_by_stacking(windows);
    }

    _build() {
        const windows = this._getWindows();
        if (windows.length === 0)
            return false;

        const monitor = Main.layoutManager.currentMonitor;
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const area = {
            x: workArea.x + PADDING,
            y: workArea.y + PADDING,
            width: workArea.width - 2 * PADDING,
            height: workArea.height - 2 * PADDING,
        };
        const frames = windows.map(w => w.get_frame_rect());
        const grid = computeGrid(frames, area);
        if (!grid)
            return false;

        this._overlay = new St.Widget({
            reactive: true,
            can_focus: true,
            width: global.screen_width,
            height: global.screen_height,
        });
        this._overlay.connect('key-press-event', (_a, event) => this._onKeyPress(event));
        this._overlay.connect('button-release-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        // Like the overview: above the windows, below the panel and dock.
        Main.uiGroup.insert_child_above(this._overlay, global.window_group);

        this._background = new Clutter.Actor({
            background_color: this._getBackgroundColor(),
            width: global.screen_width,
            height: global.screen_height,
            opacity: 0,
        });
        this._overlay.add_child(this._background);

        this._columns = grid.columns;
        const gridHeight = grid.rows * (grid.height + CAPTION_SPACE) +
            (grid.rows - 1) * SPACING;
        const top = area.y + (area.height - gridHeight) / 2;

        this._tiles = windows.map((win, i) => {
            const row = Math.floor(i / grid.columns);
            const inRow = Math.min(grid.columns, windows.length - row * grid.columns);
            const rowWidth = inRow * grid.width + (inRow - 1) * SPACING;
            const left = area.x + (area.width - rowWidth) / 2;
            const column = i - row * grid.columns;

            return this._createTile(win, frames[i], grid.scales[i], {
                x: left + column * (grid.width + SPACING) + grid.width / 2,
                y: top + row * (grid.height + CAPTION_SPACE + SPACING) + grid.height / 2,
                width: grid.width,
            });
        });

        this._selected = -1;
        this._setProgress(0);
        return true;
    }

    _createTile(win, frame, scale, cell) {
        const windowActor = win.get_compositor_private();
        const buffer = win.get_buffer_rect();

        const item = new St.Widget({
            reactive: true,
            width: frame.width,
            height: frame.height,
            pivot_point: new Graphene.Point({ x: 0.5, y: 0.5 }),
        });
        item.add_child(new Clutter.Clone({
            source: windowActor,
            x: buffer.x - frame.x,
            y: buffer.y - frame.y,
            width: buffer.width,
            height: buffer.height,
        }));

        const caption = new St.Label({
            style_class: 'window-caption',
            text: win.get_title() ?? '',
        });

        const tile = {
            win, item, caption, frame, scale, cell,
            onScreen: !win.minimized && win.get_workspace().active,
        };

        item.connect('button-press-event', () => Clutter.EVENT_STOP);
        item.connect('button-release-event', () => {
            this.close(win);
            return Clutter.EVENT_STOP;
        });
        item.connect('touch-event', (_a, event) => {
            if (event.type() === Clutter.EventType.TOUCH_END)
                this.close(win);
            return Clutter.EVENT_STOP;
        });
        item.connect('motion-event', () => {
            this._select(this._tiles.indexOf(tile));
            return Clutter.EVENT_PROPAGATE;
        });
        windowActor.connectObject('destroy', () => this._removeTile(tile), item);

        this._overlay.add_child(item);
        this._overlay.add_child(caption);

        const [, naturalWidth] = caption.get_preferred_width(-1);
        const captionWidth = Math.min(naturalWidth, cell.width);
        caption.set_width(captionWidth);
        caption.set_position(
            Math.round(cell.x - captionWidth / 2),
            Math.round(cell.y + frame.height * scale / 2 + 8));
        return tile;
    }

    _getBackgroundColor() {
        const color = Main.layoutManager.overviewGroup
            .get_theme_node().get_background_color();
        if (color.alpha === 255)
            return color;
        return new Clutter.Color({ red: 36, green: 36, blue: 36, alpha: 255 });
    }

    _getTileState(tile, progress) {
        const { frame, cell } = tile;
        const centerX = lerp(frame.x + frame.width / 2, cell.x, progress);
        const centerY = lerp(frame.y + frame.height / 2, cell.y, progress);
        const growth = this._tiles[this._selected] === tile ? SELECTED_GROWTH : 1;
        const scale = lerp(1, tile.scale * growth, progress);
        return {
            x: centerX - frame.width / 2,
            y: centerY - frame.height / 2,
            scale_x: scale,
            scale_y: scale,
            opacity: tile.onScreen ? 255 : Math.round(255 * progress),
        };
    }

    _setProgress(progress) {
        this._progress = progress;
        this._background.remove_all_transitions();
        this._background.opacity = Math.round(255 * progress);
        for (const tile of this._tiles) {
            tile.item.remove_all_transitions();
            tile.item.set(this._getTileState(tile, progress));
            tile.caption.remove_all_transitions();
            tile.caption.opacity = Math.round(255 * progress);
        }
    }

    _animateTo(progress, onComplete = null) {
        this._progress = progress;
        const params = {
            duration: ANIMATION_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        };
        const opacity = Math.round(255 * progress);

        for (const tile of this._tiles) {
            tile.item.ease({ ...this._getTileState(tile, progress), ...params });
            tile.caption.ease({ opacity, ...params });
        }

        this._background.ease({
            opacity,
            ...params,
            onComplete: () => onComplete?.(),
        });
    }

    _open() {
        if (!this._takeGrab()) {
            this._destroyOverlay();
            return;
        }

        if (this._selected < 0)
            this._select(this._tiles.length - 1); // the topmost, focused window
        this._animateTo(1);
    }

    _takeGrab() {
        if (this._grab)
            return true;

        // The stage, not the overlay, so that touchpad swipes keep arriving.
        const grab = Main.pushModal(global.stage, {
            actionMode: Shell.ActionMode.POPUP,
        });
        if (grab.get_seat_state() !== Clutter.GrabState.ALL) {
            Main.popModal(grab);
            return false;
        }

        this._grab = grab;
        this._overlay.grab_key_focus();
        return true;
    }

    _releaseGrab() {
        if (!this._grab)
            return;

        const grab = this._grab;
        this._grab = null;
        Main.popModal(grab);
    }

    _destroyOverlay() {
        if (!this._overlay)
            return;

        this._releaseGrab();
        const overlay = this._overlay;
        this._overlay = null;
        this._background = null;
        this._tiles = [];
        this._selected = -1;
        overlay.destroy();
    }

    _removeTile(tile) {
        const index = this._tiles.indexOf(tile);
        if (index < 0)
            return;

        this._tiles.splice(index, 1);
        tile.item.destroy();
        tile.caption.destroy();
        if (this._selected >= index)
            this._selected--;
        if (this._tiles.length === 0)
            this.close();
    }

    _select(index) {
        if (index === this._selected || index < 0 || index >= this._tiles.length)
            return;

        const previous = this._tiles[this._selected];
        this._selected = index;

        if (!this._grab)
            return;
        for (const tile of [previous, this._tiles[index]]) {
            tile?.item.ease({
                ...this._getTileState(tile, 1),
                duration: FADE_TIME,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    _onKeyPress(event) {
        switch (event.get_key_symbol()) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
        case Clutter.KEY_space:
            this.close(this._tiles[this._selected]?.win ?? null);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Left:
            this._select(this._selected - 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Right:
            this._select(this._selected + 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this._select(this._selected - this._columns);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this._select(this._selected + this._columns);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
};
