// SPDX-License-Identifier: MIT
// Settings: defaults, the choices offered, and a check of what comes back from disk.

import {isLang} from './i18n.ts';
import {IS_MAC} from './platform.ts';
import {LOCK_AFTER_MINUTES} from './lock.ts';
import {isShortcut} from './shortcut.ts';
import type {Settings, SourceApp} from './types';

export const KEEP_DAYS = [0, 1, 7, 30, 90] as const;

export const DEFAULT_SETTINGS: Settings = {
    lang: 'en', openShortcut: IS_MAC ? 'Cmd+Shift+V' : 'Ctrl+P', pasteSecondShortcut: '', keepDays: 0, cleanLinks: true, rejoinPdf: true, tidyAi: true,
    hideSecrets: true, excludedApps: [], defaultAppsAdded: false, openAtLogin: true, pausedUntil: 0, lockAfterMinutes: 0,
};

export const PAUSES = ['5min', '1h', 'tomorrow'] as const;
export type Pause = typeof PAUSES[number];

/** When a pause chosen now ends: in 5 minutes, in an hour, or at the start of tomorrow. */
export function pauseEnd(pause: Pause, now: number): number {
    if (pause === '5min') return now + 5 * 60_000;
    if (pause === '1h') return now + 3_600_000;
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    return tomorrow.getTime();
}

export function isPaused(settings: Settings, now: number): boolean {
    return settings.pausedUntil > now;
}

export const isApp = (a: unknown): a is SourceApp =>
    typeof a === 'object' && a !== null &&
    typeof (a as SourceApp).bundle === 'string' && typeof (a as SourceApp).name === 'string';

/** Keeps each field that is valid and falls back to the default for the others. */
export function normalizeSettings(raw: unknown): Settings {
    const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
    const bool = (key: keyof Settings) => typeof r[key] === 'boolean' ? r[key] as boolean : DEFAULT_SETTINGS[key] as boolean;
    const openShortcut = typeof r.openShortcut === 'string' && isShortcut(r.openShortcut) ? r.openShortcut : DEFAULT_SETTINGS.openShortcut;
    return {
        lang: isLang(r.lang) ? r.lang : DEFAULT_SETTINGS.lang,
        openShortcut,
        pasteSecondShortcut: typeof r.pasteSecondShortcut === 'string' && isShortcut(r.pasteSecondShortcut)
            && r.pasteSecondShortcut !== openShortcut ? r.pasteSecondShortcut : '',
        keepDays: (KEEP_DAYS as readonly number[]).includes(r.keepDays as number) ? r.keepDays as number : DEFAULT_SETTINGS.keepDays,
        cleanLinks: bool('cleanLinks'),
        rejoinPdf: bool('rejoinPdf'),
        tidyAi: bool('tidyAi'),
        hideSecrets: bool('hideSecrets'),
        excludedApps: Array.isArray(r.excludedApps) ? r.excludedApps.filter(isApp) : [],
        defaultAppsAdded: bool('defaultAppsAdded'),
        openAtLogin: bool('openAtLogin'),
        pausedUntil: typeof r.pausedUntil === 'number' && r.pausedUntil > 0 ? Math.floor(r.pausedUntil) : 0,
        lockAfterMinutes: (LOCK_AFTER_MINUTES as readonly number[]).includes(r.lockAfterMinutes as number)
            ? r.lockAfterMinutes as number : DEFAULT_SETTINGS.lockAfterMinutes,
    };
}

export function excludeApp(settings: Settings, app: SourceApp): Settings {
    if (settings.excludedApps.some(a => a.bundle === app.bundle))
        return settings;
    return {...settings, excludedApps: [...settings.excludedApps, app]};
}

export function allowApp(settings: Settings, bundle: string): Settings {
    return {...settings, excludedApps: settings.excludedApps.filter(a => a.bundle !== bundle)};
}

/** Median of the recorded opening times, in whole milliseconds. */
export function median(values: readonly number[]): number | null {
    if (!values.length)
        return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}
