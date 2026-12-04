// SPDX-License-Identifier: MIT
// The palette's state and every operation on it; the keyboard, ⌘K and the mouse all come here.

import {invoke} from './native';
import {toggleKind} from '@pastille/core/query';
import {prepareSearch} from '@pastille/core/search';
import {needsWarning} from '@pastille/core/shield';

import {editHistory, redoEdit, typed, undoEdit, type EditHistory} from './edits';
import {flatten, historySections, itemsOf, plainSection, type Entry, type Section} from './entries';
import {plural, words, type Words} from './i18n';
import type {Command, Overlay, QuickFilter} from './keys';
import {MOD} from './platform';
import {PasteQueue, queueLabel} from './queue';
import {NO_MARKS, extend, keepShown, queueOrder, selectAll, toggle, type Marks} from './selection';
import {allowApp, excludeApp, isPaused, normalizeSettings, pauseEnd, type Pause} from './settings';
import {Store} from './store';
import {locksNow} from './lock';
import {nextTip, seeing, type TipId} from './tips';
import {TUTORIALS} from './tutorials';
import type {Gesture} from './undo';
import type {Item, PasteContent, Settings, SourceApp, Tab} from './types';

/** The modifier of every shortcut, as the palette writes it. */
export {MOD};

const TABS: Tab[] = ['history', 'boards'];
const FLASH_MS = 1800;
const OPEN_SAMPLES = 20;
const SLOW_OPEN_MS = 400;
/** How long each slice of preparing the search may take: a key typed meanwhile waits at most this. */
const PREPARE_SLICE_MS = 8;
/** A letter found almost everywhere, and a word found nowhere but one typo away from many. */
const WARM_UP_QUERIES = ['e', 'qwxyzk'];
const ACCESS_POLL_MS = 1000;
/** How long after an opening the tip it gave is written down. */
const TIP_SAVE_MS = 1000;

export interface ViewState {
    tab: Tab;
    query: string;
    focus: number;
    marks: Marks;
    overlay: Overlay | null;
    /** The filter typed in an overlay list (actions, boards). */
    overlayQuery: string;
    overlayIndex: number;
    /** What the edit overlay and the permission card work on. */
    subject: Item | null;
    pendingOriginal: boolean;
    /** Why the paste waiting for a confirmation looks dangerous. */
    risks: string[];
    /** The board picker only creates a board, it pins nothing. */
    boardOnly: boolean;
    /** The board picker opens the chosen board instead of pinning to it. */
    boardGoto: boolean;
    /** The tutorial shown by ⌘K « Help », by id. */
    tutorial: string | null;
    flash: string | null;
    /** The tip given at this opening, if one applies and was never given (tips.ts). */
    tip: TipId | null;
    ignored: {day: string, secret: number, excluded: number};
    openTimes: number[];
    /** The shortcut that opens the palette. */
    shortcut: string;
    /** What reads the text of images, as the Rust side reports it. */
    ocrEngine: OcrEngine;
    /** Left unused too long: nothing is shown until the system says who is there (lock.ts). */
    locked: boolean;
}

export type OcrEngine = 'vision' | 'tesseract' | 'none';

const today = () => new Date().toDateString();

