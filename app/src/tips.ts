// SPDX-License-Identifier: MIT
// The tips of the status line: each one waits until it applies to what is on screen, is given at
// one opening, and never again. Settings → Tips turns them off. Pure: the palette keeps what was seen.

import {worthFavouriting} from './entries.ts';
import type {Key} from './i18n';
import type {Item} from './types';

/** What a tip is chosen from, at an opening. */
export interface TipSituation {
    /** The copy the palette opens on. */
    top: Item | undefined;
    historySize: number;
    favouriteHashes: ReadonlySet<string>;
}

/** A tip, by its words' key; « favourite » is the nudge to keep a copy pasted again and again. */
export type TipId = Key | 'favourite';

interface Rule {
    id: TipId;
    applies: (s: TipSituation) => boolean;
}

/** Longer than a row shows: the preview is worth knowing. */
const LONG_TEXT = 200;
const textual = (c: Item | undefined): c is Item => c?.kind === 'text' || c?.kind === 'link' || c?.kind === 'code';

/** In the order they are given when several apply: ⌘K first, then what concerns this copy, then the rest. */
export const TIP_RULES: readonly Rule[] = [
    {id: 'tip.actions', applies: () => true},
    {id: 'favourite', applies: s => Boolean(s.top && worthFavouriting(s.top, s.favouriteHashes))},
    {id: 'tip.original', applies: s => textual(s.top) && Boolean(s.top.html || s.top.rtf)},
    {id: 'tip.source', applies: s => Boolean(s.top?.source?.url)},
    {id: 'tip.preview', applies: s => textual(s.top) && (s.top.text.length > LONG_TEXT || s.top.text.split('\n').length > 3)},
    {id: 'tip.join', applies: s => s.historySize >= 2},
    {id: 'tip.number', applies: s => s.historySize >= 3},
    {id: 'tip.pin', applies: s => s.historySize >= 5 && s.favouriteHashes.size === 0},
    {id: 'tip.selectAll', applies: s => s.historySize >= 10},
    {id: 'tip.filters', applies: s => s.historySize >= 30},
];

/** The tip to give at this opening: the first one not given yet that applies; null when none does. */
export function nextTip(seen: readonly string[], s: TipSituation): TipId | null {
    return TIP_RULES.find(rule => !seen.includes(rule.id) && rule.applies(s))?.id ?? null;
}

/** The tips seen, with this one. */
export const seeing = (seen: readonly string[], id: string): string[] => seen.includes(id) ? [...seen] : [...seen, id];
