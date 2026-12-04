// What jsc-shims.js gives JavaScriptCore, which has no web page: run here in a context as bare as
// JavaScriptCore's, with a fake native side.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createContext, runInContext} from 'node:vm';

function bareContext() {
    const context = createContext({__native: {random: n => Array.from({length: n}, (_, i) => (i * 7 + 3) & 255), log: () => {}}});
    runInContext('delete globalThis.TextEncoder; delete globalThis.TextDecoder;', context);
    runInContext(readFileSync(join(import.meta.dirname, '../jsc-shims.js'), 'utf8'), context);
    return context;
}

test('text comes back from its UTF-8 bytes as it was, and bytes that are not UTF-8 are refused (TASK-38)', () => {
    const context = bareContext();
    const text = `Réunion à Lyon 🍐 ${'x'.repeat(100_000)} 東京`;
    assert.equal(runInContext(`new TextDecoder().decode(new TextEncoder().encode(${JSON.stringify(text)}))`, context), text);
    assert.equal(runInContext('new TextDecoder().decode(new TextEncoder().encode("").subarray(0))', context), '');
    assert.throws(() => runInContext('new TextDecoder().decode(Uint8Array.of(0xc3, 0x28))', context));
});

test('random bytes come from the native side (TASK-38)', () => {
    const context = bareContext();
    assert.deepEqual([...runInContext('crypto.getRandomValues(new Uint8Array(4))', context)], [3, 10, 17, 24]);
});
