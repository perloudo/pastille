// SPDX-License-Identifier: MIT
export type Kind = 'text' | 'link' | 'code' | 'image' | 'file';

export interface Item {
    id: string;
    kind: Kind;
    text: string;
    hash: string;
    /** Its place in time: when it was copied, or last moved to the top (a paste, « Bring to the top »). */
    createdAt: number;
    /** When it was copied, once a paste has moved it to the top since (absent: `createdAt`). */
    copiedAt?: number;
    imagePath?: string;
    ocrText?: string;
    /** A name given by hand: the row shows it instead of the automatic title. */
    name?: string;
    /** A title an earlier version had the on-device model write: kept in old histories, never shown. */
    title?: string;
    uris?: string[];
    starred?: boolean;
    /** The app in front when the copy was made. */
    app?: SourceApp;
    html?: string;
    rtf?: string;
    /** Absolute paths of files copied in the Finder. */
    files?: string[];
    /** How many times the same content was copied (absent: once). */
    copies?: number;
    /** How many times it was pasted, and when last. */
    uses?: number;
    usedAt?: number;
    /** Where the copy was made: the window title, and the page for a browser. */
    source?: Source;
    /** Pinned on top of the history until then (epoch ms); past it, the copy is back in its place. */
    pinnedUntil?: number;
    /** The earlier copies of the same content, the most recent first: where and when each was made. */
    origins?: Origin[];
}

export interface Origin {
    copiedAt: number;
    app?: SourceApp;
    source?: Source;
}

export interface Source {
    title?: string;
    url?: string;
}

export interface SourceApp {
    name: string;
    bundle: string;
}

/** What is written to the clipboard for a paste or a copy. */
export interface PasteContent {
    text: string;
    html?: string;
    rtf?: string;
    files?: string[];
    imagePath?: string;
}

export interface Board {
    id: string;
    name: string;
    items: Item[];
    /** A saved search: the board shows what it finds in the history and holds nothing itself. */
    query?: string;
}

export interface State {
    items: Item[];
    boards: Board[];
}
