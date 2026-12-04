import {test} from 'node:test';
import assert from 'node:assert/strict';

import {command, cycle, type Context, type Press} from '../src/keys.ts';
import {NO_MARKS, extend, keepShown, selectAll, targets, toggle} from '../src/selection.ts';
import {TIPS, isLang, plural, words} from '../src/i18n.ts';
import {DEFAULT_SETTINGS, allowApp, excludeApp, isPaused, median, normalizeSettings, pauseEnd} from '../src/settings.ts';
import {SUGGEST_AFTER, flatten, historySections, itemsOf, worthFavouriting} from '../src/entries.ts';
import {RECENT_SEARCHES, remember} from '../src/recent.ts';
import {imageTitle} from '../src/titles.ts';
import {IS_MAC} from '../src/platform.ts';

const ctx = (over: Partial<Context> = {}): Context => ({
    typingElsewhere: false, queryEmpty: true, queryTextSelected: false, queryAllSelected: false,
    hasMarks: false, overlay: null, overlayQueryEmpty: true, canUndo: false, canRedo: false, onBoards: false, canRecall: false, canShiftPeriod: false, ...over,
});
const press = (key: string, over: Partial<Press> = {}): Press => ({key, meta: false, ctrl: false, alt: false, shift: false, ...over});
const cmd = (key: string, over: Partial<Press> = {}) => press(key, {meta: true, ...over});

test('keys: ↵ pastes, ⌥↵ pastes the original; ⇧↵ needs a selection', () => {
    assert.deepEqual(command(press('Enter'), ctx()), {kind: 'paste', original: false});
    assert.deepEqual(command(press('Enter', {alt: true}), ctx()), {kind: 'paste', original: true});
    assert.equal(command(press('Enter', {shift: true}), ctx()), null);
});

test('keys: ⌘O opens where the copy came from', () => {
    assert.deepEqual(command(cmd('o'), ctx()), {kind: 'openSource'});
});

test('keys: ⌘K, ⌘/, ⌘Y, ⌘E and ⌘, open their sheet; the same key closes it', () => {
    assert.deepEqual(command(cmd('k'), ctx()), {kind: 'open', overlay: 'actions'});
    assert.deepEqual(command(cmd('/'), ctx()), {kind: 'open', overlay: 'actions'});
    assert.deepEqual(command(cmd('y'), ctx()), {kind: 'open', overlay: 'preview'});
    assert.deepEqual(command(cmd('e'), ctx()), {kind: 'open', overlay: 'edit'});
    assert.deepEqual(command(cmd(','), ctx()), {kind: 'open', overlay: 'settings'});
    assert.deepEqual(command(cmd('y'), ctx({overlay: 'preview'})), {kind: 'closeOverlay'});
    assert.equal(command(cmd('y'), ctx({overlay: 'actions'})), null);
    assert.equal(command(press('Enter'), ctx({overlay: 'actions'})), null);
});

test('keys: ↑ on the first action goes to the last, ↓ on the last goes back to the first', () => {
    assert.equal(cycle(0, -1, 5), 4);
    assert.equal(cycle(4, 1, 5), 0);
    assert.equal(cycle(2, 1, 5), 3);
    assert.equal(cycle(1, -1, 5), 0);
    assert.equal(cycle(0, 1, 0), 0, 'an empty list stays at 0');
});

test('keys: ⌘A selects all, ⌫ deletes, ⌘Z undoes only when there is something to undo', () => {
    assert.deepEqual(command(cmd('a'), ctx()), {kind: 'selectAll'});
    assert.deepEqual(command(press('Backspace'), ctx()), {kind: 'delete'});
    assert.deepEqual(command(cmd('Backspace'), ctx({queryEmpty: false})), {kind: 'delete'});
    assert.deepEqual(command(cmd('z'), ctx({canUndo: true})), {kind: 'undo'});
    assert.equal(command(cmd('z'), ctx()), null);
});

test('keys: ⇧⌘Z redoes only when something was undone', () => {
    assert.deepEqual(command(cmd('Z', {shift: true}), ctx({canRedo: true})), {kind: 'redo'});
    assert.deepEqual(command(cmd('z', {shift: true}), ctx({canRedo: true})), {kind: 'redo'});
    assert.equal(command(cmd('Z', {shift: true}), ctx({canUndo: true})), null);
});

