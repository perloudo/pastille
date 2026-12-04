// SPDX-License-Identifier: MIT
// The extension's logic without the shell, in plain GJS: settings, capture rules, the sealed format
// (shared with the Mac app and the former Linux app), storage and the palette's commands.
//   gjs -m linux/test/unit.test.js <built extension folder>

import GdkPixbuf from 'gi://GdkPixbuf';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

const [dir] = ARGV;
const repo = GLib.path_get_dirname(GLib.path_get_dirname(GLib.path_get_dirname(Gio.File.new_for_uri(import.meta.url).get_path())));
const fixture = name => GLib.file_get_contents(`${repo}/macos/Tests/PastilleKitTests/Fixtures/${name}`)[1];
if (!dir) throw new Error('usage: unit.test.js <built extension folder>');
const load = path => import(Gio.File.new_for_path(`${dir}/${path}`).get_uri());
const S = await load('lib/settings.js');
const C = await load('lib/clips.js');
const {Sealer, MAGIC, hexToBytes, bytesToHex} = await load('lib/seal.js');
const {Store} = await load('lib/store.js');
const {expand} = await load('lib/compress.js');
const {Backend, pasteContent, queueProgress} = await load('lib/backend.js');
const {cleanLines} = await load('lib/ocr.js');
const {compactPng} = await load('lib/png.js');
const {parseLink} = await load('lib/dbus.js');
const {pick} = await load('lib/picker.js');
const {RowGeometry, ROW_HEIGHT, SECTION_HEIGHT} = await load('ui/rowgeometry.js');
const P = await load('ui/preview.js');

let failures = 0;
let count = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const eq = (a, b, what = '') => {
    const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
    if (x !== y) throw new Error(`${what} expected ${y}, got ${x}`);
};
const ok = (v, what = '') => { if (!v) throw new Error(`${what} expected true`); };
const throwsAsync = async (fn, what) => {
    try {
        await fn();
    } catch {
        return;
    }
    throw new Error(`${what}: expected an error`);
};
const tmp = name => {
    const path = GLib.dir_make_tmp(`pastille-${name}-XXXXXX`);
    return path;
};
const rmrf = path => GLib.spawn_command_line_sync(`rm -rf ${GLib.shell_quote(path)}`);

// ── Settings ─────────────────────────────────────────────────────────────

test('settings: French when the session speaks French first, English otherwise', () => {
    eq(S.langFrom(['fr_FR.UTF-8', 'en']), 'fr');
    eq(S.langFrom(['C', 'fr_FR']), 'fr');
    eq(S.langFrom(['de_DE', 'fr']), 'en');
    eq(S.langFrom([]), 'en');
});

test('settings: shortcuts as the palette writes them', () => {
    for (const good of ['Ctrl+P', 'Ctrl+Shift+V', 'Super+Alt+F5', 'Ctrl+Space', 'Cmd+Shift+V', 'Alt+1'])
        ok(S.isShortcut(good), good);
    for (const bad of ['P', 'Shift+P', 'Ctrl+Ctrl+P', 'Cmd+Super+V', 'Ctrl+Enter', 'Ctrl+p', 'Ctrl+F25', 'Ctrl+F0', 'Hyper+V', ''])
        ok(!S.isShortcut(bad), bad);
});

test('settings: shortcuts as GNOME writes them (the former app\'s cases)', () => {
    eq(S.accelerator('Cmd+Shift+V'), '<Super><Shift>v');
    eq(S.accelerator('Cmd+Ctrl+V'), '<Super><Control>v');
    eq(S.accelerator('Ctrl+P'), '<Control>p');
    eq(S.accelerator('Super+Alt+F5'), '<Super><Alt>F5');
    eq(S.accelerator('Ctrl+Space'), '<Control>space');
    eq(S.accelerator('Ctrl+Enter'), null);
    eq(S.accelerator('Cmd+Hyper+V'), null);
});

test('settings: out-of-range values take their default, duplicates go', () => {
    const s = S.validated({lang: 'de', openShortcut: 'P', keepDays: 3, cleanLinks: 'yes', hideSecrets: false, pausedUntil: -4,
        excludedApps: [{name: 'Code', bundle: 'code'}, {name: 'Code again', bundle: 'code'}, {name: 1}],
        defaultAppsAdded: true}, ['fr_FR']);
    eq([s.lang, s.openShortcut, s.keepDays, s.cleanLinks, s.hideSecrets, s.pausedUntil], ['fr', 'Ctrl+P', 0, true, false, 0]);
    eq(s.excludedApps, [{name: 'Code', bundle: 'code'}]);
    eq(S.parse('{not json', ['en']).openShortcut, 'Ctrl+P');
    eq(S.parse('', ['en']).lang, 'en');
});

test('settings: ranking the history by use is kept, off by default and when unreadable (TASK-36)', () => {
    eq(S.parse('', ['en']).rankByUse, false);
    eq(S.validated({rankByUse: 'yes'}, ['en']).rankByUse, false);
    eq(S.validated({rankByUse: true}, ['en']).rankByUse, true);
});

test('settings: GNOME keeps no lock, so the palette never asks for what it cannot check (TASK-47)', () => {
    eq(S.validated({lockAfterMinutes: 5}, ['en']).lockAfterMinutes, undefined);
});

