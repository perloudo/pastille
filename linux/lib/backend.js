// SPDX-License-Identifier: MIT
// The native side of the palette in GNOME Shell, as Backend.swift is on the Mac: it answers the
// palette's commands (app/src/native.ts) and records copies. What touches the shell (the
// clipboard, the keyboard, the palette on screen, the panel icon) comes in as `platform`, so this
// file runs, and is tested, in plain GJS.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import {readBoardFolder, writeBoardFolder} from './boardfolder.js';
import {isOwn, refusal, sha256Hex, withOrigin} from './clips.js';
import {isPaused, parse as parseSettings, togglePause, validated} from './settings.js';

const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_BACKUP_IMAGE = 50 * 1024 * 1024;
const MAX_BACKUP = 2 * 1024 * 1024 * 1024;

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');

/** An image file copied as a file is read where it lies, if it is one and not too large. */
const IMAGE_FILE = /\.(png|jpe?g|gif|bmp|tiff?|webp)$/i;
const MAX_IMAGE_FILE = 40 * 1024 * 1024;

// biome-ignore lint/suspicious/noControlCharactersInRegex: a web address with a control character is refused.
const isWebPage = url => typeof url === 'string' && /^https?:\/\//.test(url) && !/[\s\x00-\x1f]/.test(url);
const isBundle = b => typeof b === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(b);

/** The longest label shown beside the icon: a count, or a few words saying how the queue ended. */
const MAX_QUEUE_LABEL = 60;

/** What the palette says beside the icon while copies are pasted one by one, or null. */
export function queueProgress(raw) {
    return typeof raw === 'string' && raw && raw.length <= MAX_QUEUE_LABEL ? raw : null;
}

/** What goes back on the clipboard for a paste or a copy, from the palette's JSON. */
export function pasteContent(raw) {
    const c = raw && typeof raw === 'object' ? raw : {};
    const out = {text: typeof c.text === 'string' ? c.text : ''};
    if (typeof c.html === 'string' && c.html) out.html = c.html;
    if (Array.isArray(c.files)) out.files = c.files.filter(f => typeof f === 'string' && f.startsWith('/'));
    if (typeof c.imagePath === 'string' && c.imagePath) out.imagePath = c.imagePath;
    return out;
}

export class Backend {
    /**
     * @param {object} deps
     * @param {import('./store.js').Store} deps.store
     * @param {{engine(): Promise<string>, text(png: Uint8Array): Promise<string>}} deps.ocr
     * @param {object} deps.platform  what touches the shell:
     *   write(content, png|null), pressPaste(), hide(), showPasted(), frontApp() -> {name, bundle}|null,
     *   openUri(uri), openApp(bundle) -> boolean, applyShortcut(accel), paletteShown() -> boolean
     * @param {(name: string, payload?: object) => void} deps.emit  an event to the palette
     * @param {(level: string, message: string) => void} [deps.log]
     */
    constructor({store, ocr, platform, emit, log = () => {}}) {
        this.store = store;
        this.ocr = ocr;
        this.platform = platform;
        this.emit = emit;
        this.log = log;
        this.settings = validated({});
        this.waiting = [];
        this.lastHash = '';
        this.skipsNextCopy = false;
    }

    /** Reads the settings and the copies the former Linux app left waiting. */
    async load() {
        this.settings = parseSettings(await this.store.loadSettings());
        this.waiting.push(...await this.store.takeLegacyInbox());
        const sealed = await this.store.sealExisting();
        if (sealed) this.log('info', `${sealed} images from an older version sealed`);
    }

    get excluded() {
        return new Set(this.settings.excludedApps.map(a => a.bundle));
    }

    get paused() {
        return isPaused(this.settings);
    }

    // ── Recording ────────────────────────────────────────────────────────

    /**
     * A copy happened. `snapshot` says what is known without reading it (formats, app in front,
     * own copy); `read` reads it, given a way to keep an image, and gives a clip or null.
     */
    async copied(snapshot, read) {
        if (isOwn(snapshot) || this.paused) return;
        if (this.skipsNextCopy) {
            this.skipsNextCopy = false;
            return;
        }
        const reason = refusal(snapshot, {excluded: this.excluded});
        if (reason) {
            this.emit('ignored', {reason});
            return;
        }
        const clip = await read({saveImage: png => this.store.savePng(sha256Hex(png), png)});
        if (!clip || clip.hash === this.lastHash) return;
        this.lastHash = clip.hash;
        this.waiting.push(withOrigin(clip, snapshot));
        this.emit('clips');
    }

    // ── The menu ─────────────────────────────────────────────────────────

    async togglePause() {
        await this.saveSettings(togglePause(this.settings));
        this.emit('settings-changed');
    }

    toggleSkipNextCopy() {
        this.skipsNextCopy = !this.skipsNextCopy;
    }

    // ── Commands ─────────────────────────────────────────────────────────

