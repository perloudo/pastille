import {expect, test} from '@playwright/test';

import {copy, recorded, rows, settings, start} from './helpers';

test('⌘A selects all, ⌫ deletes them, ⌘Z brings them back', async ({page}) => {
    await start(page);
    await copy(page, {text: 'a1'}, {text: 'a2'}, {text: 'a3'});
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('.row[aria-selected="true"]')).toHaveCount(3);
    await page.keyboard.press('Backspace');
    await expect(rows(page)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(rows(page)).toHaveCount(3);
});

test('⇧↓ extends the selection; Escape unselects, then closes', async ({page}) => {
    await start(page);
    await copy(page, {text: 'b1'}, {text: 'b2'}, {text: 'b3'});
    await page.keyboard.press('Shift+ArrowDown');
    await expect(page.locator('.row[aria-selected="true"]')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(page.locator('.row[aria-selected="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await recorded(page)).hidden).toBe(1);
});

test('⌘K lists every action with its shortcut, filters as you type, and runs one', async ({page}) => {
    await start(page);
    await copy(page, {text: 'keep me'});
    await page.keyboard.press('ControlOrMeta+k');
    const menu = page.getByRole('dialog', {name: 'Actions'});
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('option', {name: /Paste/}).first()).toBeVisible();
    await expect(menu).toContainText(/(⌘|Ctrl\+)Y/);
    await page.keyboard.type('add to favorites');
    await expect(menu.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await page.getByRole('tab', {name: 'Boards'}).click();
    await expect(rows(page).first()).toContainText('keep me');
});

test('⌘, opens the settings; French switches the whole interface and is kept', async ({page}) => {
    await start(page);
    await page.keyboard.press('ControlOrMeta+,');
    const dialog = page.getByRole('dialog', {name: 'Settings'});
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Language').selectOption('fr');
    await expect(page.getByRole('tab', {name: 'Historique'})).toBeVisible();
    await expect.poll(async () => (await settings(page)).lang).toBe('fr');
});

test('the opening shortcut can be changed in the settings', async ({page}) => {
    await start(page);
    await page.keyboard.press('ControlOrMeta+,');
    const button = page.getByLabel('Open Pastille');
    await button.click();
    await expect(button).toHaveText('Type a shortcut…');
    // Escape keeps the shortcut, and leaves the settings open.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', {name: 'Settings'})).toBeVisible();
    await button.click();
    await page.keyboard.press('Control+Alt+KeyP');
    await expect.poll(async () => (await settings(page)).openShortcut).toBe('Ctrl+Alt+P');
    await expect(page.getByLabel('Open Pastille')).toHaveText(/P$/);
});

test('the settings show how fast the palette opens', async ({page}) => {
    await start(page);
    await page.evaluate(() => window.pastille.open());
    await page.keyboard.press('ControlOrMeta+,');
    await expect(page.getByRole('dialog', {name: 'Settings'})).toContainText(/Opens in \d+ ms/);
});

test('Tab moves between the two tabs, History and Boards', async ({page}) => {
    await start(page);
    await expect(page.getByRole('tab')).toHaveCount(2);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tab', {name: 'Boards'})).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tab', {name: 'History'})).toHaveAttribute('aria-selected', 'true');
});

test('⌘K « Help » lists the tutorials; ↵ opens one, ← goes back to the list, Escape closes', async ({page}) => {
    await start(page);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('help');
    await page.keyboard.press('Enter');
    const help = page.getByRole('dialog', {name: 'Help'});
    await expect(help).toBeVisible();
    await expect(help.getByRole('option')).toHaveCount(13);
    await page.keyboard.type('favorites');
    await expect(help.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    const card = page.getByRole('dialog', {name: 'Keep a copy in Favorites'});
    await expect(card).toContainText(/(⌘|Ctrl\+)T keeps the copy for good/);
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('option', {name: /Keep a copy in Favorites/})).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('TASK-4: a whole journey without the mouse: search, paste, pin, change a setting, with the focus always shown', async ({page}) => {
    await start(page);
    await copy(page, {text: '12 rue de Lyon'}, {text: 'an unrelated note'});
    await page.keyboard.type('lyon');
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await recorded(page)).pasted.at(-1)?.text).toBe('12 rue de Lyon');

    await page.evaluate(() => window.pastille.open());
    await page.keyboard.type('lyon');
    await page.keyboard.press('ControlOrMeta+t');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tab', {name: 'Boards'})).toHaveAttribute('aria-selected', 'true');
    await expect(rows(page).first()).toContainText('12 rue de Lyon');

    await page.keyboard.press('ControlOrMeta+,');
    await expect(page.getByRole('dialog', {name: 'Settings'})).toBeVisible();
    // Tab walks through the settings; each control it reaches shows that it has the focus.
    let reached = false;
    for (let i = 0; i < 12 && !reached; i++) {
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            if (!el || el === document.body) return null;
            const style = getComputedStyle(el);
            return {id: el.id, shown: el.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none')};
        });
        expect(focus?.shown, `the focus is shown on ${focus?.id}`).toBe(true);
        reached = focus?.id === 'set-cleanLinks';
    }
    expect(reached).toBe(true);
    await page.keyboard.press('Space');
    await expect.poll(async () => (await settings(page)).cleanLinks).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', {name: 'Settings'})).toHaveCount(0);
});
