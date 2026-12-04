// SPDX-License-Identifier: MIT
import type {Item} from './types';

export interface ParsedQuery {
    words: string;
    app: string | null;
    kind: string | null;
    from: number | null;
    to: number | null;
    /** Only the copies pasted, the latest pasted first. */
    pasted: boolean;
}

export interface FilterChip {
    token: string;
    type: 'app' | 'kind' | 'day' | 'pasted';
    without: string;
}

export function parseQuery(text: string, now?: number): ParsedQuery;
export function matchesQuery(item: Partial<Item> & Pick<Item, 'kind'>, q: ParsedQuery): boolean;
export function findItems<T extends Item>(items: T[], text: string, now?: number): T[];
export function describeFilters(text: string, now?: number): FilterChip[];
export function forgetSearches(): void;
/** The search with its period (a day, a week, a month) stepped on, or null when it names none. */
export function shiftPeriod(text: string, step: number, now?: number): string | null;
