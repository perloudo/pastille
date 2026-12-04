// SPDX-License-Identifier: MIT
// The searches used lately, for ↑ in an empty field: kept in memory only, never written to disk, and
// forgotten with the history.

/** How many recent searches ↑ goes back through. */
export const RECENT_SEARCHES = 10;

/** The recent searches with `query` first, once; a blank query changes nothing. */
export function remember(recent: readonly string[], query: string): string[] {
    const q = query.trim();
    if (!q) return [...recent];
    return [q, ...recent.filter(r => r !== q)].slice(0, RECENT_SEARCHES);
}
