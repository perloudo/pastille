// SPDX-License-Identifier: MIT
// What one gesture changed, replayed onto the state as it is now: ⌘Z replays it backwards, ⇧⌘Z
// forwards. Only what the gesture touched moves; a copy made or a text read since stays.

/**
 * `current` with the change from `from` to `to` applied to a list of things with an id: what the
 * change removed goes, what it added comes back after the thing it followed (or before the one it
 * preceded), what it modified is replaced through `modify`. Anything else in `current`, added or
 * moved since, stays where it is.
 * @template {{id: string, hash?: string}} T
 * @param {T[]} current
 * @param {T[]} from
 * @param {T[]} to
 * @param {(current: T, from: T, to: T) => T} modify
 * @returns {T[]}
 */
function applyToList(current, from, to, modify) {
    const fromById = new Map(from.map(x => [x.id, x]));
    const toById = new Map(to.map(x => [x.id, x]));
    let changed = false;
    let kept = current.flatMap(x => {
        const before = fromById.get(x.id);
        const after = toById.get(x.id);
        if (before && !after) {
            changed = true;
            return [];
        }
        if (!before || !after || before === after) return [x];
        const next = modify(x, before, after);
        if (next !== x) changed = true;
        return [next];
    });

    // A copy the change brings back is not brought back twice when the same content was copied since.
    const present = new Set(kept.flatMap(x => x.hash ? [x.id, x.hash] : [x.id]));
    const leading = [];
    const following = new Map();
    let anchor = null;
    let firstAnchor = null;
    for (const x of to) {
        if (present.has(x.id)) {
            anchor = x.id;
            firstAnchor ??= x.id;
            following.set(anchor, []);
        } else if (!fromById.has(x.id) && !(x.hash && present.has(x.hash))) {
            (anchor === null ? leading : following.get(anchor)).push(x);
        }
    }
    const ordered = reorder(kept, from, to);
    if (ordered !== kept) {
        changed = true;
        kept = ordered;
    }
    if (!leading.length && ![...following.values()].some(group => group.length)) return changed ? kept : current;
    // With nothing before it, a thing comes back before what followed it; with nothing left around it, last.
    const list = kept.flatMap(x => [...(x.id === firstAnchor ? leading : []), x, ...(following.get(x.id) ?? [])]);
    return firstAnchor === null ? [...list, ...leading] : list;
}

/**
 * When the change moved things (those in both `from` and `to` stand in another order), the same
 * things in `list` take the order of `to`, in the places they hold now; the rest stays.
 */
function reorder(list, from, to) {
    const inFrom = new Set(from.map(x => x.id));
    const both = to.filter(x => inFrom.has(x.id)).map(x => x.id);
    const inTo = new Set(both);
    const before = from.filter(x => inTo.has(x.id)).map(x => x.id);
    if (before.every((id, i) => id === both[i])) return list;
    const rank = new Map(both.map((id, i) => [id, i]));
    const moved = list.filter(x => rank.has(x.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
    let next = 0;
    return list.map(x => rank.has(x.id) ? moved[next++] : x);
}

/** A board the change modified: its name, its search and its copies as the change left them. */
function modifyBoard(current, from, to) {
    const items = applyToList(current.items, from.items, to.items, (_x, _from, after) => after);
    const name = from.name === to.name ? current.name : to.name;
    const query = from.query === to.query ? current.query : to.query;
    if (items === current.items && name === current.name && query === current.query) return current;
    const {query: _query, ...rest} = current;
    return {...rest, name, items, ...(typeof query === 'string' ? {query} : {})};
}

/**
 * The state `current` with the change from `from` to `to` applied: undo is
 * `applyChange(now, after, before)`, redo `applyChange(now, before, after)`.
 * @param {{items: object[], boards: object[]}} current
 * @param {{items: object[], boards: object[]}} from
 * @param {{items: object[], boards: object[]}} to
 */
export function applyChange(current, from, to) {
    const items = applyToList(current.items, from.items, to.items, (_x, _from, after) => after);
    const boards = applyToList(current.boards, from.boards, to.boards, modifyBoard);
    if (items === current.items && boards === current.boards) return current;
    return {...current, items, boards};
}
