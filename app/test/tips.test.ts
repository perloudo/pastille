import {test} from 'node:test';
import assert from 'node:assert/strict';

import {SUGGEST_AFTER} from '../src/entries.ts';
import {words} from '../src/i18n.ts';
import {DEFAULT_SETTINGS, normalizeSettings} from '../src/settings.ts';
import {TIP_RULES, nextTip, seeing, type TipSituation} from '../src/tips.ts';
import type {Item} from '../src/types';

const copy = (over: Partial<Item> = {}): Item => ({id: 'a', kind: 'text', text: 'a', hash: 'h', createdAt: 1, ...over});
const at = (over: Partial<TipSituation> = {}): TipSituation =>
    ({top: copy(), historySize: 1, favouriteHashes: new Set(), ...over});

test('tips: the first opening names ⌘K, and each tip is given once', () => {
    assert.equal(nextTip([], at()), 'tip.actions');
    assert.equal(nextTip(['tip.actions'], at()), null, 'nothing else applies to one plain copy');
    assert.deepEqual(seeing(['tip.actions'], 'tip.actions'), ['tip.actions'], 'seen once is enough');
    assert.deepEqual(seeing(['tip.actions'], 'tip.original'), ['tip.actions', 'tip.original']);
});

test('tips: a tip waits until it applies to what is on screen', () => {
    const seen = ['tip.actions'];
    assert.equal(nextTip(seen, at({top: copy({html: '<b>a</b>'})})), 'tip.original', 'formatting to drop');
    assert.equal(nextTip(seen, at({top: copy({source: {url: 'https://a.example'}})})), 'tip.source', 'a page to go back to');
    assert.equal(nextTip(seen, at({top: copy({text: 'x'.repeat(400)})})), 'tip.preview', 'more than the row shows');
    assert.equal(nextTip(seen, at({historySize: 2})), 'tip.join', 'two copies to join');
    assert.equal(nextTip(seen, at({top: copy({uses: SUGGEST_AFTER})})), 'favourite', 'pasted again and again');
    assert.equal(nextTip(seen, at({top: copy({uses: SUGGEST_AFTER}), favouriteHashes: new Set(['h'])})), null, 'already a favourite');
});

test('tips: when several apply, the one about this copy comes before the general ones', () => {
    const seen = ['tip.actions'];
    assert.equal(nextTip(seen, at({top: copy({html: '<b>a</b>'}), historySize: 50})), 'tip.original');
    assert.equal(nextTip([...seen, 'tip.join'], at({historySize: 50})), 'tip.number');
});

test('tips: every rule has its words, in English and in French', () => {
    for (const lang of ['en', 'fr'] as const) {
        const w = words(lang);
        for (const rule of TIP_RULES) if (rule.id !== 'favourite') assert.ok(w(rule.id, {mod: '⌘', alt: '⌥'}).length > 0, rule.id);
    }
});

test('tips: on by default, turned off in the settings, and what was seen is kept', () => {
    assert.equal(DEFAULT_SETTINGS.tips, true);
    assert.deepEqual(DEFAULT_SETTINGS.tipsSeen, []);
    const s = normalizeSettings({tips: false, tipsSeen: ['tip.actions', 3, 'tip.actions', 'tip.join']});
    assert.equal(s.tips, false);
    assert.deepEqual(s.tipsSeen, ['tip.actions', 'tip.join']);
});