test('settings: password apps are left out from the start, once; those let go stay out', () => {
    const first = S.parse('', ['en']);
    ok(first.defaultAppsAdded, 'added');
    for (const bundle of ['keepassxc', 'org.keepassxc.keepassxc', 'bitwarden', '1password', 'org.gnome.world.secrets'])
        ok(first.excludedApps.some(a => a.bundle === bundle), bundle);
    ok(first.excludedApps.every(a => a.bundle === a.bundle.toLowerCase()), 'bundles as frontApp names them');
    const older = S.validated({excludedApps: [{name: 'Code', bundle: 'code'}]}, ['en']);
    eq(older.excludedApps[0], {name: 'Code', bundle: 'code'}, 'the person\'s own first');
    eq(older.excludedApps.length, first.excludedApps.length + 1, 'then the password apps');
    const letGo = S.validated({excludedApps: [{name: 'Code', bundle: 'code'}], defaultAppsAdded: true}, ['en']);
    eq(letGo.excludedApps, [{name: 'Code', bundle: 'code'}], 'those let go stay out');
});

test('settings: the menu\'s pause lasts an hour, and the same entry resumes', () => {
    const now = 1_000_000;
    const paused = S.togglePause({pausedUntil: 0}, now);
    eq(paused.pausedUntil, now + S.PAUSE_MS);
    ok(S.isPaused(paused, now + 1));
    eq(S.togglePause(paused, now + 10).pausedUntil, 0);
});

// ── Capture rules ────────────────────────────────────────────────────────

test('clips: a password manager\'s copy or an excluded app\'s is refused, with why', () => {
    const rules = {excluded: new Set(['code'])};
    eq(C.refusal({types: ['text/plain', 'x-kde-passwordManagerHint']}, rules), 'secret');
    eq(C.refusal({types: ['text/plain'], app: {name: 'Code', bundle: 'code'}}, rules), 'excluded');
    eq(C.refusal({types: ['text/plain'], app: {name: 'Files', bundle: 'org.gnome.nautilus'}}, rules), null);
    ok(C.isOwn({own: true}));
    ok(C.isOwn({app: {bundle: C.OWN_BUNDLE}}));
    ok(!C.isOwn({app: {bundle: 'firefox'}}));
});

test('clips: blank or huge text is not kept; files are one copy named after them', () => {
    eq(C.textClip('   \n'), null);
    eq(C.textClip('x'.repeat(C.MAX_TEXT + 1)), null);
    const t = C.textClip('hello');
    eq([t.kind, t.text, t.hash], ['text', 'hello', '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824']);
    const f = C.filesClip(['/home/me/a.pdf', '/home/me/b c.png']);
    eq([f.kind, f.text, f.files.length], ['file', 'a.pdf, b c.png', 2]);
});

test('clips: file lists from Files and from other apps; text in UTF-8 or UTF-16', () => {
    eq(C.pathsFromUris('copy\nfile:///home/me/a%20b.txt\nfile:///tmp/x'), ['/home/me/a b.txt', '/tmp/x']);
    eq(C.pathsFromUris('# comment\r\nfile:///tmp/y\r\nhttps://example.org/z\r\n'), ['/tmp/y']);
    eq(C.uriList(['/tmp/a b']), 'file:///tmp/a%20b\r\n');
    eq(C.decodeText(new TextEncoder().encode('café\0')), 'café');
    eq(C.decodeText(Uint8Array.from([0xff, 0xfe, 0x68, 0, 0x69, 0])), 'hi');
    eq(C.firstOf(['UTF8_STRING', 'text/plain;charset=utf-8'], C.TEXT_TYPES), 'text/plain;charset=utf-8');
});

test('clips: terminals paste with Ctrl+Shift+V', () => {
    for (const t of ['gnome-terminal-server', 'org.gnome.console', 'kitty', 'com.mitchellh.ghostty', 'xfce4-terminal', 'com.example.terminal'])
        ok(C.isTerminal(t), t);
    for (const a of ['firefox', 'code', 'org.gnome.texteditor', 'determ', undefined, '']) ok(!C.isTerminal(a), String(a));
});

test('clips: a copy carries its app, its window title and the time it was made', () => {
    const c = C.withOrigin({kind: 'text', text: 'x', hash: 'h'}, {app: {name: 'Firefox', bundle: 'firefox'}, source: {title: 'Page'}}, 42);
    eq(c, {kind: 'text', text: 'x', hash: 'h', copiedAt: 42, app: {name: 'Firefox', bundle: 'firefox'}, source: {title: 'Page'}});
});

// ── The sealed format ────────────────────────────────────────────────────

test('seal: sealed bytes open with the key only; clear bytes of an older version pass', () => {
    const key = new Uint8Array(32).fill(3);
    const s = new Sealer(key);
    const sealed = s.seal(new TextEncoder().encode('png bytes'));
    ok(MAGIC.every((b, i) => sealed[i] === b), 'magic');
    eq(sealed.length, MAGIC.length + 12 + 9 + 16, 'length');
    ok(!new TextDecoder().decode(sealed).includes('png bytes'), 'not in clear');
    eq(new TextDecoder().decode(s.open(sealed)), 'png bytes');
    let threw = false;
    try { new Sealer(new Uint8Array(32).fill(4)).open(sealed); } catch { threw = true; }
    ok(threw, 'another key');
    threw = false;
    try { new Sealer(null).open(sealed); } catch { threw = true; }
    ok(threw, 'no key');
    eq(new TextDecoder().decode(s.open(new TextEncoder().encode('old clear file'))), 'old clear file');
    threw = false;
    try { new Sealer(null).seal(new TextEncoder().encode('x')); } catch { threw = true; }
    ok(threw, 'without a key nothing is sealed in clear');
});

