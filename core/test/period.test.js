// SPDX-License-Identifier: MIT
// Going back in time by date (TASK-34): a date, a week or a month typed in the search keeps the
// copies made then, and ⌥← ⌥→ step to the one before or after.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {findItems, parseQuery, shiftPeriod} from '../src/query.js';

// Wednesday 2 December 2026, 15:00, local time.
const NOW = new Date(2026, 11, 2, 15).getTime();
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();

test('a date typed after date: keeps that day only', () => {
    const q = parseQuery('date:2026-11-28 invoice', NOW);
    assert.equal(q.words, 'invoice');
    assert.equal(q.from, at(2026, 11, 28, 0));
    assert.equal(q.to, at(2026, 11, 29, 0));
});

test('a bare date is still a word to find: logs are full of them', () => {
    assert.equal(parseQuery('2026-11-28', NOW).from, null);
});

test('week and month keep the current one; week: and month: the one given', () => {
    assert.deepEqual([parseQuery('week', NOW).from, parseQuery('week', NOW).to], [at(2026, 11, 30, 0), at(2026, 12, 7, 0)]);
    assert.deepEqual([parseQuery('semaine', NOW).from, parseQuery('mois', NOW).from], [at(2026, 11, 30, 0), at(2026, 12, 1, 0)]);
    assert.deepEqual([parseQuery('month', NOW).from, parseQuery('month', NOW).to], [at(2026, 12, 1, 0), at(2027, 1, 1, 0)]);
    assert.deepEqual([parseQuery('week:2026-11-19', NOW).from, parseQuery('week:2026-11-19', NOW).to], [at(2026, 11, 16, 0), at(2026, 11, 23, 0)]);
    assert.deepEqual([parseQuery('mois:2026-02', NOW).from, parseQuery('mois:2026-02', NOW).to], [at(2026, 2, 1, 0), at(2026, 3, 1, 0)]);
});

test('a date that does not exist is no filter', () => {
    assert.equal(parseQuery('date:2026-02-30', NOW).from, null);
    assert.equal(parseQuery('month:2026-13', NOW).from, null);
});

test('the copies of the period are found, and only they', () => {
    const items = [
        {id: 'dec', kind: 'text', text: 'invoice december', hash: 'a', createdAt: at(2026, 12, 1)},
        {id: 'nov', kind: 'text', text: 'invoice november', hash: 'b', createdAt: at(2026, 11, 20)},
        {id: 'oct', kind: 'text', text: 'invoice october', hash: 'c', createdAt: at(2026, 10, 3)},
    ];
    assert.deepEqual(findItems(items, 'month:2026-11 invoice', NOW).map(i => i.id), ['nov']);
    assert.deepEqual(findItems(items, 'week', NOW).map(i => i.id), ['dec']);
    assert.deepEqual(findItems(items, 'date:2026-10-03', NOW).map(i => i.id), ['oct']);
});

test('⌥← ⌥→ step the period typed to the one before or after, written out', () => {
    assert.equal(shiftPeriod('invoice today', -1, NOW), 'invoice date:2026-12-01');
    assert.equal(shiftPeriod('hier', -1, NOW), 'date:2026-11-30');
    assert.equal(shiftPeriod('date:2026-12-31', 1, NOW), 'date:2027-01-01');
    assert.equal(shiftPeriod('week', -1, NOW), 'week:2026-11-23');
    assert.equal(shiftPeriod('semaine:2026-11-23 app:mail', 1, NOW), 'semaine:2026-11-30 app:mail');
    assert.equal(shiftPeriod('month', -1, NOW), 'month:2026-11');
    assert.equal(shiftPeriod('mois:2026-01', -1, NOW), 'mois:2025-12');
    assert.equal(shiftPeriod('lundi', 1, NOW), 'date:2026-12-01');
});

test('without a period in the search there is nothing to step', () => {
    assert.equal(shiftPeriod('invoice', 1, NOW), null);
    assert.equal(shiftPeriod('"week"', 1, NOW), null);
});
