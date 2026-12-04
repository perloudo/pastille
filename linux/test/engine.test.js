// SPDX-License-Identifier: MIT
// The palette's bundle for GNOME Shell, run by plain GJS with a fake backend: it starts, takes
// the copies that waited, draws them, and a key press pastes. Run by linux/test/run.sh.
//   gjs -m linux/test/engine.test.js <engine.js>

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import {makeSandbox} from '../lib/sandbox.js';

const [enginePath] = ARGV;
if (!enginePath) throw new Error('usage: engine.test.js <engine.js>');
const {createEngine} = await import(Gio.File.new_for_path(enginePath).get_uri());

let failures = 0;
const check = (name, ok, detail = '') => {
    print(`${ok ? 'ok' : 'not ok'} - ${name}${ok || !detail ? '' : `: ${detail}`}`);
    if (!ok) failures++;
};

const called = [];
const inbox = [
    {kind: 'text', text: 'first copy', hash: 'h1', copiedAt: Date.now() - 2000},
    {kind: 'text', text: 'https://example.org/page?utm_source=x', hash: 'h2', copiedAt: Date.now() - 1000},
];
const settings = {lang: 'en', openShortcut: 'Ctrl+P', keepDays: 0, cleanLinks: true, rejoinPdf: true, tidyAi: true,
    hideSecrets: true, excludedApps: [], openAtLogin: true, pausedUntil: 0};
let saved = '';
const answers = {
    load_settings: () => settings,
    open_shortcut: () => settings.openShortcut,
    ocr_engine: () => 'tesseract',
    ocr_file: () => 'Total 42',
    load_state: () => saved,
    save_state: args => { saved = args.json; return null; },
    take_clips: () => inbox.splice(0),
    ready: () => null,
    accessibility_status: () => true,
    target_app: () => null,
    paste: () => null,
    hide_window: () => null,
    tray_state: () => null,
    save_settings: args => Object.assign(settings, args.settings),
    report_open: () => null,
};
let redraws = 0;
const logs = [];
const {sandbox, dispose} = makeSandbox({
    invoke: async (command, args) => {
        called.push({command, args});
        const answer = answers[command];
        if (!answer) throw new Error(`fake backend: unknown command ${command}`);
        return answer(args);
    },
    redraw: () => { redraws++; },
    log: (level, message) => logs.push(`${level}: ${message}`),
});

// The palette's timers still to come, by delay: at rest, they are all the CPU it takes.
const pending = new Map();
for (const [add, clear, repeats] of [['setTimeout', 'clearTimeout', false], ['setInterval', 'clearInterval', true]]) {
    const [addTimer, clearTimer] = [sandbox[add], sandbox[clear]];
    sandbox[add] = (fn, ms, ...args) => {
        const id = addTimer((...a) => {
            if (!repeats) pending.delete(id);
            fn(...a);
        }, ms, ...args);
        pending.set(id, ms);
        return id;
    };
    sandbox[clear] = id => {
        pending.delete(id);
        clearTimer(id);
    };
}

check('the shell global is left alone', typeof globalThis.navigator === 'undefined' && typeof globalThis.document === 'undefined');

const host = createEngine(sandbox);
check('the bundle gives PastilleHost', typeof host?.view === 'function' && typeof host?.emit === 'function');
check('the engine did not touch the real global', typeof globalThis.URL === 'undefined' && typeof globalThis.navigator === 'undefined');

const loop = GLib.MainLoop.new(null, false);
const wait = (ms) => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { resolve(); return GLib.SOURCE_REMOVE; }));

