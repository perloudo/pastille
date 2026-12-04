// SPDX-License-Identifier: MIT
// Why a copy shows up in a search (TASK-59.5): the places of a text the words typed found, with
// the search's own rules (core/src/search.js): capitals and accents ignored, one typo forgiven in a
// word of five letters or more, filters (app:, type:, a day…) not words to find. Offsets are in
// UTF-16 units, as JavaScript, NSString and the GNOME palette count them.

import {HIGHLIGHT_LIMIT} from './highlight.js';
import {parseQuery} from './query.js';
import {normalize} from './search.js';

const FUZZY_MIN_LENGTH = 5;
const WORD = /[\p{L}\p{N}]+/gu;
// Most copies are plain ASCII: a pattern without Unicode classes finds their words much faster.
const WORD_ASCII = /[a-z0-9]+/g;
const NOT_ASCII = /[\u0080-\uffff]/;

/** The text without capitals nor accents, and for each of its units the span of the text it came from. */
function folded(text) {
    let norm = '';
    const from = [];
    const to = [];
    let at = 0;
    for (const char of text) {
        const n = normalize(char);
        if (!n && to.length) to[to.length - 1] = at + char.length;
        for (let i = 0; i < n.length; i++) {
            from.push(at);
            to.push(at + char.length);
        }
        norm += n;
        at += char.length;
    }
    return {norm, from, to};
}

/** Whether `a` is `b` with at most one letter changed, added, removed, or two neighbours swapped. */
function withinOneEdit(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (a.length === b.length)
        return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function merged(ranges) {
    const out = [];
    for (const r of ranges.sort((a, b) => a.from - b.from || a.to - b.to)) {
        const last = out[out.length - 1];
        if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
        else out.push({...r});
    }
    return out;
}

/**
 * The places of `text` that the words of `query` find, merged and in order.
 * @returns {{from: number, to: number}[]}
 */
export function foundRanges(text, query) {
    const words = normalize(parseQuery(query ?? '').words).split(/\s+/).filter(Boolean);
    if (!words.length || !text) return [];
    const {norm, from, to} = folded(text.slice(0, HIGHLIGHT_LIMIT));
    const span = (start, length) => ({from: from[start], to: to[start + length - 1]});
    const ranges = [];
    let tokens = null;
    for (const word of words) {
        let exact = false;
        for (let at = norm.indexOf(word); at >= 0; at = norm.indexOf(word, at + 1)) {
            ranges.push(span(at, word.length));
            exact = true;
        }
        if (exact || word.length < FUZZY_MIN_LENGTH) continue;
        tokens ??= [...norm.matchAll(NOT_ASCII.test(norm) ? WORD : WORD_ASCII)];
        for (const m of tokens)
            if (withinOneEdit(m[0], word)) ranges.push(span(m.index, m[0].length));
    }
    return merged(ranges);
}
