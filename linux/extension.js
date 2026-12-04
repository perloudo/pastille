// SPDX-License-Identifier: MIT
// Pastille in GNOME Shell. The palette's code (app/src, run by GJS in a scope of its own) does
// everything a palette does; this extension gives it what only the shell can: every copy as it
// happens, the paste key pressed in the app in front, a shortcut, an icon in the top bar, and
// widgets to draw with. As the Mac app does with AppKit and JavaScriptCore.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import System from 'system';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {frontApp, openApp, openUri} from './lib/apps.js';
import {Backend} from './lib/backend.js';
import {Clipboard} from './lib/clipboard.js';
import {Bus} from './lib/dbus.js';
import {historyKey} from './lib/keyring.js';
import {Ocr} from './lib/ocr.js';
import {Paster} from './lib/paste.js';
import {PasteKey} from './lib/pastekey.js';
import {makeSandbox} from './lib/sandbox.js';
import {Sealer} from './lib/seal.js';
import {changedFields, messageTrayKeys, shortcutOf, toPrefs} from './lib/prefs-keys.js';
import {accelerator} from './lib/settings.js';
import {Store, dataDir} from './lib/store.js';
import {Indicator, menuWords, unsealedWords} from './ui/indicator.js';
import {Palette} from './ui/palette.js';
import {pngSize} from './ui/preview.js';

/** How long a closed palette keeps its search texts, for a quick reopening. */
const RELIEF_SECONDS = 3;
const SHORTCUT_KEY = 'open-shortcut';
const FREED_KEY = 'freed-message-tray-key';
const TRAY_SETTING = 'toggle-message-tray';
/** Images shown at once at most; the rest are read again when shown. */
const MAX_THUMBNAILS = 120;
/** An image copied as a file is shown where it lies, up to this size. */
const MAX_IMAGE_FILE = 40 * 1024 * 1024;
/** Keys the Extensions app writes within this many ms of each other are taken in one save. */
const PREFS_SETTLE_MS = 150;