export class Palette {
    readonly store = new Store();
    settings: Settings = normalizeSettings({});
    v: ViewState = {
        tab: 'history', query: '', focus: 0, marks: NO_MARKS,
        overlay: null, overlayQuery: '', overlayIndex: 0, subject: null, pendingOriginal: false, risks: [], boardOnly: false, boardGoto: false, tutorial: null,
        flash: null, tip: null, ignored: {day: today(), secret: 0, excluded: 0},
        openTimes: [], shortcut: '', ocrEngine: 'vision', locked: false,
    };
    sections: Section[] = [];
    entries: Entry[] = [];
    /** The ids of the entries, and what the list was computed from: each key and drawing refreshes,
     *  and recomputing the same list over a long history would cost each time. */
    private entryIds: string[] | null = null;
    private listKey: readonly unknown[] = [];
    private flashTimer = 0;
    private prepareTimer = 0;
    private accessTimer = 0;
    /** ⌘Z and ⇧⌘Z in the editor. */
    private edits: EditHistory = editHistory('');
    /** What was typed in the editor and left unsaved, kept for the next ⌘E on the same copy. */
    private draft: {id: string, text: string} | null = null;
    /** The paste a risk card holds back until the person confirms it. */
    private heldPaste: (() => Promise<void>) | null = null;
    private pauseTimer = 0;
    private tipTimer = 0;
    /** The app the copies pasted one by one were checked against when the queue started. */
    private queueTarget: string | undefined;
    /** When the palette was last used; null before its first use since Pastille started. */
    private lastUsed: number | null = null;
    private unlocking = false;
    /** The copies pasted one by one (⇧↵), each with the paste key of the app in front. */
    readonly queue = new PasteQueue<Item>({
        paste: item => this.pasteFromQueue(item, false),
        pasteLoaded: item => this.pasteFromQueue(item, true),
        preload: async item => this.store.copy(item, this.pasteOptions(false, await this.target(), item)),
        arm: on => { invoke('paste_key', {armed: on}).catch(e => console.error('pastille: paste key', e)); },
        show: progress => {
            invoke('tray_state', {queue: progress && queueLabel(progress, this.w)}).catch(e => console.error('pastille: tray state', e));
        },
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: id => clearTimeout(id as number),
    });

    constructor(readonly redraw: () => void) {}

    get w(): Words {
        return words(this.settings.lang);
    }

    /** Recomputes what the list shows; called before each drawing. */
    refresh(): void {
        const {store, v} = this;
        // Dates (today, yesterday, a day filter) move on with the minute.
        const key = [store.state, v.tab, v.query, store.activeBoardId, Math.floor(Date.now() / 60_000), v.locked];
        if (key.some((part, i) => part !== this.listKey[i])) {
            this.sections = v.locked ? [] : v.tab === 'history'
                ? historySections(store.state.items, {text: v.query}, store.favouriteItems)
                : plainSection(store.activeItems, v.query);
            this.entries = flatten(this.sections);
            this.entryIds = null;
            this.listKey = key;
        }
        v.focus = Math.min(v.focus, Math.max(0, this.entries.length - 1));
        if (v.marks.ids.size) {
            this.entryIds ??= this.entries.flatMap(itemsOf).map(i => i.id);
            v.marks = keepShown(v.marks, this.entryIds);
        }
    }

    get focused(): Entry | undefined {
        return this.entries[this.v.focus];
    }

    /** What an action applies to: the marked copies, or the focused entry's. */
    targets(): Item[] {
        const {marks} = this.v;
        if (marks.ids.size)
            return this.entries.flatMap(itemsOf).filter((item, i, all) =>
                marks.ids.has(item.id) && all.findIndex(o => o.id === item.id) === i);
        return itemsOf(this.focused);
    }

    flash(text: string): void {
        this.v.flash = text;
        clearTimeout(this.flashTimer);
        this.flashTimer = window.setTimeout(() => { this.v.flash = null; this.redraw(); }, FLASH_MS);
        this.redraw();
    }

    reset(): void {
        this.keepDraft();
        Object.assign(this.v, {focus: 0, marks: NO_MARKS, overlay: null, overlayQuery: '', subject: null});
    }

    // ── Settings ────────────────────────────────────────────────────────────

    async loadSettings(): Promise<void> {
        this.settings = normalizeSettings(await invoke('load_settings'));
    }

    async saveSettings(next: Settings): Promise<void> {
        this.settings = next;
        this.redraw();
        try {
            this.settings = normalizeSettings(await invoke('save_settings', {settings: next}));
            this.v.shortcut = await invoke<string>('open_shortcut');
        } catch (e) {
            console.error('pastille: settings not saved', e);
        }
        this.applyRetention();
        this.redraw();
    }

