// SPDX-License-Identifier: MIT
// The history as GNOME Shell runs it: the palette's bundle in plain GJS with a fake backend, fed
// copies the way the extension feeds them. Run by linux/test/run.sh.
//   gjs -m linux/test/history.test.js <engine.js>

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import {makeSandbox} from '../lib/sandbox.js';

const [enginePath] = ARGV;
if (!enginePath) throw new Error('usage: history.test.js <engine.js>');
const {createEngine} = await import(Gio.File.new_for_path(enginePath).get_uri());

let failures = 0;
const check = (name, ok, detail = '') => {
    print(`${ok ? 'ok' : 'not ok'} - ${name}${ok || !detail ? '' : `: ${detail}`}`);
    if (!ok) failures++;
};

const called = [];
const inbox = [];
const settings = {lang: 'en', openShortcut: 'Ctrl+P', keepDays: 0, cleanLinks: true, rejoinPdf: true, tidyAi: true,
    hideSecrets: true, excludedApps: [], openAtLogin: true, pausedUntil: 0};
const answers = {
    load_settings: () => settings,
    save_settings: args => args.settings,
    open_shortcut: () => settings.openShortcut,
    ocr_engine: () => 'none',
    load_state: () => '',
    save_state: () => null,
    take_clips: () => inbox.splice(0),
    ready: () => null,
    accessibility_status: () => true,
    target_app: () => null,
    paste: () => null,
    hide_window: () => null,
    tray_state: () => null,
    // As linux/lib/backend.js does after a backup's key (TASK-38).
    release_memory: () => { System.gc(); return null; },
};
const logs = [];
const {sandbox, dispose} = makeSandbox({
    invoke: async (command, args) => {
        called.push({command, args});
        const answer = answers[command];
        if (!answer) throw new Error(`fake backend: unknown command ${command}`);
        return answer(args);
    },
    redraw: () => {},
    log: (level, message) => logs.push(`${level}: ${message}`),
});
const host = createEngine(sandbox);

const loop = GLib.MainLoop.new(null, false);
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { resolve(); return GLib.SOURCE_REMOVE; }));
const press = (key, mods = {}) => ({key, meta: false, ctrl: false, alt: false, shift: false, ...mods});
const where = {typingElsewhere: false, queryTextSelected: false, queryAllSelected: false};
const rows = () => JSON.parse(host.view()).rows.filter(r => r.type === 'item');
const lastPasted = () => called.filter(c => c.command === 'paste').at(-1)?.args?.clip;

/** Copies arriving as the extension announces them. */
async function copy(...clips) {
    inbox.push(...clips);
    host.emit('clips', '');
    await wait(50);
}

const files = {name: 'Files', bundle: 'org.gnome.Nautilus'};
const firefox = {name: 'Firefox', bundle: 'firefox'};

async function copiedAgain() {
    const now = Date.now();
    await copy({kind: 'text', text: 'Invoice 42', hash: 'h-invoice', html: '<b>Invoice 42</b>', app: files, copiedAt: now - 2000},
        {kind: 'text', text: 'other', hash: 'h-other', copiedAt: now - 1000},
        {kind: 'text', text: 'Invoice 42', hash: 'h-invoice', app: firefox, copiedAt: now});
    const after = rows();
    check('a copy made again is one row on top, from its latest app',
        after.map(r => r.title).join() === 'Invoice 42,other' && after[0].detail.includes('Firefox'),
        JSON.stringify(after.map(r => [r.title, r.detail])));
    host.setQuery('app:files');
    check('a copy made again is found by the app of its earlier copy', rows().map(r => r.title).join() === 'Invoice 42',
        JSON.stringify(rows().map(r => r.title)));
    host.key(press('Enter'), where);
    await wait(50);
    check('a copy made again pastes the formatting of its earlier copy', lastPasted()?.html === '<b>Invoice 42</b>',
        JSON.stringify(lastPasted()));
    host.setQuery('');
}

