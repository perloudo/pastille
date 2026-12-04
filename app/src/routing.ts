// SPDX-License-Identifier: MIT
// What a key press does in the palette, overlays included. Shared by the web interface (from a
// keyboard event) and the native macOS palette (from an AppKit key event).

import type {Palette} from './controller';
import {actionRows, boardRows, helpRows, type Choice} from './choices';
import {command, cycle, type Press} from './keys';

/** Where the key was typed, as only the interface drawing the palette knows it. */
export interface Where {
    /** In a field of its own (a snippet, a board name): only Escape is the palette's. */
    typingElsewhere: boolean;
    /** Some text of the search field is selected, so ⌘C belongs to it. */
    queryTextSelected: boolean;
    /** All of it is selected, so ⌘A goes on to the copies. */
    queryAllSelected: boolean;
}

/** Runs what the key means; false when the key belongs to the field it was typed in. */
export function routeKey(p: Palette, press: Press, where: Where): boolean {
    if (p.v.locked) return lockedKey(p, press);
    p.used();
    const c = command(press, {
        typingElsewhere: where.typingElsewhere,
        queryEmpty: !p.v.query,
        queryTextSelected: where.queryTextSelected,
        queryAllSelected: where.queryAllSelected,
        hasMarks: p.v.marks.ids.size > 0,
        overlay: p.v.overlay,
        overlayQueryEmpty: !p.v.overlayQuery,
        canUndo: p.store.toUndo !== null,
        canRedo: p.store.toRedo !== null,
        onBoards: p.v.tab === 'boards',
        canRecall: p.canRecall(),
        canShiftPeriod: p.canShiftPeriod(),
    });
    if (c) {
        p.run(c);
        return true;
    }
    return overlayKey(p, press);
}

/** Locked, a key does nothing but ask again (↵) or close the palette (Esc); the field gets none. */
function lockedKey(p: Palette, press: Press): boolean {
    if (press.key === 'Enter') p.unlock();
    else if (press.key === 'Escape') p.run({kind: 'close'});
    return true;
}

function overlayKey(p: Palette, press: Press): boolean {
    const mod = press.meta;
    if (p.v.overlay === 'actions') return listKey(p, press, actionRows(p));
    if (p.v.overlay === 'boards') return listKey(p, press, boardRows(p));
    if (p.v.overlay === 'help') return listKey(p, press, helpRows(p));
    if (p.v.overlay === 'rename' && press.key === 'Enter' && !press.shift) {
        p.saveRename(p.v.overlayQuery);
        return true;
    }
    if (p.v.overlay === 'secret' && press.key === 'Enter') {
        void p.saveEdit(p.v.overlayQuery);
        return true;
    }
    if (p.v.overlay === 'edit' && mod && press.key === 'Enter') {
        p.saveEdit(p.v.overlayQuery);
        return true;
    }
    return false;
}

function listKey(p: Palette, press: Press, rows: Choice[]): boolean {
    if (press.key === 'ArrowDown' || press.key === 'ArrowUp') {
        const step = press.key === 'ArrowDown' ? 1 : -1;
        p.v.overlayIndex = cycle(p.v.overlayIndex, step, rows.length);
        p.redraw();
        return true;
    }
    if (press.key === 'Enter') {
        rows[p.v.overlayIndex]?.run();
        return true;
    }
    return false;
}