    applyRetention(): void {
        this.store.applyRetention({keepDays: this.settings.keepDays, hideSecrets: this.settings.hideSecrets});
    }

    /** Shows a check in the menu bar for a moment after a paste. */
    pastedTick(): void {
        invoke('tray_state', {pasted: true}).catch(e => console.error('pastille: tray state', e));
    }

    get paused(): boolean {
        return isPaused(this.settings, Date.now());
    }

    /** The time a pause ends, as the interface shows it. */
    pausedUntilText(): string {
        const until = new Date(this.settings.pausedUntil);
        const sameDay = until.toDateString() === new Date().toDateString();
        return until.toLocaleString(this.settings.lang, sameDay ? {hour: '2-digit', minute: '2-digit'} : {weekday: 'long', hour: '2-digit', minute: '2-digit'});
    }

    // ── Events from the Rust side ───────────────────────────────────────────

    countIgnored(reason: 'secret' | 'excluded'): void {
        const {ignored} = this.v;
        const base = ignored.day === today() ? ignored : {day: today(), secret: 0, excluded: 0};
        this.v.ignored = {...base, [reason]: base[reason] + 1};
        this.redraw();
    }

    /** Each opening starts from the same place: History, an empty search, the latest copy. */
    /**
     * Between the opening and the first key there are a few hundred milliseconds: the search of the
     * history is prepared then, a few milliseconds at a time, so that no key waits for it.
     */
    private prepareSearch(): void {
        clearTimeout(this.prepareTimer);
        const {items} = this.store.state;
        const step = prepareSearch(items);
        // Once the copies are ready, a search of each kind runs once, unseen: a script engine compiles
        // a path the first time it runs it, and the first key would otherwise pay for that.
        const warm = (): void => {
            for (const text of WARM_UP_QUERIES) historySections(items, {text}, this.store.favouriteItems);
        };
        const next = (): void => {
            this.prepareTimer = window.setTimeout(step(PREPARE_SLICE_MS) ? next : warm, 0);
        };
        this.prepareTimer = window.setTimeout(next, 0);
    }

    opened(at: number): void {
        this.reset();
        Object.assign(this.v, {tab: 'history', query: ''});
        this.checkLock();
        this.v.tip = this.chooseTip();
        if (this.v.tip) this.rememberTip(this.v.tip);
        this.redraw();
        this.prepareSearch();
        requestAnimationFrame(() => {
            const ms = Math.max(0, Date.now() - at);
            this.v.openTimes = [...this.v.openTimes, ms].slice(-OPEN_SAMPLES);
            // The settings may already be open, showing the opening times.
            this.redraw();
            if (ms > SLOW_OPEN_MS)
                invoke('report_open', {ms}).catch(e => console.error('pastille: report', e));
        });
    }

    /** The tip for this opening: none when tips are off, the palette is locked, or every tip that applies was given. */
    private chooseTip(): TipId | null {
        if (!this.settings.tips || this.v.locked) return null;
        const {items} = this.store.state;
        const {store} = this;
        // The favourites are gathered only if a rule asks for them.
        return nextTip(this.settings.tipsSeen, {top: items[0], historySize: items.length, get favouriteHashes() { return store.favouriteHashes; }});
    }

    /**
     * The tip given is known as given at once, and written to disk a moment later, once: the opening
     * waits for no file, and openings in a row write once.
     */
    private rememberTip(tip: TipId): void {
        this.settings = {...this.settings, tipsSeen: seeing(this.settings.tipsSeen, tip)};
        clearTimeout(this.tipTimer);
        this.tipTimer = window.setTimeout(() => {
            // The settings may have been read again from disk meanwhile: the tip goes in again.
            this.settings = {...this.settings, tipsSeen: seeing(this.settings.tipsSeen, tip)};
            invoke('save_settings', {settings: this.settings}).catch(e => console.error('pastille: tip not remembered', e));
        }, TIP_SAVE_MS);
    }

