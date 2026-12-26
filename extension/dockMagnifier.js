/* exported DockMagnifier */
'use strict';

const { Clutter, GLib, GObject, Graphene, Meta, St } = imports.gi;

const Main = imports.ui.main;

// How far the effect reaches from the pointer, in icons.
const REACH = 2.5;
const GROW_TIME = 180;
const SHRINK_TIME = 240;
// Icon files load in the background; keep the small picture until then.
const LOAD_TIME = 300;

const DOCK_NAME = 'dashtodockContainer';

const STYLE_CLASS = 'gmac-magnified';

const PIVOTS = {
    [St.Side.TOP]: [0.5, 0],
    [St.Side.RIGHT]: [1, 0.5],
    [St.Side.BOTTOM]: [0.5, 1],
    [St.Side.LEFT]: [0, 0.5],
};

/**
 * A scroll view claims that it never paints outside of itself. Enlarged icons
 * do, and would be cut off or left out when only a part of the screen is drawn.
 * This withdraws the claim.
 */
const OverflowEffect = GObject.registerClass(
class GMacOverflowEffect extends Clutter.Effect {
    vfunc_modify_paint_volume(_volume) {
        return false;
    }
});

/** Shows a larger rendering of an icon while it is enlarged, to keep it sharp. */
class SharpIcon {
    constructor(baseIcon, magnification) {
        const { icon, iconSize } = baseIcon;
        const size = Math.ceil(iconSize * magnification);
        const { scaleFactor } = St.ThemeContext.get_for_stage(global.stage);

        this.magnification = magnification;
        this._bin = baseIcon._iconBin;
        this._icon = icon;
        this._readyAt = GLib.get_monotonic_time() / 1000 + LOAD_TIME;

        this._large = new St.Icon({
            gicon: icon.gicon,
            fallback_gicon: icon.fallback_gicon,
            icon_size: size,
            style_class: icon.style_class,
            opacity: 0,
            scale_x: iconSize / size,
            scale_y: iconSize / size,
        });
        this._box = new Clutter.Actor({
            width: iconSize * scaleFactor,
            height: iconSize * scaleFactor,
        });

        // Either can go away before this does.
        icon.connectObject('destroy', () => (this._icon = null), this);
        this._box.connectObject('destroy', () => (this._box = null), this);

        this._bin.child = null;
        this._box.add_child(icon);
        this._box.add_child(this._large);
        this._bin.child = this._box;
    }

    // The dock makes new icons when their size or the icon theme changes.
    isCurrent(baseIcon, magnification) {
        return !!this._icon && this._box?.get_parent() && this._icon === baseIcon.icon &&
            this.magnification === magnification;
    }

    setEnlarged(enlarged) {
        if (!this._icon || !this._box)
            return;
        const large = enlarged && GLib.get_monotonic_time() / 1000 >= this._readyAt;
        this._large.opacity = large ? 255 : 0;
        this._icon.opacity = large ? 0 : 255;
    }

    remove() {
        const [icon, box] = [this._icon, this._box];
        icon?.disconnectObject(this);
        if (!box)
            return;
        box.disconnectObject(this);

        const inUse = !!box.get_parent();
        if (inUse)
            this._bin.child = null;
        if (icon) {
            icon.opacity = 255;
            box.remove_child(icon);
            if (inUse)
                this._bin.child = icon;
        }
        box.destroy();
    }
}

class MagnifiedDock {
    constructor(dock, settings) {
        this._dock = dock;
        this._settings = settings;
        this._dash = dock.dash;
        this._box = dock._box;
        this._slider = dock._slider;
        this._side = dock._position;
        this._isHorizontal = this._side === St.Side.TOP || this._side === St.Side.BOTTOM;

        this._active = false;
        this._wanted = false;
        this._menuOpen = false;
        this._dragging = false;
        this._pointer = 0;
        this._laterId = 0;
        this._overflow = new OverflowEffect();
        this._sharpIcons = new Map();
        this._touched = new Set();

        this._strength = new St.Adjustment({ actor: dock, lower: 0, upper: 1, value: 0 });
        this._strength.connectObject('notify::value', () => this._update(), this);

        this._tracker = Meta.CursorTracker.get_for_display(global.display);
        this._tracker.connectObject('position-invalidated', () => this._queueUpdate(), this);

        this._dash.add_style_class_name(STYLE_CLASS);
        this._dash._box.connectObject(
            'actor-added', () => this._queueUpdate(),
            'actor-removed', () => this._queueUpdate(), this);

        this._box.connectObject(
            'notify::hover', () => this._sync(),
            // The dock clips itself again whenever it is laid out.
            'notify::clip-rect', () => this._removeClip(), this);
        this._slider.connectObject('notify::slide-x', () => this._sync(), this);
        this._dash.connectObject(
            'menu-opened', () => {
                this._menuOpen = true;
            },
            'menu-closed', () => {
                this._menuOpen = false;
                this._sync();
            }, this);
        Main.overview.connectObject(
            'item-drag-begin', () => this._setDragging(true),
            'item-drag-end', () => this._setDragging(false),
            'item-drag-cancelled', () => this._setDragging(false), this);
    }

