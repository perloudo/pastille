// SPDX-License-Identifier: MIT
export type {Item, Kind, PasteContent, SourceApp, State} from '@pastille/core/model';
import type {Source, SourceApp} from '@pastille/core/model';

/** What the Rust side sends on each clipboard change. */
export interface Clip {
    kind: 'text' | 'image' | 'file';
    text: string;
    hash: string;
    imagePath?: string;
    html?: string;
    rtf?: string;
    files?: string[];
    app?: SourceApp;
    source?: Source;
    /** When it was copied (ms since the epoch); the interface may take it much later. */
    copiedAt?: number;
}

export type Tab = 'history' | 'boards';

/** Settings, kept by the Rust side in settings.json and applied there too. */
export interface Settings {
    lang: 'en' | 'fr';
    openShortcut: string;
    /** 0 keeps everything. */
    keepDays: number;
    cleanLinks: boolean;
    rejoinPdf: boolean;
    /** Take the courtesies and the Markdown off answers copied from an AI chat. */
    tidyAi: boolean;
    hideSecrets: boolean;
    excludedApps: SourceApp[];
    /** The password apps were added to the excluded ones once (macOS); those let go stay out. */
    defaultAppsAdded: boolean;
    openAtLogin: boolean;
    /** Recording is paused until this time (epoch ms); 0 records. */
    pausedUntil: number;
    /** Minutes without using the palette after which opening it asks who is there; 0 never asks. */
    lockAfterMinutes: number;
    /** The status line gives a tip when one applies (tips.ts). */
    tips: boolean;
    /** The tips already given, each given once. */
    tipsSeen: string[];
    /** Tighter rows, the title alone on one line: more copies in sight at once. */
    compact: boolean;
}
