// SPDX-License-Identifier: MIT
// ⌘Z and ⇧⌘Z replay what one gesture changed, backwards or forwards, onto the state as it is now:
// what changed since (a copy made, a text read) stays.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {applyChange} from '../src/change.js';
import * as M from '../src/model.js';

const copy = (id, over = {}) => ({id, kind: 'text', text: id, hash: `h-${id}`, createdAt: 0, ...over});
const withItems = (...ids) => ({...M.emptyState(), items: ids.map(id => copy(id))});
const ids = state => state.items.map(i => i.id);

test('undoing a deletion brings the copy back in its place, and keeps the copies made since', () => {
    const before = withItems('a', 'b', 'c');
    const after = M.removeItems(before, ['b']);
    const now = M.addItem(after, copy('new'));
    assert.deepEqual(ids(applyChange(now, after, before)), ['new', 'a', 'b', 'c']);
});

test('undoing a cleared history brings every copy back, after the copies made since', () => {
    const before = withItems('a', 'b', 'c');
    const after = M.clearHistory(before);
    const now = M.addItem(after, copy('new'));
    assert.deepEqual(ids(applyChange(now, after, before)), ['new', 'a', 'b', 'c']);
});

test('redoing a deletion deletes again, and keeps the copies made since', () => {
    const before = withItems('a', 'b', 'c');
    const after = M.removeItems(before, ['a', 'c']);
    const undone = applyChange(M.addItem(after, copy('new')), after, before);
    assert.deepEqual(ids(applyChange(undone, before, after)), ['new', 'b']);
});

test('undoing an edit brings the earlier text back', () => {
    const before = withItems('a', 'b');
    const after = M.editItem(before, 'a', 'edited', 'h-edited');
    const now = M.addItem(after, copy('new'));
    const undone = applyChange(now, after, before);
    assert.deepEqual(undone.items.map(i => i.text), ['new', 'a', 'b']);
});

test('a deleted copy copied again since is not brought back twice', () => {
    const before = withItems('a', 'b');
    const after = M.removeItems(before, ['a']);
    const now = M.addItem(after, copy('a2', {text: 'a', hash: 'h-a'}));
    assert.deepEqual(ids(applyChange(now, after, before)), ['a2', 'b']);
});

test('undoing a removal from a board puts the copy back in its place on the board', () => {
    let before = withItems('a', 'b', 'c');
    for (const id of ['a', 'b', 'c']) before = M.pinToBoard(before, M.DEFAULT_BOARD_ID, copy(id), `pin-${id}`);
    const after = M.unpinItems(before, M.DEFAULT_BOARD_ID, ['pin-b']);
    const now = M.addItem(after, copy('new'));
    const undone = applyChange(now, after, before);
    assert.deepEqual(undone.boards[0].items.map(i => i.id), ['pin-a', 'pin-b', 'pin-c']);
    assert.deepEqual(ids(undone), ['new', 'a', 'b', 'c']);
});

test('undoing a pin takes the copy off the board, and leaves the copies pinned since', () => {
    const before = withItems('a', 'b');
    const after = M.pinToBoard(before, M.DEFAULT_BOARD_ID, copy('a'), 'pin-a');
    const now = M.pinToBoard(after, M.DEFAULT_BOARD_ID, copy('b'), 'pin-b');
    assert.deepEqual(applyChange(now, after, before).boards[0].items.map(i => i.id), ['pin-b']);
});

test('undoing a removed board brings it back in its place with its copies', () => {
    let before = M.addBoard(M.addBoard(withItems('a'), 'work', 'Work'), 'home', 'Home');
    before = M.pinToBoard(before, 'work', copy('a'), 'pin-a');
    const after = M.removeBoard(before, 'work');
    const undone = applyChange(after, after, before);
    assert.deepEqual(undone.boards.map(b => b.id), [M.DEFAULT_BOARD_ID, 'work', 'home']);
    assert.deepEqual(undone.boards[1].items.map(i => i.id), ['pin-a']);
});

test('undoing a renamed board gives it its earlier name back', () => {
    const before = M.addBoard(withItems('a'), 'work', 'Work');
    const after = {...before, boards: before.boards.map(b => b.id === 'work' ? {...b, name: 'Clients'} : b)};
    assert.equal(applyChange(after, after, before).boards[1].name, 'Work');
});

test('nothing changed: the same state comes back', () => {
    const state = withItems('a');
    assert.equal(applyChange(state, state, state), state);
});

test('a move is replayed as a move: undone, the copy goes back to its place, and the copies made since stay', () => {
    const before = withItems('a', 'b', 'c');
    const after = {...before, items: [before.items[2], before.items[0], before.items[1]]};
    const now = M.addItem(after, copy('new'));
    assert.deepEqual(ids(applyChange(now, after, before)), ['new', 'a', 'b', 'c']);
    assert.deepEqual(ids(applyChange(applyChange(now, after, before), before, after)), ['new', 'c', 'a', 'b']);
});

test('a board moved, or a copy moved on a board, is put back', () => {
    const boards = [{id: 'x', name: 'X', items: [copy('p'), copy('q')]}, {id: 'y', name: 'Y', items: []}];
    const before = {items: [], boards};
    const after = {items: [], boards: [{...boards[0], items: [boards[0].items[1], boards[0].items[0]]}, boards[1]].reverse()};
    const undone = applyChange(after, after, before);
    assert.deepEqual(undone.boards.map(b => b.id), ['x', 'y']);
    assert.deepEqual(undone.boards[0].items.map(i => i.id), ['p', 'q']);
});

test('a gesture that moves nothing leaves the order as it is now', () => {
    const before = withItems('a', 'b', 'c');
    const after = M.removeItems(before, ['b']);
    const now = M.recordPaste(after, 'c', 5);
    assert.deepEqual(ids(applyChange(now, after, before)), ['c', 'a', 'b']);
});