test('seal: opens a file sealed by another implementation (OpenSSL), with the same layout', () => {
    // Made with Node's crypto (OpenSSL): "PASTILLE1\n", the nonce 070000004041424344454647, then
    // ChaCha20-Poly1305 of the text and its tag, with the key 80…9f of RFC 8439's example.
    const key = hexToBytes('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
    const file = Uint8Array.from('50415354494c4c45310a070000004041424344454647d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8cb767a7c25a2eb9ac29b4cb28a9572824860d'
        .match(/../g), h => parseInt(h, 16));
    const sealer = new Sealer(key);
    eq(new TextDecoder().decode(sealer.open(file)), 'Ladies and Gentlemen of the class of 99');
    const damaged = Uint8Array.from(file);
    damaged[damaged.length - 1] ^= 1;
    let threw = false;
    try { sealer.open(damaged); } catch { threw = true; }
    ok(threw, 'a damaged tag fails');
    eq(bytesToHex(hexToBytes('00ff'.repeat(16))), '00ff'.repeat(16));
    eq(hexToBytes('abc'), null);
});

test('seal: the Mac app\'s test file, sealed in the Rust app\'s format, opens here too', () => {
    const plain = new Sealer(new Uint8Array(32).fill(7)).open(fixture('sealed.bin'));
    eq(new TextDecoder().decode(plain), '{"items":[],"sealed":"by the Rust format"}');
});

// ── The list's geometry ──────────────────────────────────────────────────

test('list geometry: rows are placed from the count and the section titles alone', () => {
    // Rows: 0 section, 1-3 copies, 4 section, 5-9 copies.
    const g = new RowGeometry(10, [0, 4]);
    eq(g.top(0), 0);
    eq(g.top(1), SECTION_HEIGHT);
    eq(g.top(4), SECTION_HEIGHT + 3 * ROW_HEIGHT);
    eq(g.top(5), 2 * SECTION_HEIGHT + 3 * ROW_HEIGHT);
    eq(g.height, 2 * SECTION_HEIGHT + 8 * ROW_HEIGHT);
    ok(g.isSection(4) && !g.isSection(5), 'sections');
    // Built row by row, as the list did before, the places are the same.
    let y = 0;
    for (let row = 0; row < 10; row++) {
        eq(g.top(row), y, `row ${row}`);
        y += g.heightOf(row);
    }
});

test('list geometry: the rows in sight of ten thousand are found without visiting the others', () => {
    const sections = [0, 3000, 7000];
    const g = new RowGeometry(10_003, sections);
    const [first, end] = g.visibleRange(g.top(5000), g.top(5000) + 400);
    ok(first <= 5000 && first >= 5000 - 7, `first ${first}`);
    ok(end >= 5010 && end <= 5000 + 11 + 7, `end ${end}`);
    eq(g.visibleRange(0, 400)[0], 0);
    eq(g.visibleRange(g.height - 10, g.height)[1], 10_003);
    eq(new RowGeometry().visibleRange(0, 400), [0, 0]);
});

// ── Storage ──────────────────────────────────────────────────────────────

test('store: the history is sealed, private and atomic; a file the key cannot open is set aside', async () => {
    const dir = tmp('store');
    try {
        const store = new Store(dir, new Sealer(new Uint8Array(32).fill(7)));
        await store.saveState('{"items":[{"text":"secret note"}]}');
        const [, raw] = GLib.file_get_contents(`${dir}/state.json`);
        ok(!new TextDecoder().decode(raw).includes('secret'), 'sealed on disk');
        const info = Gio.File.new_for_path(`${dir}/state.json`).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null);
        eq(info.get_attribute_uint32('unix::mode') & 0o777, 0o600, 'mode');
        eq(await store.loadState(), '{"items":[{"text":"secret note"}]}');
        await throwsAsync(() => store.saveState('{bad'), 'invalid JSON');
        const other = new Store(dir, new Sealer(new Uint8Array(32).fill(8)));
        eq(await other.loadState(), '');
        ok(GLib.file_test(`${dir}/state.json.unreadable`, GLib.FileTest.EXISTS), 'kept aside');
    } finally {
        rmrf(dir);
    }
});

test('store: the history is compressed before it is sealed; one saved before compression still loads', async () => {
    const dir = tmp('compressed');
    try {
        const key = new Uint8Array(32).fill(7);
        const items = Array.from({length: 1000}, (_, i) => ({text: `copy number ${i} from the terminal`, app: 'Terminal'}));
        const json = JSON.stringify({items});
        await new Store(dir, new Sealer(key)).saveState(json);
        const [, raw] = GLib.file_get_contents(`${dir}/state.json`);
        ok(raw.length * 3 < json.length, `${raw.length} bytes on disk for ${json.length} of JSON`);
        eq(await new Store(dir, new Sealer(key)).loadState(), json, 'compressed');
        GLib.file_set_contents(`${dir}/state.json`, new Sealer(key).seal(new TextEncoder().encode('{"items":[{"text":"before"}]}')));
        eq(await new Store(dir, new Sealer(key)).loadState(), '{"items":[{"text":"before"}]}', 'saved before');
    } finally {
        rmrf(dir);
    }
});

// The history of the benchmark's 1,000 copies (benchmarks/copies.js, images left out) on disk, within
// its budget (benchmarks/budgets.json), as the Mac's RestBudgetTests checks its own.
test('budget: the history of a thousand copies stays within its disk budget', async () => {
    const read = name => new TextDecoder().decode(GLib.file_get_contents(`${repo}/benchmarks/${name}`)[1]);
    // The script is an expression after its comments: returned as one, its final semicolon left out.
    const copies = new Function(`return (\n${read('copies.js').trim().replace(/;$/, '')}\n)`)();
    const limit = JSON.parse(read('budgets.json')).historyKBFor1000Copies;
    const now = Date.now();
    const items = copies(1000).filter(c => c.kind === 'text').map((c, i) => ({id: `c${i}`, kind: 'text', text: c.text, hash: `h${i}`,
        createdAt: now - i * 600_000, app: {name: 'Mail', bundle: 'com.apple.mail'}}));
    const dir = tmp('budget');
    try {
        await new Store(dir, new Sealer(new Uint8Array(32).fill(7))).saveState(JSON.stringify({items, boards: [{id: 'favoris', name: 'Favoris', items: []}]}));
        const kb = GLib.file_get_contents(`${dir}/state.json`)[1].length / 1024;
        print(`# budget: history of ${items.length} copies, ${kb.toFixed(1)} KB on disk (budget ${limit} KB)`);
        ok(kb <= limit, `the history takes ${kb.toFixed(1)} KB, over its budget of ${limit} KB:`);
    } finally {
        rmrf(dir);
    }
});

