// SPDX-License-Identifier: MIT
// The palette's stylesheets for GNOME Shell, made from linux/stylesheet.css by linux/theme.js (node).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {COLOURS, lightVariant} from '../theme.js';

const css = readFileSync(new URL('../stylesheet.css', import.meta.url), 'utf8');
const colours = text => [...new Set(text.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? [])];

test('theme: every colour of the dark stylesheet has its light counterpart', () => {
    const missing = colours(css).filter(c => !(c in COLOURS));
    assert.deepEqual(missing, []);
});

test('theme: the light stylesheet has the same rules in the web palette\'s light colours', () => {
    const light = lightVariant(css);
    assert.equal(light.split('{').length, css.split('{').length, 'no rule lost');
    assert.ok(light.includes('background-color: #fbfbfc'), 'the light surface');
    assert.ok(!light.includes('#1d1c23;\n    color: #ecebf2'), 'not the dark surface');
    for (const dark of ['#ecebf2', '#8b85ff', 'rgba(255, 255, 255, 0.065)'])
        assert.ok(!light.includes(dark), `${dark} is gone`);
});

test('theme: high contrast has rules of its own, on both variants', () => {
    assert.match(css, /\.pastille-palette\.high-contrast\b/);
    assert.match(lightVariant(css), /\.pastille-palette\.high-contrast\b/);
});