    showSearch(q: string): void {
        this.reset();
        this.checkLock();
        Object.assign(this.v, {tab: 'history', query: this.v.locked ? '' : q});
        this.redraw();
    }

    // ── Lock ────────────────────────────────────────────────────────────────

    /** The palette is used now: the time before it locks starts again. */
    used(): void {
        if (!this.v.locked) this.lastUsed = Date.now();
    }

    /** At an opening: locks and asks who is there when the palette was left unused too long. */
    private checkLock(): void {
        if (!this.v.locked && !locksNow(this.settings, this.lastUsed, Date.now())) {
            this.used();
            return;
        }
        this.v.locked = true;
        this.unlock();
    }

    /** Asks the system (Touch ID or the password on a Mac); the palette shows its copies once it says yes. */
    async unlock(): Promise<void> {
        if (!this.v.locked || this.unlocking) return;
        this.unlocking = true;
        try {
            const opened = await invoke<boolean>('authenticate', {reason: this.w('lock.reason')});
            if (opened) {
                this.v.locked = false;
                this.used();
            } else {
                this.flash(this.w('lock.failed'));
            }
        } catch (e) {
            this.flash(this.w('lock.failed'));
            console.error('pastille: unlock failed', e);
        } finally {
            this.unlocking = false;
            this.redraw();
        }
    }

    // ── Navigation ──────────────────────────────────────────────────────────

    setTab(tab: Tab): void {
        this.v.tab = tab;
        this.reset();
        this.redraw();
    }

    setQuery(query: string): void {
        if (this.v.locked) return;
        Object.assign(this.v, {query, focus: 0});
        this.redraw();
    }

    /** ⌥⌘1 to ⌥⌘4, or ⌘K: the list keeps only this type of copy, shown as a pastille; again, every type. */
    filter(type: QuickFilter): void {
        this.setQuery(toggleKind(this.v.query, type));
    }

    focusAt(index: number): void {
        if (index !== this.v.focus) {
            this.v.focus = index;
            this.redraw();
        }
    }

    /** What a copy dragged out of the palette carries: what pasting it would write. */
    dragContent(index: number): PasteContent | null {
        const item = this.entries[index]?.item;
        return item ? this.store.content(item, this.pasteOptions(false, undefined, item)) : null;
    }

    /** A copy dropped on a board (dragged there): pinned to it, the board shown stays. */
    pinToBoard(index: number, boardId: string): void {
        const item = this.entries[index]?.item;
        const board = this.store.state.boards.find(b => b.id === boardId && typeof b.query !== 'string');
        if (!item || !board) return;
        this.store.pinTo(boardId, [item]);
        this.flash(this.w('flash.pinned', {board: this.boardName(board)}));
    }

    /**
     * A copy of the board shown dragged to the place of another (`to`, as the list counts them).
     * Only the whole board reorders: in a search or a saved search, the places are not the board's.
     */
    moveInBoard(index: number, to: number): void {
        const board = this.store.activeBoard;
        const item = this.entries[index]?.item;
        if (this.v.tab !== 'boards' || typeof board.query === 'string' || this.v.query.trim() || !item || !this.entries[to]) return;
        this.store.moveInBoard(board.id, item.id, to);
        this.v.focus = to;
        this.redraw();
    }

    mark(index: number, how: 'toggle' | 'extend'): void {
        if (!this.entries[index]) return;
        this.v.marks = how === 'extend' ? this.markRange(this.v.focus, index)
            : toggle(this.v.marks, this.entries[index].item.id, index);
        this.v.focus = index;
        this.redraw();
    }

    private markRange(from: number, to: number): Marks {
        return extend(this.v.marks, this.entries.map(e => e.item.id), from, to);
    }

    // ── Overlays ────────────────────────────────────────────────────────────

