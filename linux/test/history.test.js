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
    copy: () => null,
    paste_key: () => null,
    press_paste: () => null,
    hide_window: () => null,
    tray_state: () => null,
    show_window: () => null,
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

/** Ctrl+C on several copies: one block on the clipboard, in the block paste's order, nothing pasted (TASK-9). */
async function copySeveral() {
    const now = Date.now();
    await copy({kind: 'text', text: 'zebra one', hash: 'h-z1', copiedAt: now - 2},
        {kind: 'text', text: 'zebra two', hash: 'h-z2', copiedAt: now - 1},
        {kind: 'text', text: 'zebra three', hash: 'h-z3', copiedAt: now});
    host.setQuery('zebra');
    const pastes = called.filter(c => c.command === 'paste').length;
    // The search is typed: a first Ctrl+A selects its text, the next the copies.
    host.key(press('a', {meta: true}), {...where, queryAllSelected: true});
    host.key(press('c', {meta: true}), where);
    await wait(50);
    const copied = called.filter(c => c.command === 'copy').at(-1)?.args?.clip?.text;
    check('Ctrl+C copies the selected copies as one block, in the order shown', copied === 'zebra three\nzebra two\nzebra one',
        JSON.stringify(copied));
    check('Ctrl+C pastes nothing', called.filter(c => c.command === 'paste').length === pastes);
    const label = called.filter(c => c.command === 'tray_state' && 'queue' in c.args).at(-1)?.args?.queue;
    check('the top bar says how many copies were copied', label === '3 copied', JSON.stringify(label));
    host.setQuery('');
}

/**
 * Every way to paste ends in one `paste` command, which closes the palette and gives the keyboard back
 * to the app in front (Backend.paste: hide, then the paste key; linux/test/unit.test.js) (TASK-8).
 */
async function everyPastePathCloses() {
    const now = Date.now();
    await copy({kind: 'text', text: 'path one', hash: 'h-p1', copiedAt: now - 2},
        {kind: 'text', text: 'path two', hash: 'h-p2', copiedAt: now - 1},
        {kind: 'text', text: 'path three', hash: 'h-p3', html: '<b>path three</b>', copiedAt: now});
    const pastes = () => called.filter(c => c.command === 'paste').map(c => c.args.clip);
    // Each path is checked against the list as it is just before it: a paste moves its copy to the top.
    const paths = [
        ['Enter', () => host.key(press('Enter'), where), (clip, top) => clip.text === top[0] && Boolean(clip.html)],
        ['Alt+Enter', () => host.key(press('Enter', {alt: true}), where), (clip, top) => clip.text === top[0] && !clip.html],
        ['Ctrl+2', () => host.key(press('2', {meta: true}), where), (clip, top) => clip.text === top[1]],
        ['Shift+Enter', () => {
            host.key(press('ArrowDown', {shift: true}), where);
            host.key(press('Enter', {shift: true}), where);
        }, (clip, top) => top.slice(0, 2).includes(clip.text)],
        ['Ctrl+Enter in the editor', () => {
            host.key(press('e', {meta: true}), where);
            host.setOverlayQuery('path three, edited');
            host.key(press('Enter', {meta: true}), where);
        }, clip => clip.text === 'path three, edited'],
    ];
    host.setQuery('path');
    for (const [name, run, expected] of paths) {
        host.emit('opened', JSON.stringify({at: Date.now()}));
        host.setQuery('path');
        const top = rows().map(r => r.title);
        const before = pastes().length;
        run();
        await wait(50);
        const sent = pastes().slice(before);
        check(`${name} pastes once, which closes the palette`, sent.length === 1 && Boolean(expected(sent[0], top)),
            JSON.stringify({sent, top}));
    }
    host.setQuery('');
    // The queue of Shift+Enter ends with its next copy, so that it does not take the paste key of later checks.
    await copy({kind: 'text', text: 'path end', hash: 'h-pend', copiedAt: Date.now()});
}

/**
 * The global shortcut pastes the history's second copy without the palette; a hidden one (a secret)
 * is not pasted: the palette opens on it, and Enter pastes it once seen (TASK-5).
 */
async function pasteSecondCopy() {
    const now = Date.now();
    await copy({kind: 'text', text: 'the second one', hash: 'h-second', copiedAt: now + 10},
        {kind: 'text', text: 'the first one', hash: 'h-first', copiedAt: now + 11});
    const pastes = () => called.filter(c => c.command === 'paste').length;
    const before = pastes();
    const shown = () => called.filter(c => c.command === 'show_window').length;
    host.pasteSecond();
    await wait(50);
    check('the shortcut pastes the second copy, without the palette', shown() === 0 && pastes() === before + 1
        && lastPasted()?.text === 'the second one', JSON.stringify(lastPasted()));
    const token = `npm_${'Zx9k'.repeat(9)}`;
    await copy({kind: 'text', text: token, hash: 'h-second-token', copiedAt: now + 12},
        {kind: 'text', text: 'after the token', hash: 'h-after-token', copiedAt: now + 13});
    const held = pastes();
    host.pasteSecond();
    await wait(50);
    host.emit('opened', JSON.stringify({at: Date.now()}));
    const focused = JSON.parse(host.view()).rows.find(r => r.focused)?.title;
    check('a hidden second copy is not pasted: the palette opens on it', shown() === 1 && pastes() === held
        && focused?.startsWith('npm_••'), JSON.stringify({shown: shown(), focused}));
    host.key(press('Enter'), where);
    await wait(50);
    check('opened on it, Enter pastes it', pastes() === held + 1 && lastPasted()?.text === token, JSON.stringify(lastPasted()));
}

/** The images an opening shows first, for the extension to have them ready while closed (TASK-3). */
async function openingImages() {
    const now = Date.now();
    await copy({kind: 'image', text: '', imagePath: '/images/old.png', hash: 'h-old-image', copiedAt: now - 3},
        {kind: 'file', text: 'shot.png', files: ['/home/me/shot.png'], hash: 'h-shot', copiedAt: now - 2},
        {kind: 'text', text: 'a note', hash: 'h-note-images', copiedAt: now - 1},
        {kind: 'image', text: '', imagePath: '/images/new.png', hash: 'h-new-image', copiedAt: now});
    host.setQuery('a note');
    const shown = JSON.parse(host.openingImages(3));
    check('the images of the first rows of an opening, whatever is typed now', shown.join() === '/images/new.png,/home/me/shot.png',
        JSON.stringify(shown));
    check('only as many rows as asked', JSON.parse(host.openingImages(1)).join() === '/images/new.png');
    host.setQuery('');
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

const run = async () => {
    host.start();
    for (let i = 0; i < 100 && !called.some(c => c.command === 'ready'); i++) await wait(10);
    await copiedAgain();
    await undoAndRedo();
    await universalSearch();
    await secretsMasked();
    await copySeveral();
    await everyPastePathCloses();
    await pasteSecondCopy();
    await openingImages();
    await lockedPalette();
    check('no error was logged', !logs.some(l => l.startsWith('error')), logs.join('\n'));
};

run().catch(e => { check('no exception', false, e?.stack ?? String(e)); }).finally(() => {
    dispose();
    loop.quit();
});
await loop.runAsync();
print(failures ? `# ${failures} failed` : '# all passed');
System.exit(failures ? 1 : 0);