const titles = () => rows().map(r => r.title).join();
const status = () => JSON.parse(host.view()).status;

async function undoAndRedo() {
    await copy({kind: 'text', text: 'doomed', hash: 'h-doomed', copiedAt: Date.now()});
    host.key(press('Backspace'), where);
    await copy({kind: 'text', text: 'since', hash: 'h-since', copiedAt: Date.now()});
    host.key(press('z', {meta: true}), where);
    check('Ctrl+Z brings back a deleted copy and keeps the copy made since', titles() === 'since,doomed,Invoice 42,other', titles());
    check('the palette says what Ctrl+Z undid', status() === 'Undone: delete 1 copy', status());
    host.key(press('Z', {meta: true, shift: true}), where);
    check('Ctrl+Shift+Z deletes it again', titles() === 'since,Invoice 42,other', titles());
    check('the palette says what Ctrl+Shift+Z redid', status() === 'Redone: delete 1 copy', status());

    host.key(press('e', {meta: true}), where);
    host.setOverlayQuery('since, edited');
    host.key(press('Enter', {meta: true}), where);
    await wait(50);
    host.key(press('z', {meta: true}), where);
    check('Ctrl+Z undoes an edit', rows()[0]?.title === 'since' && status() === 'Undone: edit the copy', `${titles()} ${status()}`);

    host.key(press('t', {meta: true}), where);
    host.setTab('boards');
    host.key(press('Backspace'), where);
    host.key(press('z', {meta: true}), where);
    check('Ctrl+Z puts back a copy taken off Favorites', titles() === 'since' && status() === 'Undone: remove 1 copy from Favorites',
        `${titles()} ${status()}`);
    host.setTab('history');
}

async function universalSearch() {
    await copy({kind: 'text', text: 'npm run build', hash: 'h-npm', app: {name: 'Ptyxis', bundle: 'org.gnome.Ptyxis'}, copiedAt: Date.now()},
        {kind: 'text', text: 'Lyon Part-Dieu', hash: 'h-lyon', source: {title: 'Train tickets to Lyon'}, copiedAt: Date.now()});
    host.setQuery('ptyxis');
    check('a word finds a copy by its app', titles() === 'npm run build', titles());
    host.setQuery('tickets');
    check('a word finds a copy by the title of its window', titles() === 'Lyon Part-Dieu', titles());
    host.setQuery('');
}

async function secretsMasked() {
    const npmToken = `npm_${'aB3dE6gH9j'.repeat(4).slice(0, 36)}`;
    await copy({kind: 'text', text: '490154203237518', hash: 'h-imei', copiedAt: Date.now()},
        {kind: 'text', text: `NPM_TOKEN=${npmToken}`, hash: 'h-env', copiedAt: Date.now()},
        {kind: 'text', text: npmToken, hash: 'h-npm-token', copiedAt: Date.now()});
    const top = rows().slice(0, 3).map(r => r.title).join();
    check('a token, alone or as a setting, is masked; an IMEI is not', top === 'npm_••••••••,NPM_••••••••,490154203237518', top);
}

/**
 * The palette's lock, as the engine runs it in GJS. GNOME itself does not offer the lock yet (its
 * backend has no way to authenticate, TASK-47): this fake one says yes or no as the Mac's does.
 */