test('keys: a held ⌫ never deletes copies; a new press deletes one', () => {
    // Holding ⌫ to clear the search: once the field is empty, the repeats must not go on to the copies.
    assert.deepEqual(command(press('Backspace', {repeat: true}), ctx()), {kind: 'held'});
    assert.deepEqual(command(press('Delete', {repeat: true}), ctx()), {kind: 'held'});
    assert.deepEqual(command(cmd('Backspace', {repeat: true}), ctx({queryEmpty: false})), {kind: 'held'});
    // With copies selected, a held ⌫ is still the palette's: it erases neither copies nor the search.
    assert.deepEqual(command(press('Backspace', {repeat: true}), ctx({queryEmpty: false, hasMarks: true})), {kind: 'held'});
    // Still erasing the search text: the repeats belong to the field.
    assert.equal(command(press('Backspace', {repeat: true}), ctx({queryEmpty: false})), null);
    // Released and pressed again: one copy goes.
    assert.deepEqual(command(press('Backspace', {repeat: false}), ctx()), {kind: 'delete'});
});

test('keys: the search field keeps its own editing keys', () => {
    assert.equal(command(press('Backspace'), ctx({queryEmpty: false})), null);
    assert.deepEqual(command(press('Backspace'), ctx({queryEmpty: false, hasMarks: true})), {kind: 'delete'});
    assert.equal(command(cmd('c'), ctx({queryTextSelected: true})), null);
    assert.equal(command(cmd('a'), ctx({queryEmpty: false, queryTextSelected: true})), null);
    assert.equal(command(press('ArrowRight'), ctx({queryEmpty: false})), null);
    assert.equal(command(press('x'), ctx()), null);
});

test('keys: ⌘A selects the typed text first, then the copies', () => {
    // Something typed, the caret in it: ⌘A belongs to the field, to fix the search at once.
    assert.equal(command(cmd('a'), ctx({queryEmpty: false})), null);
    assert.equal(command(cmd('a'), ctx({queryEmpty: false, hasMarks: true})), null);
    // All of it already selected: a second ⌘A selects every copy shown.
    assert.deepEqual(command(cmd('a'), ctx({queryEmpty: false, queryTextSelected: true, queryAllSelected: true})), {kind: 'selectAll'});
    // Nothing typed: ⌘A selects the copies, as before.
    assert.deepEqual(command(cmd('a'), ctx()), {kind: 'selectAll'});
});

test('keys: ⌘X, ⌘V and ⇧⌘Z are always the field’s', () => {
    for (const c of [ctx(), ctx({queryEmpty: false}), ctx({hasMarks: true})]) {
        assert.equal(command(cmd('x'), c), null);
        assert.equal(command(cmd('v'), c), null);
        assert.equal(command(cmd('z', {shift: true}), c), null);
    }
});

test('keys: → and ← do nothing in History; ⌘ is the modifier, Ctrl alone is not', () => {
    assert.equal(command(press('ArrowRight'), ctx()), null);
    assert.equal(command(press('ArrowLeft'), ctx()), null);
    assert.equal(command(press('a', {ctrl: true}), ctx()), null);
    assert.equal(Object.hasOwn(ctx(), 'mac'), false);
    assert.deepEqual(command(cmd('3'), ctx()), {kind: 'pasteNth', index: 2});
});

test('keys: ← goes back to the list from ⌘K, the boards and the preview, not while typing', () => {
    for (const overlay of ['actions', 'boards', 'preview'] as const)
        assert.deepEqual(command(press('ArrowLeft'), ctx({overlay})), {kind: 'closeOverlay'}, overlay);
    assert.equal(command(press('ArrowLeft'), ctx({overlay: 'actions', overlayQueryEmpty: false})), null, 'the caret moves in the filter');
    assert.equal(command(press('ArrowLeft'), ctx({overlay: 'edit'})), null, 'the caret moves in the editor');
    assert.equal(command(press('ArrowLeft', {shift: true}), ctx({overlay: 'actions'})), null);
    assert.equal(command(press('ArrowRight'), ctx({overlay: 'actions'})), null);
});

