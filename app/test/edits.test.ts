import {test} from 'node:test';
import assert from 'node:assert/strict';

import {EDIT_PAUSE_MS, editHistory, redoEdit, typed, undoEdit} from '../src/edits.ts';
import {command, type Context, type Press} from '../src/keys.ts';

test('edits: ⌘Z goes back a burst of typing at a time, ⇧⌘Z comes forward again', () => {
    let h = editHistory('hello');
    h = typed(h, 'hello w', 0);
    h = typed(h, 'hello wo', 100);
    h = typed(h, 'hello world', 200);
    h = typed(h, 'hello world!', 200 + EDIT_PAUSE_MS);
    let [text, back] = undoEdit(h);
    assert.equal(text, 'hello world');
    [text, back] = undoEdit(back);
    assert.equal(text, 'hello', 'the first burst goes back as one');
    assert.equal(undoEdit(back)[0], null, 'nothing before the copy as it was');
    let [again, fwd] = redoEdit(back);
    assert.equal(again, 'hello world');
    [again, fwd] = redoEdit(fwd);
    assert.equal(again, 'hello world!');
    assert.equal(redoEdit(fwd)[0], null);
});

test('edits: typing after an undo forgets what could be redone', () => {
    const h = typed(typed(editHistory('a'), 'ab', 0), 'abc', EDIT_PAUSE_MS);
    const [, back] = undoEdit(h);
    const next = typed(back, 'abX', EDIT_PAUSE_MS * 1.5);
    assert.equal(redoEdit(next)[0], null);
    assert.equal(undoEdit(next)[0], 'ab');
});

test('edits: the same text again is not a step', () => {
    const h = typed(editHistory('a'), 'a', EDIT_PAUSE_MS * 3);
    assert.equal(undoEdit(h)[0], null);
});

const ctx = (over: Partial<Context> = {}): Context => ({
    typingElsewhere: false, queryEmpty: true, queryTextSelected: false, queryAllSelected: false,
    hasMarks: false, overlay: null, overlayQueryEmpty: true, canUndo: true, canRedo: true, onBoards: false, ...over,
});
const cmd = (key: string, over: Partial<Press> = {}): Press => ({key, meta: true, ctrl: false, alt: false, shift: false, ...over});

test('edits: in the editor, ⌘Z and ⇧⌘Z are the text\'s, never the history\'s', () => {
    assert.deepEqual(command(cmd('z'), ctx({overlay: 'edit'})), {kind: 'editUndo'});
    assert.deepEqual(command(cmd('Z', {shift: true}), ctx({overlay: 'edit'})), {kind: 'editRedo'});
    assert.deepEqual(command(cmd('z'), ctx()), {kind: 'undo'});
});