async function lockedPalette() {
    let authenticates = false;
    const asked = [];
    const locked = makeSandbox({
        invoke: async (command, args) => {
            asked.push(command);
            if (command === 'authenticate') return authenticates;
            if (command === 'load_settings') return {...settings, lockAfterMinutes: 5};
            if (command === 'take_clips') return [{kind: 'text', text: 'salary review', hash: 'h-salary', copiedAt: Date.now()}];
            const answer = answers[command];
            if (!answer) throw new Error(`fake backend: unknown command ${command}`);
            return answer(args);
        },
        redraw: () => {},
        log: (level, message) => logs.push(`${level}: ${message}`),
    });
    const lockedHost = createEngine(locked.sandbox);
    const view = () => JSON.parse(lockedHost.view());
    lockedHost.start();
    for (let i = 0; i < 100 && !asked.includes('ready'); i++) await wait(10);
    lockedHost.emit('opened', JSON.stringify({at: Date.now()}));
    await wait(50);
    check('locked, the palette shows no copy', view().rowCount === 0 && view().empty?.title === 'Pastille is locked',
        JSON.stringify(view().empty));
    lockedHost.key(press('1', {meta: true}), where);
    lockedHost.setQuery('salary');
    check('locked, a key or a search shows nothing', view().rowCount === 0 && view().query === '', JSON.stringify(view().query));
    authenticates = true;
    lockedHost.key(press('Enter'), where);
    await wait(50);
    check('once the system says yes, the copies are back',
        view().rows.filter(r => r.type === 'item').map(r => r.title).join() === 'salary review');
    check('locked, nothing was pasted', !asked.includes('paste'));
    locked.dispose();
}

/**
 * A palette of its own, started on `clips`, for a test that needs a history no other test touches.
 * @returns {Promise<{host: object, rows: () => object[], called: object[], dispose: () => void}>}
 */
async function freshPalette(clips, extra = {}) {
    const asked = [];
    const own = makeSandbox({
        invoke: async (command, args) => {
            asked.push({command, args});
            if (command === 'take_clips') return clips.splice(0);
            const answer = extra[command] ?? answers[command];
            if (!answer) throw new Error(`fake backend: unknown command ${command}`);
            return answer(args);
        },
        redraw: () => {},
        log: (level, message) => logs.push(`${level}: ${message}`),
    });
    const fresh = createEngine(own.sandbox);
    fresh.start();
    for (let i = 0; i < 100 && !asked.some(c => c.command === 'ready'); i++) await wait(10);
    await wait(50);
    return {host: fresh, called: asked, dispose: own.dispose,
        rows: () => JSON.parse(fresh.view()).rows.filter(r => r.type === 'item')};
}

/** The typo corpus of core/test, through the palette as GJS runs it: 95 % found first at least. */
async function typoCorpus() {
    const repo = GLib.path_get_dirname(GLib.path_get_dirname(GLib.path_get_dirname(Gio.File.new_for_uri(import.meta.url).get_path())));
    const {HISTORY, corpus} = await import(Gio.File.new_for_path(`${repo}/core/test/typos-corpus.js`).get_uri());
    const now = Date.now();
    const palette = await freshPalette(HISTORY.map((text, i) => ({kind: 'text', text, hash: `typo-${i}`, copiedAt: now - i * 1000}))
        .reverse());
    const cases = corpus();
    const missed = cases.filter(c => {
        palette.host.setQuery(c.typed);
        return palette.rows()[0]?.title !== HISTORY[c.index];
    });
    const rate = 1 - missed.length / cases.length;
    print(`# typos found first: ${cases.length - missed.length}/${cases.length}`);
    check('at least 95 % of the typo corpus finds the right copy first', rate >= 0.95,
        missed.map(c => `${c.typed} (${c.slip})`).join(', '));
    palette.dispose();
}

/** ⌘K, then the action whose label holds `words`, chosen with ↵ as the keyboard does. */
function runAction(palette, words) {
    palette.host.key(press('k', {meta: true}), where);
    palette.host.setOverlayQuery(words);
    const overlay = JSON.parse(palette.host.view()).overlay;
    palette.host.key(press('Enter'), where);
    return overlay?.choices?.[0]?.label;
}

