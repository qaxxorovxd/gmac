/* exported ShakeCursor */
'use strict';

const { Clutter, Cogl, Gio, GLib, Meta, St } = imports.gi;

const Main = imports.ui.main;
const { MouseSpriteContent } = imports.ui.magnifier;

// A shake is a long way travelled within a small area in a short time.
const HISTORY_TIME = 500;
const MIN_DISTANCE = 900;
const MIN_AREA = 80;
const SHAKE_FACTOR = 3.2;

const MAGNIFICATION = 4;
const GROW_TIME = 160;
const SHRINK_TIME = 220;
const HOLD_TIME = 400;

const XCURSOR_MAGIC = 'Xcur';
const XCURSOR_IMAGE = 0xfffd0002;
const MAX_IMAGE_SIZE = 256;

/** Reads the largest picture out of an Xcursor file. */
function parseXcursor(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const read = at => view.getUint32(at, true);
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== XCURSOR_MAGIC)
        return null;

    let best = null;
    const tocStart = read(4);
    for (let i = 0; i < read(12); i++) {
        const entry = tocStart + i * 12;
        const size = read(entry + 4);
        if (read(entry) === XCURSOR_IMAGE && size <= MAX_IMAGE_SIZE && size > (best?.size ?? 0))
            best = { size, at: read(entry + 8) };
    }
    if (!best)
        return null;

    const [width, height, hotX, hotY] = [16, 20, 24, 28].map(o => read(best.at + o));
    const start = best.at + read(best.at);
    return {
        size: best.size, width, height, hotX, hotY,
        pixels: bytes.slice(start, start + width * height * 4),
    };
}

function findPointer(themeName, visited = new Set()) {
    if (visited.has(themeName))
        return null;
    visited.add(themeName);

    const folders = [
        `${GLib.get_home_dir()}/.icons`,
        ...[GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()].map(d => `${d}/icons`),
    ];
    let parents = [];
    for (const folder of folders) {
        for (const name of ['left_ptr', 'default']) {
            const path = `${folder}/${themeName}/cursors/${name}`;
            if (GLib.file_test(path, GLib.FileTest.EXISTS)) {
                const pointer = parseXcursor(GLib.file_get_contents(path)[1]);
                if (pointer)
                    return pointer;
            }
        }

        const index = new GLib.KeyFile();
        try {
            index.load_from_file(`${folder}/${themeName}/index.theme`, GLib.KeyFileFlags.NONE);
            parents = parents.concat(
                index.get_string('Icon Theme', 'Inherits').split(/[,;]/).map(s => s.trim()));
        } catch (e) {
            // Not here, or without parents.
        }
    }

    for (const parent of parents) {
        const pointer = parent && findPointer(parent, visited);
        if (pointer)
            return pointer;
    }
    return null;
}

