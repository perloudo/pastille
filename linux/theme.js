// SPDX-License-Identifier: MIT
// The palette's light stylesheet, made from the dark one (linux/stylesheet.css) by linux/build.sh:
// each dark colour becomes the web palette's light one (app/src/styles.css). GNOME Shell loads
// stylesheet-dark.css or stylesheet-light.css as the system's style asks, and loads the other when
// it changes, with no restart. Run by node at build time, never by the shell.
//   node linux/theme.js linux/stylesheet.css <out dir>

import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

/** Each colour of the dark stylesheet, and the one it is in the light stylesheet. */
export const COLOURS = {
    '#1d1c23': '#fbfbfc',
    '#ecebf2': '#1c1b22',
    '#a09eaf': '#6b6978',
    '#75738a': '#9a98a6',
    '#8b85ff': '#4f46e5',
    '#f07189': '#c2364f',
    'rgba(255, 255, 255, 0.065)': 'rgba(28, 27, 34, 0.055)',
    'rgba(255, 255, 255, 0.08)': 'rgba(28, 27, 34, 0.09)',
    'rgba(255, 255, 255, 0.14)': 'rgba(28, 27, 34, 0.12)',
    'rgba(255, 255, 255, 0.2)': 'rgba(28, 27, 34, 0.16)',
    'rgba(139, 133, 255, 0.17)': 'rgba(79, 70, 229, 0.11)',
    'rgba(139, 133, 255, 0.28)': 'rgba(79, 70, 229, 0.2)',
    'rgba(139, 133, 255, 0.4)': 'rgba(79, 70, 229, 0.3)',
    'rgba(0, 0, 0, 0.45)': 'rgba(0, 0, 0, 0.18)',
};

/** The light stylesheet: the same rules, each colour swapped for its light counterpart. */
export function lightVariant(css) {
    return css.replace(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi, colour => {
        const light = COLOURS[colour.toLowerCase()];
        if (!light) throw new Error(`linux/theme.js: no light colour for ${colour}`);
        return light;
    }).replace("in the web palette's dark colours", "in the web palette's light colours");
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
    const [source, out] = process.argv.slice(2);
    const css = readFileSync(source, 'utf8');
    writeFileSync(join(out, 'stylesheet-dark.css'), css);
    writeFileSync(join(out, 'stylesheet-light.css'), lightVariant(css));
}