/** A long copy's automatic title, renamed by hand from ⌘K; ⌘Z gives it back. */
async function renameByHand() {
    const query = 'SELECT id, name\nFROM public.users u\nJOIN orders o ON o.user_id = u.id\nWHERE o.total > 10\nORDER BY 1';
    const palette = await freshPalette([{kind: 'text', text: query, hash: 'h-sql', copiedAt: Date.now()}]);
    check('a long query is titled by its table', palette.rows()[0]?.title === 'SELECT public.users', palette.rows()[0]?.title);
    const chosen = runAction(palette, 'rename');
    const sheet = JSON.parse(palette.host.view()).overlay;
    check('Ctrl+K "Rename…" opens a field with the title shown', chosen === 'Rename…' && sheet?.kind === 'edit' &&
        sheet.text === 'SELECT public.users', JSON.stringify([chosen, sheet]));
    palette.host.setOverlayQuery('Big spenders');
    palette.host.key(press('Enter'), where);
    check('Enter keeps the new name', palette.rows()[0]?.title === 'Big spenders' && JSON.parse(palette.host.view()).overlay === null,
        palette.rows()[0]?.title);
    palette.host.setQuery('spenders');
    check('the new name is found by a search', palette.rows().length === 1, JSON.stringify(palette.rows().map(r => r.title)));
    palette.host.setQuery('');
    palette.host.key(press('z', {meta: true}), where);
    check('Ctrl+Z gives the automatic title back', palette.rows()[0]?.title === 'SELECT public.users', palette.rows()[0]?.title);
    palette.dispose();
}

/** The preview says when a copy was made, and when it was last pasted. */
async function copyAndPasteDates() {
    const copied = new Date();
    copied.setHours(0, 30, 0, 0);
    const palette = await freshPalette([{kind: 'text', text: 'Invoice 42', hash: 'h-dates', copiedAt: copied.getTime()}]);
    const title = () => JSON.parse(palette.host.view()).overlay?.title;
    palette.host.key(press('y', {meta: true}), where);
    check('the preview says when the copy was made, and that it was never pasted', title() === 'Copied today at 00:30 · never pasted',
        title());
    palette.host.key(press('Escape'), where);
    palette.host.key(press('Enter'), where);
    await wait(50);
    palette.host.key(press('y', {meta: true}), where);
    check('after a paste, it still says when the copy was made, and when it was pasted',
        /^Copied today at 00:30 · pasted today at \d\d:\d\d$/.test(title() ?? ''), title());
    palette.dispose();
}

/** An old copy brought back to the top from Ctrl+K, as it was; Ctrl+Z puts it back in its place. */
async function bringBackToTop() {
    const now = Date.now();
    const palette = await freshPalette([{kind: 'text', text: 'oldest', hash: 'h-1', copiedAt: now - 3000},
        {kind: 'text', text: 'middle', hash: 'h-2', copiedAt: now - 2000}, {kind: 'text', text: 'latest', hash: 'h-3', copiedAt: now - 1000}]);
    const titles = () => palette.rows().map(r => r.title).join();
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('t', {meta: true}), where);
    const chosen = runAction(palette, 'back to the top');
    check('Ctrl+K "Bring back to the top" puts the copy on top', chosen === 'Bring back to the top' && titles() === 'oldest,latest,middle',
        `${chosen} ${titles()}`);
    palette.host.setTab('boards');
    check('it stays on its board', titles() === 'oldest', titles());
    palette.host.setTab('history');
    palette.host.key(press('z', {meta: true}), where);
    check('Ctrl+Z puts it back in its place', titles() === 'latest,middle,oldest', titles());
    palette.dispose();
}

/** A board created, renamed, moved and deleted from the keyboard; Ctrl+Z brings the deleted board back. */
async function boardsFromTheKeyboard() {
    const palette = await freshPalette([{kind: 'text', text: 'note', hash: 'h-note', copiedAt: Date.now()}]);
    const board = () => JSON.parse(palette.host.view()).board;
    const names = () => board().boards.map(b => b.label).join();
    palette.host.setTab('boards');
    runAction(palette, 'new board');
    palette.host.setOverlayQuery('Clients');
    palette.host.key(press('Enter'), where);
    check('Ctrl+K "New board…" creates a board and shows it', names() === 'Favorites,Clients' &&
        board().boards.find(b => b.id === board().active)?.label === 'Clients', names());
    runAction(palette, 'rename the board');
    check('Ctrl+K "Rename the board…" opens on its name', JSON.parse(palette.host.view()).overlay?.text === 'Clients');
    palette.host.setOverlayQuery('Customers');
    palette.host.key(press('Enter'), where);
    check('Enter renames it', names() === 'Favorites,Customers', names());
    palette.host.key(press('ArrowLeft', {alt: true}), where);
    check('Alt+Left moves it left', names() === 'Customers,Favorites', names());
    palette.host.key(press('z', {meta: true}), where);
    check('Ctrl+Z moves it back', names() === 'Favorites,Customers', names());
    runAction(palette, 'delete the board');
    check('Ctrl+K "Delete the board" deletes it', names() === 'Favorites', names());
    palette.host.key(press('z', {meta: true}), where);
    check('Ctrl+Z brings the deleted board back', names() === 'Favorites,Customers', names());
    palette.dispose();
}