    open(overlay: Overlay): void {
        if ((overlay === 'preview' || overlay === 'edit') && !this.focused) return;
        const subject = overlay === 'edit' || overlay === 'preview' ? itemsOf(this.focused)[0] ?? null : this.v.subject;
        // Back from a tutorial, the list of tutorials opens on the one just read.
        const back = overlay === 'help' && this.v.overlay === 'tutorial';
        const overlayIndex = back ? Math.max(0, TUTORIALS.findIndex(t => t.id === this.v.tutorial)) : 0;
        let overlayQuery = '';
        if (overlay === 'edit') {
            // A draft left on this copy comes back, and ⌘Z goes back from it to the copy as it was.
            const text = subject?.text ?? '';
            const draft = this.draft?.id === subject?.id ? this.draft?.text : undefined;
            this.edits = draft === undefined ? editHistory(text) : typed(editHistory(text), draft, 0);
            overlayQuery = draft ?? text;
        }
        Object.assign(this.v, {overlay, overlayIndex, subject, overlayQuery});
        this.redraw();
    }

    /** Typing in the editor. */
    editText(text: string): void {
        this.edits = typed(this.edits, text, Date.now());
        this.v.overlayQuery = text;
    }

    /** ⌘Z or ⇧⌘Z in the editor: the text as it was before or after a burst of typing. */
    private stepEdit(back: boolean): void {
        const [text, edits] = back ? undoEdit(this.edits) : redoEdit(this.edits);
        if (text === null) return;
        this.edits = edits;
        this.v.overlayQuery = text;
        this.redraw();
    }

    /** Leaving the editor without saving: what was typed is kept, and the status line says where. */
    private keepDraft(): void {
        const {overlay, subject, overlayQuery} = this.v;
        if (overlay !== 'edit' || !subject) return;
        if (overlayQuery === subject.text) {
            if (this.draft?.id === subject.id) this.draft = null;
            return;
        }
        this.draft = {id: subject.id, text: overlayQuery};
        this.flash(this.w('flash.draftKept', {mod: MOD}));
    }

    /** ⌘K « Help », then a tutorial: its card, which ← leaves for the list. */
    openTutorial(id: string): void {
        Object.assign(this.v, {overlay: 'tutorial', tutorial: id, overlayQuery: '', overlayIndex: 0});
        this.redraw();
    }

    newBoard(): void {
        this.v.boardOnly = true;
        this.open('boards');
    }

    /** ⌘K « Go to a board… »: the picker of ⌘T, which opens the board chosen. */
    pickBoard(): void {
        this.v.boardGoto = true;
        this.open('boards');
    }

    goToBoard(id: string): void {
        this.store.goToBoard(id);
        this.closeOverlay();
        this.setTab('boards');
    }

    stepBoard(step: 1 | -1): void {
        if (this.v.tab !== 'boards' || this.store.state.boards.length < 2) return;
        this.store.stepBoard(step);
        this.reset();
        this.redraw();
    }

    closeOverlay(): void {
        this.keepDraft();
        clearInterval(this.accessTimer);
        this.heldPaste = null;
        Object.assign(this.v, {overlay: null, overlayQuery: '', overlayIndex: 0, boardOnly: false, boardGoto: false});
        this.redraw();
    }

    // ── Operations ──────────────────────────────────────────────────────────

    /** A favourite's template is expanded, in its tab or found by a search in the history. */
    private pasteOptions(original: boolean, target?: string, item?: Item) {
        const template = this.v.tab === 'boards' || (!!item && this.store.isFavourite(item));
        return {original, template, cleanLinks: this.settings.cleanLinks,
            rejoinPdf: this.settings.rejoinPdf, tidyAi: this.settings.tidyAi, target};
    }

    /** The app the paste goes to: the one in front, since the palette never takes the focus. */
    private async target(): Promise<string | undefined> {
        try {
            return (await invoke<string | null>('target_app')) ?? undefined;
        } catch (e) {
            console.error('pastille: target app', e);
            return undefined;
        }
    }

