import {test} from 'node:test';
import assert from 'node:assert/strict';

import {words} from '../src/i18n.ts';
import {previewOf, previewTitle} from '../src/preview.ts';
import type {Item} from '../src/types';

const w = words('en');
const copy = (over: Partial<Item>): Item => ({id: 'a', kind: 'text', text: '', hash: 'h', createdAt: 1, ...over});

test('preview: a text is shown as written, with what its hidden characters spell on top', () => {
    assert.deepEqual(previewOf(copy({text: 'Dear Ana,\nsee you soon'}), w), {type: 'text', text: 'Dear Ana,\nsee you soon'});
    const tag = (c: string) => String.fromCodePoint(0xE0000 + c.codePointAt(0)!);
    const hidden = previewOf(copy({text: `Hello${tag('h')}${tag('i')}`}), w);
    assert.equal(hidden.type, 'text');
    assert.match(hidden.type === 'text' ? hidden.text : '', /Hidden message: “hi”/);
});

test('preview: code is coloured', () => {
    const code = previewOf(copy({kind: 'code', text: 'return 42;'}), w);
    assert.deepEqual(code, {type: 'code', text: 'return 42;', marks: [
        {from: 0, to: 6, token: 'keyword'}, {from: 7, to: 9, token: 'number'},
    ]});
});

test('preview: a colour is shown as a colour, a link with its site', () => {
    assert.deepEqual(previewOf(copy({text: '#ff8800'}), w), {type: 'colour', colour: '#ff8800'});
    assert.deepEqual(previewOf(copy({kind: 'link', text: 'https://www.example.org/a?b=1'}), w),
        {type: 'link', url: 'https://www.example.org/a?b=1', site: 'example.org'});
    assert.deepEqual(previewOf(copy({kind: 'link', text: 'mailto:ana@example.org'}), w),
        {type: 'link', url: 'mailto:ana@example.org', site: 'ana@example.org'});
});

test('preview: an image shows itself, its own or the image file copied', () => {
    assert.deepEqual(previewOf(copy({kind: 'image', imagePath: '/data/a.png'}), w), {type: 'image', path: '/data/a.png'});
    assert.deepEqual(previewOf(copy({kind: 'file', files: ['/Users/me/shot.png']}), w), {type: 'image', path: '/Users/me/shot.png'});
});

test('preview: files are named, with the folder they are in', () => {
    assert.deepEqual(previewOf(copy({kind: 'file', files: ['/Users/me/Documents/report.pdf', '/tmp/notes.txt']}), w), {type: 'file', files: [
        {path: '/Users/me/Documents/report.pdf', name: 'report.pdf', folder: '/Users/me/Documents'},
        {path: '/tmp/notes.txt', name: 'notes.txt', folder: '/tmp'},
    ]});
});

test('preview: its title says when the copy was made and when it was last pasted', () => {
    const now = new Date(2026, 11, 2, 15, 0).getTime();
    const copied = new Date(2026, 10, 28, 9, 12).getTime();
    const pasted = new Date(2026, 11, 2, 14, 30).getTime();
    assert.equal(previewTitle(copy({createdAt: copied}), w, 'en', now), 'Copied Nov 28, 09:12 · never pasted');
    assert.equal(previewTitle(copy({copiedAt: copied, createdAt: pasted, usedAt: pasted, uses: 3}), w, 'en', now),
        'Copied Nov 28, 09:12 · pasted 3 times, last today at 14:30');
    assert.equal(previewTitle(copy({createdAt: pasted, usedAt: pasted, uses: 1}), w, 'en', now),
        'Copied today at 14:30 · pasted today at 14:30');
});

test('preview: with a search typed, the places it found are marked, typos and accents forgiven (TASK-59.5)', () => {
    assert.deepEqual(previewOf(copy({text: 'Réunion budget à Lyon'}), w, 'reunion lyon'),
        {type: 'text', text: 'Réunion budget à Lyon', found: [{from: 0, to: 7}, {from: 17, to: 21}]});
    const code = previewOf(copy({kind: 'code', text: 'return invoice;'}), w, 'invoise type:code');
    assert.deepEqual(code.type === 'code' ? code.found : null, [{from: 7, to: 14}]);
    assert.equal('found' in previewOf(copy({text: 'nothing here'}), w, 'lyon'), false);
});
