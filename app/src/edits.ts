// SPDX-License-Identifier: MIT
// ⌘Z and ⇧⌘Z in the editor (⌘E), the same on both sides: what was typed goes back a burst at a
// time, as in a text editor, and comes forward again until something new is typed. Pure.

/** A pause this long between two keys starts a new step of undo. */
export const EDIT_PAUSE_MS = 1000;

export interface EditHistory {
    /** The texts before each burst of typing, the oldest first. */
    past: readonly string[];
    /** The texts undone, the latest undone last. */
    future: readonly string[];
    text: string;
    /** When the last key was typed; -Infinity once a step was undone or redone. */
    at: number;
}

export const editHistory = (text: string): EditHistory => ({past: [], future: [], text, at: -Infinity});

/** The text is now `next`: a burst of typing goes back as one step. */
export function typed(h: EditHistory, next: string, now: number): EditHistory {
    if (next === h.text) return h;
    const burst = now - h.at < EDIT_PAUSE_MS;
    return {past: burst ? h.past : [...h.past, h.text], future: [], text: next, at: now};
}

/** The text before the latest step, or null when there is none. */
export function undoEdit(h: EditHistory): [string | null, EditHistory] {
    const text = h.past.at(-1);
    if (text === undefined) return [null, h];
    return [text, {past: h.past.slice(0, -1), future: [...h.future, h.text], text, at: -Infinity}];
}

/** The text of the latest step undone, or null when there is none. */
export function redoEdit(h: EditHistory): [string | null, EditHistory] {
    const text = h.future.at(-1);
    if (text === undefined) return [null, h];
    return [text, {past: [...h.past, h.text], future: h.future.slice(0, -1), text, at: -Infinity}];
}
