/* exported LockScreen */
'use strict';

const { Clutter, GObject, St } = imports.gi;

const { UnlockDialog } = imports.ui.unlockDialog;
const { UserWidget } = imports.ui.userWidget;

const CLOCK_TOP = 0.09;
const LOGIN_BOTTOM = 0.94;
const SPACING = 24;

/** The clock at the top, the user at the bottom, notifications in between. */
const LockLayout = GObject.registerClass(
class GMacLockLayout extends Clutter.LayoutManager {
    _init(clock, login, notifications, switchUserButton) {
        super._init();
        this._clock = clock;
        this._login = login;
        this._notifications = notifications;
        this._switchUserButton = switchUserButton;
    }

    vfunc_get_preferred_width(_container, forHeight) {
        return this._login.get_preferred_width(forHeight);
    }

    vfunc_get_preferred_height(_container, forWidth) {
        return this._login.get_preferred_height(forWidth);
    }

    vfunc_allocate(_container, box) {
        const [width, height] = box.get_size();

        const place = (actor, x, y, w, h) => {
            const child = new Clutter.ActorBox();
            child.set_origin(Math.floor(x), Math.floor(y));
            child.set_size(w, h);
            actor.allocate(child);
        };
        const placeCentered = (actor, y, w, h) => place(actor, (width - w) / 2, y, w, h);

        const [, , clockWidth, clockHeight] = this._clock.get_preferred_size();
        const clockY = height * CLOCK_TOP;
        placeCentered(this._clock, clockY, clockWidth, clockHeight);

        // The password has to stay reachable, however small the screen is.
        const [, , loginWidth, loginHeight] = this._login.get_preferred_size();
        const loginY = Math.max(0, height * LOGIN_BOTTOM - loginHeight);
        placeCentered(this._login, loginY, loginWidth, loginHeight);

        const [, , listWidth, listHeight] = this._notifications.get_preferred_size();
        const listY = clockY + clockHeight + SPACING;
        placeCentered(this._notifications, listY, listWidth,
            Math.clamp(loginY - SPACING - listY, 0, listHeight));

        const button = this._switchUserButton;
        if (button.visible) {
            const [, , w, h] = button.get_preferred_size();
            const rtl = button.get_text_direction() === Clutter.TextDirection.RTL;
            place(button, rtl ? w : width - w * 2, height - h * 2, w, h);
        }
    }
});

function restyle(dialog) {
    const {
        _clock: clock, _stack: stack, _promptBox: promptBox,
        _notificationsBox: notifications, _otherUserButton: switchUserButton,
    } = dialog;
    const mainBox = stack.get_parent();

    // Shown until a key is pressed, then the password prompt takes its place.
    const idleUser = new St.BoxLayout({
        style_class: 'gmac-lock-user',
        vertical: true,
        y_align: Clutter.ActorAlign.END,
    });
    idleUser.add_child(new UserWidget(dialog._user, Clutter.Orientation.VERTICAL));
    const hint = clock._hint;
    clock.remove_child(hint);
    idleUser.add_child(hint);

    clock.set_child_at_index(clock._date, 0);
    stack.remove_child(clock);
    stack.add_child(idleUser);
    mainBox.add_child(clock);
    promptBox.y_align = Clutter.ActorAlign.END;

    // The wallpaper stays sharp. Darker edges keep the white text readable.
    dialog._updateBackgroundEffects = () => {
        for (const widget of dialog._backgroundGroup) {
            const effect = widget.get_effect('blur');
            if (effect)
                effect.enabled = false;
            if (!widget._gmacShade) {
                widget._gmacShade = new St.Widget({
                    style_class: 'gmac-lock-shade',
                    width: widget.width,
                    height: widget.height,
                });
                widget.add_child(widget._gmacShade);
            }
        }
    };
    dialog._updateBackgroundEffects();

    dialog._setTransitionProgress = progress => {
        promptBox.visible = progress > 0;
        promptBox.opacity = 255 * progress;
        idleUser.visible = progress < 1;
        idleUser.opacity = 255 * (1 - progress);
        switchUserButton.set({
            reactive: progress > 0,
            can_focus: progress > 0,
            opacity: 255 * progress,
        });
    };
    clock.set({ visible: true, opacity: 255, scale_x: 1, scale_y: 1, translation_y: 0 });
    dialog._setTransitionProgress(dialog._adjustment.value);

    mainBox.layout_manager = new LockLayout(clock, stack, notifications, switchUserButton);
    dialog.add_style_class_name('gmac-lock');
}

/**
 * Gives the lock screen the arrangement known from macOS. Only the looks
 * change: checking the password stays entirely with the shell.
 */
var LockScreen = class {
    constructor() {
        const original = UnlockDialog.prototype._init;
        this._original = original;

        // The shell makes a new dialog each time the screen is locked.
        UnlockDialog.prototype._init = function (...args) {
            original.apply(this, args);
            try {
                restyle(this);
            } catch (e) {
                logError(e, 'GMac: could not restyle the lock screen');
            }
        };
    }

    destroy() {
        UnlockDialog.prototype._init = this._original;
    }
};
