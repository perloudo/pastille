// SPDX-License-Identifier: MIT
// Everything the palette shows, as plain data: what the web interface draws with the DOM
// (view.ts) and the native macOS palette draws with AppKit. No DOM here.

import {describeFilters} from '@pastille/core/query';

import {MIN_PASSWORD} from './backupflow.ts';
import {actionRows, boardRows, helpRows} from './choices';
import {MOD, type Palette} from './controller';
import {ALT} from './platform';
import {itemsOf, worthFavouriting} from './entries';
import {TIPS, plural, type Words} from './i18n';
import {previewOf, previewTitle, type Preview} from './preview';
import {rows, type RowWindow, type ViewRow} from './rowlist';
import type {Tab} from './types';
import {TUTORIALS, tutorialCard} from './tutorials';

export {numberKey} from './rowlist';

export const SAVED_MARK = '⌕ ';
const TABS: Tab[] = ['history', 'boards'];

type ViewOverlay =
    | {kind: 'actions' | 'boards' | 'help', title: string, placeholder: string, query: string, index: number,
        choices: Array<{label: string, keys: string}>}
    | {kind: 'preview', title: string, keys: string, preview: Preview}
    | {kind: 'edit', title: string, hint: string, text: string}
    /** A password, drawn masked; what is typed never comes back in the view, only whether the field is empty. */
    | {kind: 'secret', title: string, hint: string, empty: boolean}
    | {kind: 'access', title: string, text: string, open: string, copy: string, waiting: string}
    | {kind: 'warn', title: string, text: string, cancel: string, proceed: string, note: string}
    | {kind: 'settings'};

export interface ViewModel {
    lang: string;
    query: string;
    placeholder: string;
    chips: Array<{token: string, type: string, without: string}>;
    tab: Tab;
    tabs: Array<{id: Tab, label: string}>;
    board: null | {
        boards: Array<{id: string, label: string}>, active: string, newLabel: string,
        keys: string, saved: string | null, snippetPlaceholder: string,
    };
    /** The rows from `rowsFrom` on: every row, or only a window of them when the drawing asked for one. */
    rows: ViewRow[];
    rowsFrom: number;
    /** How many rows the whole list has, and the row of the focused copy (-1 when none). */
    rowCount: number;
    focusRow: number;
    sectionRows: number[];
    empty: null | {title: string, text: string};
    status: string;
    flash: boolean;
    actionsKeys: string;
    actionsLabel: string;
    overlay: ViewOverlay | null;
}

/** What an empty list says, by tab and search. */
export function emptyMessage(p: Palette): {title: string, text: string} {
    const w = p.w;
    const saved = p.v.tab === 'boards' ? p.store.activeBoard.query : undefined;
    if (p.v.locked) return {title: w('lock.title'), text: w('lock.text')};
    if (p.v.query.trim()) return {title: w('empty.search'), text: w('empty.searchText', {q: p.v.query})};
    if (p.v.tab === 'history') return {title: w('empty.history'), text: w('empty.historyText')};
    if (typeof saved === 'string') return {title: w('empty.saved'), text: w('empty.savedText', {q: saved})};
    return {title: w('empty.board'), text: w('empty.boardText', {key: `${MOD}T`, mod: MOD})};
}

/** One line, the most useful thing to say now: a confirmation, the selection, what was protected, or a tip. */
export function statusText(p: Palette): string {
    const w = p.w;
    const {v} = p;
    if (v.flash) return v.flash;
    if (v.marks.ids.size) return w('status.marked', {n: v.marks.ids.size});
    if (p.paused) return w('status.paused', {time: p.pausedUntilText()});
    if (v.ignored.day === new Date().toDateString()) {
        if (v.ignored.secret) return plural(w, 'status.ignored', v.ignored.secret);
        if (v.ignored.excluded) return plural(w, 'status.excluded', v.ignored.excluded);
    }
    const focused = v.tab === 'history' ? itemsOf(p.focused)[0] : undefined;
    if (focused && worthFavouriting(focused, p.store.favouriteHashes))
        return w('status.favourite', {n: focused.uses ?? 0, mod: MOD});
    const tip = w(TIPS[v.tip % TIPS.length], {mod: MOD, alt: ALT});
    return w('status.tip', {tip});
}

