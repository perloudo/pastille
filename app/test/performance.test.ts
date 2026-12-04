import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {runInThisContext} from 'node:vm';

import {findItems, forgetSearches} from '@pastille/core/query';
import {rankByUse} from '@pastille/core/search';
import {historySections} from '../src/entries.ts';
import {words} from '../src/i18n.ts';
import {rows} from '../src/rowlist.ts';
import {NO_MARKS} from '../src/selection.ts';
import {DEFAULT_SETTINGS} from '../src/settings.ts';
import type {Item} from '../src/types.ts';

// Pastille 1.0's budgets, checked at every change (benchmarks/README.md, "Budgets"): searching
// 10,000 copies within 50 ms at p95, and building the rows on screen within 5 ms. Measured on a
// MacBook Air M1 they take 1 to 10 ms and under 1 ms: the budget leaves room for a slower machine,
// not for a slower search.
//
// npm test runs this file alone, once the others are done: timed while another file works (a backup's
// scrypt takes a core and 128 MB for most of a second), a p95 measures the neighbour, not the search.

const COPIES = 10_000;
/**
 * The budgets are in milliseconds of the reference machine, a MacBook Air M1, where the calibration
 * work (benchmarks/calibration.js) takes 16 ms in Node: a slower machine, a CI runner, gets as much
 * more time as that same work takes it, and a faster one no less.
 */
const REFERENCE_CALIBRATION_MS = 16;
const SCALE = Math.max(1, runInThisContext(readFileSync(join(import.meta.dirname, '../../benchmarks/calibration.js'), 'utf8')) /
    REFERENCE_CALIBRATION_MS);
const SEARCH_BUDGET_MS = 50 * SCALE;
const ROWS_BUDGET_MS = 5 * SCALE;
const RUNS = 15;

function history(count: number): Item[] {
    let seed = 11;
    const next = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
    };
    const vocabulary = ('invoice meeting train ticket address recipe deploy branch review draft budget client project ' +
        'holiday report contract schedule password reset order delivery refund screenshot design palette colour ' +
        'font layout feedback release notes server cluster backup restore query table index').split(' ');
    const pick = () => vocabulary[Math.floor(next() * vocabulary.length)];
    const now = Date.now();
    const apps = [{name: 'Safari', bundle: 'com.apple.Safari'}, {name: 'Mail', bundle: 'com.apple.mail'},
        {name: 'Ghostty', bundle: 'com.mitchellh.ghostty'}, {name: 'Notes', bundle: 'com.apple.Notes'}];
    return Array.from({length: count}, (_, i): Item => ({
        id: `c${i}`, kind: i % 10 === 0 ? 'code' : 'text', hash: `h${i}`, createdAt: now - i * 60_000,
        text: `${Array.from({length: 4 + Math.floor(next() * (next() > 0.95 ? 400 : 40))}, pick).join(' ')} ${i}`,
        // Where each copy was made, as the search reads it too: the app, and a page for a browser.
        app: apps[i % apps.length],
        ...(i % apps.length === 0 ? {source: {title: `${pick()} ${pick()} - Example`, url: `https://example.org/${pick()}/${i}`}} : {}),
    } as Item));
}

function p95(work: () => void): number {
    const samples: number[] = [];
    for (let run = 0; run < RUNS; run++) {
        const start = performance.now();
        work();
        samples.push(performance.now() - start);
    }
    return samples.sort((a, b) => a - b)[Math.round((RUNS - 1) * 0.95)];
}

test(`searching ${COPIES} copies stays within ${SEARCH_BUDGET_MS} ms at p95, typos included`, () => {
    const items = history(COPIES);
    const now = Date.now();
    forgetSearches();
    findItems(items, 'meeting', now);
    for (const query of ['m', 'me', 'rec', 'recipe', 'recipee', 'contrct', 'git checkout feature', '5123', 'zzzz', 'ghostty',
        'example.org', 'safari invoice']) {
        // A new list each run: what a key typed costs, not a search remembered from the run before.
        const took = p95(() => rankByUse(findItems([...items], query, now), now));
        assert.ok(took <= SEARCH_BUDGET_MS, `"${query}" took ${took.toFixed(1)} ms at p95`);
    }
});

test(`the rows on screen of ${COPIES} copies are built within ${ROWS_BUDGET_MS} ms at p95`, () => {
    const sections = historySections(history(COPIES), {text: ''}, []);
    const list = {sections, v: {focus: 5_000, marks: NO_MARKS}, settings: DEFAULT_SETTINGS, w: words('en')};
    const took = p95(() => rows(list, {from: 4_990, count: 60}));
    assert.ok(took <= ROWS_BUDGET_MS, `${took.toFixed(2)} ms at p95`);
});

test(`with a search typed, the rows on screen and the places they found are built within ${ROWS_BUDGET_MS} ms at p95 (TASK-59.5)`, () => {
    const all = history(COPIES);
    for (const query of ['meeting', 'recipee invoice', 'contrct']) {
        const sections = historySections(findItems(all, query), {text: query}, []);
        const list = {sections, v: {focus: 0, marks: NO_MARKS, query}, settings: DEFAULT_SETTINGS, w: words('en')};
        const shown = rows(list, {from: 0, count: 60}).rows;
        assert.ok(shown.some(r => r.type === 'item' && r.found?.length), `"${query}": some row shows what was found`);
        const took = p95(() => rows(list, {from: 0, count: 60}));
        assert.ok(took <= ROWS_BUDGET_MS, `"${query}": ${took.toFixed(2)} ms at p95`);
    }
});
