// SPDX-License-Identifier: MIT
// Pastille Next, as someone uses it: one block from several copies, filters as pastilles, a
// search kept as a board, ⌘Z walking back, the source of a copy, timed pauses, one-time codes.
import {expect, test} from '@playwright/test';

import {copy, item, notes, recorded, rows, safari, settings, start, status} from './helpers';

test('PAS-42: ⇧↓ selects copies, ↵ pastes them as one block', async ({page}) => {
    await start(page);
    await copy(page, {text: 'third'}, {text: 'second'}, {text: 'first'});
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(status(page)).toContainText('3 selected');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await recorded(page)).pasted.at(-1)?.text).toBe('first\nsecond\nthird');
});

test('PAS-42: ⌘K pastes the selection joined by commas', async ({page}) => {
    await start(page);
    await copy(page, {text: 'b'}, {text: 'a'});
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog', {name: 'Actions'}).getByRole('textbox').fill('commas');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await recorded(page)).pasted.at(-1)?.text).toBe('a, b');
});

test('TASK-9: ⌘C puts the selected copies on the clipboard as one block, without pasting, and says how many', async ({page}) => {
    await start(page);
    await copy(page, {text: 'third'}, {text: 'second'}, {text: 'first'});
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('ControlOrMeta+c');
    // The order of the block paste (PAS-42 above): the list's.
    await expect.poll(async () => (await recorded(page)).copied.at(-1)?.text).toBe('first\nsecond\nthird');
    expect((await recorded(page)).pasted).toEqual([]);
    await expect(status(page)).toContainText('3 copied');
    // The native palette closes on a copy: the count is also said beside the menu bar icon, then goes.
    await expect.poll(async () => (await recorded(page)).tray.at(-1)).toEqual({queue: '3 copied'});
    await expect.poll(async () => (await recorded(page)).tray.at(-1), {timeout: 5000}).toEqual({queue: null});
});

test('TASK-9: ⌘K offers to copy the selection, with ⌘C beside it', async ({page}) => {
    await start(page);
    await copy(page, {text: 'b'}, {text: 'a'});
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+k');
    const action = page.getByRole('dialog', {name: 'Actions'}).getByText('Copy the 2 without pasting');
    await expect(action).toBeVisible();
    await action.click();
    await expect.poll(async () => (await recorded(page)).copied.at(-1)?.text).toBe('a\nb');
});

test('PAS-60: filters read back as pastilles; a click removes one', async ({page}) => {
    await start(page);
    await copy(page, {text: 'invoice from notes', app: notes}, {text: 'invoice from safari', app: safari});
    await page.getByRole('searchbox').fill('invoice app:safari');
    await expect(rows(page)).toHaveCount(1);
    const chip = page.getByRole('button', {name: 'Remove the filter app:safari'});
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.getByRole('searchbox')).toHaveValue('invoice');
    await expect(rows(page)).toHaveCount(2);
});

test('PAS-61: a search saved as a board fills itself with new copies', async ({page}) => {
    await start(page);
    await copy(page, {text: '#ff0000'}, {text: 'not a colour'});
    await page.getByRole('searchbox').fill('type:colour');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog', {name: 'Actions'}).getByRole('textbox').fill('save this search');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', {name: 'Boards'})).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Board', {exact: true}).locator('option:checked')).toContainText('type:colour');
    await expect(rows(page)).toHaveCount(1);
    await copy(page, {text: '#00ff00'});
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('.saved-query')).toContainText('type:colour');
});

test('PAS-58: ⌘Z walks back through several deletions', async ({page}) => {
    await start(page);
    await copy(page, {text: 'one'}, {text: 'two'}, {text: 'three'});
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(rows(page)).toHaveCount(3);
});

test('PAS-45, PAS-64: a copy shows where it was made, ⌘O opens it', async ({page}) => {
    await start(page);
    await copy(page, {text: 'a quote', app: safari, source: {title: 'Stripe — Invoices', url: 'https://dashboard.stripe.com/invoices'}});
    await expect(rows(page).first()).toContainText('Stripe — Invoices');
    await page.keyboard.press('ControlOrMeta+o');
    await expect.poll(async () => (await recorded(page)).opened.at(-1)?.url).toBe('https://dashboard.stripe.com/invoices');
});

test('PAS-46: the same text copied again is one row that counts its copies', async ({page}) => {
    await start(page);
    for (let i = 0; i < 3; i++)
        await page.evaluate(() => window.pastille.copy({text: 'same', hash: 'same-hash'}));
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('copied 3 times');
});

test('PAS-52: a one-time code says it will go, and goes once pasted', async ({page}) => {
    await start(page);
    await copy(page, {text: 'hello'}, {text: '482913'});
    await expect(rows(page).first()).toContainText('one-time code');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await recorded(page)).pasted.at(-1)?.text).toBe('482913');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('hello');
});

test('PAS-53: a pause from ⌘K ends at a time the status line gives', async ({page}) => {
    await start(page);
    await copy(page, {text: 'x'});
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog', {name: 'Actions'}).getByRole('textbox').fill('5 minutes');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await settings(page)).pausedUntil).toBeGreaterThan(Date.now());
    await expect(status(page)).toContainText(/Paused until/);
});

test('PAS-55: nothing more is kept from one app, its copies go, a kept copy stays a favourite', async ({page}) => {
    const now = Date.now();
    await start(page, {state: {items: [
        item('from notes', now, {app: notes}), item('kept note', now - 1000, {app: notes, starred: true}), item('other', now - 2000),
    ]}});
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog', {name: 'Actions'}).getByRole('textbox').fill('keep nothing from');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(1);
    await expect(page.locator('.row', {hasText: 'from notes'})).toHaveCount(0);
    await expect.poll(async () => (await settings(page)).excludedApps.map(a => a.bundle)).toEqual([notes.bundle]);
    await page.getByRole('tab', {name: 'Boards'}).click();
    await expect(rows(page).first()).toContainText('kept note');
});

test('⌘K opens short: rare and destructive actions wait until they are typed', async ({page}) => {
    await start(page);
    await copy(page, {text: 'x'});
    await page.keyboard.press('ControlOrMeta+k');
    const sheet = page.getByRole('dialog', {name: 'Actions'});
    const options = sheet.getByRole('option');
    await expect(options.first()).toHaveText(/Paste/);
    await expect(sheet).toContainText('Pause recording for an hour');
    for (const rare of ['5 minutes', 'until tomorrow', 'Clear the history', 'copied that day'])
        await expect(sheet).not.toContainText(rare);
    await sheet.getByRole('textbox').fill('pause');
    await expect(options).toHaveCount(3);
    await sheet.getByRole('textbox').fill('clear');
    await expect(options).toHaveText([/Clear the history/]);
});

test('PAS-54: an IBAN is masked in the list', async ({page}) => {
    await start(page);
    await copy(page, {text: 'FR76 3000 6000 0112 3456 7890 189'});
    await expect(rows(page).first()).toContainText('FR76••••');
    await expect(rows(page).first()).not.toContainText('0112');
});
