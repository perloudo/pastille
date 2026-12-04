// SPDX-License-Identifier: MIT
// The words of a row: its title, its detail line, the heading of its section. Pure, shared by the
// web interface and the native macOS palette (which runs it through JavaScriptCore).

import {needsTitle, ruleTitle} from '@pastille/core/autotitle';
import {recognize} from '@pastille/core/recognize';
import {looksOneTime, looksSecret, maskSecret} from '@pastille/core/secrets';
import {hiddenChars} from '@pastille/core/shield';

import type {Section} from './entries';
import {plural, type Words} from './i18n.ts';
import {imageTitle} from './titles.ts';
import type {Item} from './types';

/** What the words of a row depend on in the settings. */
export interface RowSettings {
    hideSecrets: boolean;
}

function ago(ts: number, w: Words, now = Date.now()): string {
    const s = Math.max(0, Math.round((now - ts) / 1000));
    if (s < 60) return w('ago.now');
    if (s < 3600) return w('ago.min', {n: Math.floor(s / 60)});
    if (s < 86400) return w('ago.hour', {n: Math.floor(s / 3600)});
    return w('ago.day', {n: Math.floor(s / 86400)});
}

/** A secret shown masked in the list. */
function isHidden(item: Item, s: RowSettings): boolean {
    return s.hideSecrets && looksSecret(item.text);
}

/** What a copy reads as, worked out once: a copy never changes, an edit makes a new object. */
const readings = new WeakMap<Item, {title: string | null, hidden: number}>();

function reading(item: Item): {title: string | null, hidden: number} {
    let found = readings.get(item);
    if (!found) {
        found = {title: needsTitle(item) ? ruleTitle(item) : null, hidden: hiddenChars(item.text).count};
        readings.set(item, found);
    }
    return found;
}

/** A long copy's name, when a rule finds one. */
function longTitle(item: Item): string | null {
    return needsTitle(item) ? reading(item).title : null;
}

/** Whether a UTF-16 unit is a space as `\s` means it in a JavaScript pattern. */
function isSpace(c: number): boolean {
    return c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a)
        || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff;
}

/**
 * `text.replace(/\s+/g, ' ').trim().slice(0, max)`, reading only as far as it needs: a long copy's
 * row shows its first characters, and collapsing the whole copy at every key went for nothing.
 */
export function collapsedStart(text: string, max: number): string {
    let out = '';
    let pendingSpace = false;
    for (let i = 0; i < text.length && out.length < max; i++) {
        const c = text.charCodeAt(i);
        if (isSpace(c)) {
            pendingSpace = out.length > 0;
            continue;
        }
        if (pendingSpace) {
            out += ' ';
            pendingSpace = false;
            if (out.length >= max) break;
        }
        out += text[i];
    }
    return out;
}

export function rowTitle(item: Item, s: RowSettings, w: Words): string {
    if (isHidden(item, s)) return maskSecret(item.text);
    if (item.name) return item.name;
    if (item.kind === 'image') return imageTitle(item.ocrText) ?? w('kind.image');
    if (item.kind === 'file') return recognize(item).fileNames?.join(', ') || item.text;
    return longTitle(item) ?? collapsedStart(item.text, 240);
}

/** Until when a copy stays pinned on top, as its row says it; empty once the pin has ended. */
function pinnedText(item: Item, w: Words, now: number): string {
    if (item.pinnedUntil === undefined || item.pinnedUntil <= now) return '';
    const until = new Date(item.pinnedUntil);
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    if (until.getTime() === tomorrow.getTime()) return w('detail.pinnedTomorrow');
    return w('detail.pinned', {time: until.toLocaleTimeString(w('lang.code'), {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})});
}

export function rowDetail(item: Item, s: RowSettings, w: Words, now = Date.now()): string {
    const seen = recognize(item);
    const parts = [pinnedText(item, w, now), item.app?.name, item.source?.title, ago(item.createdAt, w, now), seen.domain, seen.email,
        item.copies && item.copies > 1 ? w('detail.copies', {n: item.copies}) : '',
        s.hideSecrets && looksOneTime(item.text) && !item.starred ? w('detail.oneTime') : '',
        seen.fileNames && seen.fileNames.length > 1 ? plural(w, 'detail.files', seen.fileNames.length) : '',
        item.ocrText ? w('detail.ocr') : '',
        isHidden(item, s) ? w('detail.secret') : '',
        reading(item).hidden ? plural(w, 'detail.hidden', reading(item).hidden) : ''];
    return parts.filter(Boolean).join(' · ');
}

export function sectionTitle(section: Section, w: Words): string {
    if (section.key === 'favourites') return w('section.favourites');
    if (section.key === 'results') return plural(w, 'results', section.count);
    if (section.key === 'plain') return '';
    if (section.key === 'pinned') return w('section.pinned');
    if (section.key === 'byUse') return w('section.byUse');
    return w(`day.${section.key}`);
}
