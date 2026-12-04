// SPDX-License-Identifier: MIT
// A board leaves Pastille as a folder (TASK-37): board.md to read it without Pastille, board.json
// to import it back without loss, and its images beside them.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {boardFolder, boardFromFolder} from '../src/boardfolder.js';

const ITEMS = [
    {id: 'p1', kind: 'text', text: 'Bonjour,\nmerci pour la commande.', hash: 'h1', createdAt: 1, name: 'Merci', uses: 3, usedAt: 9,
        app: {name: 'Mail', bundle: 'com.apple.mail'}, html: '<p>Bonjour</p>', rtf: '{\\rtf1 Bonjour}'},
    {id: 'p2', kind: 'code', text: 'const a = "```";\nreturn a;', hash: 'h2', createdAt: 2},
    {id: 'p3', kind: 'link', text: 'https://example.org/a?b=1', hash: 'h3', createdAt: 3, source: {title: 'Example', url: 'https://example.org'}},
    {id: 'p4', kind: 'image', text: '', hash: 'ab12cd', createdAt: 4, imagePath: '/store/images/ab12cd.png', ocrText: 'Total 42 €'},
    {id: 'p5', kind: 'file', text: 'report.pdf', hash: 'h5', createdAt: 5, files: ['/home/me/report.pdf', '/home/me/a b.txt']},
    {id: 'p6', kind: 'text', text: '#ff8800', hash: 'h6', createdAt: 6},
];
const BOARD = {id: 'b1', name: 'Client: Acme / 2026', items: ITEMS};
const NOW = new Date(2026, 11, 4, 10).getTime();

test('the folder is named after the board and the day, without characters a file system refuses', () => {
    assert.equal(boardFolder(BOARD, NOW).folder, 'Client- Acme - 2026 2026-12-04');
});

test('board.md reads without Pastille: a title, each copy in its form, images beside it', () => {
    const {files} = boardFolder(BOARD, NOW);
    const md = files.find(f => f.name === 'board.md').text;
    assert.match(md, /^# Client: Acme \/ 2026\n/);
    assert.match(md, /## Merci\n\nBonjour,\nmerci pour la commande\./);
    assert.match(md, /````\nconst a = "```";\nreturn a;\n````/, 'a fence longer than any inside the code');
    assert.match(md, /<https:\/\/example\.org\/a\?b=1>/);
    assert.match(md, /!\[Total 42 €\]\(images\/ab12cd\.png\)/);
    assert.match(md, /- \/home\/me\/report\.pdf\n- \/home\/me\/a b\.txt/);
    assert.match(md, /`#ff8800`/);
});

test('the images go beside the files, each under its hash', () => {
    assert.deepEqual(boardFolder(BOARD, NOW).images, [{name: 'images/ab12cd.png', path: '/store/images/ab12cd.png'}]);
});

test('board.json imports back without loss: every field but the ids and where images are stored', () => {
    const {files} = boardFolder(BOARD, NOW);
    const json = files.find(f => f.name === 'board.json').text;
    let n = 0;
    const state = {items: [], boards: [{id: 'fav', name: 'Favourites', items: []}]};
    const back = boardFromFolder(state, json, {'images/ab12cd.png': '/new/store/ab12cd.png'}, () => `new${n++}`);
    assert.equal(back.boards.length, 2);
    const board = back.boards[1];
    assert.equal(board.name, BOARD.name);
    const strip = ({id: _i, imagePath: _p, ...rest}) => rest;
    assert.deepEqual(board.items.map(strip), ITEMS.map(strip));
    assert.equal(board.items[3].imagePath, '/new/store/ab12cd.png');
    assert.ok(board.items.every(i => i.id.startsWith('new')));
});

test('an image missing from the folder leaves its copy without an image, the rest imports', () => {
    const json = boardFolder(BOARD, NOW).files.find(f => f.name === 'board.json').text;
    const back = boardFromFolder({items: [], boards: []}, json, {}, () => 'x');
    assert.equal(back.boards[0].items.length, ITEMS.length);
    assert.equal(back.boards[0].items[3].imagePath, undefined);
});

test('a file that is not a board, or a damaged one, is refused', () => {
    const state = {items: [], boards: []};
    assert.throws(() => boardFromFolder(state, '{not json', {}, () => 'x'), /board/i);
    assert.throws(() => boardFromFolder(state, '{"format":"other"}', {}, () => 'x'), /board/i);
    assert.throws(() => boardFromFolder(state, JSON.stringify({format: 'pastille-board', version: 1, name: 'x', items: [{kind: 'bad'}]}), {}, () => 'x'), /board/i);
    assert.throws(() => boardFromFolder(state, JSON.stringify({format: 'pastille-board', version: 1, name: 'x',
        items: [{kind: 'image', text: '', hash: 'h', image: '../../etc/passwd'}]}), {}, () => 'x'), /board/i);
});
