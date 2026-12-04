// SPDX-License-Identifier: MIT
// Pastille Next: what the shared core does for every platform.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../src/model.js';
import {parseQuery, matchesQuery, describeFilters, toggleKind} from '../src/query.js';
import {rankByUse} from '../src/search.js';
import {looksSecret, looksOneTime} from '../src/secrets.js';
import {prune, ONE_TIME_TTL_MS} from '../src/retention.js';
import {joinForPaste} from '../src/tidy.js';

const item = (id, over = {}) => ({id, kind: 'text', text: id, hash: id, createdAt: 0, ...over});
const MIN = 60_000;
const DAY = 86_400_000;

test('PAS-46: copying the same text again counts it instead of adding a row', () => {
    let s = M.emptyState();
    s = M.addItem(s, item('a', {createdAt: 1}), 10);
    s = M.addItem(s, item('b', {createdAt: 2}), 10);
    s = M.addItem(s, {...item('a2', {createdAt: 3}), hash: 'a'}, 10);
    assert.equal(s.items.length, 2);
    assert.equal(s.items[0].id, 'a', 'the first id is kept');
    assert.equal(s.items[0].copies, 2);
    assert.equal(s.items[1].copies, undefined);
});

test('PAS-59: a paste is recorded and ranks the copy by use and recency', () => {
    const now = 100 * DAY;
    let s = {...M.emptyState(), items: [item('new', {createdAt: now - MIN}), item('used', {createdAt: now - 30 * DAY})]};
    for (let i = 0; i < 5; i++)
        s = M.recordPaste(s, 'used', now - (4 - i) * MIN);
    const used = s.items.find(i => i.id === 'used');
    assert.equal(used.uses, 5);
    assert.equal(used.usedAt, now);
    assert.deepEqual(rankByUse(s.items, now).map(i => i.id), ['used', 'new']);
    const old = [item('x', {createdAt: now - MIN}), item('y', {uses: 1, usedAt: now - 90 * DAY, createdAt: now - 90 * DAY})];
    assert.deepEqual(rankByUse(old, now).map(i => i.id), ['x', 'y'], 'one old paste does not beat a fresh copy');
    assert.deepEqual(rankByUse([item('p'), item('q')], now).map(i => i.id), ['p', 'q'], 'ties keep their order');
});

test('PAS-60: one filter grammar for app, type and day; the rest is searched', () => {
    const monday = new Date(2026, 10, 23, 15).getTime(); // Monday 23 November 2026
    const q = parseQuery('facture app:Mail type:lien hier', monday);
    assert.equal(q.words, 'facture');
    assert.equal(q.app, 'mail');
    assert.equal(q.kind, 'link');
    assert.equal(q.from, new Date(2026, 10, 22).getTime());
    assert.equal(q.to, new Date(2026, 10, 23).getTime());
    assert.equal(parseQuery('yesterday', monday).from, q.from);
    const fri = parseQuery('vendredi', monday);
    assert.equal(fri.from, new Date(2026, 10, 20).getTime());
    assert.equal(parseQuery('lundi', monday).from, new Date(2026, 10, 23).getTime(), 'today is that weekday');
    assert.equal(parseQuery('today', monday).to, new Date(2026, 10, 24).getTime());
    assert.equal(parseQuery('type:image', monday).kind, 'image');
    assert.equal(parseQuery('type:fichiers', monday).kind, 'file');
    assert.equal(parseQuery('type:couleur', monday).kind, 'colour');
    assert.equal(parseQuery('type:nope', monday).kind, null, 'an unknown type filters nothing');
    const literal = parseQuery('"hier soir"', monday);
    assert.equal(literal.words, 'hier soir', 'quotes search the words themselves');
    assert.equal(literal.from, null);
});

test('PAS-60: matchesQuery applies each filter', () => {
    const now = new Date(2026, 10, 23, 15).getTime();
    const mail = {name: 'Mail', bundle: 'com.apple.mail'};
    const items = [
        item('a', {kind: 'link', text: 'https://x.fr', app: mail, createdAt: now - DAY}),
        item('b', {kind: 'text', text: '#ff0000', createdAt: now}),
        item('c', {kind: 'text', text: 'hello', app: mail, createdAt: now}),
    ];
    const only = text => items.filter(i => matchesQuery(i, parseQuery(text, now))).map(i => i.id);
    assert.deepEqual(only('app:mail'), ['a', 'c']);
    assert.deepEqual(only('type:link'), ['a']);
    assert.deepEqual(only('type:colour'), ['b']);
    assert.deepEqual(only('hier'), ['a']);
    assert.deepEqual(only('today app:mail'), ['c']);
});

test('PAS-60: the filters read back as pastilles, each with the text that removes it', () => {
    const now = new Date(2026, 10, 23, 15).getTime();
    const chips = describeFilters('facture app:Mail hier', now);
    assert.deepEqual(chips.map(c => c.token), ['app:Mail', 'hier']);
    assert.deepEqual(chips.map(c => c.type), ['app', 'day']);
    assert.equal(chips[0].without, 'facture hier');
});

