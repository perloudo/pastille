// SPDX-License-Identifier: MIT
// When a copy was made and when it was last pasted: a paste moves it to the top without making it
// a newer copy.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../src/model.js';

const copy = (id, over = {}) => ({id, kind: 'text', text: id, hash: `h-${id}`, createdAt: 0, ...over});

test('a paste keeps when the copy was made, and says when it was pasted', () => {
    let s = M.addItem(M.emptyState(), copy('a', {createdAt: 100}));
    s = M.recordPaste(s, 'a', 500);
    s = M.recordPaste(s, 'a', 900);
    assert.deepEqual([s.items[0].copiedAt, s.items[0].usedAt, s.items[0].createdAt], [100, 900, 900]);
});

test('copied again, a copy was made then; the earlier copy remembers when it was made, not when it was pasted', () => {
    let s = M.addItem(M.emptyState(), copy('a', {createdAt: 100}));
    s = M.recordPaste(s, 'a', 500);
    s = M.addItem(s, copy('again', {text: 'a', hash: 'h-a', createdAt: 700}));
    assert.equal(s.items[0].copiedAt, undefined, 'its time is the new copy\'s');
    assert.equal(s.items[0].createdAt, 700);
    assert.equal(s.items[0].usedAt, 500, 'still pasted then');
    assert.equal(s.items[0].origins[0].copiedAt, 100);
});

test('a history saved before copy dates were kept loads as it was', () => {
    const json = JSON.stringify({items: [copy('old', {createdAt: 5, usedAt: 5, uses: 2})], boards: M.emptyState().boards});
    const s = M.loadState(json);
    assert.equal(s.items[0].copiedAt, undefined);
    assert.equal(M.copiedAt(s.items[0]), 5, 'its copy date is its date, as before');
});

test('brought back to the top, copies keep their content, their boards and when they were made, in their order', () => {
    let s = M.emptyState();
    for (const [id, at] of [['a', 1], ['b', 2], ['c', 3], ['d', 4]]) s = M.addItem(s, copy(id, {createdAt: at}));
    s = M.pinToBoard(s, M.DEFAULT_BOARD_ID, s.items[3], 'pinned-a');
    const top = M.bringToTop(s, ['b', 'a'], 10);
    assert.deepEqual(top.items.map(i => i.id), ['b', 'a', 'd', 'c']);
    assert.deepEqual(top.items.slice(0, 2).map(i => [i.text, i.createdAt, M.copiedAt(i), i.uses]), [['b', 10, 2, undefined], ['a', 10, 1, undefined]]);
    assert.equal(top.boards, s.boards, 'the boards are untouched');
});

test('"pasted" keeps the copies pasted, the latest pasted first, even when copies were made since', async () => {
    const {findItems, describeFilters, parseQuery} = await import('../src/query.js');
    const items = [copy('new', {createdAt: 50}), copy('b', {createdAt: 40, usedAt: 40, uses: 1}),
        copy('never', {createdAt: 30}), copy('a', {copiedAt: 1, createdAt: 45, usedAt: 45, uses: 2})];
    assert.deepEqual(findItems(items, 'pasted').map(i => i.id), ['a', 'b']);
    assert.deepEqual(findItems(items, 'collés').map(i => i.id), ['a', 'b'], 'in French too');
    assert.deepEqual(findItems(items, 'pasted b').map(i => i.id), ['b'], 'with words to find');
    assert.deepEqual(findItems(items, '"pasted"').map(i => i.id), [], 'in quotes, it is a word');
    assert.equal(parseQuery('pasted').pasted, true);
    assert.deepEqual(describeFilters('pasted b').map(f => f.type), ['pasted']);
});
