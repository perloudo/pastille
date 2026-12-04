// SPDX-License-Identifier: MIT
// Base64 without the browser: JavaScriptCore and GJS have no btoa/atob in the palette's scope.
// Images travel between the palette and the native sides in it (TASK-38).

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VALUE = new Map([...ALPHABET].map((c, i) => [c, i]));

/** @param {Uint8Array} bytes */
export function toBase64(bytes) {
    const out = [];
    for (let i = 0; i < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
        out.push(ALPHABET[n >> 18], ALPHABET[(n >> 12) & 63],
            i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63] : '=', i + 2 < bytes.length ? ALPHABET[n & 63] : '=');
    }
    return out.join('');
}

/** The bytes of a base64 text; throws on anything else. */
export function fromBase64(text) {
    if (typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text))
        throw new Error('not base64');
    const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
    const out = new Uint8Array((text.length / 4) * 3 - pad);
    let at = 0;
    for (let i = 0; i < text.length; i += 4) {
        const n = (VALUE.get(text[i]) << 18) | (VALUE.get(text[i + 1]) << 12) |
            ((VALUE.get(text[i + 2]) ?? 0) << 6) | (VALUE.get(text[i + 3]) ?? 0);
        for (const byte of [n >> 16, (n >> 8) & 255, n & 255]) if (at < out.length) out[at++] = byte;
    }
    return out;
}