/** Favourites put in order with Alt+Up and Alt+Down, and pasted with one key on their board. */
async function favouritesInOrder() {
    const now = Date.now();
    const palette = await freshPalette([{kind: 'text', text: 'IBAN', hash: 'h-iban', copiedAt: now - 3000},
        {kind: 'text', text: 'address', hash: 'h-address', copiedAt: now - 2000}, {kind: 'text', text: 'email', hash: 'h-email', copiedAt: now - 1000}]);
    const titles = () => palette.rows().map(r => r.title).join();
    for (let i = 0; i < 3; i++) {
        palette.host.key(press('t', {meta: true}), where);
        palette.host.key(press('ArrowDown'), where);
    }
    palette.host.setTab('boards');
    check('the favourites are listed in the order they were added', titles() === 'email,address,IBAN', titles());
    palette.host.key(press('ArrowDown', {alt: true}), where);
    check('Alt+Down moves the focused favourite down, and the focus follows it',
        titles() === 'address,email,IBAN' && JSON.parse(palette.host.view()).focusRow === 1, titles());
    palette.host.key(press('ArrowUp', {alt: true}), where);
    palette.host.key(press('ArrowUp', {alt: true}), where);
    check('Alt+Up moves it up, and stays put at the top', titles() === 'email,address,IBAN', titles());
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('ArrowDown', {alt: true}), where);
    palette.host.key(press('z', {meta: true}), where);
    check('Ctrl+Z puts it back', titles() === 'email,address,IBAN', titles());
    palette.host.key(press('2', {meta: true}), where);
    await wait(50);
    const pasted = palette.called.filter(c => c.command === 'paste').at(-1)?.args?.clip?.text;
    check('Ctrl+2 pastes the second favourite at once', pasted === 'address', pasted);
    palette.dispose();
}

/** "pasted" lists what was pasted, the latest pasted first, even when copies were made since. */
async function recentlyPasted() {
    const now = Date.now();
    const inbox = [{kind: 'text', text: 'first', hash: 'h-p1', copiedAt: now - 3000},
        {kind: 'text', text: 'second', hash: 'h-p2', copiedAt: now - 2000}, {kind: 'text', text: 'third', hash: 'h-p3', copiedAt: now - 1000}];
    const palette = await freshPalette(inbox);
    const titles = () => palette.rows().map(r => r.title).join();
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('Enter'), where);
    await wait(50);
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('Enter'), where);
    await wait(50);
    inbox.push({kind: 'text', text: 'made since', hash: 'h-p4', copiedAt: Date.now()});
    palette.host.emit('clips', '');
    await wait(50);
    check('the history shows the copy made since on top', titles() === 'made since,second,first,third', titles());
    palette.host.setQuery('pasted');
    check('"pasted" lists the copies pasted, the latest pasted first', titles() === 'second,first', titles());
    palette.dispose();
}

