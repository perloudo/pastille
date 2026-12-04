// SPDX-License-Identifier: MIT
// A backup and its restore, from ⌘K (TASK-38). The palette asks for the password in a field of its
// own (drawn masked by the native sides), seals the history, its boards, the settings and the
// images with core/src/backup.js, and hands the file over; the native sides only pick where it
// goes, or which one to restore. A restore replaces anything only once the backup has opened with
// its password and been checked, and every image has been stored again.

import {type BackupContent, BackupError, openBackup, sealBackup} from '@pastille/core/backup';
import {fromBase64, toBase64} from '@pastille/core/base64';
import {referencedImages} from '@pastille/core/model';

import type {Palette} from './controller';
import type {Key} from './i18n.ts';
import {invoke} from './native';
import {normalizeSettings} from './settings.ts';
import type {Item, State} from './types';

/** The step the password field is at. */
export type SecretStep = 'backup' | 'confirm' | 'restore';

/** Shorter, a password is guessed too fast, even through scrypt. */
export const MIN_PASSWORD = 8;

const pad = (n: number): string => String(n).padStart(2, '0');

function fileName(now = new Date()): string {
    return `Pastille ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.pastille`;
}

/** The state with each image path replaced by where it was stored again; an image not stored is dropped. */
function withImages(state: State, stored: Map<string, string>): State {
    const moved = (item: Item): Item => {
        if (!item.imagePath) return item;
        const {imagePath, ...rest} = item;
        const path = stored.get(imagePath);
        return path ? {...rest, imagePath: path} : rest;
    };
    return {items: state.items.map(moved), boards: state.boards.map(b => ({...b, items: (b.items ?? []).map(moved)}))};
}

export class BackupFlow {
    /** The password typed first, until it is typed again; the backup file chosen, until its password opens it. */
    private first = '';
    private file: Uint8Array | null = null;

    constructor(private readonly p: Palette) {}

    /** ⌘K → Back up the history…: the password, twice. */
    start(): void {
        this.first = '';
        this.ask('backup');
    }

    /** ⌘K → Restore a backup…: the file, then its password. */
    async restore(): Promise<void> {
        try {
            const data = await invoke<string | null>('open_backup');
            if (!data) return;
            this.file = fromBase64(data);
            this.ask('restore');
        } catch (e) {
            console.error('pastille: backup not read', e);
            this.p.flash(this.p.w('backup.unreadable'));
        }
    }

    /** ↵ in the password field. */
    async entered(password: string): Promise<void> {
        const step = this.p.v.secret;
        if (step === 'backup') {
            if (password.length < MIN_PASSWORD) return this.again('backup', 'backup.short');
            this.first = password;
            return this.ask('confirm');
        }
        if (step === 'confirm') {
            if (password !== this.first) return this.again('backup', 'backup.differ');
            this.first = '';
            this.p.closeOverlay();
            return this.write(password);
        }
        if (step === 'restore') return this.read(password);
    }

    /** Forgets the password and the file when the field closes. */
    forget(): void {
        this.first = '';
        this.file = null;
    }

    /**
     * A key drawn with scrypt, then its 128 MB handed back at once: GJS 1.80 drops a timer that
     * fires while it sweeps such a buffer later on, and what awaited the timer never ends.
     */
    private async derived<T>(work: () => Promise<T>): Promise<T> {
        try {
            return await work();
        } finally {
            await invoke('release_memory').catch(() => undefined);
        }
    }

    private ask(step: SecretStep): void {
        Object.assign(this.p.v, {overlay: 'secret', secret: step, overlayQuery: '', overlayIndex: 0});
        this.p.redraw();
    }

    private again(step: SecretStep, why: Key): void {
        this.ask(step);
        this.p.flash(this.p.w(why, {min: String(MIN_PASSWORD)}));
    }

    private async write(password: string): Promise<void> {
        this.p.flash(this.p.w('backup.working'));
        try {
            const state = this.p.store.state;
            const images: Record<string, Uint8Array> = {};
            for (const path of referencedImages(state) as Set<string>)
                images[path] = fromBase64(await invoke<string>('read_image', {path}));
            const file = await this.derived(() => sealBackup({state, settings: this.p.settings, images}, password));
            const where = await invoke<string | null>('save_backup', {name: fileName(), data: toBase64(file)});
            if (where) this.p.flash(this.p.w('backup.saved', {where}));
        } catch (e) {
            console.error('pastille: backup failed', e);
            this.p.flash(this.p.w('backup.failed'));
        }
    }

    private async read(password: string): Promise<void> {
        const file = this.file;
        if (!file) return;
        let content: BackupContent;
        try {
            content = await this.derived(() => openBackup(file, password));
        } catch (e) {
            // Only a wrong password or a damaged file is said to be one; anything else is a failure.
            if (!(e instanceof BackupError)) {
                console.error('pastille: restore failed', e);
                return this.again('restore', 'backup.notRestored');
            }
            return this.again('restore', e.code === 'damaged' ? 'backup.damaged' : 'backup.refused');
        }
        try {
            const stored = new Map<string, string>();
            for (const [path, png] of Object.entries(content.images))
                stored.set(path, await invoke<string>('save_image', {png: toBase64(png)}));
            this.p.closeOverlay();
            this.p.store.restore(withImages(content.state as State, stored));
            await this.p.saveSettings(normalizeSettings(content.settings));
            this.p.flash(this.p.w('backup.restored'));
        } catch (e) {
            console.error('pastille: restore failed', e);
            this.p.flash(this.p.w('backup.notRestored'));
        }
    }
}
