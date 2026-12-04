// SPDX-License-Identifier: MIT
// Where each row of the list stands, from the number of rows and the places of the section titles
// alone: the list is laid out, scrolled and filled without any row being built. No widget here.

export const ROW_HEIGHT = 40;
export const SECTION_HEIGHT = 26;
/** The heights of a row and of a section title in the list. */
const NORMAL = Object.freeze({row: ROW_HEIGHT, section: SECTION_HEIGHT});
/** Compact mode (settings.compact): the title alone on one line, 33 % more rows in sight. */
export const COMPACT = Object.freeze({row: 30, section: 20});
/** Rows drawn above and below the visible ones, so a quick scroll shows no blank. */
const OVERSCAN = 6;

export class RowGeometry {
    /**
     * @param {number} count  rows in the whole list
     * @param {number[]} sections  the rows that are section titles, in order
     * @param {{row: number, section: number}} heights  NORMAL, or COMPACT
     */
    constructor(count = 0, sections = [], heights = NORMAL) {
        this.count = count;
        this.sections = sections;
        this._isSection = new Set(sections);
        this.rowHeight = heights.row;
        this.sectionHeight = heights.section;
    }

    /** Section titles before row `row`. */
    sectionsBefore(row) {
        let lo = 0;
        let hi = this.sections.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.sections[mid] < row) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    isSection(row) {
        return this._isSection.has(row);
    }

    heightOf(row) {
        return this.isSection(row) ? this.sectionHeight : this.rowHeight;
    }

    /** Where row `row` starts; `top(count)` is the list's height. */
    top(row) {
        return row * this.rowHeight + this.sectionsBefore(row) * (this.sectionHeight - this.rowHeight);
    }

    get height() {
        return this.top(this.count);
    }

    /** The row at height `y` of the list, -1 above or below every row. */
    rowAt(y) {
        if (y < 0 || y >= this.height) return -1;
        let lo = 0;
        let hi = this.count - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (this.top(mid) <= y) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    }

    /** The rows that cross [from, to), with a few more around them, as [first, end). */
    visibleRange(from, to) {
        let lo = 0;
        let hi = this.count;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.top(mid) + this.heightOf(mid) <= from) lo = mid + 1;
            else hi = mid;
        }
        let end = lo;
        while (end < this.count && this.top(end) < to) end++;
        return [Math.max(0, lo - OVERSCAN), Math.min(this.count, end + OVERSCAN)];
    }
}
