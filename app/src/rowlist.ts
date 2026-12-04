// SPDX-License-Identifier: MIT
// The rows of the palette's list, or only a window of them: building a row is the cost of a
// drawing, so a native list asks only for the rows it shows. No DOM, no controller here.

import {type Found, foundRanges} from '@pastille/core/found';
import {recognize} from '@pastille/core/recognize';

import type {Section} from './entries';
import type {Words} from './i18n.ts';
import {shownImage} from './images.ts';
import {MOD} from './platform.ts';
import {rowDetail, rowTitle, sectionTitle} from './rowtext.ts';
import type {Marks} from './selection.ts';
import type {Item, Settings} from './types';

/** What rows are built from: the palette's current list, focus, marks, settings and words. */
export interface RowSource {
    sections: Section[];
    /** What is typed: the places of a title it found are shown (TASK-59.5). */
    v: {focus: number, marks: Marks, query?: string};
    settings: Settings;
    w: Words;
}

/** One line of the list. `index` is the entry's place, which the keyboard and clicks use. */
export type ViewRow =
    | {type: 'section', title: string}
    | {type: 'item', index: number, id: string, title: string, detail: string, kind: string, mono: boolean,
        focused: boolean, marked: boolean, imagePath?: string, swatch?: string, number?: string,
        /** The places of the title that the search found, to highlight. */
        found?: Found[]};

export const numberKey = (index: number): string | undefined => index < 9 ? `${MOD}${index + 1}` : undefined;

/** Which rows a drawing needs: the native lists ask only for the rows they show. */
export interface RowWindow {
    from: number;
    count: number;
}

interface Rows {
    rows: ViewRow[];
    rowCount: number;
    focusRow: number;
    /** Where the section titles are: a native list sizes every row without building it. */
    sectionRows: number[];
}

/**
 * The rows of the list, or only those in `window`: building a row (its title, its detail) is the
 * cost, so rows outside the window are only counted, which keeps an opening fast with a long history.
 */
export function rows(p: RowSource, window?: RowWindow): Rows {
    const from = window?.from ?? 0;
    const until = window ? from + window.count : Infinity;
    const out: ViewRow[] = [];
    const sectionRows: number[] = [];
    let row = 0;
    let index = 0;
    let focusRow = -1;
    // Sections are few (a day, or the results): rows are counted section by section, and only the
    // entries inside the window are visited, so a long history costs nothing outside it.
    for (const section of p.sections) {
        const title = sectionTitle(section, p.w);
        if (title) {
            if (row >= from && row < until) out.push({type: 'section', title});
            sectionRows.push(row);
            row++;
        }
        const count = section.entries.length;
        if (p.v.focus >= index && p.v.focus < index + count) focusRow = row + p.v.focus - index;
        for (let at = Math.max(0, from - row); at < count && row + at < until; at++) {
            const entryIndex = index + at;
            out.push(itemRow(p, section.entries[at].item, entryIndex, entryIndex === p.v.focus));
        }
        row += count;
        index += count;
    }
    return {rows: out, rowCount: row, focusRow, sectionRows};
}

function itemRow(p: RowSource, item: Item, index: number, focused: boolean): ViewRow {
    const seen = recognize(item);
    const title = rowTitle(item, p.settings, p.w);
    const found = p.v.query ? foundRanges(title, p.v.query) : [];
    return {
        type: 'item', index, id: item.id, kind: item.kind, mono: item.kind === 'code', focused,
        marked: p.v.marks.ids.has(item.id),
        title, detail: rowDetail(item, p.settings, p.w),
        ...(found.length ? {found} : {}),
        ...(shownImage(item) ? {imagePath: shownImage(item)} : {}),
        ...(seen.swatch ? {swatch: seen.swatch} : {}),
        ...(numberKey(index) ? {number: numberKey(index)} : {}),
    };
}
