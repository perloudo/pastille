// SPDX-License-Identifier: MIT
// What the list shows, in order: sections and copies, one row each. Pure: no DOM, no IPC.

import {dayKey, rankByUse} from '@pastille/core/search';
import {findItems, parseQuery} from '@pastille/core/query';

import type {Item} from './types';

export type Entry = {type: 'item', item: Item};

export interface Section {
    key: 'pinned' | 'byUse' | 'favourites' | 'today' | 'yesterday' | 'older' | 'results' | 'plain';
    count: number;
    entries: Entry[];
}

export interface Query {
    text: string;
    now?: number;
}

// An entry never changes: each copy keeps its own, so that a key typed does not make thousands again.
let entryOf = new WeakMap<Item, Entry>();

const asEntries = (items: Item[]): Entry[] => items.map(item => {
    let entry = entryOf.get(item);
    if (!entry) {
        entry = {type: 'item', item};
        entryOf.set(item, entry);
    }
    return entry;
});

/** Lets the entries go with the search texts, for a palette that stays closed. */
export function forgetEntries(): void {
    entryOf = new WeakMap();
}

/** How many pastes make a copy worth a favourite. */
export const SUGGEST_AFTER = 3;

/** A copy pasted again and again that is not a favourite yet: ⌘T would keep it at hand. */
export function worthFavouriting(item: Item, favouriteHashes: ReadonlySet<string>): boolean {
    return (item.uses ?? 0) >= SUGGEST_AFTER && !favouriteHashes.has(item.hash);
}

/**
 * History: one section per day, the latest copy first, each copy on its own row (with its source
 * and its ⌘ number); nothing ever sits above it. A search shows the matching favourites first,
 * then the history, the copies used most and most lately first (the latest pasted first for
 * « pasted »), without a favourite twice.
 */
/** How the history is listed when nothing is typed: by day (the default), or the copies pasted most first. */
export interface Listing {
    rankByUse?: boolean;
}

/** The copies pasted most first; among copies pasted as often, the history's order (the latest first). */
function byUse(items: Item[]): Item[] {
    return items.map((item, at) => ({item, at})).sort((a, b) => (b.item.uses ?? 0) - (a.item.uses ?? 0) || a.at - b.at)
        .map(({item}) => item);
}

export function historySections(items: Item[], q: Query, favourites: Item[] = [], listing: Listing = {}): Section[] {
    const now = q.now ?? Date.now();
    if (q.text.trim()) {
        const favoured = findItems(favourites, q.text, now);
        const hashes = new Set(favoured.map(i => i.hash));
        // « pasted » orders the copies by their last paste itself.
        const matched = findItems(items, q.text, now);
        const ranked = parseQuery(q.text, now).pasted ? matched : rankByUse(matched, now);
        const found = hashes.size ? ranked.filter(i => !hashes.has(i.hash)) : ranked;
        return [
            ...(favoured.length ? [{key: 'favourites' as const, count: favoured.length, entries: asEntries(favoured)}] : []),
            ...(found.length ? [{key: 'results' as const, count: found.length, entries: asEntries(found)}] : []),
        ];
    }
    // Copies pinned for a while sit on top, out of their day until the pin ends (TASK-59.3).
    const pinned = items.filter(i => i.pinnedUntil !== undefined && i.pinnedUntil > now);
    const sections: Section[] = pinned.length ? [{key: 'pinned', count: pinned.length, entries: asEntries(pinned)}] : [];
    const inPlace = pinned.length ? items.filter(i => !pinned.includes(i)) : items;
    if (listing.rankByUse) {
        const ranked = byUse(inPlace);
        return ranked.length ? [...sections, {key: 'byUse', count: ranked.length, entries: asEntries(ranked)}] : sections;
    }
    for (const key of ['today', 'yesterday', 'older'] as const) {
        const day = inPlace.filter(i => dayKey(i.createdAt, now) === key);
        if (day.length)
            sections.push({key, count: day.length, entries: asEntries(day)});
    }
    return sections;
}

/** A plain list: one board, filtered by what is typed. */
export function plainSection(items: Item[], text: string, now = Date.now()): Section[] {
    const found = findItems(items, text, now);
    return found.length ? [{key: 'plain', count: found.length, entries: asEntries(found)}] : [];
}

export const flatten = (sections: Section[]): Entry[] => sections.length === 1 ? sections[0].entries : sections.flatMap(s => s.entries);

/** The copy an entry stands for, as a list (none for no entry). */
export const itemsOf = (entry: Entry | undefined): Item[] => entry ? [entry.item] : [];