    /** A risky command on its way to a terminal: shows why and holds the paste. True when held. */
    private holdRisky(items: Item[], target: string | undefined, resume: () => Promise<void>): boolean {
        const risks = [...new Set(items.flatMap(i => needsWarning(i, target)))];
        if (!risks.length) return false;
        Object.assign(this.v, {overlay: 'risky', subject: items[0], risks});
        this.heldPaste = resume;
        this.redraw();
        return true;
    }

    /** "Paste anyway" on the risk card. */
    async pasteAnyway(): Promise<void> {
        const resume = this.heldPaste;
        this.closeOverlay();
        if (resume) await resume();
    }

    async paste(item: Item | undefined, original = false, confirmed = false): Promise<void> {
        if (!item) return;
        if (!(await invoke<boolean>('accessibility_status')))
            return this.askAccess(item, original);
        const target = await this.target();
        if (!confirmed && this.holdRisky([item], target, () => this.paste(item, original, true))) return;
        try {
            await this.store.paste(item, this.pasteOptions(original, target, item));
            this.pastedTick();
        } catch (e) {
            if (String(e).includes('accessibility')) return this.askAccess(item, original);
            this.flash(this.w('flash.pasteFailed', {error: String(e)}));
        }
    }

    /** ↵: the focused copy, or every selected copy as one block. */
    pasteFocused(original: boolean): Promise<void> {
        if (this.v.marks.ids.size > 1)
            return this.pasteJoined('\n', original);
        const entry = this.focused;
        return this.paste(itemsOf(entry)[0], original);
    }

    /** ⇧↵: the selected copies go one by one; the first now, each next one at the paste key of any app. */
    async pasteOneByOne(items = queueOrder(this.v.marks, this.targets()), confirmed = false): Promise<void> {
        if (items.length < 2) return this.paste(items[0]);
        if (!(await invoke<boolean>('accessibility_status')))
            return this.askAccess(items[0], false);
        const target = await this.target();
        if (!confirmed && this.holdRisky(items, target, () => this.pasteOneByOne(items, true))) return;
        this.queueTarget = target;
        this.v.marks = NO_MARKS;
        try {
            await this.queue.start(items);
        } catch (e) {
            this.flash(this.w('flash.pasteFailed', {error: String(e)}));
        }
    }

    /**
     * One copy of the queue, into the app in front now. A risky command on its way to a terminal
     * the queue was not checked against ends the queue: there is no palette to show the card on.
     */
    private async pasteFromQueue(item: Item, loaded: boolean): Promise<void> {
        const target = await this.target();
        if (target !== this.queueTarget && needsWarning(item, target).length)
            throw new Error(`risky paste held back in ${target}`);
        if (loaded) await this.store.pasteLoaded(item);
        else await this.store.paste(item, this.pasteOptions(false, target, item));
        this.pastedTick();
    }

    private askAccess(item: Item, original: boolean): void {
        Object.assign(this.v, {overlay: 'access', subject: item, pendingOriginal: original});
        clearInterval(this.accessTimer);
        this.accessTimer = window.setInterval(async () => {
            if (await invoke<boolean>('accessibility_status').catch(() => false))
                this.closeOverlay();
        }, ACCESS_POLL_MS);
        this.redraw();
    }

    openAccessSettings(): void {
        invoke('open_accessibility_settings').catch(e => console.error('pastille: settings', e));
    }

    async copyInstead(): Promise<void> {
        const item = this.v.subject;
        this.closeOverlay();
        if (item) await this.copy([item], this.v.pendingOriginal);
    }

    async copy(items = this.targets(), original = false): Promise<void> {
        const item = items[0];
        if (!item) return;
        try {
            await this.store.copy(item, this.pasteOptions(original, undefined, item));
            this.flash(this.w('flash.copied'));
        } catch (e) {
            this.flash(this.w('flash.pasteFailed', {error: String(e)}));
        }
    }

