// SPDX-License-Identifier: MIT
// The settings the Extensions app shows (prefs.js), as GSettings keys of the extension's schema.
// settings.json stays the palette's own; the shell writes these keys from it and, when the
// Extensions app changes one, gives the change to the palette (extension.js). No widget here.

import {KEEP_DAYS} from './settings.js';

/** Each setting the Extensions app shows: its field in settings.json, its key, its GVariant type. */
export const PREFS = Object.freeze([
    {field: 'cleanLinks', key: 'clean-links', type: 'b'},
    {field: 'rejoinPdf', key: 'rejoin-pdf', type: 'b'},
    {field: 'tidyAi', key: 'tidy-ai', type: 'b'},
    {field: 'hideSecrets', key: 'hide-secrets', type: 'b'},
    {field: 'tips', key: 'tips', type: 'b'},
    {field: 'compact', key: 'compact', type: 'b'},
    {field: 'keepDays', key: 'keep-days', type: 'i'},
]);

const fits = ({field, type}, value) => type === 'b' ? typeof value === 'boolean'
    : field === 'keepDays' && KEEP_DAYS.includes(value);

/** The values GNOME holds for these settings, by key. */
export function toPrefs(settings) {
    return Object.fromEntries(PREFS.map(p => [p.key, settings[p.field]]));
}

/** The settings GNOME holds otherwise than `settings`, read by `read(key)`; a value they refuse is left out. */
export function changedFields(settings, read) {
    const changed = {};
    for (const pref of PREFS) {
        const value = read(pref.key);
        if (value !== settings[pref.field] && fits(pref, value)) changed[pref.field] = value;
    }
    return changed;
}

const MODIFIER_NAMES = {Control: 'Ctrl', Primary: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Super: 'Super'};

/** "<Control><Shift>v" as the palette writes it, "Ctrl+Shift+V"; null for one it cannot hold. */
export function shortcutOf(accelerator) {
    const m = /^((?:<[A-Za-z]+>)*)(.+)$/.exec(accelerator ?? '');
    if (!m || m[2].startsWith('<')) return null;
    const mods = [...m[1].matchAll(/<([A-Za-z]+)>/g)].map(x => MODIFIER_NAMES[x[1]]);
    if (mods.some(x => !x)) return null;
    const key = m[2] === 'space' ? 'Space' : /^F\d+$/.test(m[2]) ? m[2] : m[2].length === 1 ? m[2].toUpperCase() : null;
    return key ? [...mods, key].join('+') : null;
}

/** GNOME's own Super+V: it opens the notification list, which Super+M opens too. */
const TRAY_KEY = '<Super>v';

/**
 * The notification list's keys (org.gnome.shell.keybindings toggle-message-tray) as Pastille's
 * shortcut `ours` needs them: Super+V is taken from it while Pastille opens with Super+V, and given
 * back once Pastille opens with another or is disabled (`ours` null); `freed` says Pastille took it, so a key the person
 * removed is never added back.
 */
export function messageTrayKeys(tray, ours, freed) {
    if (ours === TRAY_KEY)
        return {tray: tray.filter(k => k !== TRAY_KEY), freed: freed || tray.includes(TRAY_KEY)};
    if (freed) return {tray: tray.includes(TRAY_KEY) ? tray : [...tray, TRAY_KEY], freed: false};
    return {tray, freed: false};
}