function board(p: Palette): ViewModel['board'] {
    if (p.v.tab !== 'boards') return null;
    const w = p.w;
    const active = p.store.activeBoard;
    return {
        boards: p.store.state.boards.map(b => ({id: b.id, label: (typeof b.query === 'string' ? SAVED_MARK : '') + p.boardName(b)})),
        active: active.id,
        newLabel: w('board.newOption'),
        keys: p.store.state.boards.length > 1 ? '← →' : '',
        saved: typeof active.query === 'string' ? w('board.saved', {q: active.query}) : null,
        snippetPlaceholder: w('board.snippet'),
    };
}

/** The words of the card that holds back a risky command. */
export function riskWords(risks: string[], w: Words): {title: string, text: string, cancel: string, proceed: string, note: string} {
    const said = risks.map(r => w(`risk.${r}` as Parameters<Words>[0]));
    return {title: w('risky.title'), text: w('risky.text', {risks: said.join(w('risk.and'))}),
        cancel: w('risky.cancel'), proceed: w('risky.proceed'), note: w('risky.note')};
}

function overlay(p: Palette): ViewOverlay | null {
    const w = p.w;
    const {v} = p;
    switch (v.overlay) {
    case 'actions':
        return {kind: 'actions', title: w('actions.title'), placeholder: w('actions.filter'), query: v.overlayQuery,
            index: v.overlayIndex, choices: actionRows(p).map(({label, keys}) => ({label, keys}))};
    case 'boards':
        return {kind: 'boards', title: v.boardGoto ? w('boards.gotoTitle') : w('boards.title'),
            placeholder: v.boardGoto ? w('boards.gotoFilter') : w('boards.new'), query: v.overlayQuery,
            index: v.overlayIndex, choices: boardRows(p).map(({label, keys}) => ({label, keys}))};
    case 'help':
        return {kind: 'help', title: w('help.title'), placeholder: w('help.filter'), query: v.overlayQuery,
            index: v.overlayIndex, choices: helpRows(p).map(({label, keys}) => ({label, keys}))};
    case 'tutorial': {
        const t = TUTORIALS.find(x => x.id === v.tutorial);
        if (!t) return null;
        const card = tutorialCard(t, w);
        return {kind: 'preview', title: card.title, keys: card.keys, preview: {type: 'text', text: card.text}};
    }
    case 'preview':
        return v.subject ? {kind: 'preview', title: previewTitle(v.subject, w, p.settings.lang), keys: `${MOD}Y`,
            preview: previewOf(v.subject, w, v.query)} : null;
    case 'edit':
        return {kind: 'edit', title: w('edit.title'), hint: w('edit.hint', {mod: MOD}), text: v.overlayQuery};
    // The native palettes draw it as the editor: a field, a title and a hint.
    case 'secret': {
        const step = v.secret ?? 'backup';
        return {kind: 'secret', title: w(`secret.${step}.title`), hint: w(`secret.${step}.hint`, {min: String(MIN_PASSWORD)}),
            empty: v.overlayQuery === ''};
    }
    case 'rename':
        return {kind: 'edit', title: w('rename.title'), hint: w('rename.hint'), text: v.overlayQuery};
    case 'access':
        return {kind: 'access', title: w('access.title'), text: w('access.text'), open: w('access.open'),
            copy: w('access.copy'), waiting: w('access.waiting')};
    case 'risky':
        return {kind: 'warn', ...riskWords(v.risks, w)};
    case 'settings':
        return {kind: 'settings'};
    default:
        return null;
    }
}

/** The whole palette, after `p.refresh()`; with `window`, only those rows of the list. */
export function viewModel(p: Palette, window?: RowWindow): ViewModel {
    const w = p.w;
    const list = rows(p, window);
    return {
        lang: p.settings.lang,
        query: p.v.query,
        placeholder: w('search.placeholder'),
        chips: describeFilters(p.v.query).map(c => ({token: c.token, type: c.type, without: c.without})),
        tab: p.v.tab,
        tabs: TABS.map(id => ({id, label: w(`tab.${id}`)})),
        board: board(p),
        rows: list.rows,
        rowsFrom: window?.from ?? 0,
        rowCount: list.rowCount,
        focusRow: list.focusRow,
        sectionRows: list.sectionRows,
        empty: p.entries.length ? null : emptyMessage(p),
        status: statusText(p),
        flash: Boolean(p.v.flash),
        actionsKeys: `${MOD}K`,
        actionsLabel: w('footer.actions'),
        overlay: overlay(p),
    };
}
