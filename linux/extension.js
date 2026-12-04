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
import {accelerator, takenBy} from './lib/settings.js';
import {Store, dataDir} from './lib/store.js';
import {Thumbnails} from './lib/thumbnails.js';
import {Indicator, menuWords, unsealedWords} from './ui/indicator.js';
import {Palette} from './ui/palette.js';

/** How long a closed palette keeps its search texts, for a quick reopening. */
const RELIEF_SECONDS = 3;
const SHORTCUT_KEY = 'open-shortcut';
const PASTE_SECOND_KEY = 'paste-second-shortcut';
/** Where GNOME keeps its own shortcuts: one set in the settings is checked against them (TASK-5). */
const SYSTEM_KEYBINDINGS = ['org.gnome.desktop.wm.keybindings', 'org.gnome.shell.keybindings',
    'org.gnome.mutter.keybindings', 'org.gnome.mutter.wayland.keybindings', 'org.gnome.settings-daemon.plugins.media-keys'];
/** An image copied as a file is shown where it lies, up to this size. */
const MAX_IMAGE_FILE = 40 * 1024 * 1024;
/** The rows an opening shows (the palette's 480 px of 40 px rows), whose images a closed palette keeps ready. */
const OPENING_ROWS = 12;
/** How long the copies settle (a burst, the history loading) before the images are made ready. */
const PRELOAD_DELAY_MS = 500;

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
    }

    async _start(generation) {
        const stale = () => generation !== this._generation;
        // Asked without blocking the shell: the keyring may be locked and ask for its password.
        const key = await historyKey({log});
        if (stale()) return;

        this._thumbnails = new Thumbnails({
            read: path => this._readImage(path),
            changed: () => this._palette?.setNeedsRender(),
            log,
        });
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
                show: () => {
                    if (this._palette && !this._palette.isOpen) this._palette.open(this._indicator?.anchor());
                },
                applyPasteSecond: accel => this._applyPasteSecond(accel),
                showPasted: () => this._indicator?.showPasted(),
                frontApp,
                openUri,
                openApp,
                applyShortcut: accel => this._applyShortcut(accel),
                // The history is loaded: the images of the first opening can be made ready.
                ready: () => this._schedulePreload(),
            },
        });
        await this._backend.load();
        if (stale()) return;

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
            // A row (with a size) draws a small image; the preview, the image itself.
            thumbnail: (path, size) => (size ? this._thumbnails.row(path) : this._thumbnails.image(path)),
            imageSize: path => this._thumbnails.imageSize(path),
            settingsHooks: this._settingsHooks(),
            log,
        });
        // A closed palette lets its images go at once, and its search texts, rows and widgets once it
        // has stayed closed a moment (a quick reopening keeps them): it costs only the history while it sleeps.
        this._palette.connect('closed', () => {
            this._thumbnails.release();
            this._schedulePreload();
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
            open: () => this._toggle(true),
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
        this._shortcutAction = Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => this._toggle());
        this._keybound = true;
        if (this._shortcutAction === Meta.KeyBindingAction.NONE)
            log('warn', `the shortcut ${this._backend.settings.openShortcut} is taken by something else`);
        // Pastes the second copy without the palette; off (no keys) unless set in the settings (TASK-5).
        // Not while the palette is open: its own keys are the palette's.
        this._applyPasteSecond(this._backend.settings.pasteSecondShortcut);
        Main.wm.addKeybinding(PASTE_SECOND_KEY, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => this._host?.pasteSecond());
        this._pasteSecondBound = true;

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

    /** Makes the images of an opening's first rows ready, once the copies settle, while the palette is closed. */
    _schedulePreload() {
        if (this._preloadId) GLib.source_remove(this._preloadId);
        this._preloadId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, PRELOAD_DELAY_MS, () => {
            this._preloadId = 0;
            this._preload().catch(e => log('warn', `images not made ready: ${e.message}`));
            return GLib.SOURCE_REMOVE;
        });
    }

    async _preload() {
        if (!this._host || this._palette?.isOpen) return;
        await this._thumbnails.keepReady(JSON.parse(this._host.openingImages(OPENING_ROWS)));
        // The history may have moved on while the images were read: those no longer first go.
        if (this._palette && !this._palette.isOpen) this._thumbnails.release();
    }

    _cancelRelief() {
        if (this._reliefId) GLib.source_remove(this._reliefId);
        this._reliefId = 0;
    }

    _stop() {
        this._cancelRelief();
        if (this._preloadId) GLib.source_remove(this._preloadId);
        this._preloadId = 0;
        this._bus?.destroy();
        this._bus = null;
        this._clipboard?.stop();
        this._clipboard = null;
        if (this._keybound) Main.wm.removeKeybinding(SHORTCUT_KEY);
        this._keybound = false;
        if (this._pasteSecondBound) Main.wm.removeKeybinding(PASTE_SECOND_KEY);
        this._pasteSecondBound = false;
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
        // A copy made while the palette is closed may be one of the first rows of the next opening.
        if (name === 'clips' && !this._palette?.isOpen) this._schedulePreload();
    }

    _applyShortcut(accel) {
        const binding = accelerator(accel);
        if (!binding) {
            log('warn', `GNOME cannot hold the shortcut ${accel}`);
            return;
        }
        const current = this._settings.get_strv(SHORTCUT_KEY);
        if (current.length !== 1 || current[0] !== binding) this._settings.set_strv(SHORTCUT_KEY, [binding]);
    }

    /** The second copy's shortcut, or none when it is off or GNOME cannot hold it. */
    _applyPasteSecond(accel) {
        const binding = accel ? accelerator(accel) : null;
        if (accel && !binding) log('warn', `GNOME cannot hold the shortcut ${accel}`);
        const wanted = binding ? [binding] : [];
        if (this._settings.get_strv(PASTE_SECOND_KEY).join() !== wanted.join()) this._settings.set_strv(PASTE_SECOND_KEY, wanted);
    }

    /** What already uses the shortcut `accel` in GNOME, as "schema key", or null (TASK-5). */
    _shortcutTaken(accel) {
        const binding = accelerator(accel);
        if (!binding) return null;
        const source = Gio.SettingsSchemaSource.get_default();
        const lookups = [{schema: 'Pastille', keys: {[SHORTCUT_KEY]: this._settings.get_strv(SHORTCUT_KEY)}}];
        for (const id of SYSTEM_KEYBINDINGS) {
            const schema = source.lookup(id, true);
            if (!schema) continue;
            const settings = new Gio.Settings({settings_schema: schema});
            const keys = {};
            for (const key of schema.list_keys()) {
                if (schema.get_key(key).get_value_type().dup_string() === 'as') keys[key] = settings.get_strv(key);
            }
            lookups.push({schema: id, keys});
        }
        return takenBy(binding, lookups);
    }

    /** Opens or closes the palette; `fromIcon` when the top bar icon was clicked: it then hangs under it. */
    _toggle(fromIcon = false) {
        if (!this._palette) return;
        if (this._palette.isOpen) this._palette.close();
        else this._palette.open(this._indicator?.anchor(), {fromIcon});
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
            shortcutTaken: accel => this._shortcutTaken(accel),
            runningApps: () => Shell.AppSystem.get_default().get_running()
                .map(app => {
                    const wmClass = app.get_windows()[0]?.get_wm_class();
                    return wmClass ? {name: app.get_name(), bundle: wmClass.toLowerCase()} : null;
                })
                .filter(Boolean),
        };
    }

    async _readImage(path) {
        const store = this._backend?.store;
        if (!store) return null;
        if (store.ownsImage(path)) return store.readPng(path);
        return store.readCopiedFile(path, MAX_IMAGE_FILE);
    }
}
