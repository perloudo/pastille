// SPDX-License-Identifier: MIT
// A backup of Pastille (TASK-38): one .pastille file holding the history, the boards, the settings
// and the images, sealed with a key the password gives. The key comes from scrypt (@noble/hashes,
// N = 2^17, r = 8, p = 1, a random 16-byte salt), the seal is ChaCha20-Poly1305 (@noble/ciphers),
// as the history's. The header is authenticated with the content: a byte changed anywhere, or a
// wrong password, and the file does not open. Nothing here writes anything: the caller replaces
// the history only once a backup has opened and been checked.
//
// Layout: "PASTILLE-BACKUP\n" | version (1) | log2 N | r | p | salt (16) | nonce (12) | sealed JSON

import {chacha20poly1305} from '@noble/ciphers/chacha.js';
import {scrypt} from '@noble/hashes/scrypt.js';

import {fromBase64, toBase64} from './base64.js';

const MAGIC = new TextEncoder().encode('PASTILLE-BACKUP\n');
const VERSION = 1;
const SALT = 16;
const NONCE = 12;
const HEADER = MAGIC.length + 4 + SALT + NONCE;
const TAG = 16;
const FORMAT = 'pastille-backup';

/** What a backup costs to open by guessing passwords: OWASP's scrypt parameters. */
export const BACKUP_COST = Object.freeze({logN: 17, r: 8, p: 1});

/** Why a backup was refused: `password` (wrong, or the file damaged past its header) or `damaged`. */
export class BackupError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));

function keyOf(password, salt, {logN, r, p}) {
    // In one go, never yielding to the main loop (about a second): GJS 1.80 drops a timer that falls
    // during the sweep of scrypt's 128 MB, and a derivation awaiting it would never end.
    return scrypt(password.normalize('NFC'), salt, {N: 2 ** logN, r, p, dkLen: 32});
}

/**
 * The backup file of `payload`: {state: {items, boards}, settings, images: {path: PNG bytes}}.
 * @param {{logN?: number}} [cost] a lower cost, for tests only
 */
export async function sealBackup(payload, password, cost = {}, random = randomBytes) {
    const params = {...BACKUP_COST, ...cost};
    const header = new Uint8Array(HEADER);
    header.set(MAGIC, 0);
    header.set([VERSION, params.logN, params.r, params.p], MAGIC.length);
    header.set(random(SALT), MAGIC.length + 4);
    header.set(random(NONCE), MAGIC.length + 4 + SALT);
    const images = Object.fromEntries(Object.entries(payload.images ?? {}).map(([path, png]) => [path, toBase64(png)]));
    const json = JSON.stringify({format: FORMAT, version: VERSION, state: payload.state, settings: payload.settings, images});
    const key = await keyOf(password, header.subarray(MAGIC.length + 4, MAGIC.length + 4 + SALT), params);
    const sealed = chacha20poly1305(key, header.subarray(HEADER - NONCE), header).encrypt(new TextEncoder().encode(json));
    const out = new Uint8Array(HEADER + sealed.length);
    out.set(header, 0);
    out.set(sealed, HEADER);
    return out;
}

function readHeader(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < HEADER + TAG || !MAGIC.every((b, i) => bytes[i] === b))
        throw new BackupError('damaged', 'not a Pastille backup');
    const [version, logN, r, p] = bytes.subarray(MAGIC.length, MAGIC.length + 4);
    // Bounds before any work: a crafted header must not make scrypt take gigabytes or hours.
    if (version !== VERSION || logN < 10 || logN > 20 || r < 1 || r > 16 || p < 1 || p > 4)
        throw new BackupError('damaged', 'unknown backup version or parameters');
    return {logN, r, p};
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCopy = c => isObject(c) && typeof c.id === 'string' && typeof c.kind === 'string' && typeof c.hash === 'string';

/** The content of an opened backup, checked: a history, boards, settings and images. */
function checked(json) {
    let data;
    try {
        data = JSON.parse(new TextDecoder().decode(json));
    } catch {
        throw new BackupError('damaged', 'the backup content is not readable');
    }
    const state = data?.state;
    if (!isObject(data) || data.format !== FORMAT || data.version !== VERSION || !isObject(state) ||
        !Array.isArray(state.items) || !state.items.every(isCopy) || !Array.isArray(state.boards) ||
        !state.boards.every(b => isObject(b) && typeof b.id === 'string' && typeof b.name === 'string' &&
            (b.items === undefined || (Array.isArray(b.items) && b.items.every(isCopy)))) ||
        !isObject(data.settings) || !isObject(data.images) || !Object.values(data.images).every(v => typeof v === 'string'))
        throw new BackupError('damaged', 'the backup holds no history');
    let images;
    try {
        images = Object.fromEntries(Object.entries(data.images).map(([path, b64]) => [path, fromBase64(b64)]));
    } catch {
        throw new BackupError('damaged', 'an image of the backup is damaged');
    }
    return {state: {items: state.items, boards: state.boards}, settings: data.settings, images};
}

/** The backup's content, once its password has opened it and it has been checked; throws a BackupError otherwise. */
export async function openBackup(bytes, password) {
    const params = readHeader(bytes);
    const header = bytes.subarray(0, HEADER);
    const key = await keyOf(password, header.subarray(MAGIC.length + 4, MAGIC.length + 4 + SALT), params);
    let json;
    try {
        json = chacha20poly1305(key, header.subarray(HEADER - NONCE), header).decrypt(bytes.subarray(HEADER));
    } catch {
        throw new BackupError('password', 'wrong password, or a damaged backup');
    }
    return checked(json);
}