test('store: without a key the history and its images stay in memory, never on disk', async () => {
    const dir = tmp('nokey');
    try {
        const store = new Store(dir, new Sealer(null));
        ok(!store.persists, 'does not persist');
        await store.saveState('{"items":[{"text":"private"}]}');
        ok(!GLib.file_test(`${dir}/state.json`, GLib.FileTest.EXISTS), 'no state file');
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1]);
        const path = await store.savePng('a'.repeat(64), png);
        ok(!GLib.file_test(path, GLib.FileTest.EXISTS), 'no image file');
        eq([...await store.readPng(path)], [...png], 'read from memory');
        eq(await store.gcImages([]), 1, 'forgotten');
        await throwsAsync(() => store.readPng(path), 'gone');
    } finally {
        rmrf(dir);
    }
});

test('store: without a key a sealed history is left exactly where it is', async () => {
    const dir = tmp('nokey-sealed');
    try {
        await new Store(dir, new Sealer(new Uint8Array(32).fill(3))).saveState('{"items":[{"text":"kept"}]}');
        const [, before] = GLib.file_get_contents(`${dir}/state.json`);
        const locked = new Store(dir, new Sealer(null));
        eq(await locked.loadState(), '');
        await locked.saveState('{"items":[]}');
        const [, after] = GLib.file_get_contents(`${dir}/state.json`);
        eq([...after], [...before], 'untouched');
        ok(!GLib.file_test(`${dir}/state.json.unreadable`, GLib.FileTest.EXISTS), 'nothing set aside');
        eq(await new Store(dir, new Sealer(new Uint8Array(32).fill(3))).loadState(), '{"items":[{"text":"kept"}]}');
    } finally {
        rmrf(dir);
    }
});

test('store: without a key the sealed images and the former inbox stay on disk for when it is back', async () => {
    const dir = tmp('nokey-images');
    try {
        const key = new Uint8Array(32).fill(3);
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 2]);
        const sealedPath = await new Store(dir, new Sealer(key)).savePng('d'.repeat(64), png);
        GLib.file_set_contents(`${dir}/inbox`, new Sealer(key).seal(new TextEncoder().encode('[{"text":"waiting"}]')));
        const locked = new Store(dir, new Sealer(null));
        const memoryPath = await locked.savePng('e'.repeat(64), png);
        eq(await locked.gcImages([]), 1, 'only the image held in memory');
        ok(GLib.file_test(sealedPath, GLib.FileTest.EXISTS), 'sealed image kept');
        eq(await locked.takeLegacyInbox(), [], 'nothing taken without the key');
        ok(GLib.file_test(`${dir}/inbox`, GLib.FileTest.EXISTS), 'sealed inbox kept');
        await throwsAsync(() => locked.readPng(memoryPath), 'forgotten from memory');
        const back = new Store(dir, new Sealer(key));
        eq([...await back.readPng(sealedPath)], [...png], 'opens once the key is back');
        eq(await back.takeLegacyInbox(), [{text: 'waiting'}], 'inbox taken once the key is back');
    } finally {
        rmrf(dir);
    }
});

test('store: a copied file that cannot be read fails without naming its path', async () => {
    const dir = tmp('copied-file');
    try {
        const store = new Store(dir, new Sealer(new Uint8Array(32).fill(3)));
        const path = `${dir}/scan-ordonnance.png`;
        let message = null;
        try {
            await store.readCopiedFile(path, 1024);
        } catch (e) {
            message = e.message;
        }
        ok(message !== null, 'a missing file fails');
        ok(!message.includes('scan-ordonnance'), `the message names the file: ${message}`);
        GLib.file_set_contents(path, 'png bytes');
        eq(new TextDecoder().decode(await store.readCopiedFile(path, 1024)), 'png bytes', 'read');
        eq(await store.readCopiedFile(path, 4), null, 'too big');
        eq(await store.readCopiedFile(dir, 1024), null, 'not a regular file');
        eq(await store.readCopiedFile('relative.png', 1024), null, 'not absolute');
    } finally {
        rmrf(dir);
    }
});

test('store: a history set aside is never replaced by the next one', async () => {
    const dir = tmp('aside-twice');
    try {
        await new Store(dir, new Sealer(new Uint8Array(32).fill(3))).saveState('{"first":true}');
        const second = new Store(dir, new Sealer(new Uint8Array(32).fill(4)));
        eq(await second.loadState(), '');
        await second.saveState('{"second":true}');
        eq(await new Store(dir, new Sealer(new Uint8Array(32).fill(5))).loadState(), '');
        const opened = ['state.json.unreadable', 'state.json.unreadable-2'].map(name => {
            const [, bytes] = GLib.file_get_contents(`${dir}/${name}`);
            for (const fill of [3, 4]) {
                try { return new TextDecoder().decode(expand(new Sealer(new Uint8Array(32).fill(fill)).open(bytes))); } catch {}
            }
            return null;
        });
        eq(opened.sort(), ['{"first":true}', '{"second":true}']);
    } finally {
        rmrf(dir);
    }
});

