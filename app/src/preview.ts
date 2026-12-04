// SPDX-License-Identifier: MIT
// What ⌘Y shows of a copy, by its type: a text as written, code coloured, a colour as a colour, a
// link with its site, an image, files by name. Pure: the web, macOS and GNOME palettes draw it.

import {type Found, foundRanges} from '@pastille/core/found';
import {type CodeMark, highlight} from '@pastille/core/highlight';
import {copiedAt} from '@pastille/core/model';
import {recognize} from '@pastille/core/recognize';
import {hiddenChars} from '@pastille/core/shield';

import {plural, type Lang, type Words} from './i18n.ts';
import {shownImage} from './images.ts';
import type {Item} from './types';

export type Preview =
    | {type: 'text', text: string, found?: Found[]}
    | {type: 'code', text: string, marks: CodeMark[], found?: Found[]}
    | {type: 'colour', colour: string}
    | {type: 'link', url: string, site: string}
    | {type: 'image', path: string}
    | {type: 'file', files: Array<{path: string, name: string, folder: string}>};

/** The text of a copy, with what its hidden characters spell written on top. */
function previewText(item: Item, w: Words): string {
    const {message} = hiddenChars(item.text);
    return message ? `${w('preview.hidden', {message})}\n\n${item.text}` : item.text;
}

function fileOf(path: string): {path: string, name: string, folder: string} {
    const slash = path.lastIndexOf('/');
    return {path, name: path.slice(slash + 1), folder: slash > 0 ? path.slice(0, slash) : '/'};
}

/** What ⌘Y shows of a copy; with what is typed, the places of its text the search found (TASK-59.5). */
export function previewOf(item: Item, w: Words, query = ''): Preview {
    const image = shownImage(item);
    if (image) return {type: 'image', path: image};
    if (item.kind === 'file') return {type: 'file', files: (item.files ?? []).map(fileOf)};
    const seen = recognize(item);
    if (seen.swatch) return {type: 'colour', colour: seen.swatch};
    const site = seen.domain ?? seen.email;
    if (site) return {type: 'link', url: item.text.trim(), site};
    const text = previewText(item, w);
    // A hidden message is read first: its warning is not code to colour.
    const found = foundRanges(text, query);
    const shown = found.length ? {found} : {};
    return item.kind === 'code' && text === item.text ? {type: 'code', text, marks: highlight(text), ...shown} : {type: 'text', text, ...shown};
}

const DAY_MS = 86_400_000;
const startOfDay = (ts: number): number => new Date(ts).setHours(0, 0, 0, 0);

/** A moment as the preview says it: today at 14:30, yesterday at 09:12, Nov 28, 09:12. */
function when(ts: number, w: Words, lang: Lang, now: number): string {
    const date = new Date(ts);
    const time = date.toLocaleTimeString(lang, {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
    const days = Math.round((startOfDay(now) - startOfDay(ts)) / DAY_MS);
    if (days === 0) return w('when.today', {time});
    if (days === 1) return w('when.yesterday', {time});
    const sameYear = date.getFullYear() === new Date(now).getFullYear();
    return w('when.date', {date: date.toLocaleString(lang, {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23', ...(sameYear ? {} : {year: 'numeric'})})});
}

/** The preview's title: when the copy was made, and when it was last pasted. */
export function previewTitle(item: Item, w: Words, lang: Lang, now = Date.now()): string {
    const copied = w('preview.copied', {when: when(copiedAt(item), w, lang, now)});
    const pasted = item.usedAt === undefined ? w('preview.never')
        : plural(w, 'preview.pasted', item.uses ?? 1, {when: when(item.usedAt, w, lang, now)});
    return `${copied} · ${pasted}`;
}