    /** Several copies, in the order shown, pasted as one block. */
    async pasteJoined(separator: string, original = false, items = this.targets(), confirmed = false): Promise<void> {
        if (!items.length) return;
        if (!(await invoke<boolean>('accessibility_status')))
            return this.askAccess(items[0], original);
        const target = await this.target();
        if (!confirmed && this.holdRisky(items, target, () => this.pasteJoined(separator, original, items, true))) return;
        try {
            await this.store.pasteJoined(items, separator, this.pasteOptions(original, target));
            this.v.marks = NO_MARKS;
            this.pastedTick();
        } catch (e) {
            this.flash(this.w('flash.pasteFailed', {error: String(e)}));
        }
    }

    async pasteRead(item: Item | undefined): Promise<void> {
        if (!item?.ocrText) return;
        if (!(await invoke<boolean>('accessibility_status')))
            return this.askAccess(item, false);
        try {
            await this.store.pasteRead(item);
            this.pastedTick();
        } catch (e) {
            this.flash(this.w('flash.pasteFailed', {error: String(e)}));
        }
    }

    /** ⌘O: the page a copy came from, or else its app. */
    async openSource(item = this.targets()[0]): Promise<void> {
        const url = item?.source?.url;
        const bundle = item?.app?.bundle;
        if (!url && !bundle) return this.flash(this.w('flash.noSource'));
        try {
            await invoke('open_source', {url: url ?? null, bundle: bundle ?? null});
        } catch (e) {
            this.flash(this.w('flash.pasteFailed', {error: String(e)}));
        }
    }

    forgetDay(item: Item | undefined): void {
        if (item) this.forget(() => this.store.forgetDay(item.createdAt));
    }

    private forget(run: () => void): void {
        const before = this.store.state.items.length;
        run();
        this.v.marks = NO_MARKS;
        this.flash(this.w('flash.forgotten', {n: before - this.store.state.items.length, mod: MOD}));
    }

    /** Keeps the typed search as a board that fills itself. */
    saveSearch(): void {
        const query = this.v.query.trim();
        if (!query) return;
        this.store.saveSearch(query);
        this.v.tab = 'boards';
        this.v.query = '';
        this.reset();
        this.flash(this.w('flash.savedSearch', {board: query}));
    }

    remove(items = this.targets()): void {
        if (!items.length) return;
        const ids = items.map(i => i.id);
        if (this.v.tab === 'history') this.store.removeItems(ids);
        else if (typeof this.store.activeBoard.query === 'string') this.store.removeItems(ids);
        else this.store.unpin(this.store.activeBoard.id, ids);
        this.v.marks = NO_MARKS;
        this.flash(this.w('flash.deleted', {n: ids.length, mod: MOD}));
    }

    undo(): void {
        const gesture = this.store.undo();
        if (gesture) this.flash(this.w('flash.undone', {what: this.gestureText(gesture)}));
    }

    redo(): void {
        const gesture = this.store.redo();
        if (gesture) this.flash(this.w('flash.redone', {what: this.gestureText(gesture)}));
    }

    /** What a gesture did, as ⌘K and the status line say it after Undo or Redo. */
    gestureText(gesture: Gesture): string {
        switch (gesture.kind) {
        case 'delete': case 'forget': return plural(this.w, `gesture.${gesture.kind}`, gesture.n);
        case 'unpin': case 'pin':
            return plural(this.w, `gesture.${gesture.kind}`, gesture.n, {board: this.boardName(gesture.board)});
        case 'removeBoard': return this.w('gesture.removeBoard', {board: this.boardName(gesture.board)});
        case 'move': return this.w('gesture.move', {board: this.boardName(gesture.board)});
        case 'edit': return this.w('gesture.edit');
        default: {
            const never: never = gesture;
            return never;
        }
        }
    }

    /** ⌘T: the copies go to Favorites at once; ⌘K → « Pin to a board… » picks another board. */
    favourite(): void {
        this.pinTo(this.store.favouriteBoardId);
    }

    selectAll(): void {
        this.v.marks = selectAll(this.v.marks, this.entries.flatMap(itemsOf).map(i => i.id));
        this.redraw();
    }