/** A copy pinned on top for an hour, under its own heading and saying until when; unpinned, back in its place. */
async function pinnedForAWhile() {
    const now = Date.now();
    const palette = await freshPalette([{kind: 'text', text: 'ticket 4521', hash: 'h-t1', copiedAt: now - 3000},
        {kind: 'text', text: 'other', hash: 'h-t2', copiedAt: now - 2000}, {kind: 'text', text: 'latest', hash: 'h-t3', copiedAt: now - 1000}]);
    const all = () => JSON.parse(palette.host.view()).rows;
    palette.host.key(press('ArrowDown'), where);
    palette.host.key(press('ArrowDown'), where);
    const chosen = runAction(palette, 'for an hour');
    const rows = all();
    check('Ctrl+K "Pin on top for an hour" puts it on top, under its own heading', chosen === 'Pin on top for an hour' &&
        rows[0]?.title === 'Pinned for now' && rows[1]?.title === 'ticket 4521', JSON.stringify(rows.map(r => r.title)));
    check('its row says until when', /^pinned until \d\d:\d\d · /.test(rows[1]?.detail ?? ''), rows[1]?.detail);
    palette.host.key(press('ArrowUp'), where);
    palette.host.key(press('ArrowUp'), where);
    runAction(palette, 'unpin from the top');
    check('unpinned, it is back in its place', palette.rows().map(r => r.title).join() === 'latest,other,ticket 4521',
        JSON.stringify(all().map(r => r.title)));
    palette.dispose();
}

/** Up in an empty field brings back the searches used lately, the latest first; cleared with the history. */
async function recentSearches() {
    const now = Date.now();
    const palette = await freshPalette([{kind: 'text', text: 'invoice 42', hash: 'h-r1', copiedAt: now - 2000},
        {kind: 'text', text: 'Lyon Part-Dieu', hash: 'h-r2', copiedAt: now - 1000}]);
    const query = () => JSON.parse(palette.host.view()).query;
    for (const search of ['invoice', 'lyon']) {
        palette.host.setQuery(search);
        palette.host.key(press('Enter'), where);
        await wait(50);
    }
    palette.host.setQuery('');
    palette.host.key(press('ArrowUp'), where);
    check('Up in an empty field brings back the latest search used', query() === 'lyon' && palette.rows().length === 1, query());
    palette.host.key(press('ArrowUp'), where);
    check('Up again, the one before', query() === 'invoice', query());
    palette.host.setQuery('');
    runAction(palette, 'clear the history');
    palette.host.key(press('ArrowUp'), where);
    check('the history cleared, no search comes back', query() === '', query());
    await wait(500);
    const saved = palette.called.filter(c => c.command === 'save_state').map(c => c.args.json);
    check('no search is written with the history', saved.length > 0 && !saved.join().includes('"lyon"') && !saved.join().includes('"invoice"'),
        `${saved.length} saves`);
    palette.dispose();
}

/** With the setting on, the history lists the copies pasted most first; off by default. */
async function rankedByUse() {
    const now = Date.now();
    const clips = () => [{kind: 'text', text: 'rare', hash: 'h-u1', copiedAt: now - 2000},
        {kind: 'text', text: 'common', hash: 'h-u2', copiedAt: now - 3000}, {kind: 'text', text: 'new', hash: 'h-u3', copiedAt: now - 1000}];
    for (const rankByUse of [false, true]) {
        const palette = await freshPalette(clips(), {load_settings: () => ({...settings, rankByUse})});
        for (const text of ['common', 'common', 'rare']) {
            palette.host.setQuery(text);
            palette.host.key(press('Enter'), where);
            await wait(30);
        }
        palette.host.setQuery('');
        const view = JSON.parse(palette.host.view());
        const listed = `${view.rows[0]?.title}: ${palette.rows().map(r => r.title).join()}`;
        check(rankByUse ? 'with the setting on, the copies pasted most come first' : 'by default, the latest paste comes first, by day',
            listed === (rankByUse ? 'Most pasted first: common,rare,new' : 'Today: rare,common,new'), listed);
        palette.dispose();
    }
}