test('store: a damaged history is set aside, kept as it was, and the next save never replaces it', async () => {
    const dir = tmp('damaged');
    try {
        const key = new Uint8Array(32).fill(6);
        await new Store(dir, new Sealer(key)).saveState('{"items":[{"text":"before the damage"}]}');
        const [, sealed] = GLib.file_get_contents(`${dir}/state.json`);
        const damaged = sealed.slice(0, sealed.length - 9);
        GLib.file_set_contents(`${dir}/state.json`, damaged);
        const relaunched = new Store(dir, new Sealer(key));
        eq(await relaunched.loadState(), '');
        await relaunched.saveState('{"items":[{"text":"after"}]}');
        const [, aside] = GLib.file_get_contents(`${dir}/state.json.unreadable`);
        eq([...aside], [...damaged], 'kept as it was');
        eq(await new Store(dir, new Sealer(key)).loadState(), '{"items":[{"text":"after"}]}');
    } finally {
        rmrf(dir);
    }
});

test('store: images live under their hash, sealed; only the folder\'s own are read; unused ones go', async () => {
    const dir = tmp('images');
    try {
        const store = new Store(dir, new Sealer(new Uint8Array(32).fill(1)));
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
        const a = await store.savePng('a'.repeat(64), png);
        const b = await store.savePng('b'.repeat(64), png);
        eq(await store.savePng('a'.repeat(64), png), a, 'kept');
        eq(Array.from(await store.readPng(a)), Array.from(png));
        ok(!store.ownsImage('/etc/passwd'));
        ok(!store.ownsImage(`${store.imagesDir}/../state.json`));
        await throwsAsync(() => store.readPng('/etc/passwd'), 'outside the folder');
        await throwsAsync(() => store.savePng('../x', png), 'a hash that is a path');
        eq(await store.gcImages([a]), 1);
        ok(!GLib.file_test(b, GLib.FileTest.EXISTS));
    } finally {
        rmrf(dir);
    }
});

test('store: images an older version left in clear are sealed; its inbox is taken once', async () => {
    const dir = tmp('legacy');
    try {
        const key = new Uint8Array(32).fill(9);
        GLib.mkdir_with_parents(`${dir}/images`, 0o700);
        GLib.file_set_contents(`${dir}/images/${'c'.repeat(64)}.png`, 'clear png');
        const sealer = new Sealer(key);
        GLib.file_set_contents(`${dir}/inbox`, sealer.seal(new TextEncoder().encode('[{"text":"waiting"}]')));
        const store = new Store(dir, sealer);
        eq(await store.sealExisting(), 1);
        const [, raw] = GLib.file_get_contents(`${dir}/images/${'c'.repeat(64)}.png`);
        ok(MAGIC.every((b, i) => raw[i] === b));
        eq(await store.takeLegacyInbox(), [{text: 'waiting'}]);
        eq(await store.takeLegacyInbox(), []);
    } finally {
        rmrf(dir);
    }
});

// ── The palette's commands ───────────────────────────────────────────────

const fakeBackend = (dir, over = {}) => {
    const calls = [];
    const events = [];
    const platform = {
        write: (content, png) => calls.push(['write', content, png ? png.length : null]),
        pressPaste: () => calls.push(['press']),
        hide: () => calls.push(['hide']),
        showPasted: () => calls.push(['pasted']),
        frontApp: () => ({name: 'Console', bundle: 'org.gnome.console'}),
        openUri: uri => calls.push(['uri', uri]),
        openApp: bundle => { calls.push(['app', bundle]); return bundle === 'firefox'; },
        applyShortcut: accel => calls.push(['shortcut', accel]),
        ...over,
    };
    const store = new Store(dir, new Sealer(new Uint8Array(32).fill(5)));
    const backend = new Backend({store, ocr: {engine: async () => 'none', text: async () => 'read'}, platform,
        emit: (name, payload) => events.push([name, payload ?? null])});
    return {backend, calls, events, store};
};

test('backend: a copy is kept with its origin and announced; a secret is counted; own copies and pauses pass', async () => {
    const dir = tmp('backend');
    try {
        const {backend, events} = fakeBackend(dir);
        await backend.load();
        const read = async () => C.textClip('hello');
        await backend.copied({types: ['text/plain'], app: {name: 'Firefox', bundle: 'firefox'}}, read);
        await backend.copied({types: ['text/plain'], app: {name: 'Firefox', bundle: 'firefox'}}, read);
        await backend.copied({types: ['x-kde-passwordManagerHint']}, read);
        await backend.copied({own: true, types: []}, async () => C.textClip('mine'));
        const taken = await backend.invoke('take_clips');
        eq(taken.map(c => [c.text, c.app.bundle]), [['hello', 'firefox']]);
        ok(typeof taken[0].copiedAt === 'number');
        eq(events, [['clips', null], ['ignored', {reason: 'secret'}]]);
        eq(await backend.invoke('take_clips'), []);
        backend.toggleSkipNextCopy();
        await backend.copied({types: []}, async () => C.textClip('skipped'));
        await backend.togglePause();
        await backend.copied({types: []}, async () => C.textClip('paused'));
        eq(await backend.invoke('take_clips'), []);
    } finally {
        rmrf(dir);
    }
});

test('backend: paste writes, closes the palette and presses the keys; copy does not press', async () => {
    const dir = tmp('paste');
    try {
        const {backend, calls, store} = fakeBackend(dir);
        await backend.invoke('paste', {clip: {text: 'hi', html: '<b>hi</b>'}});
        await backend.invoke('copy', {clip: {text: 'only'}});
        eq(calls, [['write', {text: 'hi', html: '<b>hi</b>'}, null], ['hide'], ['press'], ['write', {text: 'only'}, null], ['hide']]);
        await throwsAsync(() => backend.invoke('paste', {clip: {text: '', imagePath: '/etc/passwd'}}), 'image outside the folder');
        const path = await store.savePng('d'.repeat(64), Uint8Array.from([1, 2, 3]));
        calls.length = 0;
        await backend.invoke('paste', {clip: {text: '', imagePath: path}});
        eq(calls[0], ['write', {text: '', imagePath: path}, 3]);
    } finally {
        rmrf(dir);
    }
});