    pinTo(boardId: string): void {
        const items = this.v.boardOnly ? [] : this.targets();
        this.store.setActiveBoard(boardId);
        this.closeOverlay();
        if (!items.length) return;
        this.store.pinTo(boardId, items);
        const board = this.store.state.boards.find(b => b.id === boardId);
        this.v.marks = NO_MARKS;
        this.flash(this.w('flash.pinned', {board: board ? this.boardName(board) : ''}));
    }

    createBoardAndPin(name: string): void {
        const id = this.store.addBoard(name.trim());
        this.pinTo(id);
    }

    boardName(board: {id: string, name: string}): string {
        return board.name === 'Favoris' && board.id === 'favoris' ? this.w('board.default') : board.name;
    }

    async saveEdit(text: string): Promise<void> {
        const item = this.v.subject;
        if (!item) return;
        const edited = await this.store.edit(item, text);
        this.draft = null;
        this.v.overlay = null;
        this.closeOverlay();
        await this.paste(edited);
    }

    /** Nothing more is kept from this app, and what was kept from it is forgotten (⌘Z brings it back). */
    exclude(app: SourceApp | undefined): void {
        if (!app) return;
        this.saveSettings(excludeApp(this.settings, app));
        const before = this.store.state.items.length;
        this.store.forgetApp(app.bundle);
        this.v.marks = NO_MARKS;
        const n = before - this.store.state.items.length;
        this.flash(n ? this.w('flash.excludedForgot', {app: app.name, n, mod: MOD}) : this.w('flash.excluded', {app: app.name}));
    }

    allow(bundle: string): void {
        this.saveSettings(allowApp(this.settings, bundle));
    }

    pause(pause: Pause): void {
        const until = pauseEnd(pause, Date.now());
        this.saveSettings({...this.settings, pausedUntil: until});
        clearTimeout(this.pauseTimer);
        this.pauseTimer = window.setTimeout(() => this.redraw(), until - Date.now() + 1000);
        this.flash(this.w('flash.paused', {time: this.pausedUntilText()}));
    }

    resume(): void {
        clearTimeout(this.pauseTimer);
        this.saveSettings({...this.settings, pausedUntil: 0});
        this.flash(this.w('flash.resumed'));
    }

    run(c: Command): void {
        switch (c.kind) {
        case 'close': invoke('hide_window'); break;
        case 'unmark': this.v.marks = NO_MARKS; this.redraw(); break;
        case 'closeOverlay': this.closeOverlay(); break;
        case 'move':
            this.v.focus = Math.max(0, Math.min(this.entries.length - 1, this.v.focus + c.step));
            this.redraw(); break;
        case 'extend': {
            const to = Math.max(0, Math.min(this.entries.length - 1, this.v.focus + c.step));
            this.v.marks = this.markRange(this.v.focus, to);
            this.v.focus = to;
            this.redraw(); break;
        }
        case 'paste': this.pasteFocused(c.original); break;
        case 'pasteOneByOne': this.pasteOneByOne(); break;
        case 'pasteNth': this.paste(itemsOf(this.entries[c.index])[0]); break;
        case 'openSource': this.openSource(); break;
        case 'selectAll': this.selectAll(); break;
        case 'delete': this.remove(); break;
        case 'held': break;
        case 'undo': this.undo(); break;
        case 'redo': this.redo(); break;
        case 'favourite': this.favourite(); break;
        case 'copy': this.copy(); break;
        case 'open': this.open(c.overlay); break;
        case 'tab': this.setTab(TABS[(TABS.indexOf(this.v.tab) + c.step + TABS.length) % TABS.length]); break;
        case 'focusSearch': {
            const input = document.getElementById('q') as HTMLInputElement | null;
            input?.focus();
            input?.select();
            break;
        }
        case 'board': this.stepBoard(c.step); break;
        case 'filter': this.filter(c.type); break;
        case 'editUndo': this.stepEdit(true); break;
        case 'editRedo': this.stepEdit(false); break;
        }
    }
}