/** A week typed in the search keeps its copies; ⌥← goes to the week before, ⌥→ back (TASK-34). */
async function weekByWeek() {
    const now = Date.now();
    const day = 86_400_000;
    const palette = await freshPalette([{kind: 'text', text: 'last week', hash: 'h-w1', copiedAt: now - 7 * day},
        {kind: 'text', text: 'this week', hash: 'h-w2', copiedAt: now - 1000}]);
    const query = () => JSON.parse(palette.host.view()).query;
    const titles = () => palette.rows().map(r => r.title).join();
    palette.host.setQuery('week');
    check('week keeps the copies of this week', titles() === 'this week', titles());
    check('Option-Left goes to the week before', palette.host.key(press('ArrowLeft', {alt: true}), where) &&
        /^week:\d{4}-\d{2}-\d{2}$/.test(query()) && titles() === 'last week', `${query()}: ${titles()}`);
    palette.host.key(press('ArrowRight', {alt: true}), where);
    check('Option-Right comes back to this week', titles() === 'this week', `${query()}: ${titles()}`);
    palette.host.setQuery('lyon');
    check('without a period, Option-Left is left to the field', !palette.host.key(press('ArrowLeft', {alt: true}), where));
    palette.dispose();
}

/** A board exported as a folder (board.md, board.json, images) and imported back (TASK-37). */
async function boardExportedAndImported() {
    let exported = null;
    const palette = await freshPalette([{kind: 'text', text: 'Bonjour Acme', hash: 'h-x1', copiedAt: Date.now()}], {
        export_board: args => { exported = args; return '/home/me/Pastille/Favorites'; },
        import_board: () => ({json: exported.files.find(f => f.name === 'board.json').text, images: {}}),
    });
    const board = () => JSON.parse(palette.host.view()).board;
    palette.host.key(press('s', {meta: true}), where);
    palette.host.setTab('boards');
    runAction(palette, 'export the board');
    await wait(50);
    const md = exported?.files.find(f => f.name === 'board.md')?.text ?? '';
    check('Ctrl+K "Export the board" hands the folder over: board.md and board.json',
        exported?.folder.startsWith('Favorites ') && md.includes('Bonjour Acme') && exported.files.length === 2, JSON.stringify(exported));
    runAction(palette, 'import a board');
    await wait(50);
    check('Ctrl+K "Import a board" adds it, with its copies, and shows it',
        board().boards.length === 2 && board().active !== board().boards[0].id && palette.rows().map(r => r.title).join() === 'Bonjour Acme',
        `${JSON.stringify(board())}: ${palette.rows().map(r => r.title)}`);
    palette.host.key(press('z', {meta: true}), where);
    check('Ctrl+Z takes the imported board away', board().boards.length === 1);
    palette.dispose();
}

/** The words a search found are marked in the row and in the preview, a typo forgiven (TASK-59.5). */
async function wordsFoundMarked() {
    const now = Date.now();
    const palette = await freshPalette([{kind: 'text', text: 'Réunion budget à Lyon', hash: 'h-f1', copiedAt: now - 2000},
        {kind: 'text', text: 'Weekly invoice run', hash: 'h-f2', copiedAt: now - 1000}]);
    palette.host.setQuery('reunion lyon');
    const row = palette.rows()[0];
    check('the row marks the words found, accents forgiven', JSON.stringify(row?.found) === '[{"from":0,"to":7},{"from":17,"to":21}]',
        JSON.stringify(row));
    palette.host.setQuery('invoise');
    palette.host.key(press('y', {meta: true}), where);
    const preview = JSON.parse(palette.host.view()).overlay?.preview;
    check('the preview marks the word found with a typo', JSON.stringify(preview?.found) === '[{"from":7,"to":14}]', JSON.stringify(preview));
    palette.host.key(press('Escape'), where);
    palette.host.setQuery('');
    check('nothing typed, nothing marked', palette.rows().every(r => !r.found));
    palette.dispose();
}

const until = async (condition, ms = 15_000) => {
    for (let waited = 0; waited < ms && !condition(); waited += 100) await wait(100);
    return condition();
};

