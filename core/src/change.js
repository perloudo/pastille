// SPDX-License-Identifier: MIT
// What one gesture changed, replayed onto the state as it is now: ⌘Z replays it backwards, ⇧⌘Z
// forwards. Only what the gesture touched moves; a copy made or a text read since stays.

const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * `list` with the things the change moved put in the order the change left them, in the places
 * those things hold in `list`: what is there besides (a copy made since) does not move. The same
 * list when the change moved nothing.
 */
function replayMoves(list, from, to, fromById, toById) {
    const order = to.filter(x => fromById.has(x.id)).map(x => x.id);
    if (sameOrder(from.filter(x => toById.has(x.id)).map(x => x.id), order)) return list;
    const here = new Map(list.map(x => [x.id, x]));
    const wanted = order.filter(id => here.has(id));
    const moving = new Set(wanted);
    if (sameOrder(list.filter(x => moving.has(x.id)).map(x => x.id), wanted)) return list;
    let next = 0;
    return list.map(x => moving.has(x.id) ? here.get(wanted[next++]) : x);
}

/**
 * `current` with the change from `from` to `to` applied to a list of things with an id: what the
 * change removed goes, what it added comes back after the thing it followed (or before the one it
 * preceded), what it modified is replaced through `modify`, what it moved takes the order it moved
 * to. Anything else in `current`, added or moved since, stays where it is.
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
    const kept = current.flatMap(x => {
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
    if (!leading.length && ![...following.values()].some(group => group.length))
        return replayMoves(changed ? kept : current, from, to, fromById, toById);
    // With nothing before it, a thing comes back before what followed it; with nothing left around it, last.
    const list = kept.flatMap(x => [...(x.id === firstAnchor ? leading : []), x, ...(following.get(x.id) ?? [])]);
    return replayMoves(firstAnchor === null ? [...list, ...leading] : list, from, to, fromById, toById);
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