const log = (level, message) => {
    const line = `pastille: ${message}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else if (level !== 'debug') console.log(line);
};

/** "Ctrl+Shift+V" as the settings show it on Linux: Cmd, from a Mac's file, is Super here. */
const pretty = accel => (accel ?? '').replace(/\bCmd\b/, 'Super');

export default class PastilleExtension extends Extension {
    enable() {
        this._generation = (this._generation ?? 0) + 1;
        const generation = this._generation;
        this._start(generation).catch(e => {
            log('error', `not started: ${e}\n${e?.stack ?? ''}`);
            if (generation === this._generation) this._stop();
        });
    }

    disable() {
        this._generation = (this._generation ?? 0) + 1;
        this._stop();
        // Disabled from the Extensions app or by the lock screen, Pastille gives Super+V back to the
        // notification list; enabled again (unlocked), it takes it again. Nothing to do if never taken.
        this._shareTrayKey(null);
    }

    async _start(generation) {
        const stale = () => generation !== this._generation;
        // Asked without blocking the shell: the keyring may be locked and ask for its password.
        const key = await historyKey({log});
        if (stale()) return;

        this._thumbnails = new Map();
        this._loading = new Set();
        this._settings = this.getSettings();
        const store = new Store(dataDir(), new Sealer(key), log);
        this._paster = new Paster(log);
        this._pasteKey = new PasteKey({onPress: () => this._emit('paste-key'), log});
        this._backend = new Backend({
            store,
            ocr: new Ocr(log),
            log,
            emit: (name, payload) => this._emit(name, payload),
            platform: {
                write: (content, png) => this._clipboard.write(content, png),
                // While copies wait to be pasted one by one, Ctrl+V is Pastille's: its own goes through.
                pressPaste: () => {
                    this._pasteKey?.release();
                    this._paster?.pressFor(frontApp()?.bundle, () => this._pasteKey?.resume());
                },
                armPasteKey: on => (on ? this._pasteKey?.arm() : this._pasteKey?.disarm()),
                showQueue: progress => this._indicator?.showQueue(progress),
                hide: () => this._palette?.close(),
                showPasted: () => this._indicator?.showPasted(),
                frontApp,
                openUri,
                openApp,
                applyShortcut: accel => this._applyShortcut(accel),
                mirrorSettings: settings => this._mirrorPrefs(settings),
            },
        });
        await this._backend.load();
        if (stale()) return;
        this._mirrorPrefs(this._backend.settings);

        const {createEngine} = await import(GLib.filename_to_uri(`${this.path}/engine.js`, null));
        if (stale()) return;
        const {sandbox, dispose} = makeSandbox({
            invoke: (command, args) => this._backend.invoke(command, args),
            redraw: () => this._palette?.setNeedsRender(),
            log,
        });
        this._disposeSandbox = dispose;
        this._host = createEngine(sandbox);

        this._palette = new Palette({
            host: this._host,
            thumbnail: (path, size) => this._thumbnail(path, size),
            imageSize: path => this._thumbnails.get(path)?.size ?? null,
            settingsHooks: this._settingsHooks(),
            log,
        });
        // A closed palette lets its images go at once, and its search texts, rows and widgets once it
        // has stayed closed a moment (a quick reopening keeps them): it costs only the history while it sleeps.
        this._palette.connect('closed', () => {
            this._thumbnails.clear();
            this._cancelRelief();
            this._reliefId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, RELIEF_SECONDS, () => {
                this._reliefId = 0;
                if (!this._palette || this._palette.isOpen) return GLib.SOURCE_REMOVE;
                this._host?.forgetSearches();
                this._palette.release();
                // What the palette let go is freed now, not at the shell's next collection.
                System.gc();
                return GLib.SOURCE_REMOVE;
            });
        });

        this._indicator = new Indicator(this.path, {
            open: () => this._toggle(),
            settings: () => this._openSettings(),
            togglePause: () => this._backend.togglePause().catch(e => log('error', `pause: ${e.message}`)),
            toggleSkipNext: () => this._backend.toggleSkipNextCopy(),
            state: () => ({lang: this._backend.settings.lang, paused: this._backend.paused,
                skipsNext: this._backend.skipsNextCopy, persists: store.persists}),
        });
        Main.panel.addToStatusArea(this.uuid, this._indicator);
        if (!store.persists) {
            log('error', 'no history key: the history stays in memory for this session');
            const words = unsealedWords(this._backend.settings.lang);
            Main.notify(words.title, words.body);
        }

        this._applyShortcut(this._backend.settings.openShortcut);
        // The Extensions app (prefs.js) changes these keys: the change goes to the palette, which saves it.
        this._prefsId = this._settings.connect('changed', () => this._prefsChanged());
        this._shortcutAction = Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this._toggle());
        this._keybound = true;
        if (this._shortcutAction === Meta.KeyBindingAction.NONE)
            log('warn', `the shortcut ${this._backend.settings.openShortcut} is taken by something else`);

        this._clipboard = new Clipboard({
            onCopy: (snapshot, read) => this._backend.copied(snapshot, read),
            front: frontApp,
            paletteShown: () => Boolean(this._palette?.isOpen),
            log,
        });
        this._clipboard.start();
        this._bus = new Bus({
            toggle: () => this._toggle(),
            open: ({search}) => {
                if (!this._palette) return;
                if (!this._palette.isOpen) this._palette.open(this._indicator?.anchor());
                if (search !== null) this._emit('search', {q: search});
            },
        });
        this._host.start();
        log('info', `started${key ? '' : ' (no keyring: the history is not encrypted)'}`);
    }

    _cancelRelief() {
        if (this._reliefId) GLib.source_remove(this._reliefId);
        this._reliefId = 0;
    }

    _stop() {
        this._cancelRelief();
        this._bus?.destroy();
        this._bus = null;
        this._clipboard?.stop();
        this._clipboard = null;
        if (this._prefsId) this._settings?.disconnect(this._prefsId);
        this._prefsId = 0;
        if (this._prefsTimer) GLib.source_remove(this._prefsTimer);
        this._prefsTimer = 0;
        if (this._keybound) Main.wm.removeKeybinding(SHORTCUT_KEY);
        this._keybound = false;
        this._shortcutAction = 0;
        this._palette?.dispose();
        this._palette = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._pasteKey?.destroy();
        this._pasteKey = null;
        this._paster?.destroy();
        this._paster = null;
        this._disposeSandbox?.();
        this._disposeSandbox = null;
        this._host = null;
        this._backend = null;
        this._thumbnails?.clear();
        this._settings = null;
    }

    _emit(name, payload) {
        if (!this._host) return;
        try {
            this._host.emit(name, payload === undefined ? '' : JSON.stringify(payload));
        } catch (e) {
            log('error', `event ${name}: ${e?.stack ?? e}`);
        }
    }

    _applyShortcut(accel) {
        const binding = accelerator(accel);
        if (!binding) {
            log('warn', `GNOME cannot hold the shortcut ${accel}`);
            return;
        }
        // Written from settings.json, these keys are not a change made in the Extensions app.
        this._writingPrefs(() => {
            this._shareTrayKey(binding);
            const current = this._settings.get_strv(SHORTCUT_KEY);
            if (current.length !== 1 || current[0] !== binding) this._settings.set_strv(SHORTCUT_KEY, [binding]);
        });
    }

    /** Keys written from settings.json: not a change made in the Extensions app. */
    _writingPrefs(write) {
        this._writing = (this._writing ?? 0) + 1;
        try {
            write();
        } finally {
            this._writing -= 1;
        }
    }

    /** The settings the Extensions app shows, written as GSettings keys from settings.json. */
    _mirrorPrefs(settings) {
        this._writingPrefs(() => {
            for (const [key, value] of Object.entries(toPrefs(settings))) {
                const now = this._settings.get_value(key).recursiveUnpack();
                if (now === value) continue;
                if (typeof value === 'boolean') this._settings.set_boolean(key, value);
                else this._settings.set_int(key, value);
            }
        });
    }

    /**
     * A key the Extensions app changed: given to the palette, as if changed in its own settings. The
     * app writes keys one by one: they are read together a moment later, in one save, so a save still
     * on its way cannot carry an older value of a key written just after it.
     */
    _prefsChanged() {
        if (this._writing || this._prefsTimer) return;
        this._prefsTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PREFS_SETTLE_MS, () => {
            this._prefsTimer = 0;
            this._takePrefs();
            return GLib.SOURCE_REMOVE;
        });
    }

    _takePrefs() {
        if (!this._host || !this._backend) return;
        const settings = this._backend.settings;
        const change = changedFields(settings, k => this._settings.get_value(k).recursiveUnpack());
        const shortcut = shortcutOf(this._settings.get_strv(SHORTCUT_KEY)[0]);
        if (shortcut && shortcut !== settings.openShortcut) change.openShortcut = shortcut;
        if (!Object.keys(change).length) return;
        try {
            this._host.saveSettings(JSON.stringify({...settings, ...change}));
        } catch (e) {
            log('error', `settings from the Extensions app: ${e.message}`);
        }
    }

    /** Super+V is GNOME's notification list's too (with Super+M): Pastille takes it while it is its own. */
    _shareTrayKey(binding) {
        try {
            const shell = new Gio.Settings({schema_id: 'org.gnome.shell.keybindings'});
            const tray = shell.get_strv(TRAY_SETTING);
            const settings = this._settings ?? this.getSettings();
            const next = messageTrayKeys(tray, binding, settings.get_boolean(FREED_KEY));
            if (next.tray.join() !== tray.join()) shell.set_strv(TRAY_SETTING, next.tray);
            if (next.freed !== settings.get_boolean(FREED_KEY)) settings.set_boolean(FREED_KEY, next.freed);
        } catch (e) {
            log('warn', `the notification list's shortcut: ${e.message}`);
        }
    }

    _toggle() {
        if (!this._palette) return;
        if (this._palette.isOpen) this._palette.close();
        else this._palette.open(this._indicator?.anchor());
    }

    _openSettings() {
        if (!this._palette) return;
        if (!this._palette.isOpen) this._palette.open(this._indicator?.anchor());
        this._emit('open-settings');
    }

    _settingsHooks() {
        return {
            word: (key, vars = {}) => this._host.word(key, vars),
            settings: () => this._host.settings(),
            saveSettings: json => this._host.saveSettings(json),
            allow: bundle => this._host.allow(bundle),
            exclude: json => this._host.exclude(json),
            paused: () => this._backend.paused,
            togglePause: () => this._backend.togglePause().catch(e => log('error', `pause: ${e.message}`)),
            menuWord: which => menuWords(this._backend.settings.lang, false)[which === 'resume' ? 'resume' : 'pauseHour'],
            pretty,
            runningApps: () => Shell.AppSystem.get_default().get_running()
                .map(app => {
                    const wmClass = app.get_windows()[0]?.get_wm_class();
                    return wmClass ? {name: app.get_name(), bundle: wmClass.toLowerCase()} : null;
                })
                .filter(Boolean),
        };
    }

    /** An image of the history, or one copied as a file, as an icon; null while it is read. Its size is kept
     * beside it, from its header, for the preview. */
    _thumbnail(path, _size) {
        const cached = this._thumbnails.get(path);
        if (cached) return cached.icon;
        if (this._loading.has(path)) return null;
        this._loading.add(path);
        this._readImage(path)
            .then(png => {
                if (!png || !this._thumbnails) return;
                if (this._thumbnails.size >= MAX_THUMBNAILS) this._thumbnails.delete(this._thumbnails.keys().next().value);
                this._thumbnails.set(path, {icon: Gio.BytesIcon.new(new GLib.Bytes(png)), size: pngSize(png)});
                this._palette?.setNeedsRender();
            })
            .catch(e => log('warn', `image not shown: ${e.message}`))
            .finally(() => this._loading?.delete(path));
        return null;
    }

    async _readImage(path) {
        const store = this._backend?.store;
        if (!store) return null;
        if (store.ownsImage(path)) return store.readPng(path);
        return store.readCopiedFile(path, MAX_IMAGE_FILE);
    }
}
