// SPDX-License-Identifier: MIT
/** A place of a text a search found, in UTF-16 units. */
export interface Found {
    from: number;
    to: number;
}
export function foundRanges(text: string, query: string): Found[];
