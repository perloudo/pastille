// SPDX-License-Identifier: MIT
// The settings in <data>/settings.json, the same file and fields as the Mac app's and the former
// Linux app's. The palette edits them; the extension applies what acts before the palette sees
// anything: the shortcut, a pause, the apps left out.

import GLib from 'gi://GLib';

/** Modifiers a shortcut may hold, each once: Super is the Windows key (Cmd in a Mac's file). */
const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Cmd', 'Super'];
export const KEEP_DAYS = [0, 1, 7, 30, 90];
const LANGS = ['en', 'fr'];

/** French when the session's first language is French, English otherwise. */
export function langFrom(preferred) {
    const first = (preferred.find(l => l && l !== 'C' && l !== 'POSIX') ?? '').split(/[-_.]/)[0];
    return first === 'fr' ? 'fr' : 'en';
}

/**
 * Super+V opens Pastille, as Win+V opens Windows' clipboard history: Ctrl+P, the default before,
 * took Print from every app. GNOME's own Super+V (the notification list) stays on Super+M.
 */
const DEFAULT_SHORTCUT = 'Super+V';
/** The default before Super+V: kept only by someone who picked it. */
const FORMER_SHORTCUT = 'Ctrl+P';

export function defaults(preferred = GLib.get_language_names()) {
    return {
        lang: langFrom(preferred),
        openShortcut: DEFAULT_SHORTCUT,
        shortcutChosen: false,
        keepDays: 0,
        cleanLinks: true,
        rejoinPdf: true,
        tidyAi: true,
        hideSecrets: true,
        excludedApps: [],
        defaultAppsAdded: false,
        openAtLogin: true,
        pausedUntil: 0,
        tips: true,
        tipsSeen: [],
        compact: false,
    };
}

/**
 * A shortcut that can open Pastille, as the palette writes it ("Ctrl+P", "Shift+Super+V"):
 * modifiers once each, at least one besides Shift, then a letter, a digit, F1–F24 or Space.
 */
export function isShortcut(accel) {
    if (typeof accel !== 'string') return false;
    const parts = accel.split('+');
    const key = parts.pop();
    const mods = parts;
    const functionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
    const keyOk = key === 'Space' || functionKey || /^[A-Z0-9]$/.test(key);
    const unique = new Set(mods);
    return keyOk && unique.size === mods.length && mods.every(m => MODIFIERS.includes(m)) &&
        mods.some(m => m !== 'Shift') && !(unique.has('Cmd') && unique.has('Super'));
}

/** "Ctrl+Shift+V" as GNOME writes it, "<Control><Shift>v"; null for a shortcut it cannot hold. */
export function accelerator(accel) {
    if (typeof accel !== 'string' || !accel) return null;
    const parts = accel.split('+');
    const key = parts.pop();
    let name;
    if (key === 'Space') name = 'space';
    else if (key.length > 1 && /^F\d+$/.test(key)) name = key;
    else if ([...key].length === 1) name = key.toLowerCase();
    else return null;
    const names = {cmd: '<Super>', super: '<Super>', meta: '<Super>', shift: '<Shift>', alt: '<Alt>', option: '<Alt>',
        ctrl: '<Control>', control: '<Control>'};
    let mods = '';
    for (const m of parts) {
        const mapped = names[m.toLowerCase()];
        if (!mapped) return null;
        mods += mapped;
    }
    return `${mods}${name}`;
}

/**
 * Apps whose copies are secrets more often than not, left out from the first launch as on the Mac
 * (protectedApps in macos/Sources/PastilleKit/Settings.swift). Each is named as frontApp names it:
 * its window class under X11, its app id under Wayland, in lower case. Each can be let go.
 */
export const PROTECTED_APPS = [
    {name: 'KeePassXC', bundle: 'keepassxc'},
    {name: 'KeePassXC', bundle: 'org.keepassxc.keepassxc'},
    {name: 'Bitwarden', bundle: 'bitwarden'},
    {name: '1Password', bundle: '1password'},
    {name: 'Proton Pass', bundle: 'proton pass'},
    {name: 'Secrets', bundle: 'org.gnome.world.secrets'},
    {name: 'Passwords and Keys', bundle: 'seahorse'},
    {name: 'Passwords and Keys', bundle: 'org.gnome.seahorse.application'},
];

const isApp = a => a && typeof a === 'object' && typeof a.name === 'string' && typeof a.bundle === 'string';

/** Every field present and in range: a value out of range or of the wrong type takes its default. */
export function validated(raw, preferred) {
    const base = defaults(preferred);
    const s = raw && typeof raw === 'object' ? raw : {};
    const bool = (name) => typeof s[name] === 'boolean' ? s[name] : base[name];
    const seen = new Set();
    const ownApps = (Array.isArray(s.excludedApps) ? s.excludedApps : [])
        .filter(isApp)
        .filter(a => !seen.has(a.bundle) && seen.add(a.bundle))
        .map(a => ({name: a.name, bundle: a.bundle}));
    // A file from before the list (or none) gets the password apps once, after the person's own.
    const excludedApps = bool('defaultAppsAdded') ? ownApps
        : [...ownApps, ...PROTECTED_APPS.filter(a => !seen.has(a.bundle)).map(a => ({...a}))];
    const pausedUntil = Number.isFinite(s.pausedUntil) && s.pausedUntil > 0 ? Math.floor(s.pausedUntil) : 0;
    return {
        lang: LANGS.includes(s.lang) ? s.lang : base.lang,
        // A Ctrl+P never picked was the former default: it moves to Super+V.
        openShortcut: isShortcut(s.openShortcut) && (s.openShortcut !== FORMER_SHORTCUT || s.shortcutChosen === true)
            ? s.openShortcut : base.openShortcut,
        shortcutChosen: bool('shortcutChosen'),
        keepDays: KEEP_DAYS.includes(s.keepDays) ? s.keepDays : base.keepDays,
        cleanLinks: bool('cleanLinks'),
        rejoinPdf: bool('rejoinPdf'),
        tidyAi: bool('tidyAi'),
        hideSecrets: bool('hideSecrets'),
        excludedApps,
        defaultAppsAdded: true,
        openAtLogin: bool('openAtLogin'),
        pausedUntil,
        tips: bool('tips'),
        tipsSeen: Array.isArray(s.tipsSeen) ? [...new Set(s.tipsSeen.filter(t => typeof t === 'string'))] : [],
        compact: bool('compact'),
    };
}

/** Settings read from the file's text; the defaults when it is missing or damaged. */
export function parse(text, preferred) {
    try {
        return validated(text ? JSON.parse(text) : {}, preferred);
    } catch {
        return validated({}, preferred);
    }
}

export const isPaused = (settings, now = Date.now()) => settings.pausedUntil > now;

/** The menu's pause: an hour without recording, or recording again. */
export const PAUSE_MS = 3_600_000;
export const togglePause = (settings, now = Date.now()) =>
    ({...settings, pausedUntil: isPaused(settings, now) ? 0 : now + PAUSE_MS});
