// SPDX-License-Identifier: MIT
// Boards put in order by hand: renamed, moved, and the copies on a board moved.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../src/model.js';

const copy = id => ({id, kind: 'text', text: id, hash: `h-${id}`, createdAt: 0});
const state = () => ({items: [], boards: [
    {id: 'fav', name: 'Favoris', items: [copy('a'), copy('b'), copy('c')]},
    {id: 'work', name: 'Work', items: []},
    {id: 'saved', name: 'type:link', items: [], query: 'type:link'},
]});

test('a board is renamed; an empty name changes nothing', () => {
    assert.equal(M.renameBoard(state(), 'work', '  Clients ').boards[1].name, 'Clients');
    const s = state();
    assert.equal(M.renameBoard(s, 'work', '  '), s);
});

test('a board moves one place left or right, and stays put at either end', () => {
    assert.deepEqual(M.moveBoard(state(), 'work', -1).boards.map(b => b.id), ['work', 'fav', 'saved']);
    assert.deepEqual(M.moveBoard(state(), 'work', 1).boards.map(b => b.id), ['fav', 'saved', 'work']);
    const s = state();
    assert.equal(M.moveBoard(s, 'fav', -1), s);
    assert.equal(M.moveBoard(s, 'saved', 1), s);
});

test('a copy on a board moves one place up or down, and stays put at either end', () => {
    assert.deepEqual(M.moveInBoard(state(), 'fav', 'c', -1).boards[0].items.map(i => i.id), ['a', 'c', 'b']);
    assert.deepEqual(M.moveInBoard(state(), 'fav', 'a', 1).boards[0].items.map(i => i.id), ['b', 'a', 'c']);
    const s = state();
    assert.equal(M.moveInBoard(s, 'fav', 'a', -1), s);
    assert.equal(M.moveInBoard(s, 'fav', 'c', 1), s);
});
