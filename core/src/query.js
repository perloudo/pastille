// SPDX-License-Identifier: MIT
// One filter grammar for every search: app:Mail, type:lien, a day (hier, lundi, today), a period
// (date:2026-11-28, week, mois:2026-11), pasted (collé), and the words to find. Words in quotes are searched as they are, never read as a filter.

import {forgetSearchTexts, normalize, search} from './search.js';
import {recognize} from './recognize.js';
import {periodBounds, readPeriod, stepPeriod, writePeriod} from './period.js';

const KIND_WORDS = {
    text: 'text', texte: 'text', textes: 'text',
    link: 'link', links: 'link', lien: 'link', liens: 'link',
    code: 'code',
    image: 'image', images: 'image',
    file: 'file', files: 'file', fichier: 'file', fichiers: 'file',
    colour: 'colour', colours: 'colour', color: 'colour', colors: 'colour', couleur: 'colour', couleurs: 'colour',
};

/** The word that keeps the copies pasted, the latest pasted first (TASK-59.4). */
const PASTED_WORDS = new Set(['pasted', 'colle', 'colles', 'collee', 'collees']);

const WEEKDAYS = [
    ['sunday', 'dimanche'], ['monday', 'lundi'], ['tuesday', 'mardi'], ['wednesday', 'mercredi'],
    ['thursday', 'jeudi'], ['friday', 'vendredi'], ['saturday', 'samedi'],
];

/** Days back from today that a day word means, or -1. */
function daysBack(word, now) {
    if (word === 'today' || word === 'aujourdhui' || word === "aujourd'hui" || word === 'aujourd’hui')
        return 0;
    if (word === 'yesterday' || word === 'hier')
        return 1;
    const weekday = WEEKDAYS.findIndex(names => names.includes(word));
    if (weekday === -1)
        return -1;
    return (new Date(now).getDay() - weekday + 7) % 7;
}

/** The start of the day `back` days before `now`, in local time. */
function daysBefore(now, back) {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back);
}

/** Splits the text into tokens; a quoted part stays one literal token. */
function tokenize(text) {
    const tokens = [];
    const re = /"([^"]*)"?|(\S+)/g;
    for (const m of text.matchAll(re))
        tokens.push(m[1] !== undefined ? {raw: m[0], value: m[1], literal: true} : {raw: m[0], value: m[2], literal: false});
    return tokens;
}

/** What a token filters, if it is a filter. */
function readFilter(token, now) {
    if (token.literal)
        return null;
    const word = normalize(token.value);
    if (word.startsWith('app:') && word.length > 4)
        return {type: 'app', app: word.slice(4)};
    if (word.startsWith('type:')) {
        const kind = KIND_WORDS[word.slice(5)];
        return kind ? {type: 'kind', kind} : {type: 'unknown'};
    }
    if (PASTED_WORDS.has(word))
        return {type: 'pasted'};
    const back = daysBack(word, now);
    const period = back >= 0
        ? {unit: 'day', start: daysBefore(now, back), name: 'date'}
        : readPeriod(word, now);
    return period ? {type: 'day', ...periodBounds(period), period} : null;
}

/**
 * @param {string} text what was typed
 * @param {number} [now]
 * @returns {{words: string, app: string|null, kind: string|null, from: number|null, to: number|null, pasted: boolean}}
 */
export function parseQuery(text, now = Date.now()) {
    const q = {words: '', app: null, kind: null, from: null, to: null, pasted: false};
    const words = [];
    for (const token of tokenize(text ?? '')) {
        const f = readFilter(token, now);
        if (!f) {
            words.push(token.value);
        } else if (f.type === 'app') {
            q.app = f.app;
        } else if (f.type === 'kind') {
            q.kind = f.kind;
        } else if (f.type === 'day') {
            q.from = f.from;
            q.to = f.to;
        } else if (f.type === 'pasted') {
            q.pasted = true;
        }
    }
    return {...q, words: words.join(' ').trim()};
}

function sameApp(sourceApp, app) {
    const name = normalize(sourceApp?.name ?? '').replace(/\s+/g, '');
    const bundle = (sourceApp?.bundle ?? '').toLowerCase();
    return name.includes(app) || bundle.endsWith(`.${app}`) || bundle === app;
}

/** Whether the copy was made in `app`, this time or an earlier one. */
function fromApp(item, app) {
    return sameApp(item.app, app) || (item.origins ?? []).some(origin => sameApp(origin.app, app));
}

/** Whether the copy was made between `from` and `to`, this time or an earlier one. */
function copiedBetween(item, from, to) {
    const within = at => at >= from && at < to;
    return within(item.createdAt) || (item.origins ?? []).some(origin => within(origin.copiedAt));
}

function ofKind(item, kind) {
    return kind === 'colour' ? Boolean(recognize(item).swatch) : item.kind === kind;
}

/** Whether an item passes the filters of a parsed query (its words are matched by `search`). */
export function matchesQuery(item, q) {
    return (!q.pasted || item.usedAt !== undefined) &&
        (!q.app || fromApp(item, q.app)) &&
        (!q.kind || ofKind(item, q.kind)) &&
        (q.from === null || copiedBetween(item, q.from, q.to));
}

// The last search of each list, so that drawing the same query again (each key draws more than
// once, the favourites and the history are two lists) does not search again. Dates resolve to the minute.
let found = new WeakMap();

/** The items a typed query finds, in the order given (exact matches before near ones). */
export function findItems(items, text, now = Date.now()) {
    const minute = Math.floor(now / 60_000);
    const known = found.get(items);
    if (known && known.text === text && known.minute === minute) return known.result;
    const q = parseQuery(text, now);
    const filtered = q.app || q.kind || q.from !== null || q.pasted;
    const matched = search(filtered ? items.filter(i => matchesQuery(i, q)) : items, q.words);
    const result = q.pasted ? [...matched].sort((a, b) => b.usedAt - a.usedAt) : matched;
    found.set(items, {text, minute, result});
    return result;
}

/** Lets the remembered searches go (with the copies' search texts). */
export function forgetSearches() {
    found = new WeakMap();
    forgetSearchTexts();
}

/** The filters of a query, each with the query left once it is removed. */
export function describeFilters(text, now = Date.now()) {
    const tokens = tokenize(text ?? '');
    return tokens.flatMap((token, i) => {
        const f = readFilter(token, now);
        if (!f || f.type === 'unknown')
            return [];
        const without = tokens.filter((_, j) => j !== i).map(t => t.raw).join(' ');
        return [{token: token.raw, type: f.type, without}];
    });
}

/**
 * The search with its period stepped `step` days, weeks or months on, written out (⌥← ⌥→,
 * TASK-34): "invoice today" becomes "invoice date:2026-12-01". Null when it names no period.
 */
export function shiftPeriod(text, step, now = Date.now()) {
    const tokens = tokenize(text ?? '');
    const at = tokens.findLastIndex(token => readFilter(token, now)?.type === 'day');
    if (at < 0)
        return null;
    const moved = writePeriod(stepPeriod(readFilter(tokens[at], now).period, step));
    return tokens.map((token, i) => i === at ? moved : token.raw).join(' ');
}
