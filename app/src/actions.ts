// SPDX-License-Identifier: MIT
// Every action of ⌘K, declared once: the copies it fits, how many it takes, its words and its shortcut.
// ⌘K lists only the actions that apply to the copies selected now, those made for their type right after Paste.
// One list to recognise, nothing to remember.

import {normalize} from '@pastille/core/search';

import type {Palette} from './controller';
import type {Words} from './i18n.ts';
import {imageFileOf} from './images.ts';
import {ALT, IS_MAC, MOD, SHIFT} from './platform.ts';
import {PAUSES} from './settings.ts';
import type {Item, Kind, Tab} from './types';

/** One line of ⌘K. */
export interface Action {
    id: string;
    label: string;
    keys: string;
    /** Listed only once typed: rare, or destructive. */
    rare?: boolean;
    run: (p: Palette) => void;
}

/** What decides which actions apply: the copies they would act on, and the palette around them. */
export interface Situation {
    copies: readonly Item[];
    tab: Tab;
    query: string;
    isFavourite: (copy: Item) => boolean;
    isExcluded: (bundle: string) => boolean;
    /** The board shown is a saved search, which fills itself. */
    savedSearch: boolean;
    boardName: string;
    boardCount: number;
    /** How many copies the list shows, and the history holds. */
    listed: number;
    historySize: number;
    /** The gestures ⌘Z and ⇧⌘Z would take back or bring back, in words; null when there is none. */
    undo: string | null;
    redo: string | null;
    paused: boolean;
}

/** How many copies an action takes: exactly one, two or more, or one or more. */
type Count = 'one' | 'many' | 'some';

/** An action on the selected copies (or the focused one). */
interface CopyAction {
    on: 'copies';
    id: string;
    count: Count;
    /** The type of copy it is made for: listed right after Paste, and only when every copy is of that type. */
    own?: Kind;
    /** Whether it applies to a copy; it must apply to each one. */
    fits?: (copy: Item) => boolean;
    /** Whether the palette around allows it. */
    when?: (s: Situation) => boolean;
    label: (w: Words, copies: readonly Item[]) => string;
    keys: string;
    rare?: boolean;
    run: (p: Palette, copies: Item[]) => void;
}

/** An action on the palette itself, whatever is selected. */
interface PaletteAction {
    on: 'palette';
    id: string;
    when?: (s: Situation) => boolean;
    label: (w: Words, s: Situation) => string;
    keys: string;
    rare?: boolean;
    run: (p: Palette) => void;
}

type Declared = CopyAction | PaletteAction;

/** The types a copy counts as: an image file copied in the Finder is a file and an image. */
const typesOf = (copy: Item): Kind[] => imageFileOf(copy) ? ['file', 'image'] : [copy.kind];
/** Text, which can lose its formatting, be edited, or be joined to another. */
const textual = (copy: Item): boolean => copy.kind === 'text' || copy.kind === 'link' || copy.kind === 'code';

