// SPDX-License-Identifier: MIT
// What the palette's code expects from a browser, given by the native side (`__native`, set by
// Swift before the script runs): timers, console, crypto, and a navigator that says "Mac".
// JavaScriptCore without a web page has none of them.

const native = globalThis.__native;

globalThis.window = globalThis;
globalThis.navigator = {platform: 'MacIntel'};
globalThis.document = {getElementById: () => null, documentElement: {}};

globalThis.console = {
    log: (...a) => native.log(a.map(String).join(' ')),
    error: (...a) => native.log(a.map(String).join(' ')),
    warn: (...a) => native.log(a.map(String).join(' ')),
};

globalThis.setTimeout = (fn, ms = 0, ...args) => native.timer(() => fn(...args), Number(ms) || 0, false);
globalThis.setInterval = (fn, ms = 0, ...args) => native.timer(() => fn(...args), Number(ms) || 0, true);
globalThis.clearTimeout = id => { if (id) native.clearTimer(id); };
globalThis.clearInterval = globalThis.clearTimeout;
globalThis.requestAnimationFrame = fn => globalThis.setTimeout(() => fn(Date.now()), 16);
if (typeof globalThis.queueMicrotask !== 'function')
    globalThis.queueMicrotask = fn => Promise.resolve().then(fn);

/** UTF-8 bytes of a string. */
class TextEncoderLite {
    encode(s) {
        return Uint8Array.from(unescape(encodeURIComponent(String(s))), c => c.charCodeAt(0));
    }
}
if (typeof globalThis.TextEncoder === 'undefined')
    globalThis.TextEncoder = TextEncoderLite;

/** The string of UTF-8 bytes; throws on bytes that are not UTF-8 (a backup opened, TASK-38). */
class TextDecoderLite {
    decode(bytes = new Uint8Array(0)) {
        const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer ?? bytes);
        const parts = [];
        for (let i = 0; i < view.length; i += 8192) parts.push(String.fromCharCode(...view.subarray(i, i + 8192)));
        return decodeURIComponent(escape(parts.join('')));
    }
}
if (typeof globalThis.TextDecoder === 'undefined')
    globalThis.TextDecoder = TextDecoderLite;

globalThis.crypto = {
    randomUUID: () => native.uuid(),
    // The system's random generator (SecRandomCopyBytes): a backup's salt and nonce (TASK-38).
    getRandomValues: array => {
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        bytes.set(native.random(bytes.length));
        return array;
    },
    subtle: {
        digest: async (algorithm, data) => {
            if (algorithm !== 'SHA-256') throw new Error(`unsupported digest ${algorithm}`);
            const hex = native.sha256(Array.from(new Uint8Array(data.buffer ?? data)));
            return Uint8Array.from(hex.match(/../g).map(h => parseInt(h, 16))).buffer;
        },
    },
};