test('keys: Escape closes the sheet, then unselects, then closes the palette', () => {
    assert.deepEqual(command(press('Escape'), ctx({overlay: 'edit', hasMarks: true})), {kind: 'closeOverlay'});
    assert.deepEqual(command(press('Escape'), ctx({hasMarks: true})), {kind: 'unmark'});
    assert.deepEqual(command(press('Escape'), ctx()), {kind: 'close'});
    assert.deepEqual(command(press('Escape'), ctx({typingElsewhere: true})), {kind: 'close'});
    assert.equal(command(press('Enter'), ctx({typingElsewhere: true})), null);
});

test('selection: toggle, range from the anchor, select all twice clears', () => {
    const shown = ['a', 'b', 'c', 'd'];
    const one = toggle(NO_MARKS, 'b', 1);
    assert.deepEqual([...one.ids], ['b']);
    assert.deepEqual([...extend(one, shown, 1, 3).ids], ['b', 'c', 'd']);
    assert.deepEqual([...extend(NO_MARKS, shown, 2, 0).ids], ['a', 'b', 'c']);
    const all = selectAll(NO_MARKS, shown);
    assert.equal(all.ids.size, 4);
    assert.equal(selectAll(all, shown), NO_MARKS);
    assert.deepEqual(targets(NO_MARKS, [{id: 'a'}, {id: 'b'}], 1), [{id: 'b'}]);
    assert.deepEqual([...keepShown(toggle(one, 'd', 3), ['b']).ids], ['b']);
});

test('i18n: English by default, plural forms, templates left as written', () => {
    const en = words('en');
    const fr = words('fr');
    assert.equal(en('board.snippet'), 'New snippet… {{date}} {{clipboard}}');
    assert.equal(plural(en, 'status.ignored', 1), '1 password ignored today');
    assert.equal(plural(fr, 'status.ignored', 3), '3 mots de passe ignorés aujourd’hui');
    assert.ok(isLang('fr') && !isLang('de'));
    assert.ok(TIPS.every(key => en(key, {mod: '⌘'}).length > 0 && fr(key).length > 0));
});

test('settings: invalid values fall back; apps are excluded once and allowed again', () => {
    assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
    const s = normalizeSettings({lang: 'de', keepDays: 3, cleanLinks: false, excludedApps: [{name: 'X', bundle: 'x'}, 7]});
    assert.equal(s.lang, 'en');
    assert.equal(s.keepDays, 0);
    assert.equal(s.cleanLinks, false);
    assert.deepEqual(s.excludedApps, [{name: 'X', bundle: 'x'}]);
    const safari = {name: 'Safari', bundle: 'com.apple.Safari'};
    const once = excludeApp(DEFAULT_SETTINGS, safari);
    assert.equal(excludeApp(once, safari), once);
    assert.deepEqual(allowApp(once, safari.bundle).excludedApps, []);
    assert.equal(DEFAULT_SETTINGS.defaultAppsAdded, false);
    assert.equal(normalizeSettings({defaultAppsAdded: true}).defaultAppsAdded, true, 'the mark of the protected apps is kept');
    assert.equal(median([]), null);
    assert.equal(median([30, 10, 20]), 20);
});

test('keys: ⌘T adds to the favourites at once; ⌘S, the old Keep, does the same', () => {
    assert.deepEqual(command(cmd('t'), ctx()), {kind: 'favourite'});
    assert.deepEqual(command(cmd('s'), ctx()), {kind: 'favourite'});
});

test('entries: the history starts with the latest copy; a search shows matching favourites first', () => {
    const now = new Date(2026, 10, 27, 15).getTime();
    const item = (id: string, text: string, at: number) => ({id, kind: 'text' as const, text, hash: text, createdAt: at});
    const items = [item('last', 'git rebase -i', now - 1000), item('addr-copy', '12 rue des Lilas', now - 5000)];
    const favourites = [item('addr', '12 rue des Lilas', now - 9 * 86_400_000), item('iban', 'FR76 1234', now - 9 * 86_400_000)];
    const empty = historySections(items, {text: '', now}, favourites);
    assert.deepEqual(empty.map(s => s.key), ['today'], 'favourites never push the latest copy down');
    assert.equal(flatten(empty).flatMap(itemsOf)[0].id, 'last');
    const typed = historySections(items, {text: 'rue', now}, favourites);
    assert.deepEqual(typed.map(s => s.key), ['favourites']);
    assert.deepEqual(flatten(typed).flatMap(itemsOf).map(i => i.id), ['addr'], 'the history copy of a favourite is not shown twice');
});