// Most used first, destructive last. A rare action stays out of the list until it is typed: ⌘K opens
// short, and nothing is lost.
const DECLARED: readonly Declared[] = [
    {on: 'copies', id: 'pasteRead', count: 'one', own: 'image', fits: c => Boolean(c.ocrText),
        label: w => w('action.pasteRead'), keys: '', run: (p, [c]) => p.pasteRead(c)},
    {on: 'copies', id: 'paste', count: 'one',
        label: w => w('action.paste'), keys: '↵', run: p => p.pasteFocused(false)},
    {on: 'copies', id: 'original', count: 'one', fits: textual,
        label: w => w('action.pasteOriginal'), keys: `${ALT}↵`, run: p => p.pasteFocused(true)},
    {on: 'copies', id: 'joined', count: 'many', fits: c => c.kind !== 'image',
        label: (w, cs) => w('action.pasteJoined', {n: cs.length}), keys: '↵', run: (p, cs) => p.pasteJoined('\n', false, cs)},
    {on: 'copies', id: 'oneByOne', count: 'many',
        label: (w, cs) => w('action.pasteOneByOne', {n: cs.length}), keys: `${SHIFT}↵`, run: p => p.pasteOneByOne()},
    {on: 'copies', id: 'joinedComma', count: 'many', fits: textual,
        label: (w, cs) => w('action.pasteJoinedComma', {n: cs.length}), keys: '', run: (p, cs) => p.pasteJoined(', ', false, cs)},
    {on: 'copies', id: 'joinedSpace', count: 'many', fits: textual, rare: true,
        label: (w, cs) => w('action.pasteJoinedSpace', {n: cs.length}), keys: '', run: (p, cs) => p.pasteJoined(' ', false, cs)},
    {on: 'copies', id: 'copy', count: 'one',
        label: w => w('action.copy'), keys: `${MOD}C`, run: (p, cs) => p.copy(cs)},
    {on: 'copies', id: 'pin', count: 'some', when: s => s.tab === 'history' && s.copies.some(c => !s.isFavourite(c)),
        label: w => w('action.pin'), keys: `${MOD}T`, run: p => p.favourite()},
    {on: 'copies', id: 'pinGroup', count: 'some', when: s => !(s.tab === 'boards' && s.savedSearch),
        label: w => w('action.pinGroup'), keys: '', run: p => p.open('boards')},
    {on: 'copies', id: 'preview', count: 'one',
        label: w => w('action.preview'), keys: `${MOD}Y`, run: p => p.open('preview')},
    {on: 'copies', id: 'edit', count: 'one', fits: textual,
        label: w => w('action.edit'), keys: `${MOD}E`, run: p => p.open('edit')},
    {on: 'copies', id: 'pinHour', count: 'some', rare: true, when: s => s.tab === 'history',
        label: w => w('action.pinHour'), keys: '', run: (p, cs) => p.pinFor('1h', cs)},
    {on: 'copies', id: 'pinTomorrow', count: 'some', rare: true, when: s => s.tab === 'history',
        label: w => w('action.pinTomorrow'), keys: '', run: (p, cs) => p.pinFor('tomorrow', cs)},
    {on: 'copies', id: 'unpinFor', count: 'some', rare: true, fits: c => (c.pinnedUntil ?? 0) > Date.now(),
        when: s => s.tab === 'history', label: w => w('action.unpinFor'), keys: '', run: (p, cs) => p.pinFor(null, cs)},
    {on: 'copies', id: 'toTop', count: 'some', rare: true, when: s => s.tab === 'history',
        label: w => w('action.toTop'), keys: '', run: (p, cs) => p.bringToTop(cs)},
    {on: 'copies', id: 'rename', count: 'one', rare: true,
        label: w => w('action.rename'), keys: '', run: (p, [c]) => p.rename(c)},
    {on: 'copies', id: 'openSource', count: 'one', fits: c => Boolean(c.source?.url || c.app?.bundle),
        label: w => w('action.openSource'), keys: `${MOD}O`, run: (p, [c]) => p.openSource(c)},
    {on: 'copies', id: 'delete', count: 'some',
        label: w => w('action.delete'), keys: '⌫', run: (p, cs) => p.remove(cs)},
    {on: 'palette', id: 'undo', when: s => s.undo !== null,
        label: (w, s) => w('action.undo', {what: s.undo ?? ''}), keys: `${MOD}Z`, run: p => p.undo()},
    {on: 'palette', id: 'redo', when: s => s.redo !== null,
        label: (w, s) => w('action.redo', {what: s.redo ?? ''}), keys: IS_MAC ? `${SHIFT}${MOD}Z` : `${MOD}${SHIFT}Z`,
        run: p => p.redo()},
    {on: 'palette', id: 'saveSearch', when: s => s.tab === 'history' && s.query.trim() !== '',
        label: w => w('action.saveSearch'), keys: '', run: p => p.saveSearch()},
    {on: 'palette', id: 'all', when: s => s.listed > 0,
        label: w => w('action.selectAll'), keys: `${MOD}A`, run: p => p.selectAll()},
    {on: 'copies', id: 'moveUp', count: 'one', rare: true, when: s => s.tab === 'boards' && !s.savedSearch,
        label: w => w('action.moveUp'), keys: `${ALT}↑`, run: p => p.moveCopy(-1)},
    {on: 'copies', id: 'moveDown', count: 'one', rare: true, when: s => s.tab === 'boards' && !s.savedSearch,
        label: w => w('action.moveDown'), keys: `${ALT}↓`, run: p => p.moveCopy(1)},
    {on: 'palette', id: 'newBoard', rare: true, label: w => w('action.newBoard'), keys: '', run: p => p.newBoard()},
    {on: 'palette', id: 'renameBoard', when: s => s.tab === 'boards', rare: true,
        label: (w, s) => w('action.renameBoard', {board: s.boardName}), keys: '', run: p => p.renameBoard()},
    {on: 'palette', id: 'moveBoardLeft', when: s => s.tab === 'boards' && s.boardCount > 1, rare: true,
        label: (w, s) => w('action.moveBoardLeft', {board: s.boardName}), keys: `${ALT}←`, run: p => p.moveBoard(-1)},
    {on: 'palette', id: 'moveBoardRight', when: s => s.tab === 'boards' && s.boardCount > 1, rare: true,
        label: (w, s) => w('action.moveBoardRight', {board: s.boardName}), keys: `${ALT}→`, run: p => p.moveBoard(1)},
    {on: 'palette', id: 'exportBoard', when: s => s.tab === 'boards' && !s.savedSearch, rare: true,
        label: (w, s) => w('action.exportBoard', {board: s.boardName}), keys: '', run: p => void p.exportBoard()},
    {on: 'palette', id: 'importBoard', rare: true, label: w => w('action.importBoard'), keys: '', run: p => void p.importBoard()},
    {on: 'palette', id: 'backup', rare: true, label: w => w('action.backup'), keys: '', run: p => p.backup.start()},
    {on: 'palette', id: 'restore', rare: true, label: w => w('action.restore'), keys: '', run: p => void p.backup.restore()},
    {on: 'palette', id: 'gotoBoard', when: s => s.boardCount > 1,
        label: w => w('action.gotoBoard'), keys: '', run: p => p.pickBoard()},
    {on: 'copies', id: 'exclude', count: 'one', fits: c => Boolean(c.app),
        when: s => s.tab === 'history' && !s.copies.some(c => c.app && s.isExcluded(c.app.bundle)), label: (w, [c]) => w('action.exclude', {app: c.app?.name ?? ''}),
        keys: '', run: (p, [c]) => p.exclude(c.app)},
    {on: 'palette', id: 'resume', when: s => s.paused,
        label: w => w('action.resume'), keys: '', run: p => p.resume()},
    ...PAUSES.map((pause): PaletteAction => ({on: 'palette', id: `pause-${pause}`, when: s => !s.paused, rare: pause !== '1h',
        label: w => w(`action.pause${pause}`), keys: '', run: p => p.pause(pause)})),
    {on: 'palette', id: 'settings', label: w => w('action.settings'), keys: `${MOD},`, run: p => p.open('settings')},
    {on: 'palette', id: 'help', label: w => w('action.help'), keys: '', run: p => p.open('help')},
    {on: 'copies', id: 'forgetDay', count: 'one', when: s => s.tab === 'history', rare: true,
        label: w => w('action.forgetDay'), keys: '', run: (p, [c]) => p.forgetDay(c)},
    {on: 'palette', id: 'clear', when: s => s.tab === 'history' && s.historySize > 0, rare: true,
        label: w => w('action.clearHistory'), keys: '', run: p => p.clearHistory()},
    {on: 'palette', id: 'removeBoard', when: s => s.tab === 'boards' && s.boardCount > 1, rare: true,
        label: (w, s) => w('action.removeBoard', {board: s.boardName}), keys: '', run: p => p.store.removeBoard(p.store.activeBoard.id)},
];

