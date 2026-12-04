import {test} from 'node:test';
import assert from 'node:assert/strict';

import {words} from '../src/i18n.ts';
import {DEFAULT_SETTINGS, normalizeSettings} from '../src/settings.ts';

test('compact mode: off by default, turned on and off in the settings (TASK-22)', () => {
    assert.equal(DEFAULT_SETTINGS.compact, false);
    assert.equal(normalizeSettings({compact: true}).compact, true);
    assert.equal(normalizeSettings({compact: 'yes'}).compact, false);
    assert.equal(normalizeSettings({}).compact, false);
});

test('compact mode: the setting has its words, in English and in French', () => {
    for (const lang of ['en', 'fr'] as const) {
        const said = words(lang)('settings.compact');
        assert.ok(said && said !== 'settings.compact', lang);
    }
});