test('entries: a copy pasted again and again is worth a favourite, until it is one', () => {
    const copy = (uses: number) => ({id: 'a', kind: 'text' as const, text: 'Merci', hash: 'h', createdAt: 1, uses});
    assert.ok(!worthFavouriting(copy(SUGGEST_AFTER - 1), new Set()));
    assert.ok(worthFavouriting(copy(SUGGEST_AFTER), new Set()));
    assert.ok(!worthFavouriting(copy(SUGGEST_AFTER + 4), new Set(['h'])), 'already a favourite');
});

test('entries: days, one row per copy, app: filter, search results flat', () => {
    const now = new Date(2026, 10, 27, 15).getTime();
    const safari = {name: 'Safari', bundle: 'com.apple.Safari'};
    const item = (id: string, at: number, extra = {}) => ({id, kind: 'text' as const, text: id, hash: id, createdAt: at, ...extra});
    const items = [
        item('s3', now - 1000, {app: safari}), item('s2', now - 2000, {app: safari}), item('s1', now - 3000, {app: safari}),
        item('old', now - 3 * 86_400_000), item('kept', now - 5 * 86_400_000, {starred: true}),
    ];
    const sections = historySections(items, {text: '', now});
    assert.deepEqual(sections.map(s => s.key), ['today', 'older'], 'a kept copy no longer sits above the latest one');
    assert.deepEqual(sections[0].entries.flatMap(itemsOf).map(i => i.id), ['s3', 's2', 's1'], 'copies in a row from one app stay apart');
    assert.equal(flatten(sections).length, 5);
    const safariOnly = historySections(items, {text: 'app:safari', now});
    assert.deepEqual(flatten(safariOnly).flatMap(itemsOf).map(i => i.id), ['s3', 's2', 's1']);
});

test('entries: a search puts the copies pasted most and most lately first', () => {
    const now = new Date(2026, 10, 27, 15).getTime();
    const item = (id: string, extra = {}) => ({id, kind: 'text' as const, text: `facture ${id}`, hash: id, createdAt: now - 60_000, ...extra});
    const items = [item('fresh'), item('used', {uses: 6, usedAt: now - 3_600_000, createdAt: now - 20 * 86_400_000})];
    const found = flatten(historySections(items, {text: 'facture', now})).flatMap(itemsOf);
    assert.deepEqual(found.map(i => i.id), ['used', 'fresh']);
});

test('settings: ⇧⌘V opens by default on a Mac, Ctrl+P elsewhere; a pause ends on its own', () => {
    assert.equal(DEFAULT_SETTINGS.openShortcut, IS_MAC ? 'Cmd+Shift+V' : 'Ctrl+P');
    const now = new Date(2026, 10, 27, 15).getTime();
    assert.equal(pauseEnd('5min', now), now + 300_000);
    assert.equal(pauseEnd('1h', now), now + 3_600_000);
    assert.equal(pauseEnd('tomorrow', now), new Date(2026, 10, 28).getTime());
    const paused = {...DEFAULT_SETTINGS, pausedUntil: pauseEnd('1h', now)};
    assert.ok(isPaused(paused, now));
    assert.ok(!isPaused(paused, now + 3_600_000), 'recording resumes by itself');
    assert.equal(normalizeSettings({paused: true}).pausedUntil, 0, 'an old endless pause is not kept');
});

test('keys: on Boards, ← and → switch boards; in History they do nothing', () => {
    assert.deepEqual(command(press('ArrowRight'), ctx({onBoards: true})), {kind: 'board', step: 1});
    assert.deepEqual(command(press('ArrowLeft'), ctx({onBoards: true})), {kind: 'board', step: -1});
    assert.equal(command(press('ArrowRight'), ctx({onBoards: true, queryEmpty: false})), null, 'the caret moves in the search');
    assert.equal(command(press('ArrowRight'), ctx()), null);
});

test('an image is named after its first meaningful line of text', () => {
    assert.equal(imageTitle('Facture n° 2026-118\nRéglée le 28 novembre'), 'Facture n° 2026-118');
    assert.equal(imageTitle('•\n  |  \n  Order   summary \nTotal'), 'Order summary');
    assert.equal(imageTitle('x'.repeat(80)), `${'x'.repeat(59)}…`);
    assert.equal(imageTitle(''), null);
    assert.equal(imageTitle(undefined), null);
    assert.equal(imageTitle('— ·'), null);
});