    async invoke(command, args = {}) {
        switch (command) {
        case 'load_state': return this.store.loadState();
        case 'save_state': return this.saveState(args);
        case 'take_clips': return this.waiting.splice(0);
        case 'load_settings': return this.settings;
        case 'save_settings': return this.saveSettings(args.settings);
        case 'open_shortcut': return this.settings.openShortcut;
        case 'ocr_engine': return this.ocr.engine();
        case 'ocr': return this.ocr.text(await this.store.readPng(args.path));
        case 'ocr_file': return this.ocrFile(args.path);
        // No on-device model names copies on Linux: the core's rules do.
        case 'target_app': return this.platform.frontApp()?.bundle ?? null;
        // The shell presses keys for itself: no permission to ask.
        case 'accessibility_status': return true;
        case 'open_accessibility_settings': return null;
        case 'paste': return this.paste(args.clip, true);
        case 'copy': return this.paste(args.clip, false);
        case 'hide_window': this.platform.hide(); return null;
        case 'tray_state':
            if (args.pasted === true) this.platform.showPasted();
            if ('queue' in args) this.platform.showQueue(queueProgress(args.queue));
            return null;
        // Copies wait to be pasted one by one: Ctrl+V, in any app, asks for the next one.
        case 'paste_key':
            this.platform.armPasteKey(args.armed === true);
            return null;
        // The next copy of the queue waits on the clipboard already: only the key is pressed.
        case 'press_paste':
            this.platform.pressPaste();
            return null;
        case 'open_source': return this.openSource(args.url, args.bundle);
        case 'export_board': return this.exportBoard(args);
        case 'import_board': return this.importBoard();
        case 'read_image': return GLib.base64_encode(await this.store.readPng(args.path));
        case 'save_image': return this.saveImage(args.png);
        case 'save_backup': return this.saveBackup(args);
        case 'open_backup': return this.openBackup();
        case 'report_open':
            this.log('info', `slow opening: ${Number(args.ms) || '?'} ms`);
            return null;
        // The lock is the Mac's for now (Touch ID or the password): GNOME offers no setting for it,
        // so the palette never asks. Which GNOME mechanism to use is still to be chosen (TASK-47).
        case 'authenticate': throw new Error('authenticate: no lock on GNOME yet');
        case 'ready': return null;
        // After a backup's key (TASK-38): scrypt's 128 MB collected now, in one go. Swept later, bit
        // by bit, GJS 1.80 drops any timer firing meanwhile (the palette's, the Shell's).
        case 'release_memory': System.gc(); return null;
        default:
            throw new Error(`unknown command ${command}`);
        }
    }

    async saveState({json, images}) {
        if (typeof json !== 'string') throw new Error('invalid state');
        await this.store.saveState(json);
        // The images of copies still waiting are not in the history yet.
        const pending = this.waiting.map(c => c.imagePath).filter(Boolean);
        const keep = [...(Array.isArray(images) ? images : []), ...pending];
        await this.store.gcImages(keep);
        return null;
    }

    async saveSettings(raw) {
        const previous = this.settings;
        const next = validated(raw);
        await this.store.saveSettings(next);
        this.settings = next;
        if (next.openShortcut !== previous.openShortcut) {
            this.platform.applyShortcut(next.openShortcut);
            this.emit('shortcuts-changed');
        }
        return next;
    }

    async paste(raw, press) {
        const content = pasteContent(raw);
        let png = null;
        if (content.imagePath) {
            if (!this.store.ownsImage(content.imagePath)) throw new Error('image path refused');
            png = await this.store.readPng(content.imagePath);
        }
        this.platform.write(content, png);
        this.platform.hide();
        if (press) this.platform.pressPaste();
        return null;
    }

    async ocrFile(path) {
        if (typeof path !== 'string' || !GLib.path_is_absolute(path) || !IMAGE_FILE.test(path)) return '';
        const file = Gio.File.new_for_path(path);
        try {
            const info = file.query_info('standard::size,standard::type', Gio.FileQueryInfoFlags.NONE, null);
            if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > MAX_IMAGE_FILE) return '';
            const [bytes] = await file.load_contents_async(null);
            return this.ocr.text(bytes);
        } catch {
            return '';
        }
    }

    /** A board's folder, written where the person picks (TASK-37); null when no folder was picked. */
    async exportBoard(args) {
        const parent = await this.platform.pick('export');
        return parent ? writeBoardFolder(parent, args, this.store) : null;
    }

    /** The folder of an exported board, read back: board.json and its images, stored again. */
    async importBoard() {
        const dir = await this.platform.pick('import');
        return dir ? readBoardFolder(dir, this.store) : null;
    }

    /** An image of a backup restored (TASK-38), stored sealed under its hash; only a PNG of bounded size. */
    async saveImage(b64) {
        const png = typeof b64 === 'string' && b64.length <= MAX_BACKUP_IMAGE * 4 / 3 + 4 ? GLib.base64_decode(b64) : null;
        if (!png || png.length < 8 || !PNG_MAGIC.every((b, i) => png[i] === b)) throw new Error('invalid image');
        return this.store.savePng(sha256Hex(png), png);
    }

    /** A backup file written where the person picks (TASK-38); null when nothing was picked. */
    async saveBackup({name, data}) {
        if (typeof name !== 'string' || !/^[^/\\]{1,120}\.pastille$/.test(name) || typeof data !== 'string') throw new Error('invalid backup');
        const path = await this.platform.pick('backup', name);
        if (!path) return null;
        await Gio.File.new_for_path(path).replace_contents_bytes_async(new GLib.Bytes(GLib.base64_decode(data)), null, false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        return path;
    }

    /** The backup file the person picks, in base64; null when nothing was picked. */
    async openBackup() {
        const path = await this.platform.pick('restore');
        if (!path) return null;
        const file = Gio.File.new_for_path(path);
        const info = file.query_info('standard::size,standard::type', Gio.FileQueryInfoFlags.NONE, null);
        if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > MAX_BACKUP) throw new Error('backup file refused');
        const [bytes] = await file.load_contents_async(null);
        return GLib.base64_encode(bytes);
    }

    openSource(url, bundle) {
        if (isWebPage(url)) {
            this.platform.openUri(url);
            return null;
        }
        if (isBundle(bundle) && this.platform.openApp(bundle)) return null;
        throw new Error('nothing to open');
    }
}
