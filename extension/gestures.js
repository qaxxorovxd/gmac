/* exported Gestures */
'use strict';

const { Clutter, Gio, Shell } = imports.gi;

const Main = imports.ui.main;

// Same values as the shell's own swipe tracker, so both feel alike.
const TOUCHPAD_BASE_HEIGHT = 300;
const TOUCHPAD_BASE_WIDTH = 400;
const DRAG_THRESHOLD_DISTANCE = 16;

const State = {
    IGNORED: 0,
    PENDING: 1,
    HANDLING: 2,
};

/** Feeds a touchpad swipe into one of the shell's own swipe trackers. */
class TrackerTarget {
    constructor(tracker, getDelta, distance) {
        this._tracker = tracker;
        this._getDelta = getDelta;
        this._distance = distance;
    }

    begin(time, x, y) {
        this._tracker._beginGesture(null, time, x, y);
    }

    update(time, dx, dy) {
        this._tracker._updateGesture(null, time, this._getDelta(dx, dy), this._distance);
    }

    end(time) {
        this._tracker._endTouchpadGesture(null, time, this._distance);
    }
}

/** Drives App Exposé: fingers down opens it, fingers up closes it. */
class ExposeTarget {
    constructor(expose) {
        this._expose = expose;
        this._velocity = 0;
    }

    begin() {
    }

    update(_time, _dx, dy) {
        this._velocity = this._velocity * 0.6 + dy * 0.4;
        this._expose.gestureUpdate(dy / TOUCHPAD_BASE_HEIGHT);
    }

    end() {
        this._expose.gestureEnd(this._velocity);
    }
}

/**
 * Three fingers left/right stays with the shell. This adds:
 *  - three or four fingers up: Mission Control (the overview)
 *  - three or four fingers down: App Exposé, or leave the overview
 *  - four fingers left/right: switch desktops
 */
var Gestures = class {
    constructor(getExpose) {
        this._getExpose = getExpose;
        this._state = State.IGNORED;
        this._target = null;
        this._touchpadSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.peripherals.touchpad',
        });

        // Vertical swipes are handled here, otherwise the shell would start
        // opening the overview while the fingers move down.
        this._nativeVertical = Main.overview._swipeTracker?._touchpadGesture ?? null;
        if (this._nativeVertical)
            this._nativeVertical.enabled = false;

        global.stage.connectObject('captured-event::touchpad',
            (_actor, event) => this._onEvent(event), this);
    }

    destroy() {
        global.stage.disconnectObject(this);
        this._finish(global.get_current_time());
        if (this._nativeVertical)
            this._nativeVertical.enabled = true;
        this._nativeVertical = null;
        this._touchpadSettings = null;
    }

    _finish(time) {
        const target = this._target;
        this._target = null;
        this._state = State.IGNORED;
        target?.end(time);
    }

    _onEvent(event) {
        if (event.type() !== Clutter.EventType.TOUCHPAD_SWIPE)
            return Clutter.EVENT_PROPAGATE;

        const phase = event.get_gesture_phase();
        const time = event.get_time();
        const fingers = event.get_touchpad_gesture_finger_count();

        if (phase === Clutter.TouchpadGesturePhase.BEGIN) {
            this._finish(time);
            if (fingers === 3 || fingers === 4) {
                this._state = State.PENDING;
                this._x = 0;
                this._y = 0;
            }
            return Clutter.EVENT_PROPAGATE;
        }

        if (this._state === State.IGNORED)
            return Clutter.EVENT_PROPAGATE;

        const ended = phase === Clutter.TouchpadGesturePhase.END ||
            phase === Clutter.TouchpadGesturePhase.CANCEL;

        const [dx, dy] = event.get_gesture_motion_delta_unaccelerated();

        if (this._state === State.PENDING) {
            if (ended) {
                this._state = State.IGNORED;
                return Clutter.EVENT_PROPAGATE;
            }

            this._x += dx;
            this._y += dy;
            if (Math.hypot(this._x, this._y) < DRAG_THRESHOLD_DISTANCE)
                return Clutter.EVENT_PROPAGATE;

            this._target = this._pickTarget(fingers);
            if (!this._target) {
                this._state = State.IGNORED;
                return Clutter.EVENT_PROPAGATE;
            }

            this._state = State.HANDLING;
            const [x, y] = event.get_coords();
            this._target.begin(time, x, y);
        }

        if (ended)
            this._finish(time);
        else
            this._target.update(time, dx, dy);

        return Clutter.EVENT_STOP;
    }

    _pickTarget(fingers) {
        const expose = this._getExpose();

        if (Math.abs(this._x) > Math.abs(this._y)) {
            if (fingers !== 4 || expose?.visible)
                return null;
            return this._pickHorizontalTarget();
        }

        const fingersDown = this._y > 0;

        if (expose?.visible)
            return !fingersDown && expose.gestureBegin() ? new ExposeTarget(expose) : null;

        if (fingersDown && Main.actionMode === Shell.ActionMode.NORMAL)
            return expose?.gestureBegin() ? new ExposeTarget(expose) : null;

        const tracker = Main.overview._swipeTracker;
        if (!this._canUse(tracker))
            return null;

        // Up always means up here, whatever the scroll direction setting is.
        return new TrackerTarget(tracker, (_dx, dy) => -dy, TOUCHPAD_BASE_HEIGHT);
    }

    _pickHorizontalTarget() {
        const controls = Main.overview._overview?.controls;
        const tracker = [
            Main.wm._workspaceAnimation?._swipeTracker,
            controls?._workspacesDisplay?._swipeTracker,
            controls?._appDisplay?._swipeTracker,
        ].find(t => this._canUse(t));
        if (!tracker)
            return null;

        const sign = this._touchpadSettings.get_boolean('natural-scroll') ? -1 : 1;
        return new TrackerTarget(tracker, dx => sign * dx, TOUCHPAD_BASE_WIDTH);
    }

    _canUse(tracker) {
        return !!tracker && tracker.enabled &&
            (tracker._allowedModes & Main.actionMode) !== 0;
    }
};
