// SPDX-License-Identifier: MIT
// App state: the shared core's logic, saved to a local file by the Rust side.

import {invoke} from './native';
import * as M from '@pastille/core/model';
import {classify} from '@pastille/core/classify';
import {expandTemplate} from '@pastille/core/template';
import {joinForPaste, prepareForPaste} from '@pastille/core/tidy';
import {prune} from '@pastille/core/retention';
import {applyChange} from '@pastille/core/change';

import {imageFileOf} from './images';
import {boardFromFolder} from '@pastille/core/boardfolder';
import * as U from './undo';
import type {Clip, Item, PasteContent, State} from './types';

const SAVE_DELAY_MS = 400;
const OCR_LANGS = 'fra+eng';
/** What Vision reads in a copy: its image, or the one image file copied; null for anything else. */
function ocrSource(item: Item): {command: 'ocr' | 'ocr_file', path: string} | null {
    if (item.kind === 'image' && item.imagePath) return {command: 'ocr', path: item.imagePath};
    const file = imageFileOf(item);
    return file ? {command: 'ocr_file', path: file} : null;
}

type Listener = () => void;

export interface PasteOptions {
    original?: boolean;
    template?: boolean;
    cleanLinks?: boolean;
    rejoinPdf?: boolean;
    tidyAi?: boolean;
    /** The bundle identifier of the app the paste goes to. */
    target?: string;
}

export interface Retention {
    keepDays: number;
    hideSecrets: boolean;
}