test('backend: copies pasted one by one take the paste key, and the top bar shows how far they are', async () => {
    const dir = tmp('queue');
    try {
        const {backend, calls} = fakeBackend(dir, {
            armPasteKey: on => calls.push(['paste key', on]),
            showQueue: progress => calls.push(['queue', progress]),
        });
        await backend.invoke('paste_key', {armed: true});
        await backend.invoke('tray_state', {queue: '1/4'});
        await backend.invoke('tray_state', {queue: {done: 1, total: 4}});
        await backend.invoke('tray_state', {queue: null});
        await backend.invoke('tray_state', {pasted: true});
        await backend.invoke('paste_key', {armed: 'yes'});
        eq(calls, [['paste key', true], ['queue', '1/4'], ['queue', null], ['queue', null], ['pasted'], ['paste key', false]]);
        // The next copy waits on the clipboard: the paste key is pressed, nothing is written.
        calls.length = 0;
        await backend.invoke('press_paste');
        eq(calls, [['press']]);
    } finally {
        rmrf(dir);
    }
});

test('backend: settings are validated, saved, and a new shortcut is applied and announced', async () => {
    const dir = tmp('settings');
    try {
        const {backend, calls, events} = fakeBackend(dir);
        const saved = await backend.invoke('save_settings', {settings: {openShortcut: 'Ctrl+Shift+V', keepDays: 5}});
        eq([saved.openShortcut, saved.keepDays], ['Ctrl+Shift+V', 0]);
        eq(calls, [['shortcut', 'Ctrl+Shift+V']]);
        eq(events, [['shortcuts-changed', null]]);
        eq(await backend.invoke('open_shortcut'), 'Ctrl+Shift+V');
        const [, raw] = GLib.file_get_contents(`${dir}/settings.json`);
        eq(JSON.parse(new TextDecoder().decode(raw)).openShortcut, 'Ctrl+Shift+V');
    } finally {
        rmrf(dir);
    }
});

test('backend: the target is the app in front; sources open only web pages and known apps', async () => {
    const dir = tmp('open');
    try {
        const {backend, calls} = fakeBackend(dir);
        eq(await backend.invoke('target_app'), 'org.gnome.console');
        eq(await backend.invoke('accessibility_status'), true);
        await backend.invoke('open_source', {url: 'https://example.org/a', bundle: null});
        await backend.invoke('open_source', {url: 'file:///etc/passwd', bundle: 'firefox'});
        await throwsAsync(() => backend.invoke('open_source', {url: 'javascript:alert(1)', bundle: '-a Terminal'}), 'nothing to open');
        await throwsAsync(() => backend.invoke('no_such_command'), 'unknown command');
        eq(calls, [['uri', 'https://example.org/a'], ['app', 'firefox']]);
        eq(pasteContent({text: 1, files: ['/a', 'relative', 3], imagePath: ''}), {text: '', files: ['/a']});
    } finally {
        rmrf(dir);
    }
});

test('backend: a board exports to a folder picked, and its folder imports back, images sealed again (TASK-37)', async () => {
    const dir = tmp('boardfolder');
    try {
        let picked = `${dir}/out`;
        GLib.mkdir_with_parents(picked, 0o700);
        const {backend, store} = fakeBackend(`${dir}/store`, {pick: async () => picked});
        const png = noisePng(255);
        const hash = '0123456789abcdef0123';
        const path = await store.savePng(hash, png);
        const files = [{name: 'board.md', text: '# Work\n'}, {name: 'board.json', text: '{"format":"pastille-board"}'}];
        const images = [{name: `images/${hash}.png`, path}];
        const where = await backend.invoke('export_board', {folder: 'Work 2026-12-04', files, images});
        eq(where, `${picked}/Work 2026-12-04`);
        const read = name => GLib.file_get_contents(`${where}/${name}`)[1];
        eq(new TextDecoder().decode(read('board.md')), '# Work\n');
        eq(Array.from(read(`images/${hash}.png`)), Array.from(png), 'the image is written in clear, as it was copied');
        eq(await backend.invoke('export_board', {folder: 'Work 2026-12-04', files, images}), `${picked}/Work 2026-12-04 2`,
            'a second export never overwrites the first');
        await throwsAsync(() => backend.invoke('export_board', {folder: '../escape', files, images}), 'invalid');
        await throwsAsync(() => backend.invoke('export_board', {folder: 'x', files: [{name: '../a', text: ''}], images: []}), 'invalid');
        await throwsAsync(() => backend.invoke('export_board', {folder: 'y', files: [], images: [{name: 'images/a.png', path: '/etc/passwd'}]}), 'refused');

        picked = where;
        const back = await backend.invoke('import_board');
        eq(back.json, '{"format":"pastille-board"}');
        const stored = back.images[`images/${hash}.png`];
        eq(store.ownsImage(stored), true);
        eq(Array.from(await store.readPng(stored)), Array.from(png));
        picked = null;
        eq(await backend.invoke('import_board'), null, 'no folder picked, nothing imported');
        eq(await backend.invoke('export_board', {folder: 'z', files, images}), null);
    } finally {
        rmrf(dir);
    }
});

