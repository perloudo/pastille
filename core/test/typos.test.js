// SPDX-License-Identifier: MIT
// How much the search forgives, measured: each word of the corpus typed with a common slip must
// find the copy it was meant for first, in at least 95 % of the cases.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {findItems} from '../src/query.js';
import {HISTORY, corpus} from './typos-corpus.js';

const items = HISTORY.map((text, i) => ({id: String(i), kind: 'text', text, hash: `h${i}`, createdAt: 1_000_000 - i}));
const FOUND_FIRST = 0.95;

test('the corpus holds every kind of slip, many times each', () => {
    const cases = corpus();
    const bySlip = Object.groupBy(cases, c => c.slip);
    assert.deepEqual(Object.keys(bySlip).sort(), ['accented', 'doubled', 'missing', 'struck', 'swapped', 'unaccented']);
    for (const [slip, all] of Object.entries(bySlip)) assert.ok(all.length >= 20, `${slip}: ${all.length} cases`);
});

test('at least 95 % of the typos find the right copy first', () => {
    const cases = corpus();
    const missed = cases.filter(c => findItems(items, c.typed)[0]?.id !== String(c.index));
    const rate = 1 - missed.length / cases.length;
    const shown = missed.map(c => `${c.typed} (${c.slip} ${c.word}) → ${findItems(items, c.typed)[0]?.text ?? 'nothing'}`);
    console.log(`# typos found first: ${cases.length - missed.length}/${cases.length} (${(rate * 100).toFixed(1)} %)`);
    for (const line of shown) console.log(`#   missed: ${line}`);
    assert.ok(rate >= FOUND_FIRST, `${(rate * 100).toFixed(1)} % found first:\n${shown.join('\n')}`);
});

test('a typo in a word of four letters or fewer is not forgiven: it would match too many words', () => {
    assert.deepEqual(findItems(items, 'lyno').map(i => i.id), []);
});
