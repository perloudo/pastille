// État de Pastille : fonctions pures, chaque mise à jour renvoie un nouvel état.
//
// item  = {id, kind, text, hash, createdAt, ocrText?, imagePath?, uris?, starred?,
//          copies?, uses?, usedAt?, source?, origins?}
// board = {id, name, items: item[], query?}  (copies épinglées ; avec `query`, une recherche enregistrée)

import {findItems} from './query.js';
import {looksOneTime} from './secrets.js';

export const DEFAULT_BOARD_ID = 'favoris';
/** The copies the history keeps (favourites aside): the oldest is forgotten beyond. */
export const HISTORY_SIZE = 1000;

/** @returns {{items: object[], boards: object[]}} */
export function emptyState() {
    return {items: [], boards: [{id: DEFAULT_BOARD_ID, name: 'Favoris', items: []}]};
}

/** The earlier copies of one content a copy remembers, the most recent first; its count goes on. */
export const ORIGINS_KEPT = 10;

/**
 * When a copy was made. A paste or « Bring to the top » moves it up with a new `createdAt`; the time
 * it was copied stays in `copiedAt`. Copies saved before that was kept have only `createdAt`.
 */
export function copiedAt(item) {
    return item.copiedAt ?? item.createdAt;
}

/** The fields of `fields` that hold a value. */
const present = fields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/**
 * The same content copied again: the copy keeps its id, its boards, its uses and its text read,
 * takes the place and time of the new copy and remembers where and when the earlier ones were made.
 * A plain copy of a rich one keeps the formatting (⌥↵ still pastes the plain text); a rich copy
 * brings its own.
 */
function copiedAgain(existing, item) {
    const {html, rtf, app, source, copiedAt: _copiedAt, ...rest} = existing;
    const rich = item.html !== undefined || item.rtf !== undefined;
    const origin = present({copiedAt: copiedAt(existing), app, source});
    return {
        ...rest,
        ...present(rich ? {html: item.html, rtf: item.rtf} : {html, rtf}),
        ...present({app: item.app ?? app, source: item.source ?? source}),
        createdAt: item.createdAt,
        copies: (existing.copies ?? 1) + 1,
        origins: [origin, ...(existing.origins ?? [])].slice(0, ORIGINS_KEPT),
    };
}

/**
 * Ajoute en tête ; un hash déjà connu remonte en tête (id conservé, sans rien perdre).
 * Les éléments `starred` ne sont jamais tronqués.
 */
export function addItem(state, item, maxSize = HISTORY_SIZE) {
    const existing = state.items.find(i => i.hash === item.hash);
    const head = existing ? copiedAgain(existing, item) : item;
    const rest = state.items.filter(i => i.hash !== item.hash);
    let kept = 1;
    const items = [head, ...rest.filter(i => {
        if (i.starred)
            return true;
        kept += 1;
        return kept <= maxSize;
    })];
    return {...state, items};
}

/**
 * Records a paste: the copy counts one more use and moves to the top. A one-time code is
 * forgotten once pasted.
 */
export function recordPaste(state, id, now, {forgetOneTime = true} = {}) {
    const pasted = state.items.find(i => i.id === id);
    if (!pasted)
        return state;
    const rest = state.items.filter(i => i.id !== id);
    if (forgetOneTime && looksOneTime(pasted.text) && !pasted.starred)
        return {...state, items: rest};
    const used = {...pasted, copiedAt: copiedAt(pasted), createdAt: now, usedAt: now, uses: (pasted.uses ?? 0) + 1};
    return {...state, items: [used, ...rest]};
}

/**
 * Brings copies back to the top of the history, in their order, as if just made: their content,
 * their boards and the date they were copied stay; no use is counted.
 */
export function bringToTop(state, ids, now) {
    const lift = new Set(ids);
    const lifted = state.items.filter(i => lift.has(i.id)).map(i => ({...i, copiedAt: copiedAt(i), createdAt: now}));
    return lifted.length ? {...state, items: [...lifted, ...state.items.filter(i => !lift.has(i.id))]} : state;
}

/**
 * Pins copies on top of the history until `until` (epoch ms), after which they are back in their
 * place by themselves; `null` unpins them at once.
 */
export function pinFor(state, ids, until) {
    const pin = new Set(ids);
    return {...state, items: state.items.map(i => {
        if (!pin.has(i.id)) return i;
        const {pinnedUntil: _until, ...rest} = i;
        return until === null ? rest : {...rest, pinnedUntil: until};
    })};
}

/** Forgets every copy that came from one app; kept copies stay. */
export function forgetApp(state, bundle) {
    return {...state, items: state.items.filter(i => i.starred || i.app?.bundle !== bundle)};
}

/** Forgets every copy made on the day of `ts`; kept copies stay. */
export function forgetDay(state, ts) {
    const day = new Date(ts).toDateString();
    return {...state, items: state.items.filter(i => i.starred || new Date(i.createdAt).toDateString() !== day)};
}

export function removeItem(state, id) {
    return removeItems(state, [id]);
}

export function removeItems(state, ids) {
    const drop = new Set(ids);
    return {...state, items: state.items.filter(i => !drop.has(i.id))};
}