/** Shake the mouse and the pointer grows, so it is easy to find. */
var ShakeCursor = class {
    constructor() {
        this._history = [];
        this._big = false;
        this._holdId = 0;
        this._pointer = undefined; // looked up at the first shake

        this._interface = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        this._interface.connectObject(
            'changed::cursor-theme', () => (this._pointer = undefined), this);

        this._actor = new Clutter.Actor({ visible: false });
        this._actor.set_content_scaling_filters(
            Clutter.ScalingFilter.TRILINEAR, Clutter.ScalingFilter.LINEAR);
        Main.uiGroup.add_child(this._actor);

        this._tracker = Meta.CursorTracker.get_for_display(global.display);
        this._tracker.connectObject('position-invalidated', () => this._onMoved(), this);
    }

    destroy() {
        this._tracker.disconnectObject(this);
        this._interface.disconnectObject(this);
        if (this._holdId)
            GLib.source_remove(this._holdId);
        this._holdId = 0;
        this._actor.remove_all_transitions();
        this._restore();
        this._actor.destroy();
    }

    _onMoved() {
        const [x, y] = global.get_pointer();
        const time = GLib.get_monotonic_time() / 1000;

        const last = this._history[this._history.length - 1];
        if (last && last.x === x && last.y === y)
            return;
        this._history.push({ x, y, time });
        while (this._history[0].time < time - HISTORY_TIME)
            this._history.shift();

        if (this._big)
            this._place(x, y);
        if (this._isShaking())
            this._grow(x, y);
    }

    _isShaking() {
        let distance = 0;
        let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
        this._history.forEach(({ x, y }, i) => {
            const previous = this._history[Math.max(0, i - 1)];
            distance += Math.hypot(x - previous.x, y - previous.y);
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        });

        const area = Math.hypot(right - left, bottom - top);
        return area >= MIN_AREA && distance >= MIN_DISTANCE && distance / area >= SHAKE_FACTOR;
    }

    _grow(x, y) {
        if (this._holdId)
            GLib.source_remove(this._holdId);
        this._holdId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD_TIME, () => {
            this._holdId = 0;
            this._shrink();
            return GLib.SOURCE_REMOVE;
        });

        if (this._growing)
            return;

        if (!this._big) {
            // Leave it alone when it is hidden, or drawn by the magnifier.
            if (!this._tracker.get_pointer_visible() || St.Settings.get().magnifier_active)
                return;
            if (!this._loadImage())
                return;
            this._big = true;
            Meta.disable_unredirect_for_display(global.display);
            this._actor.set_scale(1, 1);
            this._place(x, y);
            Main.uiGroup.set_child_above_sibling(this._actor, null);
            this._actor.show();
            this._tracker.set_pointer_visible(false);
        }

        this._growing = true;
        this._actor.ease({
            scale_x: MAGNIFICATION,
            scale_y: MAGNIFICATION,
            duration: GROW_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    _shrink() {
        this._growing = false;
        if (!this._big)
            return;
        this._actor.ease({
            scale_x: 1,
            scale_y: 1,
            duration: SHRINK_TIME,
            mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            onComplete: () => this._restore(),
        });
    }

    _restore() {
        this._growing = false;
        if (!this._big)
            return;
        this._big = false;
        this._actor.hide();
        this._tracker.set_pointer_visible(true);
        Meta.enable_unredirect_for_display(global.display);
    }

    _place(x, y) {
        this._actor.set_position(x - this._hotX, y - this._hotY);
    }

    _loadImage() {
        if (this._pointer === undefined) {
            this._pointer = null;
            try {
                this._pointer = findPointer(this._interface.get_string('cursor-theme'));
            } catch (e) {
                logError(e, 'GMac: could not read the pointer theme');
            }
        }

        let width, height, scale;
        if (this._pointer) {
            const p = this._pointer;
            if (!p.image) {
                p.image = new Clutter.Image();
                p.image.set_bytes(new GLib.Bytes(p.pixels),
                    Cogl.PixelFormat.BGRA_8888_PRE, p.width, p.height, p.width * 4);
            }
            scale = this._interface.get_int('cursor-size') / p.size *
                St.ThemeContext.get_for_stage(global.stage).scale_factor;
            [width, height, this._hotX, this._hotY] = [p.width, p.height, p.hotX, p.hotY];
            this._actor.content = p.image;
        } else {
            // Without a theme file, enlarge what is on the screen now.
            const texture = this._tracker.get_sprite();
            if (!texture)
                return false;
            const content = new MouseSpriteContent();
            content.texture = texture;
            scale = this._tracker.get_scale();
            [width, height] = [texture.get_width(), texture.get_height()];
            [this._hotX, this._hotY] = this._tracker.get_hot();
            this._actor.content = content;
        }

        this._actor.set_size(width * scale, height * scale);
        this._actor.set_pivot_point(this._hotX / width, this._hotY / height);
        this._hotX *= scale;
        this._hotY *= scale;
        return true;
    }
};
