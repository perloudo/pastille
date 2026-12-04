// SPDX-License-Identifier: MIT
// The list of copies: only the rows on screen exist, and only they are built by the palette's
// code, so a history of thousands opens and scrolls as fast as one of ten. Rows are drawn from the
// palette's view (ViewRow), as RowViews.swift does; the list asks for the others as they come in sight.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {ItemCell, SectionCell} from './rowcells.js';
import {PressTracker} from './press.js';
import {COMPACT, RowGeometry} from './rowgeometry.js';

/** Rows asked for at once when they scroll into sight. */
const PAGE = 40;

export const RowList = GObject.registerClass(
class PastilleRowList extends St.ScrollView {
    /**
     * @param {object} hooks
     * @param {(index: number) => void} hooks.onHover
     * @param {(index: number, shift: boolean, ctrl: boolean) => void} hooks.onClick
     * @param {(index: number) => void} hooks.onDragStart  a row is dragged: the button went down on it and the pointer moved
     * @param {(x: number, y: number) => void} hooks.onDragMove  where the dragged row is, on the stage
     * @param {(index: number, x: number, y: number) => void} hooks.onDrop  where it was let go
     * @param {(path: string, size: number) => Gio.Icon|null} hooks.thumbnail  null while it loads
     * @param {(from: number, count: number) => object[]} hooks.rowsAt  rows of the list as last computed
     */
    _init(hooks) {
        super._init({style_class: 'pastille-list', x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC});
        this._hooks = hooks;
        /** The rows built so far, by row. */
        this._rows = new Map();
        this._geometry = new RowGeometry();
        this._focusRow = -1;
        // Only the rows on screen exist, between two spacers that stand for the others: a
        // vertical box gives every row the list's width.
        this._canvas = new St.BoxLayout({vertical: true, x_expand: true});
        this._above = new St.Widget({x_expand: true});
        this._below = new St.Widget({x_expand: true});
        this._canvas.add_child(this._above);
        this._canvas.add_child(this._below);
        this._range = [0, 0];
        /** The cells in the canvas, in its order; those past the rows in sight are hidden, kept for later. */
        this._cells = [];
        this._cellHooks = {
            enter: (cell, event) => this._enter(cell, event),
            motion: (cell, event) => this._motion(cell, event),
            press: (cell, event) => this._press(cell, event),
            release: (cell, event) => this._release(cell, event),
            thumbnail: (path, size) => this._hooks.thumbnail(path, size),
        };
        this.set_child(this._canvas);
        this._lastPointer = null;
        /** A press on a row: a click when the button comes up, or a drag once the pointer moves. */
        this._tracker = new PressTracker();
        this.vadjustment.connect('notify::value', () => this._fill(false));
        this.vadjustment.connect('notify::page-size', () => this._fill(false));
    }

    /**
     * Shows a window of rows, from `from`, of a list of `count` rows whose section titles are at
     * `sections`; `follow` scrolls to keep the focused row in sight (a key moved it); `compact`
     * draws tighter rows, the title alone.
     */
    show(rows, from, count, sections, focusRow, follow, compact = false) {
        this._rows = new Map(rows.map((row, i) => [from + i, row]));
        this._geometry = new RowGeometry(count, sections, compact ? COMPACT : undefined);
        this._focusRow = focusRow;
        if (follow) this._follow();
        this._fill(true);
    }

    /** Lets every row and its widget go, for a palette that stays closed; the next drawing builds them again. */
    release() {
        this._tracker.cancel();
        this._dropRowWidgets();
        this._rows = new Map();
        this._geometry = new RowGeometry();
        this._range = [0, 0];
        this._above.set_height(0);
        this._below.set_height(0);
    }

    _dropRowWidgets() {
        for (const cell of this._cells) cell.actor.destroy();
        this._cells = [];
    }

    /** The rows to ask for at the next drawing: those in sight, and a page around them. */
    wantedRows() {
        const adj = this.vadjustment;
        const [first, end] = this._geometry.visibleRange(adj.value, adj.value + (adj.page_size || this.height || 400));
        const from = Math.max(0, first - PAGE / 2);
        return [from, Math.max(end - from, 15) + PAGE];
    }

    /** A row, asked for now if it was not sent with the drawing. */
    _row(row) {
        if (!this._rows.has(row)) {
            const start = Math.floor(row / PAGE) * PAGE;
            const fetched = this._hooks.rowsAt(start, Math.min(PAGE, this._geometry.count - start)) ?? [];
            for (const [i, fetchedRow] of fetched.entries()) this._rows.set(start + i, fetchedRow);
        }
        return this._rows.get(row);
    }

    /** The focused row's image, if it has one. */
    focusedImage() {
        return this._focusRow >= 0 ? this._row(this._focusRow)?.imagePath ?? null : null;
    }

    _follow() {
        const i = this._focusRow;
        if (i < 0) return;
        const adj = this.vadjustment;
        const g = this._geometry;
        const top = g.top(i);
        const bottom = top + g.rowHeight;
        // The section title above the first row stays in sight with it.
        const above = i > 0 && g.isSection(i - 1) ? g.sectionHeight : 0;
        if (top - above < adj.value) adj.value = Math.max(0, top - above);
        else if (bottom > adj.value + adj.page_size) adj.value = bottom - adj.page_size;
    }

    /** Draws the rows in sight; `again` redraws them even if the same ones are in sight. */
    _fill(again) {
        const adj = this.vadjustment;
        const page = adj.page_size || this.height || 400;
        const g = this._geometry;
        const [from, to] = g.visibleRange(adj.value, adj.value + page);
        if (!again && from === this._range[0] && to === this._range[1]) return;
        this._range = [from, to];
        const top = from < g.count ? g.top(from) : g.height;
        const bottom = to > 0 ? g.top(to) : 0;
        this._above.set_height(top);
        this._below.set_height(Math.max(0, g.height - Math.max(bottom, top)));
        // Each row takes a cell of its kind already made, in the canvas's order; a new one is made
        // only when none is left. The cells left over are hidden.
        const spare = {item: [], section: []};
        for (const cell of this._cells) spare[cell instanceof SectionCell ? 'section' : 'item'].push(cell);
        const drawn = [];
        for (let i = from; i < to; i++) {
            const row = this._row(i);
            if (!row) continue;
            const kind = row.type === 'section' ? 'section' : 'item';
            const cell = spare[kind].shift() ?? this._newCell(kind);
            cell.update(row, g);
            if (!cell.actor.visible) cell.actor.show();
            // Index 0 is the spacer above the rows.
            if (this._canvas.get_child_at_index(drawn.length + 1) !== cell.actor) this._canvas.set_child_at_index(cell.actor, drawn.length + 1);
            drawn.push(cell);
        }
        const left = [...spare.item, ...spare.section];
        for (const cell of left) if (cell.actor.visible) cell.actor.hide();
        this._cells = [...drawn, ...left];
    }

    _newCell(kind) {
        const cell = kind === 'section' ? new SectionCell() : new ItemCell(this._cellHooks);
        this._canvas.insert_child_below(cell.actor, this._below);
        return cell;
    }

    /**
     * A row drawn under a pointer that did not move is not pointed at: the list must not follow
     * rows that slide under a still pointer.
     */
    _pointerMoved() {
        const [x, y] = global.get_pointer();
        const moved = !this._lastPointer || this._lastPointer[0] !== x || this._lastPointer[1] !== y;
        this._lastPointer = [x, y];
        return moved;
    }

    _enter(cell) {
        if (this._pointerMoved()) this._hooks.onHover(cell.row.index);
        return Clutter.EVENT_PROPAGATE;
    }

    _motion(cell, event) {
        if (event.get_state() & Clutter.ModifierType.BUTTON1_MASK) {
            const [x, y] = event.get_coords();
            const started = this._tracker.move(x, y);
            if (started) this._hooks.onDragStart(started.start);
            if (this._tracker.dragging) {
                this._hooks.onDragMove(x, y);
                return Clutter.EVENT_STOP;
            }
        }
        if (this._pointerMoved() && !cell.row.focused) this._hooks.onHover(cell.row.index);
        return Clutter.EVENT_PROPAGATE;
    }

    _press(cell, event) {
        if (event.get_button() === Clutter.BUTTON_PRIMARY) {
            const [x, y] = event.get_coords();
            this._tracker.down(cell.row.index, x, y);
        }
        return Clutter.EVENT_PROPAGATE;
    }

    /** A row pastes when the button comes up on it, not when it goes down: a press may become a drag. */
    _release(_cell, event) {
        const done = this._tracker.up();
        if (!done) return Clutter.EVENT_STOP;
        if ('drop' in done) {
            const [x, y] = event.get_coords();
            this._hooks.onDrop(done.drop, x, y);
            return Clutter.EVENT_STOP;
        }
        const state = event.get_state();
        this._hooks.onClick(done.click, Boolean(state & Clutter.ModifierType.SHIFT_MASK),
            Boolean(state & Clutter.ModifierType.CONTROL_MASK));
        return Clutter.EVENT_STOP;
    }

    /** A drag let go of, as the palette closes. */
    cancelDrag() {
        this._tracker.cancel();
    }

    /** The copy (its index) whose row is at (x, y) on the stage; -1 for none. */
    indexAt(x, y) {
        const [ok, , ly] = this._canvas.transform_stage_point(x, y);
        if (!ok) return -1;
        const row = this._geometry.rowAt(ly);
        const drawn = row >= 0 ? this._row(row) : null;
        return drawn?.type === 'item' ? drawn.index : -1;
    }
});
