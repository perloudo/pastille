// SPDX-License-Identifier: MIT
// Which command a key press means in the palette. Pure: the caller runs the command.

export type Overlay = 'actions' | 'boards' | 'preview' | 'edit' | 'rename' | 'settings' | 'access' | 'risky' | 'help' | 'tutorial' | 'secret';

export type Command =
    | {kind: 'close'} | {kind: 'unmark'} | {kind: 'closeOverlay'}
    | {kind: 'move', step: 1 | -1} | {kind: 'extend', step: 1 | -1}
    | {kind: 'paste', original: boolean} | {kind: 'pasteOneByOne'} | {kind: 'pasteNth', index: number} | {kind: 'openSource'}
    | {kind: 'selectAll'} | {kind: 'delete'} | {kind: 'held'} | {kind: 'undo'} | {kind: 'redo'}
    | {kind: 'favourite'} | {kind: 'copy'} | {kind: 'open', overlay: Overlay}
    | {kind: 'tab', step: 1 | -1} | {kind: 'focusSearch'}
    | {kind: 'board', step: 1 | -1} | {kind: 'moveBoard', step: 1 | -1} | {kind: 'moveCopy', step: 1 | -1}
    | {kind: 'recall'} | {kind: 'shiftPeriod', step: 1 | -1};

export interface Press {
    key: string;
    meta: boolean;
    ctrl: boolean;
    alt: boolean;
    shift: boolean;
    /** The key is held down and this press is its automatic repeat. */
    repeat?: boolean;
}

export interface Context {
    /** The focus is in a field of its own (a snippet, a board name): only Escape is ours. */
    typingElsewhere: boolean;
    /** The search field is empty, so ⌫ has no character to erase. */
    queryEmpty: boolean;
    /** Some text of the search field is selected, so ⌘C belongs to it. */
    queryTextSelected: boolean;
    /** All the text of the search field is selected: a further ⌘A selects the copies. */
    queryAllSelected: boolean;
    hasMarks: boolean;
    overlay: Overlay | null;
    /** The open overlay's field is empty, so ← has no caret to move there. */
    overlayQueryEmpty: boolean;
    canUndo: boolean;
    /** A gesture was undone, and nothing done since: ⇧⌘Z redoes it. */
    canRedo: boolean;
    /** The Boards tab is shown: ← and → move between boards. */
    onBoards: boolean;
    /** The first row is focused and the field is empty, or holds the search ↑ recalled: ↑ recalls one (older). */
    canRecall: boolean;
    /** The search names a day, a week or a month: ⌥← ⌥→ step to the one before or after. */
    canShiftPeriod: boolean;
}

/** Overlays that the same shortcut opens and closes. */
const TOGGLES: Record<string, Overlay> = {k: 'actions', '/': 'actions', y: 'preview', ',': 'settings'};
/** Overlays that ← leaves, back to the list, as Escape does (not the editor, where ← moves the caret). */
const LEFT_CLOSES: ReadonlySet<Overlay> = new Set<Overlay>(['actions', 'boards', 'preview', 'help']);

/** The command for a key press, or null to let the field or the open overlay handle it. */
export function command(p: Press, c: Context): Command | null {
    const mod = p.meta;
    const key = p.key.length === 1 ? p.key.toLowerCase() : p.key;
    if (key === 'Escape')
        return c.overlay ? {kind: 'closeOverlay'} : c.hasMarks ? {kind: 'unmark'} : {kind: 'close'};
    if (c.overlay) {
        // From a tutorial, ← goes back to the list of tutorials it was picked from.
        if (c.overlay === 'tutorial' && key === 'ArrowLeft' && !mod && !p.shift) return {kind: 'open', overlay: 'help'};
        const back = key === 'ArrowLeft' && !mod && !p.shift && c.overlayQueryEmpty && LEFT_CLOSES.has(c.overlay);
        const glance = c.overlay === 'preview' && isSpace(key, p);
        return back || glance || (mod && TOGGLES[key] === c.overlay) ? {kind: 'closeOverlay'} : null;
    }
    if (c.typingElsewhere)
        return null;
    const found = boardArrows(key, p, c) ?? periodArrows(key, p, c) ?? arrows(key, p.shift, c) ?? withMod(key, mod, p.shift, c) ?? plain(key, mod, p, c);
    // Copies go one per press: a held ⌫ that has just emptied the search stops there.
    return found?.kind === 'delete' && p.repeat ? {kind: 'held'} : found;
}