/** Replaces an item's text; the edit is plain text, so its formatting goes. */
export function editItem(state, id, text, hash) {
    const items = state.items.map(i => {
        if (i.id !== id)
            return i;
        const {html: _html, rtf: _rtf, title: _title, ...rest} = i;
        return {...rest, text, hash};
    });
    return {...state, items};
}

/**
 * Names a copy by hand, in the history or on a board: the row shows that name instead of its
 * automatic title. An empty name gives the automatic title back.
 */
export function renameItem(state, id, name) {
    const trimmed = name.trim();
    const rename = i => {
        if (i.id !== id) return i;
        const {name: _name, ...rest} = i;
        return trimmed ? {...rest, name: trimmed} : rest;
    };
    return {
        ...state,
        items: state.items.map(rename),
        boards: state.boards.map(b => b.items.some(i => i.id === id) ? {...b, items: b.items.map(rename)} : b),
    };
}

export function clearHistory(state) {
    return {...state, items: state.items.filter(i => i.starred)};
}

export function setOcr(state, id, ocrText) {
    return {...state, items: state.items.map(i => i.id === id ? {...i, ocrText} : i)};
}

export function addBoard(state, id, name) {
    return {...state, boards: [...state.boards, {id, name, items: []}]};
}

/** A board that is a saved search: it holds no copies of its own and fills itself from the history. */
export function addSavedSearch(state, id, name, query) {
    return {...state, boards: [...state.boards, {id, name, items: [], query}]};
}

/** What a board shows: its pinned copies, or what its search finds in the history now. */
export function boardItems(state, board, now = Date.now()) {
    return typeof board.query === 'string' ? findItems(state.items, board.query, now) : board.items;
}

/** A board's new name; an empty one changes nothing. */
export function renameBoard(state, id, name) {
    const trimmed = name.trim();
    if (!trimmed) return state;
    return {...state, boards: state.boards.map(b => b.id === id ? {...b, name: trimmed} : b)};
}

/** `list` with the thing at `at` swapped with its neighbour `step` away; the same list at either end. */
function swapped(list, at, step) {
    const to = at + step;
    if (at < 0 || to < 0 || to >= list.length) return list;
    const next = [...list];
    [next[at], next[to]] = [next[to], next[at]];
    return next;
}

/** Moves a board one place left (-1) or right (1). */
export function moveBoard(state, id, step) {
    const boards = swapped(state.boards, state.boards.findIndex(b => b.id === id), step);
    return boards === state.boards ? state : {...state, boards};
}

/** Moves a copy one place up (-1) or down (1) on its board. */
export function moveInBoard(state, boardId, itemId, step) {
    const board = state.boards.find(b => b.id === boardId);
    if (!board) return state;
    const items = swapped(board.items, board.items.findIndex(i => i.id === itemId), step);
    return items === board.items ? state : {...state, boards: state.boards.map(b => b === board ? {...b, items} : b)};
}

export function removeBoard(state, id) {
    const boards = state.boards.filter(b => b.id !== id);
    return {...state, boards: boards.length ? boards : emptyState().boards};
}

const snapshot = (item, id) => {
    const {starred: _s, ...rest} = item;
    return {...rest, id};
};

export function pinToBoard(state, boardId, item, newId) {
    return {
        ...state,
        boards: state.boards.map(b => {
            if (b.id !== boardId || typeof b.query === 'string' || b.items.some(i => i.hash === item.hash))
                return b;
            return {...b, items: [...b.items, snapshot(item, newId)]};
        }),
    };
}

/**
 * Kept copies become favourites: each starred history copy is pinned once to the default board
 * (unless a favourite already holds it) and the history row is no longer kept. With nothing to
 * adopt, the same state comes back.
 * @param {() => string} newId
 */
export function adoptKept(state, newId) {
    const kept = state.items.filter(i => i.starred);
    if (!kept.length)
        return state;
    const board = state.boards.find(b => b.id === DEFAULT_BOARD_ID && typeof b.query !== 'string')
        ?? state.boards.find(b => typeof b.query !== 'string');
    if (!board)
        return state;
    const pinned = kept.reduce((s, item) => pinToBoard(s, board.id, item, newId()), state);
    return {...pinned, items: pinned.items.map(i => i.starred ? {...i, starred: false} : i)};
}

export function unpinFromBoard(state, boardId, itemId) {
    return unpinItems(state, boardId, [itemId]);
}

export function unpinItems(state, boardId, itemIds) {
    const drop = new Set(itemIds);
    return {
        ...state,
        boards: state.boards.map(b => b.id === boardId
            ? {...b, items: b.items.filter(i => !drop.has(i.id))}
            : b),
    };
}

/** Ensemble des chemins d'images encore utilisés (pour le ménage disque). */
export function referencedImages(state) {
    const all = [...state.items, ...state.boards.flatMap(b => b.items)];
    return new Set(all.map(i => i.imagePath).filter(Boolean));
}

/** Relit un état sauvegardé ; un fichier abîmé donne un état vide. */
export function loadState(json) {
    try {
        const raw = JSON.parse(json);
        const base = emptyState();
        return {
            items: Array.isArray(raw.items) ? raw.items : base.items,
            boards: Array.isArray(raw.boards) && raw.boards.length ? raw.boards : base.boards,
        };
    } catch {
        return emptyState();
    }
}
