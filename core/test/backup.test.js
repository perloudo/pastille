// SPDX-License-Identifier: MIT
// A backup (TASK-38): one .pastille file, sealed with a key the password gives through scrypt, with
// ChaCha20-Poly1305 as the history is. It brings back the history, the boards and the settings; a
// damaged file or a wrong password is refused, and nothing is changed.
import {test} from 'node:test';
import assert from 'node:assert/strict';

import {BACKUP_COST, BackupError, openBackup, sealBackup} from '../src/backup.js';

const FAST = {logN: 10};
const PAYLOAD = {
    state: {
        items: [{id: 'a', kind: 'text', text: 'Bonjour Hélène', hash: 'h1', createdAt: 1},
            {id: 'b', kind: 'image', text: '', hash: 'h2', createdAt: 2, imagePath: '/store/images/h2.png'}],
        boards: [{id: 'favoris', name: 'Favorites', items: [{id: 'p', kind: 'code', text: 'SELECT 1', hash: 'h3', createdAt: 3}]}],
    },
    settings: {lang: 'fr', rankByUse: true},
    images: {'/store/images/h2.png': Uint8Array.from([137, 80, 78, 71, 1, 2, 3])},
};

const rejection = async (promise, code) => {
    await assert.rejects(promise, e => e instanceof BackupError && e.code === code, `expected ${code}`);
};

test('a backup opens with its password and brings back the history, the boards, the settings and the images', async () => {
    const file = await sealBackup(PAYLOAD, 'correct horse', FAST);
    const back = await openBackup(file, 'correct horse');
    assert.deepEqual(back.state, PAYLOAD.state);
    assert.deepEqual(back.settings, PAYLOAD.settings);
    assert.deepEqual([...back.images['/store/images/h2.png']], [...PAYLOAD.images['/store/images/h2.png']]);
});

test('nothing of the history is readable in the file', async () => {
    const file = await sealBackup(PAYLOAD, 'correct horse', FAST);
    const text = new TextDecoder('latin1').decode(file);
    assert.ok(!text.includes('Bonjour') && !text.includes('SELECT') && !text.includes('Favorites'));
});

test('each backup has its own salt and nonce: the same history and password never give the same file', async () => {
    const [a, b] = [await sealBackup(PAYLOAD, 'pw', FAST), await sealBackup(PAYLOAD, 'pw', FAST)];
    assert.notDeepEqual(a.subarray(0, 48), b.subarray(0, 48));
});

test('the key comes from scrypt with sound parameters, written in the header', async () => {
    assert.deepEqual(BACKUP_COST, {logN: 17, r: 8, p: 1});
    const file = await sealBackup(PAYLOAD, 'pw');
    assert.equal(new TextDecoder().decode(file.subarray(0, 16)), 'PASTILLE-BACKUP\n');
    assert.deepEqual([...file.subarray(16, 20)], [1, 17, 8, 1]);
});

test('a wrong password is refused', async () => {
    await rejection(openBackup(await sealBackup(PAYLOAD, 'right', FAST), 'wrong'), 'password');
});

test('a damaged file is refused: a byte changed anywhere, cut short, or not a backup', async () => {
    const file = await sealBackup(PAYLOAD, 'pw', FAST);
    for (const at of [20, 40, 60, file.length - 1]) {
        const damaged = Uint8Array.from(file);
        damaged[at] ^= 1;
        await assert.rejects(openBackup(damaged, 'pw'), BackupError, `byte ${at}`);
    }
    await rejection(openBackup(file.subarray(0, 40), 'pw'), 'damaged');
    await rejection(openBackup(new TextEncoder().encode('{"items":[]}'), 'pw'), 'damaged');
});

test('a header asking for a cost out of bounds is refused before any work', async () => {
    const file = await sealBackup(PAYLOAD, 'pw', FAST);
    const greedy = Uint8Array.from(file);
    greedy[17] = 30;
    await rejection(openBackup(greedy, 'pw'), 'damaged');
});

test('a backup whose content is not a history is refused, even with the right password', async () => {
    const odd = await sealBackup({state: {items: 'nope', boards: []}, settings: {}, images: {}}, 'pw', FAST);
    await rejection(openBackup(odd, 'pw'), 'damaged');
});

test('base64 of any bytes comes back as they were, and anything else is refused', async () => {
    const {fromBase64, toBase64} = await import('../src/base64.js');
    for (const n of [0, 1, 2, 3, 4, 5, 255, 256, 1000]) {
        const bytes = Uint8Array.from({length: n}, (_, i) => (i * 37 + n) & 255);
        assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'));
        assert.deepEqual([...fromBase64(toBase64(bytes))], [...bytes]);
    }
    assert.throws(() => fromBase64('abc'), /base64/);
    assert.throws(() => fromBase64('ab!d'), /base64/);
});