/** One step through a list that loops: ↑ on the first row goes to the last, ↓ on the last to the first. */
export function cycle(index: number, step: number, count: number): number {
    return count > 0 ? (index + step + count) % count : 0;
}

/** ⌥ and an arrow on Boards: ⌥↑ ⌥↓ move the focused copy on its board, ⌥← ⌥→ the board itself. */
function boardArrows(key: string, p: Press, c: Context): Command | null {
    if (!c.onBoards || !p.alt || p.meta || p.shift) return null;
    if (key === 'ArrowUp' || key === 'ArrowDown') return {kind: 'moveCopy', step: key === 'ArrowDown' ? 1 : -1};
    if (c.queryEmpty && (key === 'ArrowLeft' || key === 'ArrowRight')) return {kind: 'moveBoard', step: key === 'ArrowRight' ? 1 : -1};
    return null;
}

/** ⌥← ⌥→ with a period in the search: the day, week or month before or after (TASK-34). */
function periodArrows(key: string, p: Press, c: Context): Command | null {
    if (!c.canShiftPeriod || !p.alt || p.meta || p.shift || (key !== 'ArrowLeft' && key !== 'ArrowRight')) return null;
    return {kind: 'shiftPeriod', step: key === 'ArrowRight' ? 1 : -1};
}

function arrows(key: string, shift: boolean, c: Context): Command | null {
    if (key === 'ArrowUp' && !shift && c.canRecall) return {kind: 'recall'};
    if (key === 'ArrowDown' || key === 'ArrowUp') {
        const step = key === 'ArrowDown' ? 1 : -1;
        return shift ? {kind: 'extend', step} : {kind: 'move', step};
    }
    if (c.queryEmpty && c.onBoards && (key === 'ArrowRight' || key === 'ArrowLeft'))
        return {kind: 'board', step: key === 'ArrowRight' ? 1 : -1};
    return null;
}

function withMod(key: string, mod: boolean, shift: boolean, c: Context): Command | null {
    if (mod && shift && key.toLowerCase() === 'z')
        return c.canRedo ? {kind: 'redo'} : null;
    if (!mod || shift)
        return null;
    if (/^[1-9]$/.test(key)) return {kind: 'pasteNth', index: Number(key) - 1};
    if (TOGGLES[key]) return {kind: 'open', overlay: TOGGLES[key]};
    switch (key) {
    // ⌘A selects the typed text first, so a search is fixed at once; then the copies.
    case 'a': return !c.queryEmpty && !c.queryAllSelected ? null : {kind: 'selectAll'};
    case 'c': return c.queryTextSelected ? null : {kind: 'copy'};
    case 'z': return c.canUndo ? {kind: 'undo'} : null;
    case 'e': return {kind: 'open', overlay: 'edit'};
    // ⌘S was Keep: a kept copy is now a favourite, so the old key does the same.
    case 's': case 't': return {kind: 'favourite'};
    case 'f': return {kind: 'focusSearch'};
    case 'o': return {kind: 'openSource'};
    case 'Backspace': case 'Delete': return {kind: 'delete'};
    default: return null;
    }
}

/** A Space alone, as the Finder's glance: it opens the preview and closes it. */
const isSpace = (key: string, p: Press): boolean => key === ' ' && !p.meta && !p.ctrl && !p.alt && !p.shift;

function plain(key: string, mod: boolean, p: Press, c: Context): Command | null {
    if (mod)
        return null;
    // Only with nothing typed: a space in a search is a space.
    if (isSpace(key, p) && c.queryEmpty) return {kind: 'open', overlay: 'preview'};
    if (key === 'Enter' && p.shift) return c.hasMarks ? {kind: 'pasteOneByOne'} : null;
    if (key === 'Enter') return {kind: 'paste', original: p.alt};
    if (key === 'Tab') return {kind: 'tab', step: p.shift ? -1 : 1};
    if (key === 'Delete') return {kind: 'delete'};
    if (key === 'Backspace' && (c.hasMarks || c.queryEmpty)) return {kind: 'delete'};
    return null;
}
