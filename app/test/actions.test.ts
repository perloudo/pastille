import {test} from 'node:test';
import assert from 'node:assert/strict';

import {actionsFor, filterActions, type Situation} from '../src/actions.ts';
import {words} from '../src/i18n.ts';
import {ALT, IS_MAC} from '../src/platform.ts';
import type {Item} from '../src/types';

const copy = (id: string, over: Partial<Item> = {}): Item =>
    ({id, kind: 'text', text: id, hash: `h-${id}`, createdAt: 1, ...over});

/** What ⌘K opens on (the rare actions wait to be typed) with `copies` selected in the history. */
function shown(copies: Item[], over: Partial<Situation> = {}): string[] {
    const s: Situation = {
        copies, tab: 'history', query: '', isFavourite: () => false, isExcluded: () => false,
        savedSearch: false, boardName: 'Favorites', boardCount: 1, listed: copies.length, historySize: copies.length,
        undo: null, redo: null, paused: false, ...over,
    };
    return filterActions(actionsFor(s, words('en')), '').map(a => a.id);
}

/** What ⌘K ends with when copies are listed, whatever is selected. */
const PALETTE = ['all', 'pause-1h', 'settings', 'help'];
const ANY_ONE = ['copy', 'pin', 'pinGroup', 'preview'];

test('actions: a text, a link and some code can be pasted original and edited', () => {
    for (const kind of ['text', 'link', 'code'] as const)
        assert.deepEqual(shown([copy('a', {kind})]), ['paste', 'original', ...ANY_ONE, 'edit', 'delete', ...PALETTE], kind);
});

test('actions: an image offers its read text right after Paste, and neither the original text nor an editor', () => {
    const image = copy('a', {kind: 'image', imagePath: '/tmp/a.png', text: ''});
    assert.deepEqual(shown([{...image, ocrText: 'Invoice 118'}]), ['paste', 'pasteRead', ...ANY_ONE, 'delete', ...PALETTE]);
    assert.deepEqual(shown([image]), ['paste', ...ANY_ONE, 'delete', ...PALETTE], 'nothing read, nothing to paste as text');
});

test('actions: a file is pasted as a file, never edited; an image file is an image too', () => {
    const file = copy('a', {kind: 'file', files: ['/Users/me/report.pdf']});
    assert.deepEqual(shown([file]), ['paste', ...ANY_ONE, 'delete', ...PALETTE]);
    const shot = copy('b', {kind: 'file', files: ['/Users/me/shot.png'], ocrText: 'Total'});
    assert.deepEqual(shown([shot]), ['paste', 'pasteRead', ...ANY_ONE, 'delete', ...PALETTE]);
});

test('actions: several texts are joined or pasted one by one; what takes one copy is gone', () => {
    assert.deepEqual(shown([copy('a'), copy('b')]), ['joined', 'oneByOne', 'joinedComma', 'pin', 'pinGroup', 'delete', ...PALETTE]);
});

test('actions: several files are joined as files, several images only one by one', () => {
    const file = (id: string) => copy(id, {kind: 'file', files: [`/Users/me/${id}.pdf`]});
    assert.deepEqual(shown([file('a'), file('b')]), ['joined', 'oneByOne', 'pin', 'pinGroup', 'delete', ...PALETTE]);
    const image = (id: string) => copy(id, {kind: 'image', imagePath: `/tmp/${id}.png`, text: ''});
    assert.deepEqual(shown([image('a'), image('b')]), ['oneByOne', 'pin', 'pinGroup', 'delete', ...PALETTE]);
    assert.deepEqual(shown([copy('a'), image('b')]), ['oneByOne', 'pin', 'pinGroup', 'delete', ...PALETTE], 'a mix is not joined');
});

test('actions: a copy from an app offers its source and to keep nothing more from it, until excluded', () => {
    const mail = copy('a', {app: {name: 'Mail', bundle: 'com.apple.mail'}});
    assert.deepEqual(shown([mail]).filter(id => id === 'openSource' || id === 'exclude'), ['openSource', 'exclude']);
    assert.deepEqual(shown([mail], {isExcluded: b => b === 'com.apple.mail'}).filter(id => id === 'exclude'), []);
});

test('actions: with no copy, only what concerns the palette', () => {
    assert.deepEqual(shown([]), ['pause-1h', 'settings', 'help']);
});

test('actions: the rare and destructive ones wait to be typed', () => {
    const s: Situation = {
        copies: [copy('a')], tab: 'history', query: '', isFavourite: () => false, isExcluded: () => false,
        savedSearch: false, boardName: 'Favorites', boardCount: 1, listed: 1, historySize: 1, undo: null, redo: null, paused: false,
    };
    const all = actionsFor(s, words('en'));
    assert.deepEqual(filterActions(all, 'forget').map(a => a.id), ['forgetDay']);
    assert.deepEqual(filterActions(all, 'clear hist').map(a => a.id), ['clear']);
});

test('actions: pasting as plain text is found by those words, in English and in French, with ⌥↵', () => {
    const s: Situation = {
        copies: [copy('a', {html: '<b>a</b>'})], tab: 'history', query: '', isFavourite: () => false, isExcluded: () => false,
        savedSearch: false, boardName: 'Favorites', boardCount: 1, listed: 1, historySize: 1, undo: null, redo: null, paused: false,
    };
    const en = filterActions(actionsFor(s, words('en')), 'plain text');
    assert.deepEqual(en.map(a => [a.id, a.keys]), [['original', `${ALT}↵`]]);
    assert.deepEqual(filterActions(actionsFor(s, words('fr')), 'texte brut').map(a => a.id), ['original']);
    assert.deepEqual(filterActions(actionsFor(s, words('en')), 'original').map(a => a.id), ['original'], 'its old name still finds it');
});

test('actions: each quick filter is found by its type, with its shortcut, and offers to come off once set', () => {
    const s: Situation = {
        copies: [copy('a')], tab: 'history', query: '', isFavourite: () => false, isExcluded: () => false,
        savedSearch: false, boardName: 'Favorites', boardCount: 1, listed: 1, historySize: 1, undo: null, redo: null, paused: false,
    };
    const mod = IS_MAC ? '⌥⌘' : 'Ctrl+Alt+';
    const found = (query: string, situation = s) => filterActions(actionsFor(situation, words('en')), query).map(a => [a.id, a.label, a.keys]);
    assert.deepEqual(found('images'), [['filter-image', 'Only images', `${mod}1`]]);
    assert.deepEqual(found('only').map(([id]) => id), ['filter-image', 'filter-text', 'filter-link', 'filter-file']);
    assert.deepEqual(filterActions(actionsFor(s, words('fr')), 'liens').map(a => [a.id, a.label]), [['filter-link', 'Seulement les liens']]);
    assert.deepEqual(found('links', {...s, query: 'invoice type:link'}), [['filter-link', 'Show every type, not only links', `${mod}3`]]);
    assert.ok(!filterActions(actionsFor(s, words('en')), '').some(a => a.id.startsWith('filter-')), 'they wait to be typed');
});