/** A backup sealed with a password, and restored: a wrong password or a damaged file changes nothing (TASK-38). */
async function backupAndRestore() {
    let saved = null;
    let file = null;
    const palette = await freshPalette([{kind: 'text', text: 'Lyon budget', hash: 'h-b1', copiedAt: Date.now()}], {
        save_backup: args => { saved = args; return '/home/me/Pastille.pastille'; },
        open_backup: () => file,
    });
    const view = () => JSON.parse(palette.host.view());
    const titles = () => palette.rows().map(r => r.title).join();
    const type = text => { palette.host.setOverlayQuery(text); palette.host.key(press('Enter'), where); };
    runAction(palette, 'back up the history');
    check('Ctrl+K "Back up the history" asks for a password, masked', view().overlay?.kind === 'secret' && view().overlay.empty, JSON.stringify(view().overlay));
    type('short');
    check('a password shorter than 8 characters is refused', view().overlay?.kind === 'secret' && view().overlay.empty &&
        view().status.includes('8 characters'), view().status);
    palette.host.setOverlayQuery('correct horse');
    check('the password never comes back in the view', !palette.host.view().includes('correct horse') && view().overlay.empty === false);
    palette.host.key(press('Enter'), where);
    type('correct horze');
    check('two different passwords start again', view().overlay?.hint?.includes('8 characters') && view().status.includes('differ'),
        view().status);
    type('correct horse');
    type('correct horse');
    check('typed twice, the backup is handed over as one .pastille file',
        await until(() => saved) && /^Pastille \d{4}-\d{2}-\d{2}\.pastille$/.test(saved.name) && !saved.data.includes('Lyon'),
        JSON.stringify(saved)?.slice(0, 200));
    runAction(palette, 'clear the history');
    check('the history cleared', titles() === '', titles());
    file = saved.data;
    runAction(palette, 'restore a backup');
    await until(() => view().overlay?.kind === 'secret');
    type('wrong password');
    await until(() => view().status?.includes('Wrong password'));
    check('a wrong password is refused, nothing changed', view().overlay?.kind === 'secret' && titles() === '', view().status);
    type('correct horse');
    check('the right one brings the history back', await until(() => titles() === 'Lyon budget') && !view().overlay, titles());
    const damaged = file.slice(0, 100) + (file[100] === 'A' ? 'B' : 'A') + file.slice(101);
    file = damaged;
    runAction(palette, 'clear the history');
    runAction(palette, 'restore a backup');
    await until(() => view().overlay?.kind === 'secret');
    type('correct horse');
    await until(() => /Wrong password|damaged/.test(view().status ?? ''));
    check('a damaged backup is refused, the history untouched', titles() === '' && view().overlay?.kind === 'secret', `${view().status}: ${titles()}`);
    check('after each key, the memory scrypt used is collected at once', palette.called.filter(c => c.command === 'release_memory').length === 4,
        String(palette.called.filter(c => c.command === 'release_memory').length));
    palette.dispose();
}

const run = async () => {
    host.start();
    for (let i = 0; i < 100 && !called.some(c => c.command === 'ready'); i++) await wait(10);
    await copiedAgain();
    await undoAndRedo();
    await universalSearch();
    await secretsMasked();
    await lockedPalette();
    await typoCorpus();
    await renameByHand();
    await copyAndPasteDates();
    await bringBackToTop();
    await boardsFromTheKeyboard();
    await favouritesInOrder();
    await recentlyPasted();
    await pinnedForAWhile();
    await recentSearches();
    await rankedByUse();
    await weekByWeek();
    await boardExportedAndImported();
    await wordsFoundMarked();
    await backupAndRestore();
    check('no error was logged', !logs.some(l => l.startsWith('error')), logs.join('\n'));
};

run().catch(e => { check('no exception', false, e?.stack ?? String(e)); }).finally(() => {
    dispose();
    loop.quit();
});
await loop.runAsync();
print(failures ? `# ${failures} failed` : '# all passed');
System.exit(failures ? 1 : 0);
