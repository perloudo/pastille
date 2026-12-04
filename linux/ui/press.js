// SPDX-License-Identifier: MIT
// A press on a row of the list: it pastes when the button comes up, unless the pointer moved far
// enough to drag the copy (to a board, or to another place in its board). No widget here.

/** How far, in pixels, the pointer moves with the button down before a press becomes a drag. */
export const DRAG_THRESHOLD = 6;

export class PressTracker {
    constructor() {
        this._press = null;
        this.dragging = false;
    }

    /** The button went down on the row of copy `index`, at (x, y). */
    down(index, x, y) {
        this._press = {index, x, y};
        this.dragging = false;
    }

    /** The pointer moved with the button down: `{start: index}` when this move starts a drag. */
    move(x, y) {
        const p = this._press;
        if (!p || this.dragging || Math.hypot(x - p.x, y - p.y) < DRAG_THRESHOLD) return null;
        this.dragging = true;
        return {start: p.index};
    }

    /** The button came up: `{click: index}` for a press, `{drop: index}` after a drag, null for none. */
    up() {
        const p = this._press;
        const dragged = this.dragging;
        this.cancel();
        if (!p) return null;
        return dragged ? {drop: p.index} : {click: p.index};
    }

    cancel() {
        this._press = null;
        this.dragging = false;
    }
}
