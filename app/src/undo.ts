// SPDX-License-Identifier: MIT
// What ⌘Z can undo and ⇧⌘Z redo: each gesture with the state before and after it, the latest last.
// A deleted copy stays in memory only as long as it can be brought back, and the retention rules
// reach it there too.

/** How many gestures ⌘Z can walk back through. */
export const UNDO_DEPTH = 50;
/** How long a gesture can be undone; after that what it removed leaves memory. */
export const UNDO_KEEP_MS = 10 * 60_000;

interface BoardName {
    id: string;
    name: string;
}

/** A gesture ⌘Z can undo, with what the palette says about it. */
export type Gesture =
    | {kind: 'delete', n: number}
    | {kind: 'forget', n: number}
    | {kind: 'unpin', n: number, board: BoardName}
    | {kind: 'pin', n: number, board: BoardName}
    | {kind: 'removeBoard', board: BoardName}
    | {kind: 'edit'}
    | {kind: 'rename'}
    | {kind: 'toTop', n: number}
    | {kind: 'pinFor', n: number}
    | {kind: 'unpinFor', n: number}
    | {kind: 'renameBoard', board: BoardName}
    | {kind: 'moveBoard', board: BoardName}
    | {kind: 'moveCopy', board: BoardName}
    | {kind: 'importBoard', board: BoardName};

interface UndoEntry<S> {
    readonly before: S;
    readonly after: S;
    readonly gesture: Gesture;
    readonly at: number;
}

export interface UndoHistory<S> {
    readonly undo: readonly UndoEntry<S>[];
    readonly redo: readonly UndoEntry<S>[];
}

export const EMPTY_UNDO: UndoHistory<never> = {undo: [], redo: []};

/** A new gesture: it can be undone, and what was undone before it can no longer be redone. */
export const record = <S>(h: UndoHistory<S>, entry: UndoEntry<S>): UndoHistory<S> =>
    ({undo: [...h.undo, entry].slice(-UNDO_DEPTH), redo: []});

/** The latest gesture to undo, and the history once it is undone; null when there is nothing. */
export function undo<S>(h: UndoHistory<S>): [UndoEntry<S> | null, UndoHistory<S>] {
    const entry = h.undo[h.undo.length - 1];
    return entry ? [entry, {undo: h.undo.slice(0, -1), redo: [...h.redo, entry]}] : [null, h];
}

/** The latest gesture undone, and the history once it is redone; null when there is nothing. */
export function redo<S>(h: UndoHistory<S>): [UndoEntry<S> | null, UndoHistory<S>] {
    const entry = h.redo[h.redo.length - 1];
    return entry ? [entry, {undo: [...h.undo, entry], redo: h.redo.slice(0, -1)}] : [null, h];
}

/** Drops what can no longer be undone or redone, and applies `keep` (the retention rules) to the rest. */
export function expire<S>(h: UndoHistory<S>, now: number, keep: (state: S) => S = s => s): UndoHistory<S> {
    const live = (entries: readonly UndoEntry<S>[]) => entries.filter(e => now - e.at < UNDO_KEEP_MS)
        .map(e => ({...e, before: keep(e.before), after: keep(e.after)}));
    return {undo: live(h.undo), redo: live(h.redo)};
}