test('backend: a backup is written where the person picks and read back; images travel in base64, from the store only (TASK-38)', async () => {
    const dir = tmp('backup');
    try {
        let picked = `${dir}/Pastille 2026-12-04.pastille`;
        const asked = [];
        const {backend, store} = fakeBackend(`${dir}/store`, {pick: async (purpose, name) => { asked.push([purpose, name]); return picked; }});
        const png = noisePng(255);
        const path = await store.savePng('0123456789abcdef0123', png);
        const b64 = await backend.invoke('read_image', {path});
        eq(Array.from(GLib.base64_decode(b64)), Array.from(png));
        await throwsAsync(() => backend.invoke('read_image', {path: '/etc/passwd'}), 'refused');
        const again = await backend.invoke('save_image', {png: b64});
        eq(store.ownsImage(again), true);
        eq(Array.from(await store.readPng(again)), Array.from(png));
        await throwsAsync(() => backend.invoke('save_image', {png: GLib.base64_encode(new TextEncoder().encode('not a png'))}), 'invalid');

        const data = GLib.base64_encode(Uint8Array.from([1, 2, 3, 250]));
        eq(await backend.invoke('save_backup', {name: 'Pastille 2026-12-04.pastille', data}), picked);
        eq(asked[0], ['backup', 'Pastille 2026-12-04.pastille']);
        eq(Array.from(GLib.file_get_contents(picked)[1]), [1, 2, 3, 250]);
        eq(await backend.invoke('open_backup'), data);
        eq(asked[1][0], 'restore');
        await throwsAsync(() => backend.invoke('save_backup', {name: '../x', data}), 'invalid');
        picked = null;
        eq(await backend.invoke('save_backup', {name: 'P.pastille', data}), null);
        eq(await backend.invoke('open_backup'), null);
        eq(await backend.invoke('release_memory'), null);
    } finally {
        rmrf(dir);
    }
});

test('picker: the folder a picker process prints, null when it prints none or fails', async () => {
    const dir = tmp('picker');
    try {
        const script = `${dir}/fake.js`;
        GLib.file_set_contents(script, 'if (ARGV[0] === "folder" && ARGV[1] === "Export the board to" && ARGV[2] === "Export") print("/home/me/Exports");' +
            'if (ARGV[0] === "save" && ARGV[1] === "Sauvegarder l’historique" && ARGV[3] === "P.pastille") print("/home/me/P.pastille");');
        eq(await pick('export', 'en', ['gjs', '-m', script]), '/home/me/Exports');
        eq(await pick('backup', 'fr', ['gjs', '-m', script], 'P.pastille'), '/home/me/P.pastille');
        eq(await pick('import', 'fr', ['gjs', '-m', script]), null);
        eq(await pick('export', 'en', ['false']), null);
    } finally {
        rmrf(dir);
    }
});

test('links: pastille://open shows the palette, pastille://search?q=… a search', () => {
    eq(parseLink('pastille://open'), {search: null});
    eq(parseLink('pastille://search?q=caf%C3%A9+cr%C3%A8me&x=1'), {search: 'café crème'});
    eq(parseLink('pastille://search?q=100%'), {search: '100%'});
    eq(parseLink('https://example.org'), null);
});

/**
 * A 200×120 PNG with 8-bit alpha, every pixel at `alpha`, as most apps write a copied image; its
 * colours are a fixed noise, which compresses as little as a photo does.
 */
function noisePng(alpha) {
    const [width, height] = [200, 120];
    const bytes = new Uint8Array(width * height * 4);
    let seed = 7;
    const next = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed >> 16 & 255;
    };
    for (let i = 0; i < width * height; i++) bytes.set([next(), next(), next(), alpha], i * 4);
    const pixbuf = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(bytes), GdkPixbuf.Colorspace.RGB, true, 8, width, height, width * 4);
    return pixbuf.save_to_bufferv('png', [], [])[1];
}

/** Every pixel as [r, g, b, a], whatever channels the PNG has. */
function pngPixels(png) {
    const loader = GdkPixbuf.PixbufLoader.new_with_type('png');
    loader.write_bytes(new GLib.Bytes(png));
    loader.close();
    const p = loader.get_pixbuf();
    const data = p.read_pixel_bytes().toArray();
    const channels = p.get_n_channels();
    const out = [];
    for (let y = 0; y < p.get_height(); y++) {
        for (let x = 0; x < p.get_width(); x++) {
            const at = y * p.get_rowstride() + x * channels;
            out.push(data[at], data[at + 1], data[at + 2], channels === 4 ? data[at + 3] : 255);
        }
    }
    return out;
}

test('images: an opaque image is kept without its alpha channel and loses no pixel', async () => {
    const rgba = noisePng(255);
    const kept = await compactPng(rgba);
    ok(kept.length * 10 < rgba.length * 9, `${kept.length} bytes kept for ${rgba.length}`);
    eq(kept[25], 2, 'colour type RGB');
    eq(pngPixels(kept), pngPixels(rgba), 'pixels');
});

test('images: an image with any transparency, or already without alpha, is kept byte for byte', async () => {
    const translucent = noisePng(128);
    eq(await compactPng(translucent) === translucent, true, 'translucent');
    const rgba = noisePng(255);
    rgba.set([0, 0, 0, 0], rgba.length - 4);  // not a PNG any more
    eq(await compactPng(rgba) === rgba, true, 'unreadable');
    const rgb = await compactPng(noisePng(255));
    eq(await compactPng(rgb) === rgb, true, 'already RGB');
});

/**
 * Each format kept, offered on the clipboard, read as GNOME Shell reads it, prepared for a paste by
 * the palette's own code (core/src/tidy.js) and written back: the bytes are those that went in. The
 * HTML is kept in the history but not written back (README: a paste is plain text on Linux).
 */
