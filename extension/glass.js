/* exported Glass */
'use strict';

const { Clutter, Cogl, GLib, GObject, Meta, Shell } = imports.gi;

const Main = imports.ui.main;

const RADIUS = 12;
const TYPES = [
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
];

const RoundedEffect = GObject.registerClass(
class GMacRoundedEffect extends Shell.GLSLEffect {
    _init() {
        super._init();
        this._size = this.get_uniform_location('gmac_size');
        this._radius = this.get_uniform_location('gmac_radius');
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT,
            'uniform vec2 gmac_size; uniform float gmac_radius;',
            `vec2 half_size = gmac_size * 0.5;
             vec2 p = abs(cogl_tex_coord_in[0].xy * gmac_size - half_size);
             vec2 q = max(p - (half_size - vec2(gmac_radius)), vec2(0.0));
             cogl_color_out *= clamp(gmac_radius - length(q) + 0.5, 0.0, 1.0);`,
            false);
    }

    setShape(width, height, radius) {
        this.set_uniform_float(this._size, 2, [width, height]);
        this.set_uniform_float(this._radius, 1, [radius]);
    }
});

/** Desktop icons live in windows of their own that cover the whole wallpaper. */
function isDesktopIcons(win) {
    return win.gtk_application_id === 'com.rastersoft.ding' ||
        (win.title ?? '').startsWith('@!');
}

/**
 * Puts the blurred wallpaper behind every window, inside the window's own
 * actor. The blurred picture is made once per wallpaper, so this costs no
 * more than drawing one extra image for each window.
 */
var Glass = class {
    constructor() {
        this._windows = new Map(); // window -> { actor, backdrop, image, effect }
        this._image = null;
        this._otherOpacity = 255;
        this._restack = new Set();
        this._laterId = 0;

        global.window_manager.connectObject(
            'map', (_wm, actor) => this._add(actor), this);
        Main.layoutManager.connectObject(
            'monitors-changed', () => this._updateAll(), this);
        global.display.connectObject(
            'window-entered-monitor', (_d, _i, win) => this._update(win), this);
    }

    destroy() {
        global.window_manager.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.display.disconnectObject(this);
        if (this._laterId)
            Meta.later_remove(this._laterId);
        this._laterId = 0;
        for (const win of [...this._windows.keys()])
            this._remove(win);
    }

    /**
     * @param {object} palette - see palette.js
     * @param {number} otherOpacity - for apps that cannot be themed, 0..1
     */
    setPalette(palette, otherOpacity) {
        const { backdrop, width, height } = palette;
        const pixels = new Uint8Array(width * height * 3);
        backdrop.forEach((color, i) => pixels.set(color.map(v => Math.round(v)), i * 3));

        this._image = new Clutter.Image();
        this._image.set_bytes(new GLib.Bytes(pixels),
            Cogl.PixelFormat.RGB_888, width, height, width * 3);
        this._ratio = width / height;
        this._otherOpacity = Math.round(255 * otherOpacity);

        for (const actor of global.get_window_actors())
            this._add(actor);
        this._updateAll();
    }

    _add(actor) {
        const win = actor.meta_window;
        if (!this._image || this._windows.has(win) || !TYPES.includes(win.window_type) ||
            isDesktopIcons(win) ||
            (win.skip_taskbar && win.get_transient_for() === null))
            return;

        const backdrop = new Clutter.Actor({ clip_to_allocation: true });
        const image = new Clutter.Actor();
        image.set_content_scaling_filters(
            Clutter.ScalingFilter.LINEAR, Clutter.ScalingFilter.LINEAR);
        backdrop.add_child(image);
        const effect = new RoundedEffect();
        backdrop.add_effect(effect);
        actor.insert_child_at_index(backdrop, 0);

        this._windows.set(win, { actor, backdrop, image, effect });
        win.connectObject(
            'position-changed', () => this._update(win),
            'size-changed', () => this._update(win),
            'notify::fullscreen', () => this._update(win),
            'unmanaged', () => this._forget(win), this);
        actor.connectObject(
            'destroy', () => this._forget(win),
            'notify::first-child', () => this._queueRestack(win), this);
        this._update(win);
    }

    /**
     * Apps such as Chrome, and menus in GTK 3, draw in several surfaces. When
     * these change, the shell moves all of them below everything else in the
     * window, which would leave the backdrop on top and hide the app.
     */
    _queueRestack(win) {
        const entry = this._windows.get(win);
        if (!entry || entry.actor.get_first_child() === entry.backdrop)
            return;

        // Not right away: the shell is still counting positions.
        this._restack.add(win);
        if (this._laterId)
            return;
        this._laterId = Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laterId = 0;
            for (const changed of this._restack) {
                const { actor, backdrop } = this._windows.get(changed) ?? {};
                if (!actor)
                    continue;
                actor.set_child_at_index(backdrop, 0);
                // New surfaces need their opacity too.
                this._update(changed);
            }
            this._restack.clear();
            return GLib.SOURCE_REMOVE;
        });
    }

    _forget(win) {
        const entry = this._windows.get(win);
        if (!entry)
            return;
        this._windows.delete(win);
        win.disconnectObject(this);
        entry.actor.disconnectObject(this);
    }

    _remove(win) {
        const { actor, backdrop } = this._windows.get(win);
        this._forget(win);
        this._setSurfaceOpacity(actor, backdrop, 255);
        backdrop.destroy();
    }

    _setSurfaceOpacity(actor, backdrop, opacity) {
        // Not the window actor itself, whose opacity the shell animates.
        for (const child of actor.get_children()) {
            if (child !== backdrop)
                child.opacity = opacity;
        }
    }

    _updateAll() {
        for (const win of this._windows.keys())
            this._update(win);
    }

    _update(win) {
        const entry = this._windows.get(win);
        const monitor = Main.layoutManager.monitors[win.get_monitor()];
        if (!entry || !monitor)
            return;

        const { actor, backdrop, image, effect } = entry;
        const fullscreen = win.is_fullscreen();

        // GTK apps get translucent backgrounds from their style sheet, which
        // keeps text and pictures solid. Others can only fade as a whole.
        const themed = win.gtk_application_id !== null;
        this._setSurfaceOpacity(actor, backdrop,
            themed || fullscreen ? 255 : this._otherOpacity);

        // Themed apps stay translucent in fullscreen and need it there too.
        backdrop.visible = themed || !fullscreen;
        if (!backdrop.visible)
            return;

        const frame = win.get_frame_rect();
        const buffer = win.get_buffer_rect();
        backdrop.set_position(frame.x - buffer.x, frame.y - buffer.y);
        backdrop.set_size(frame.width, frame.height);

        // Same crop as the "zoom" wallpaper mode.
        const width = Math.max(monitor.width, monitor.height * this._ratio);
        const height = width / this._ratio;
        image.content = this._image;
        image.set_size(width, height);
        image.set_position(
            monitor.x + (monitor.width - width) / 2 - frame.x,
            monitor.y + (monitor.height - height) / 2 - frame.y);

        const square = fullscreen || win.get_maximized() !== 0;
        effect.enabled = !square;
        if (!square)
            effect.setShape(frame.width, frame.height, RADIUS);
    }
};