function counted(count: Count, n: number): boolean {
    switch (count) {
    case 'one': return n === 1;
    case 'many': return n > 1;
    case 'some': return n > 0;
    default: return count satisfies never;
    }
}

function applies(d: Declared, s: Situation): boolean {
    if (d.when && !d.when(s)) return false;
    if (d.on === 'palette') return true;
    return counted(d.count, s.copies.length) && s.copies.every(c =>
        (!d.own || typesOf(c).includes(d.own)) && (!d.fits || d.fits(c)));
}

/**
 * The actions that apply in `s`, in their order, with those made for the type of the copies moved up
 * right after Paste: ↵ pastes already, so Paste stays first, and what only this copy can do comes next.
 */
export function actionsFor(s: Situation, w: Words): Action[] {
    const fitting = DECLARED.filter(d => applies(d, s));
    const own = fitting.filter(d => d.on === 'copies' && d.own);
    const rest = fitting.filter(d => !own.includes(d));
    const after = rest.findIndex(d => d.id === 'paste') + 1;
    const copies = [...s.copies];
    return [...rest.slice(0, after), ...own, ...rest.slice(after)].map((d): Action => d.on === 'copies'
        ? {id: d.id, label: d.label(w, copies), keys: d.keys, rare: d.rare, run: p => d.run(p, copies)}
        : {id: d.id, label: d.label(w, s), keys: d.keys, rare: d.rare, run: d.run});
}

/** The palette now, as the actions see it: the marked copies, or else the focused one. */
export function situationOf(p: Palette): Situation {
    const {store} = p;
    return {
        copies: p.targets(), tab: p.v.tab, query: p.v.query,
        isFavourite: copy => store.isFavourite(copy),
        isExcluded: bundle => p.settings.excludedApps.some(a => a.bundle === bundle),
        savedSearch: typeof store.activeBoard.query === 'string',
        boardName: p.boardName(store.activeBoard), boardCount: store.state.boards.length,
        listed: p.entries.length, historySize: store.state.items.length,
        undo: store.toUndo && p.gestureText(store.toUndo), redo: store.toRedo && p.gestureText(store.toRedo),
        paused: p.paused,
    };
}

/** Actions whose label contains every typed word, accents ignored; with nothing typed, the rare ones wait. */
export function filterActions(actions: Action[], query: string): Action[] {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return actions.filter(a => !a.rare);
    return actions.filter(a => words.every(word => normalize(a.label).includes(word)));
}