test('round trip: text, files and images come back out byte for byte (TASK-32)', async () => {
    const {prepareForPaste} = await import(Gio.File.new_for_path(`${repo}/core/src/tidy.js`).get_uri());
    const enc = new TextEncoder();
    const translucent = noisePng(128);
    const opaque = noisePng(255);
    const offers = [
        {'text/plain;charset=utf-8': enc.encode('Café crème — 3 €\nligne 2'), 'text/html': enc.encode('<p>Café <b>crème</b></p>')},
        {'text/uri-list': enc.encode('file:///tmp/a.txt\r\nfile:///tmp/pastille%20b%C3%A9.pdf\r\n')},
        {'image/png': translucent},
        {'image/png': opaque},
    ];
    const images = new Map();
    for (const offer of offers) {
        const saveImage = async png => {
            const path = `/images/${images.size}.png`;
            images.set(path, png);
            return path;
        };
        const clip = await C.readClip(Object.keys(offer), async type => offer[type], saveImage);
        const content = pasteContent(prepareForPaste(clip));
        const [type, bytes] = C.formatFor(content, content.imagePath ? images.get(content.imagePath) : null);
        const [offered, sent] = Object.entries(offer)[0];
        if (offer['text/html']) eq(clip.html, '<p>Café <b>crème</b></p>', 'html kept in the history');
        if (sent === opaque) {
            eq(type, 'image/png');
            eq(pngPixels(bytes), pngPixels(opaque), 'every pixel of an opaque image');
        } else {
            eq(type, offered, 'format');
            eq([...bytes], [...sent], `bytes of ${offered}`);
        }
    }
});

test('ocr: one line per line, without blank lines or the form feed', () => {
    eq(cleanLines('  Hello \n\n world\n\f'), 'Hello\nworld');
});

test('ocr: Tesseract reads the Mac app\'s test image, when it is installed', async () => {
    const {Ocr} = await load('lib/ocr.js');
    const ocr = new Ocr();
    if (await ocr.engine() === 'none') {
        print('# skipped: tesseract with fra or eng is not installed');
        return;
    }
    const text = await ocr.text(fixture('ocr-text.png'));
    ok(text.length > 0, 'some text read');
    print(`# read: ${JSON.stringify(text.slice(0, 60))}`);
});

test('the queue: the label the palette sends is shown as it is, a short one only', () => {
    eq(queueProgress('2/4'), '2/4');
    eq(queueProgress('4/4 ✓'), '4/4 ✓');
    eq(queueProgress(''), null);
    eq(queueProgress('x'.repeat(200)), null);
    eq(queueProgress({done: 1, total: 4}), null);
    eq(queueProgress(null), null);
});

// ── Preview ──────────────────────────────────────────────────────────────

test('preview: code is written in Pango markup, each coloured piece in its colour, the rest escaped', () => {
    const markup = P.codeMarkup('if (a < b) return "x";', [{from: 0, to: 2, token: 'keyword'}, {from: 11, to: 17, token: 'keyword'},
        {from: 18, to: 21, token: 'string'}]);
    ok(/^<span foreground="#[0-9a-f]{6}">if<\/span> \(a &lt; b\) <span[^>]*>return<\/span> <span[^>]*>&quot;x&quot;<\/span>;$/.test(markup), markup);
});

test('preview: the places a search found are in bold, in code and in text, the rest escaped (TASK-59.5)', () => {
    eq(P.codeMarkup('return <invoice>;', [{from: 0, to: 6, token: 'keyword'}], [{from: 3, to: 6}, {from: 8, to: 15}]),
        '<span foreground="#c061cb">ret</span><b><span foreground="#c061cb">urn</span></b> &lt;<b>invoice</b>&gt;;');
    eq(P.foundMarkup('Réunion & co', [{from: 0, to: 7}]), '<b>Réunion</b> &amp; co');
    eq(P.foundMarkup('a < b', []), 'a &lt; b');
});

test('preview: a file is named with its folder and its size; a folder or a file gone, without a size', () => {
    const dir = tmp('preview');
    GLib.file_set_contents(`${dir}/report.pdf`, new Uint8Array(2000));
    eq(P.fileLines({path: `${dir}/report.pdf`, name: 'report.pdf', folder: dir}), ['report.pdf', `${dir} · ${GLib.format_size(2000)}`]);
    eq(P.fileLines({path: dir, name: 'x', folder: '/tmp'}), ['x', '/tmp']);
    eq(P.fileLines({path: `${dir}/gone.pdf`, name: 'gone.pdf', folder: dir}), ['gone.pdf', dir]);
    rmrf(dir);
});

test('preview: an image is shown at its size, and no larger than the sheet', () => {
    eq(P.shownSize({width: 40, height: 20}), 40);
    eq(P.shownSize({width: 5472, height: 3648}), P.PREVIEW_IMAGE_SIZE);
    eq(P.shownSize(null), P.PREVIEW_IMAGE_SIZE);
    const png = fixture('ocr-text.png');
    const [, width, height] = GdkPixbuf.Pixbuf.get_file_info(`${repo}/macos/Tests/PastilleKitTests/Fixtures/ocr-text.png`);
    eq(P.pngSize(png), {width, height});
    eq(P.pngSize(new Uint8Array([1, 2, 3])), null);
});

const loop = GLib.MainLoop.new(null, false);
(async () => {
    for (const [name, fn] of tests) {
        count++;
        try {
            await fn();
            print(`ok ${count} - ${name}`);
        } catch (e) {
            failures++;
            print(`not ok ${count} - ${name}: ${e.message}\n${e.stack ?? ''}`);
        }
    }
})().finally(() => loop.quit());
await loop.runAsync();
print(failures ? `# ${failures} of ${count} failed` : `# all ${count} passed`);
System.exit(failures ? 1 : 0);