test('keys: Space opens the preview when nothing is typed, and Space closes it', () => {
    assert.deepEqual(command(press(' '), ctx()), {kind: 'open', overlay: 'preview'});
    assert.deepEqual(command(press(' '), ctx({hasMarks: true})), {kind: 'open', overlay: 'preview'});
    assert.deepEqual(command(press(' '), ctx({overlay: 'preview'})), {kind: 'closeOverlay'});
});

test('keys: a Space typed in a search, a filter, the editor or with a modifier stays a space', () => {
    assert.equal(command(press(' '), ctx({queryEmpty: false})), null, 'a search of two words');
    assert.equal(command(press(' '), ctx({overlay: 'actions'})), null, 'the ⌘K filter');
    assert.equal(command(press(' '), ctx({overlay: 'edit'})), null, 'the editor');
    assert.equal(command(press(' '), ctx({typingElsewhere: true})), null, 'a snippet');
    assert.equal(command(press(' ', {shift: true}), ctx()), null);
    assert.equal(command(press(' ', {ctrl: true}), ctx()), null, 'the input source switch');
    assert.equal(command(press(' ', {alt: true}), ctx()), null);
    assert.equal(command(cmd(' '), ctx()), null);
});

test('keys: on Boards, ⌥↑ ⌥↓ move the focused copy, ⌥← ⌥→ move the board; elsewhere ⌥ and an arrow just move', () => {
    const boards = ctx({onBoards: true});
    assert.deepEqual(command(press('ArrowUp', {alt: true}), boards), {kind: 'moveCopy', step: -1});
    assert.deepEqual(command(press('ArrowDown', {alt: true}), boards), {kind: 'moveCopy', step: 1});
    assert.deepEqual(command(press('ArrowLeft', {alt: true}), boards), {kind: 'moveBoard', step: -1});
    assert.deepEqual(command(press('ArrowRight', {alt: true}), boards), {kind: 'moveBoard', step: 1});
    assert.equal(command(press('ArrowLeft', {alt: true}), ctx({onBoards: true, queryEmpty: false})), null, 'the caret moves by word');
    assert.deepEqual(command(press('ArrowDown', {alt: true}), ctx()), {kind: 'move', step: 1});
    assert.deepEqual(command(press('ArrowRight'), boards), {kind: 'board', step: 1});
});

test('keys: ↑ on the first row recalls a recent search, when the field is empty or holds the search recalled', () => {
    assert.deepEqual(command(press('ArrowUp'), ctx({canRecall: true})), {kind: 'recall'});
    assert.deepEqual(command(press('ArrowUp'), ctx()), {kind: 'move', step: -1});
    assert.deepEqual(command(press('ArrowDown'), ctx({canRecall: true})), {kind: 'move', step: 1});
    assert.deepEqual(command(press('ArrowUp', {shift: true}), ctx({canRecall: true})), {kind: 'extend', step: -1});
});

test('keys: with a day, a week or a month in the search, ⌥← ⌥→ step to the one before or after', () => {
    const dated = ctx({queryEmpty: false, canShiftPeriod: true});
    assert.deepEqual(command(press('ArrowLeft', {alt: true}), dated), {kind: 'shiftPeriod', step: -1});
    assert.deepEqual(command(press('ArrowRight', {alt: true}), dated), {kind: 'shiftPeriod', step: 1});
    assert.equal(command(press('ArrowLeft', {alt: true}), ctx({queryEmpty: false})), null, 'without one, the caret moves by word');
    assert.equal(command(press('ArrowLeft'), dated), null, 'a plain ← moves the caret');
});

test('recent searches: the latest first, once each, and only so many', () => {
    let recent: string[] = [];
    for (const q of ['invoice', 'lyon', 'invoice ', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) recent = remember(recent, q);
    assert.deepEqual(recent.slice(0, 3), ['i', 'h', 'g']);
    assert.equal(recent.length, RECENT_SEARCHES);
    assert.deepEqual(remember(['lyon', 'invoice'], ' invoice'), ['invoice', 'lyon']);
    assert.deepEqual(remember(['lyon'], '  '), ['lyon']);
});