async function sha256(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class Store {
    state: State = M.emptyState();
    activeBoardId: string;
    /** A pasted one-time code is forgotten (follows the setting that hides secrets). */
    forgetOneTime = true;
    /** Boards in the order they were last pinned to, most recent first. */
    recentBoards: string[] = [];
    /** The recent gestures, for ⌘Z and ⇧⌘Z. */
    private gestures: U.UndoHistory<State> = U.EMPTY_UNDO;
    private listeners: Listener[] = [];
    private saveTimer = 0;

    constructor() {
        this.activeBoardId = this.state.boards[0].id;
    }

    async load(): Promise<void> {
        const loaded = M.loadState(await invoke<string>('load_state'));
        const adopted = M.adoptKept(loaded, () => crypto.randomUUID());
        if (adopted === loaded)
            this.state = loaded;
        else
            this.update(adopted);
        this.activeBoardId = this.state.boards[0].id;
        this.emit();
    }

    onChange(fn: Listener): void {
        this.listeners.push(fn);
    }

    private emit(): void {
        for (const fn of this.listeners) fn();
    }

    /** A gesture of the person: ⌘Z can undo it. */
    private change(state: State, gesture: U.Gesture): void {
        this.gestures = U.record(this.gestures, {before: this.state, after: state, gesture, at: Date.now()});
        this.update(state);
    }

    /** The gesture ⌘Z would undo, if any. */
    get toUndo(): U.Gesture | null {
        return this.gestures.undo[this.gestures.undo.length - 1]?.gesture ?? null;
    }

    /** The gesture ⇧⌘Z would redo, if any. */
    get toRedo(): U.Gesture | null {
        return this.gestures.redo[this.gestures.redo.length - 1]?.gesture ?? null;
    }

    /**
     * Undoes the latest gesture, and only what it changed: a copy made since stays. Called again,
     * the one before. Says which gesture it undid, or null when there was none.
     */
    undo(): U.Gesture | null {
        const [entry, gestures] = U.undo(this.gestures);
        if (!entry) return null;
        this.gestures = gestures;
        this.update(applyChange(this.state, entry.after, entry.before));
        return entry.gesture;
    }

    /** Does again the latest gesture undone; null when there was none. */
    redo(): U.Gesture | null {
        const [entry, gestures] = U.redo(this.gestures);
        if (!entry) return null;
        this.gestures = gestures;
        this.update(applyChange(this.state, entry.before, entry.after));
        return entry.gesture;
    }

    private update(state: State): void {
        this.state = state;
        this.emit();
        clearTimeout(this.saveTimer);
        this.saveTimer = window.setTimeout(() => {
            const images = [...M.referencedImages(this.state)] as string[];
            invoke('save_state', {json: JSON.stringify(this.state), images})
                .catch(e => console.error('pastille: save failed', e));
        }, SAVE_DELAY_MS);
    }

    get activeBoard() {
        return this.state.boards.find(b => b.id === this.activeBoardId) ?? this.state.boards[0];
    }

    /** Forgets what the retention rules say has expired, and the deletions too old to undo. */
    applyRetention(rules: Retention, now = Date.now()): void {
        this.forgetOneTime = rules.hideSecrets;
        this.gestures = U.expire(this.gestures, now, state => prune(state, {now, ...rules}));
        const next = prune(this.state, {now, ...rules});
        if (next !== this.state)
            this.update(next);
    }

    addClip(clip: Clip): void {
        const kind = clip.kind === 'text' ? classify({text: clip.text}) : clip.kind;
        const {copiedAt, ...rest} = clip;
        const item: Item = {...rest, kind, id: crypto.randomUUID(), createdAt: copiedAt ?? Date.now()};
        const known = this.state.items.some(i => i.hash === item.hash);
        this.update(M.addItem(this.state, item));
        if (ocrSource(item) && !known)
            this.runOcr(this.state.items[0]);
    }

    /** Whether an engine reads images; off, nothing is marked as read, so a later engine reads all. */
    ocrOn = false;

    /** Reads, one at a time, the images (and image files) never read: an empty text marks one read without text. */
    async readUnreadImages(): Promise<void> {
        const unread = this.state.items.filter(i => ocrSource(i) && i.ocrText === undefined);
        for (const item of unread)
            await this.runOcr(item);
    }

    private async runOcr(item: Item): Promise<void> {
        const source = ocrSource(item);
        if (!this.ocrOn || !source)
            return;
        try {
            const text = await invoke<string>(source.command, {path: source.path, langs: OCR_LANGS});
            this.update(M.setOcr(this.state, item.id, text));
        } catch (e) {
            console.error('pastille: OCR failed', e);
        }
    }

    content(item: Item, options: PasteOptions = {}): PasteContent {
        const clip = prepareForPaste(item, options);
        if (options.template && !options.original && clip.text)
            return {...clip, text: expandTemplate(clip.text, {clipboard: this.state.items[0]?.text ?? ''})};
        return clip;
    }

    /** Pastes into the previous app; a pasted history item counts one more use and moves to the top. */
    async paste(item: Item, options: PasteOptions = {}): Promise<void> {
        await invoke('paste', {clip: this.content(item, options)});
        this.update(M.recordPaste(this.state, item.id, Date.now(), {forgetOneTime: this.forgetOneTime}));
    }

    /** Presses the paste key for a copy put on the clipboard earlier (`copy`); it counts one more use. */
    async pasteLoaded(item: Item): Promise<void> {
        await invoke('press_paste');
        this.update(M.recordPaste(this.state, item.id, Date.now(), {forgetOneTime: this.forgetOneTime}));
    }

    /** Pastes the text read in an image instead of the image. */
    async pasteRead(item: Item): Promise<void> {
        if (!item.ocrText)
            return;
        await invoke('paste', {clip: {text: item.ocrText}});
        this.update(M.recordPaste(this.state, item.id, Date.now(), {forgetOneTime: this.forgetOneTime}));
    }

    /** Pastes several copies as one block, joined by `separator`. */
    async pasteJoined(items: Item[], separator: string, options: PasteOptions = {}): Promise<void> {
        await invoke('paste', {clip: joinForPaste(items, separator, options)});
        const now = Date.now();
        this.update(items.reduce((state, item) => M.recordPaste(state, item.id, now, {forgetOneTime: this.forgetOneTime}), this.state));
    }

    async copy(item: Item, options: PasteOptions = {}): Promise<void> {
        await invoke('copy', {clip: this.content(item, options)});
    }

    async edit(item: Item, text: string): Promise<Item> {
        const hash = await sha256(text);
        this.change(M.editItem(this.state, item.id, text, hash), {kind: 'edit'});
        return this.state.items.find(i => i.id === item.id) ?? {...item, text, hash};
    }

    /** Names a copy by hand; an empty name gives its automatic title back. */
    renameCopy(id: string, name: string): void {
        const renamed = M.renameItem(this.state, id, name);
        if (renamed.items.some((item, i) => item !== this.state.items[i]) || renamed.boards.some((b, i) => b !== this.state.boards[i]))
            this.change(renamed, {kind: 'rename'});
    }

    /** Pins history copies on top until `until`, or unpins them (null). */
    pinFor(ids: string[], until: number | null): void {
        this.change(M.pinFor(this.state, ids, until), {kind: until === null ? 'unpinFor' : 'pinFor', n: ids.length});
    }

    /** Brings history copies back to the top, as they are; ⌘Z puts them back in their place. */
    bringToTop(ids: string[]): void {
        const lifted = M.bringToTop(this.state, ids, Date.now());
        if (lifted !== this.state) this.change(lifted, {kind: 'toTop', n: ids.length});
    }

    removeItems = (ids: string[]) => this.change(M.removeItems(this.state, ids), {kind: 'delete', n: ids.length});
    clearHistory = () => this.removeCopies(M.clearHistory(this.state), 'delete');
    forgetApp = (bundle: string) => this.removeCopies(M.forgetApp(this.state, bundle), 'forget');
    forgetDay = (ts: number) => this.removeCopies(M.forgetDay(this.state, ts), 'forget');

    unpin(boardId: string, ids: string[]): void {
        this.change(M.unpinItems(this.state, boardId, ids), {kind: 'unpin', n: ids.length, board: this.boardOf(boardId)});
    }

    private removeCopies(state: State, kind: 'delete' | 'forget'): void {
        this.change(state, {kind, n: this.state.items.length - state.items.length});
    }

    /** The board a gesture is made on, as ⌘Z names it once the board may be gone. */
    private boardOf(id: string, state: State = this.state): {id: string, name: string} {
        const board = state.boards.find(b => b.id === id);
        if (!board) throw new Error(`pastille: no board ${id}`);
        return {id, name: board.name};
    }

    /** What the active board shows: its pins, or what its saved search finds now. */
    get activeItems(): Item[] {
        return M.boardItems(this.state, this.activeBoard);
    }

    /** Every pinned copy, once each: the copies of the boards, without the saved searches. */
    get favouriteItems(): Item[] {
        const seen = new Set<string>();
        return this.pinnableBoards.flatMap(b => b.items).filter(i => {
            if (seen.has(i.hash)) return false;
            seen.add(i.hash);
            return true;
        });
    }

    /** The contents of the favourites, by hash: a history copy of a favourite is one too. */
    get favouriteHashes(): ReadonlySet<string> {
        return new Set(this.favouriteItems.map(i => i.hash));
    }

    /** Whether a copy is a favourite: its template is then expanded on paste. */
    isFavourite(item: Item): boolean {
        return this.favouriteHashes.has(item.hash);
    }

    /** The board ⌘T adds to: Favorites; once deleted, the board added to last. */
    get favouriteBoardId(): string {
        return this.pinnableBoards.find(b => b.id === M.DEFAULT_BOARD_ID)?.id
            ?? this.boardsByUse()[0]?.id ?? M.DEFAULT_BOARD_ID;
    }

    /** Boards that copies can be pinned to: saved searches fill themselves. */
    get pinnableBoards() {
        return this.state.boards.filter(b => typeof b.query !== 'string');
    }

    saveSearch(query: string): string {
        const id = crypto.randomUUID();
        this.activeBoardId = id;
        this.update(M.addSavedSearch(this.state, id, query.trim(), query.trim()));
        return id;
    }

    pinTo(boardId: string, items: Item[]): void {
        this.recentBoards = [boardId, ...this.recentBoards.filter(id => id !== boardId)];
        const pinned = items.reduce((state, item) => M.pinToBoard(state, boardId, item, crypto.randomUUID()), this.state);
        const count = (state: State) => state.boards.find(b => b.id === boardId)?.items.length ?? 0;
        const n = count(pinned) - count(this.state);
        if (n > 0) this.change(pinned, {kind: 'pin', n, board: this.boardOf(boardId)});
    }

    /** Boards with the most recently used first. */
    boardsByUse() {
        const rank = (id: string) => {
            const i = this.recentBoards.indexOf(id);
            return i === -1 ? Number.MAX_SAFE_INTEGER : i;
        };
        return [...this.pinnableBoards].sort((a, b) => rank(a.id) - rank(b.id));
    }

    setActiveBoard(id: string): void {
        this.activeBoardId = id;
        this.emit();
    }

    /** The board before or after the active one, in the order of the board menu, round the end. */
    stepBoard(step: 1 | -1): void {
        const boards = this.state.boards;
        const at = boards.findIndex(b => b.id === this.activeBoard.id);
        this.setActiveBoard(boards[(at + step + boards.length) % boards.length].id);
    }

    /** Opens a board chosen by name; it comes first in the picker next time. */
    goToBoard(id: string): void {
        this.recentBoards = [id, ...this.recentBoards.filter(b => b !== id)];
        this.setActiveBoard(id);
    }

    /** Every board, saved searches included, the most recently used first. */
    allBoardsByUse() {
        const rank = (id: string) => {
            const i = this.recentBoards.indexOf(id);
            return i === -1 ? Number.MAX_SAFE_INTEGER : i;
        };
        return [...this.state.boards].sort((a, b) => rank(a.id) - rank(b.id));
    }

    addBoard(name: string): string {
        const id = crypto.randomUUID();
        this.activeBoardId = id;
        this.update(M.addBoard(this.state, id, name));
        return id;
    }

    renameBoard(id: string, name: string): void {
        const renamed = M.renameBoard(this.state, id, name);
        if (renamed !== this.state) this.change(renamed, {kind: 'renameBoard', board: this.boardOf(id)});
    }

    /** A backup restored (TASK-38): its history and boards replace these; nothing to undo, as after a clear. */
    restore(state: State): void {
        this.gestures = U.EMPTY_UNDO;
        this.update({items: state.items, boards: state.boards.length ? state.boards : M.emptyState().boards});
        this.activeBoardId = this.state.boards[0].id;
    }

    /** Adds the board of an exported folder (TASK-37); throws, changing nothing, when it is not one. */
    importBoard(json: string, images: Record<string, string>): string {
        const next = boardFromFolder(this.state, json, images, () => crypto.randomUUID());
        const board = next.boards[next.boards.length - 1];
        this.change(next, {kind: 'importBoard', board: this.boardOf(board.id, next)});
        return board.id;
    }

    /** Moves a board one place left or right in the order of the boards. */
    moveBoard(id: string, step: 1 | -1): void {
        const moved = M.moveBoard(this.state, id, step);
        if (moved !== this.state) this.change(moved, {kind: 'moveBoard', board: this.boardOf(id)});
    }

    /** Moves a copy one place up or down on its board; false when it was already at that end. */
    moveInBoard(boardId: string, itemId: string, step: 1 | -1): boolean {
        const moved = M.moveInBoard(this.state, boardId, itemId, step);
        if (moved === this.state) return false;
        this.change(moved, {kind: 'moveCopy', board: this.boardOf(boardId)});
        return true;
    }

    removeBoard(id: string): void {
        this.change(M.removeBoard(this.state, id), {kind: 'removeBoard', board: this.boardOf(id)});
        this.activeBoardId = this.state.boards[0].id;
        this.emit();
    }

    async addSnippet(text: string): Promise<void> {
        if (typeof this.activeBoard.query === 'string')
            return;
        const hash = await sha256(text);
        const item: Item = {id: crypto.randomUUID(), kind: 'text', text, hash, createdAt: Date.now()};
        this.update(M.pinToBoard(this.state, this.activeBoard.id, item, item.id));
    }
}