const run = async () => {
    host.start();
    for (let i = 0; i < 100 && !called.some(c => c.command === 'ready'); i++) await wait(10);
    check('start() reaches ready', called.some(c => c.command === 'ready'), JSON.stringify(called.map(c => c.command)));

    const view = JSON.parse(host.view());
    const items = view.rows.filter(r => r.type === 'item');
    check('the waiting copies are drawn, newest first', items.length === 2 && items[0].title.includes('example.org'),
        JSON.stringify(items.map(r => r.title)));
    check('Linux names its modifier Ctrl', view.actionsKeys === 'Ctrl+K', view.actionsKeys);
    check('the palette asked to be drawn', redraws > 0);

    host.emit('clips', '');
    inbox.push({kind: 'text', text: 'third copy', hash: 'h3', copiedAt: Date.now()});
    host.emit('clips', '');
    await wait(50);
    const after = JSON.parse(host.view()).rows.filter(r => r.type === 'item');
    check('a copy announced by an event comes in', after.length === 3 && after[0].title === 'third copy',
        JSON.stringify(after.map(r => r.title)));

    const press = {key: 'Enter', meta: false, ctrl: false, alt: false, shift: false};
    const where = {typingElsewhere: false, queryTextSelected: false, queryAllSelected: false};
    check('Enter belongs to the palette', host.key(press, where) === true);
    await wait(50);
    const paste = called.find(c => c.command === 'paste');
    check('Enter pastes the focused copy', paste?.args?.clip?.text === 'third copy', JSON.stringify(paste));

    const link = JSON.parse(host.view()).rows.find(r => r.type === 'item' && r.title.includes('example.org'));
    host.click(link.index, false, false);
    await wait(50);
    const pasted = called.filter(c => c.command === 'paste').at(-1)?.args?.clip?.text;
    check('a pasted link loses its tracking (URL polyfill)', pasted === 'https://example.org/page', pasted);

    host.openActions();
    host.setOverlayQuery('help');
    host.key({...press, key: 'Enter'}, where);
    let overlay = JSON.parse(host.view()).overlay;
    check('⌘K « Help » lists the tutorials as a list', overlay?.kind === 'help' && overlay.choices.length >= 8,
        JSON.stringify(overlay));
    host.choose(overlay.choices.findIndex(c => c.label.toLowerCase().includes('favorites')));
    overlay = JSON.parse(host.view()).overlay;
    check('a tutorial is drawn as the preview sheet, with Ctrl as its modifier',
        overlay?.kind === 'preview' && overlay.keys === 'Ctrl+T' && overlay.preview.text.includes('Ctrl+T'), JSON.stringify(overlay));
    host.key({...press, key: 'ArrowLeft'}, where);
    check('← goes back to the list of tutorials', JSON.parse(host.view()).overlay?.kind === 'help');
    host.closeOverlay();

    inbox.push({kind: 'file', text: 'report.pdf', hash: 'h4', files: ['/home/me/report.pdf'], copiedAt: Date.now()});
    host.emit('clips', '');
    await wait(50);
    host.openActions();
    const forFile = JSON.parse(host.view()).overlay.choices.map(c => c.label);
    check('Ctrl+K on a file offers neither the original text nor the editor',
        forFile[0] === 'Paste' && !forFile.includes('Edit') && !forFile.some(l => l.startsWith('Paste original')), JSON.stringify(forFile));
    host.closeOverlay();
    host.key({...press, key: 'y', meta: true}, where);
    const preview = JSON.parse(host.view()).overlay?.preview;
    check('Ctrl+Y shows a file by its name and folder', preview?.type === 'file' &&
        preview.files[0].name === 'report.pdf' && preview.files[0].folder === '/home/me', JSON.stringify(preview));
    host.closeOverlay();
    host.key({...press, key: 'ArrowDown'}, where);
    host.openActions();
    const forText = JSON.parse(host.view()).overlay.choices.map(c => c.label);
    check('Ctrl+K on a text offers its original and the editor',
        forText.includes('Edit') && forText.some(l => l.startsWith('Paste original')), JSON.stringify(forText));
    host.closeOverlay();

    inbox.push({kind: 'text', text: 'Bold words', html: '<b>Bold words</b>', hash: 'h5', copiedAt: Date.now()});
    host.emit('clips', '');
    await wait(50);
    host.hover(0);
    host.key({...press, key: 'Enter', alt: true}, where);
    await wait(50);
    const plain = called.filter(c => c.command === 'paste').at(-1)?.args?.clip;
    check('Alt+Enter pastes a formatted copy as plain text', plain?.text === 'Bold words' && plain.html === undefined, JSON.stringify(plain));
    host.openActions();
    host.setOverlayQuery('plain text');
    const found = JSON.parse(host.view()).overlay.choices;
    check('Ctrl+K finds it as plain text, with Alt+↵', found.length === 1 && found[0].keys === 'Alt+↵', JSON.stringify(found));
    host.closeOverlay();

    inbox.push({kind: 'file', text: 'shot.png', hash: 'h6', files: ['/home/me/shot.png'], copiedAt: Date.now()});
    host.emit('clips', '');
    await wait(100);
    host.hover(0);
    host.openActions();
    const forImage = JSON.parse(host.view()).overlay.choices.map(c => c.label);
    check('Ctrl+K on an image keeps Paste first, its read text right after',
        forImage[0] === 'Paste' && forImage[1] === 'Paste the text read in the image', JSON.stringify(forImage));
    host.closeOverlay();

    host.key({...press, key: ' '}, where);
    check('Space opens the preview', JSON.parse(host.view()).overlay?.kind === 'preview');
    host.key({...press, key: ' '}, where);
    check('Space closes it', JSON.parse(host.view()).overlay === null);
    host.setQuery('bold');
    check('a Space typed in a search is a space', host.key({...press, key: ' '}, where) === false && JSON.parse(host.view()).overlay === null);
    host.setQuery('');

    host.emit('opened', JSON.stringify({at: Date.now()}));
    await wait(100);
    check('the tip given is not written while the palette opens', !settings.tipsSeen?.length);
    await wait(1100);
    const firstTip = JSON.parse(host.view()).status;
    check('the first opening gives the tip that names Ctrl+K', firstTip.startsWith('Tip') && firstTip.includes('Ctrl+K'), firstTip);
    check('and remembers it was given', settings.tipsSeen?.join() === 'tip.actions', JSON.stringify(settings.tipsSeen));
    host.emit('opened', JSON.stringify({at: Date.now()}));
    await wait(1200);
    const secondTip = JSON.parse(host.view()).status;
    check('the next opening gives another tip that applies, never the same one', secondTip !== firstTip &&
        settings.tipsSeen?.length === 2, `${secondTip} ${JSON.stringify(settings.tipsSeen)}`);
    settings.tips = false;
    host.emit('settings-changed', '');
    await wait(50);
    host.emit('opened', JSON.stringify({at: Date.now()}));
    await wait(100);
    check('with tips turned off, the status line gives none', JSON.parse(host.view()).status === '' && settings.tipsSeen.length === 2,
        JSON.parse(host.view()).status);

    check('the palette is not compact by default', JSON.parse(host.view()).compact === false);
    settings.compact = true;
    host.emit('settings-changed', '');
    await wait(50);
    check('compact mode is in the view the palette draws', JSON.parse(host.view()).compact === true);
    settings.compact = false;
    host.emit('settings-changed', '');
    await wait(50);

    // Dragged: a copy dropped on a board is pinned there, and a board's copies reorder (TASK-16).
    const titles = () => JSON.parse(host.view()).rows.filter(r => r.type === 'item').map(r => r.title);
    const history = titles();
    for (const index of [0, 1, 2]) host.pinToBoard(index, 'favoris');
    host.setTab('boards');
    host.setBoard('favoris');
    await wait(20);
    check('copies dropped on a board are pinned there', titles().join('|') === history.slice(0, 3).join('|'), titles().join('|'));
    host.moveInBoard(2, 0);
    await wait(20);
    const moved = [history[2], history[0], history[1]].join('|');
    check('a copy dragged in a board goes where it was dropped', titles().join('|') === moved, titles().join('|'));
    host.key({...press, key: 'z', meta: true}, where);
    await wait(20);
    check('Ctrl+Z puts it back', titles().join('|') === history.slice(0, 3).join('|'), titles().join('|'));
    check('and says what it undid', JSON.parse(host.view()).status.includes('move'), JSON.parse(host.view()).status);
    host.setTab('history');
    await wait(20);
    // What a drag needs: the boards to drop on, whether the list reorders, what a copy carries out (TASK-16).
    const drag = JSON.parse(host.view()).drag;
    check('a drag can drop on any board that holds copies', drag?.boards.some(b => b.id === 'favoris') && drag.reorder === false,
        JSON.stringify(drag));
    host.setTab('boards');
    await wait(20);
    check('a board shown whole reorders by dragging', JSON.parse(host.view()).drag.reorder === true);
    host.setQuery('a');
    await wait(20);
    check('not in a search, where the places are not the board\'s', JSON.parse(host.view()).drag.reorder === false);
    host.setQuery('');
    host.setTab('history');
    await wait(20);
    const carried = JSON.parse(host.dragContent(0) ?? 'null');
    check('a copy dragged out carries its content, as a paste would', carried?.text === history[0] ||
        carried?.text?.includes(history[0].slice(0, 10)), JSON.stringify(carried));
    check('nothing for a row that is not there', host.dragContent(999) === null);

    const bold = JSON.parse(host.view()).rows.find(r => r.type === 'item' && r.title === 'Bold words');
    host.hover(bold.index);
    host.key({...press, key: 'e', meta: true}, where);
    host.setOverlayQuery('Bold words, edited');
    check('Ctrl+Z in the editor takes back the typing, not a gesture on the history',
        host.key({...press, key: 'z', meta: true}, where) === true && JSON.parse(host.view()).overlay?.text === 'Bold words');
    host.key({...press, key: 'z', meta: true, shift: true}, where);
    check('Ctrl+Shift+Z types it again', JSON.parse(host.view()).overlay?.text === 'Bold words, edited');
    host.key({...press, key: 'Escape'}, where);
    check('Escape leaves the editor and says the edit is kept', JSON.parse(host.view()).overlay === null &&
        JSON.parse(host.view()).status.includes('kept'), JSON.parse(host.view()).status);
    host.key({...press, key: 'e', meta: true}, where);
    check('Ctrl+E on the same copy brings the edit back', JSON.parse(host.view()).overlay?.text === 'Bold words, edited');
    host.key({...press, key: 'z', meta: true}, where);
    check('and Ctrl+Z from there goes back to the copy as it was', JSON.parse(host.view()).overlay?.text === 'Bold words');
    host.key({...press, key: 'Escape'}, where);
    check('the history was not touched', JSON.parse(host.view()).rows.some(r => r.type === 'item' && r.title === 'Bold words'));

    host.key({...press, key: '3', meta: true, alt: true}, where);
    let filtered = JSON.parse(host.view());
    check('Ctrl+Alt+3 keeps only the links, shown as a pastille',
        filtered.chips.map(c => c.token).join() === 'type:link' &&
        filtered.rows.filter(r => r.type === 'item').every(r => r.title.includes('example.org')), JSON.stringify(filtered.chips));
    host.key({...press, key: '3', meta: true, alt: true}, where);
    filtered = JSON.parse(host.view());
    check('Ctrl+Alt+3 again shows every type', filtered.chips.length === 0 && filtered.query === '', JSON.stringify(filtered.chips));

    // Long enough for the history to be saved and the last confirmation to leave the status line.
    await wait(1900);
    check('the history was saved', saved.includes('third copy'));
    check('at rest, nothing wakes the palette more than once a minute (CPU at rest, benchmarks/budgets.json)',
        [...pending.values()].every(ms => ms >= 60_000), JSON.stringify([...pending.values()]));
    check('no error was logged', !logs.some(l => l.startsWith('error')), logs.join('\n'));
};

run().catch(e => { check('no exception', false, e?.stack ?? String(e)); }).finally(() => {
    dispose();
    loop.quit();
});
await loop.runAsync();
print(failures ? `# ${failures} failed` : '# all passed');
System.exit(failures ? 1 : 0);