test('TASK-21: one gesture sets a type filter, replaces another one, and takes it off again', () => {
    assert.equal(toggleKind('', 'image'), 'type:image');
    assert.equal(toggleKind('facture app:Mail', 'link'), 'facture app:Mail type:link');
    assert.equal(toggleKind('facture type:lien', 'image'), 'facture type:image', 'one type at a time');
    assert.equal(toggleKind('facture type:lien', 'link'), 'facture', 'the same type again takes it off');
    assert.equal(toggleKind('"type:image"', 'image'), '"type:image" type:image', 'quoted words are not a filter');
    assert.deepEqual(describeFilters(toggleKind('', 'file')).map(c => [c.token, c.type]), [['type:file', 'kind']]);
});

test('PAS-52: a one-time code is forgotten two minutes after it was copied', () => {
    assert.ok(looksOneTime('482913'));
    assert.ok(looksOneTime('482 913'));
    assert.ok(looksOneTime('482-913'));
    assert.ok(!looksOneTime('2026'), 'a year is not a code');
    assert.ok(!looksOneTime('75011'), 'a postal code is not a code');
    assert.ok(!looksOneTime('12345678'));
    assert.ok(!looksOneTime('total 4829 €'));
    const now = 10 * DAY;
    const s = {items: [item('code', {text: '482913', createdAt: now - ONE_TIME_TTL_MS - 1}), item('fresh', {text: '771204', createdAt: now})]};
    assert.deepEqual(prune(s, {now, keepDays: 0, hideSecrets: true}).items.map(i => i.id), ['fresh']);
    assert.equal(prune(s, {now, keepDays: 0, hideSecrets: false}).items.length, 2, 'only when secrets are hidden');
    const kept = {items: [item('k', {text: '482913', starred: true, createdAt: 0})]};
    assert.equal(prune(kept, {now, keepDays: 0, hideSecrets: true}).items.length, 1);
});

test('PAS-52: a one-time code is forgotten once pasted', () => {
    const s = {...M.emptyState(), items: [item('code', {text: '482913'}), item('t', {text: 'hello'})]};
    assert.deepEqual(M.recordPaste(s, 'code', 5).items.map(i => i.id), ['t']);
    assert.equal(M.recordPaste(s, 'code', 5, {forgetOneTime: false}).items.length, 2, 'unless secrets are shown');
});

test('PAS-54: IBAN, card and French social security numbers are hidden like keys', () => {
    assert.ok(looksSecret('FR76 3000 6000 0112 3456 7890 189'));
    assert.ok(looksSecret('FR7630006000011234567890189'));
    assert.ok(!looksSecret('FR76 3000 6000 0112 3456 7890 188'), 'a wrong IBAN check is not an IBAN');
    assert.ok(looksSecret('4539 1488 0343 6467'));
    assert.ok(!looksSecret('4539 1488 0343 6468'), 'Luhn decides');
    assert.ok(looksSecret('1 85 05 78 006 084 91'));
    assert.ok(!looksSecret('1 85 05 78 006 084 92'));
    assert.ok(!looksSecret('Call me at 06 12 34 56 78'));
});

test('PAS-55: forget everything from one app, or from one day; kept copies stay', () => {
    const now = new Date(2026, 10, 23, 15).getTime();
    const notes = {name: 'Notes', bundle: 'com.apple.Notes'};
    const s = {...M.emptyState(), items: [
        item('a', {app: notes, createdAt: now}),
        item('b', {app: notes, createdAt: now - DAY, starred: true}),
        item('c', {createdAt: now - DAY}),
        item('d', {createdAt: now - 2 * DAY}),
    ]};
    assert.deepEqual(M.forgetApp(s, 'com.apple.Notes').items.map(i => i.id), ['b', 'c', 'd']);
    assert.deepEqual(M.forgetDay(s, now - DAY).items.map(i => i.id), ['a', 'b', 'd']);
});

test('PAS-61: a saved search is a board that fills itself from the history', () => {
    const now = new Date(2026, 10, 23, 15).getTime();
    let s = {...M.emptyState(), items: [
        item('a', {text: '#00ff00', app: {name: 'Figma', bundle: 'com.figma.Desktop'}, createdAt: now}),
        item('b', {text: '#ff0000', createdAt: now}),
    ]};
    s = M.addSavedSearch(s, 'sb', 'Figma colours', 'app:figma type:colour');
    const board = s.boards.find(b => b.id === 'sb');
    assert.equal(board.query, 'app:figma type:colour');
    assert.deepEqual(M.boardItems(s, board, now).map(i => i.id), ['a']);
    assert.deepEqual(M.pinToBoard(s, 'sb', item('z'), 'z'), s, 'nothing is pinned by hand to a saved search');
    const plain = s.boards.find(b => b.id === M.DEFAULT_BOARD_ID);
    assert.deepEqual(M.boardItems(s, plain, now), []);
});

test('PAS-42: several copies paste as one block', () => {
    const items = [item('a', {text: 'one'}), item('b', {kind: 'image', text: ''}), item('c', {text: 'two\n'})];
    assert.equal(joinForPaste(items, '\n').text, 'one\ntwo');
    assert.equal(joinForPaste(items, ', ').text, 'one, two');
    const files = [item('f', {kind: 'file', text: 'a', files: ['/a']}), item('g', {kind: 'file', text: 'b', files: ['/b']})];
    assert.deepEqual(joinForPaste(files, '\n').files, ['/a', '/b'], 'files go back together as files');
    const links = [item('l', {kind: 'link', text: 'https://a.fr/?utm_source=x'})];
    assert.equal(joinForPaste(links, '\n').text, 'https://a.fr/', 'each part is tidied');
});