    /** With `gone` set the dock was destroyed, and there is nothing to put back. */
    destroy(gone = false) {
        Main.overview.disconnectObject(this);
        this._tracker.disconnectObject(this);
        this._strength.disconnectObject(this);
        if (this._laterId)
            Meta.later_remove(this._laterId);
        this._laterId = 0;
        if (gone)
            return;

        this._strength.remove_transition('value');
        this._box.disconnectObject(this);
        this._slider.disconnectObject(this);
        this._dash.disconnectObject(this);
        this._dash._box.disconnectObject(this);
        this._dash.remove_style_class_name(STYLE_CLASS);
        this._finish();
        this._sharpIcons.forEach(sharp => sharp.remove());
        this._sharpIcons.clear();
    }

    _setDragging(dragging) {
        this._dragging = dragging;
        this._sync();
    }

    _sync() {
        // Stay as it is below an open menu, which points at an icon.
        if (this._menuOpen)
            return;

        const wanted = this._box.hover && !this._dragging &&
            this._slider.slide_x === 1 && !this._isScrolling();
        if (wanted === this._wanted)
            return;
        this._wanted = wanted;

        if (wanted) {
            this._magnification = 1 + this._settings.get_int('dock-magnification') / 100;
            this._begin();
            this._readPointer();
        }
        this._strength.ease(wanted ? 1 : 0, {
            duration: wanted ? GROW_TIME : SHRINK_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (!this._wanted)
                    this._finish();
            },
        });
    }

    // With more icons than fit, the dock has to clip them.
    _isScrolling() {
        const view = this._dash._scrollView;
        const bar = this._isHorizontal ? view.get_hscroll_bar() : view.get_vscroll_bar();
        const { upper, page_size: pageSize } = bar.get_adjustment();
        return upper > pageSize + 1;
    }

    _begin() {
        if (this._active)
            return;
        this._active = true;
        this._dash._box.clip_to_view = false;
        this._setFade(false);
        this._dash._scrollView.add_effect(this._overflow);
        this._redirect = this._dash.offscreen_redirect;
        this._dash.offscreen_redirect = 0;
        this._removeClip();
    }

    _sharpen(icons) {
        const current = new Map();
        for (const { base } of icons) {
            if (!base?.icon?.gicon)
                continue;
            let sharp = this._sharpIcons.get(base);
            if (!sharp?.isCurrent(base, this._magnification)) {
                sharp?.remove();
                sharp = new SharpIcon(base, this._magnification);
            }
            current.set(base, sharp);
            this._sharpIcons.delete(base);
        }
        // What is left belongs to icons that are gone.
        this._sharpIcons.forEach(sharp => sharp.remove());
        this._sharpIcons = current;
    }

    _finish() {
        if (!this._active)
            return;
        this._active = false;
        this._wanted = false;
        this._touched.forEach(actor => {
            actor.set_scale(1, 1);
            actor.translation_x = 0;
            actor.translation_y = 0;
        });
        [...this._touched].forEach(actor => this._forget(actor));
        this._sharpIcons.forEach(sharp => sharp.setEnlarged(false));
        this._dash._box.clip_to_view = true;
        this._dash._scrollView.remove_effect(this._overflow);
        this._setFade(true);
        this._dash.offscreen_redirect = this._redirect;
        this._slider.queue_relayout();
    }

    // The effect that fades out the ends of a scrolled dock also cuts off
    // everything outside of it.
    _setFade(enabled) {
        for (const effect of this._dash._scrollView.get_effects()) {
            if (effect !== this._overflow)
                effect.enabled = enabled;
        }
    }

    _removeClip() {
        if (this._active && this._box.has_clip)
            this._box.remove_clip();
    }

    _touch(actor) {
        if (this._touched.has(actor))
            return;
        this._touched.add(actor);
        actor.connectObject('destroy', () => this._touched.delete(actor), this);
    }

    _forget(actor) {
        actor.disconnectObject(this);
        this._touched.delete(actor);
    }

    _readPointer() {
        const [x, y] = global.get_pointer();
        this._pointer = this._isHorizontal ? x : y;
    }

    _queueUpdate() {
        if (!this._wanted || this._menuOpen || this._laterId)
            return;
        this._laterId = Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laterId = 0;
            if (this._wanted && !this._menuOpen) {
                this._readPointer();
                this._update();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Everything in the dock along its axis, where it is without the effect. */
    _getItems() {
        const containers = [...this._dash._box.get_children(), this._dash._showAppsIcon];
        return containers.filter(c => c?.visible && c.mapped).map(container => {
            const [x, y] = container.get_transformed_position();
            const [width, height] = container.get_transformed_size();
            const isIcon = !!container.child && !!container.label;
            return {
                start: this._isHorizontal ? x : y,
                size: this._isHorizontal ? width : height,
                // Separators only move aside.
                actor: isIcon ? container.child : container,
                label: isIcon ? container.label : null,
                base: isIcon ? container.child.icon ?? container.icon : null,
                isIcon,
            };
        }).sort((a, b) => a.start - b.start);
    }

    _update() {
        if (!this._active)
            return;

        this._setFade(false);
        const strength = this._strength.value;
        const items = this._getItems();
        const icons = items.filter(item => item.isIcon);
        if (!icons.length)
            return;
        this._sharpen(icons);
        const reach = REACH * Math.max(...icons.map(item => item.size));

        // Icons push each other aside by what they grow. All of it is measured
        // from the pointer, so what is below the pointer stays there.
        let total = 0;
        let anchor = 0;
        for (const item of items) {
            const distance = Math.abs(this._pointer - item.start - item.size / 2) / reach;
            const amount = item.isIcon && distance < 1
                ? (1 + Math.cos(Math.PI * distance)) / 2 * strength : 0;
            item.scale = 1 + (this._magnification - 1) * amount;

            const growth = (item.scale - 1) * item.size;
            item.shift = total + growth / 2;
            const passed = item.size > 0 ? (this._pointer - item.start) / item.size : 0;
            anchor += growth * Math.min(1, Math.max(0, passed));
            total += growth;
        }

        for (const { actor, label, base, isIcon, scale, shift } of items) {
            const offset = shift - anchor;
            this._touch(actor);
            this._translate(actor, offset, 0);
            if (!isIcon)
                continue;

            const [pivotX, pivotY] = PIVOTS[this._side];
            actor.pivot_point = new Graphene.Point({ x: pivotX, y: pivotY });
            actor.set_scale(scale, scale);
            this._sharpIcons.get(base)?.setEnlarged(scale > 1.01);

            // The name stays clear of the enlarged icon.
            const depth = this._isHorizontal ? actor.height : actor.width;
            const inwards = this._side === St.Side.BOTTOM || this._side === St.Side.RIGHT ? -1 : 1;
            this._touch(label);
            this._translate(label, offset, inwards * (scale - 1) * depth);
        }
    }

    _translate(actor, along, across) {
        actor.translation_x = this._isHorizontal ? along : across;
        actor.translation_y = this._isHorizontal ? across : along;
    }
}

/** Icons in the dock grow below the pointer and their neighbours move aside. */
var DockMagnifier = class {
    constructor(settings) {
        this._settings = settings;
        this._docks = new Map();
        this._scanId = 0;

        // The dock is built again when monitors or its settings change.
        Main.uiGroup.connectObject('actor-added', (_group, actor) => {
            if (actor.name === DOCK_NAME)
                this._queueScan();
        }, this);
        this._scan();
    }

    destroy() {
        Main.uiGroup.disconnectObject(this);
        if (this._scanId)
            GLib.source_remove(this._scanId);
        this._scanId = 0;
        this._docks.forEach((magnified, dock) => {
            dock.disconnectObject(this);
            magnified.destroy();
        });
        this._docks.clear();
    }

    _queueScan() {
        if (this._scanId)
            return;
        this._scanId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._scanId = 0;
            this._scan();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scan() {
        for (const dock of Main.uiGroup.get_children()) {
            if (dock.name !== DOCK_NAME || this._docks.has(dock))
                continue;
            // Other versions of the dock may be built differently.
            if (!dock.dash?._box || !dock.dash._scrollView || !dock._box || !dock._slider)
                continue;

            this._docks.set(dock, new MagnifiedDock(dock, this._settings));
            dock.connectObject('destroy', () => {
                this._docks.get(dock)?.destroy(true);
                this._docks.delete(dock);
            }, this);
        }
    }
};
