// SPDX-License-Identifier: MIT
// What the list shows, in order: sections and copies, one row each. Pure: no DOM, no IPC.

import {dayKey, rankByUse} from '@pastille/core/search';
import {findItems} from '@pastille/core/query';

import type {Item} from './types';

export type Entry = {type: 'item', item: Item};

export interface Section {
    key: 'favourites' | 'today' | 'yesterday' | 'older' | 'results' | 'plain';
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
 * then the history, the copies used most and most lately first, without a favourite twice.
 */
export function historySections(items: Item[], q: Query, favourites: Item[] = []): Section[] {
    const now = q.now ?? Date.now();
    if (q.text.trim()) {
        const favoured = findItems(favourites, q.text, now);
        const hashes = new Set(favoured.map(i => i.hash));
        const ranked = rankByUse(findItems(items, q.text, now), now);
        const found = hashes.size ? ranked.filter(i => !hashes.has(i.hash)) : ranked;
        return [
            ...(favoured.length ? [{key: 'favourites' as const, count: favoured.length, entries: asEntries(favoured)}] : []),
            ...(found.length ? [{key: 'results' as const, count: found.length, entries: asEntries(found)}] : []),
        ];
    }
    const sections: Section[] = [];
    for (const key of ['today', 'yesterday', 'older'] as const) {
        const day = items.filter(i => dayKey(i.createdAt, now) === key);
        if (day.length)
            sections.push({key, count: day.length, entries: asEntries(day)});
    }
    return sections;
}

/**
 * The first `count` copies of the history with nothing typed, as historySections lists them, without
 * making their entries: what a closed palette keeps ready costs no row of the whole history.
 */
export function openingItems(items: Item[], count: number, now = Date.now()): Item[] {
    const first: Item[] = [];
    for (const key of ['today', 'yesterday', 'older'] as const)
        for (const item of items) {
            if (first.length >= count) return first;
            if (dayKey(item.createdAt, now) === key) first.push(item);
        }
    return first;
}

/** A plain list: one board, filtered by what is typed. */
export function plainSection(items: Item[], text: string, now = Date.now()): Section[] {
    const found = findItems(items, text, now);
    return found.length ? [{key: 'plain', count: found.length, entries: asEntries(found)}] : [];
}

export const flatten = (sections: Section[]): Entry[] => sections.length === 1 ? sections[0].entries : sections.flatMap(s => s.entries);

/** The copy an entry stands for, as a list (none for no entry). */
export const itemsOf = (entry: Entry | undefined): Item[] => entry ? [entry.item] : [];
