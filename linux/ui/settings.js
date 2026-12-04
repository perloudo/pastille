// SPDX-License-Identifier: MIT
// The settings, inside the palette (⌘, / Ctrl+,), as SettingsWindow.swift shows them on the Mac:
// language, the shortcut, how long copies stay, the paste options, the apps left out, the pause.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {shortcutOf} from './keys.js';
import {lines} from './lines.js';

const LANG_NAMES = {en: 'English', fr: 'Français'};
const KEEP_DAYS = [0, 1, 7, 30, 90];
const TOGGLES = ['cleanLinks', 'rejoinPdf', 'tidyAi', 'hideSecrets'];

const wrapped = (text, style_class) => {
    const l = new St.Label({text, style_class, x_expand: true});
    l.clutter_text.line_wrap = true;
    l.clutter_text.line_wrap_mode = 2; // Pango.WrapMode.WORD_CHAR
    l.clutter_text.ellipsize = 0; // Pango.EllipsizeMode.NONE: the whole sentence, on several lines
    return l;
};

export const SettingsPane = GObject.registerClass(
class PastilleSettingsPane extends St.ScrollView {
    /**
     * @param {object} hooks
     *   word(key, vars), settings() -> JSON, saveSettings(json), allow(bundle), exclude(json),
     *   runningApps() -> [{name, bundle}], paused() -> boolean, togglePause(), pretty(accel),
     *   shortcutTaken(accel) -> what in GNOME already uses it, or null
     */
    _init(hooks) {
        super._init({style_class: 'pastille-settings', hscrollbar_policy: St.PolicyType.NEVER, y_expand: true, x_expand: true});
        this._hooks = hooks;
        this._box = new St.BoxLayout({vertical: true, style_class: 'pastille-settings-box', x_expand: true});
        this.set_child(this._box);
        /** The setting a shortcut typed now goes to ('openShortcut', 'pasteSecondShortcut'), or false. */
        this.capturing = false;
        this._addingApp = false;
    }

    _view() {
        return JSON.parse(this._hooks.settings());
    }

    _save(change) {
        const {settings} = this._view();
        this._hooks.saveSettings(JSON.stringify({...settings, ...change}));
    }

    refresh() {
        const w = this._hooks.word;
        const view = this._view();
        const s = view.settings;
        this._box.destroy_all_children();

        this._box.add_child(this._heading(w('settings.language')));
        this._box.add_child(this._choices(Object.entries(LANG_NAMES), s.lang, lang => this._save({lang})));

        this._box.add_child(this._heading(w('settings.open')));
        this._box.add_child(this._shortcut('openShortcut', this._hooks.pretty(s.openShortcut)));

        // Off by default; a shortcut GNOME already uses is said so (TASK-5).
        this._box.add_child(this._heading(w('settings.pasteSecond')));
        const second = [this._shortcut('pasteSecondShortcut', s.pasteSecondShortcut ? this._hooks.pretty(s.pasteSecondShortcut) : w('settings.off'))];
        if (s.pasteSecondShortcut) {
            const off = new St.Button({style_class: 'pastille-chip', label: w('settings.off'), can_focus: true});
            off.connect('clicked', () => this._save({pasteSecondShortcut: ''}));
            second.push(off);
        }
        this._box.add_child(lines(second, 2, 'pastille-settings-choices'));
        const taken = s.pasteSecondShortcut ? this._hooks.shortcutTaken(s.pasteSecondShortcut) : null;
        if (taken) this._box.add_child(wrapped(`${w('settings.shortcutTaken')} (${taken})`, 'pastille-settings-note'));

        this._box.add_child(this._heading(w('settings.keep')));
        this._box.add_child(this._choices(KEEP_DAYS.map(d => [d, w(`keep.${d}`)]), s.keepDays, keepDays => this._save({keepDays})));

        for (const key of TOGGLES) this._box.add_child(this._toggle(w(`settings.${key}`), s[key], on => this._save({[key]: on})));

        const paused = this._hooks.paused();
        const pause = new St.Button({style_class: 'pastille-button', x_align: Clutter.ActorAlign.START, can_focus: true,
            label: paused ? this._hooks.menuWord('resume') : this._hooks.menuWord('pause')});
        pause.connect('clicked', () => this._hooks.togglePause());
        this._box.add_child(pause);

        this._box.add_child(this._heading(w('settings.excluded')));
        if (!s.excludedApps.length) this._box.add_child(wrapped(w('settings.noExcluded', {mod: 'Ctrl+'}), 'pastille-settings-note'));
        for (const app of s.excludedApps) {
            const row = new St.BoxLayout({style_class: 'pastille-settings-app', x_expand: true});
            row.add_child(new St.Label({text: app.name, x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
            const allow = new St.Button({style_class: 'pastille-button small', label: '×', can_focus: true,
                accessible_name: w('settings.allow', {app: app.name})});
            allow.connect('clicked', () => this._hooks.allow(app.bundle));
            row.add_child(allow);
            this._box.add_child(row);
        }
        const add = new St.Button({style_class: 'pastille-button', label: w('settings.addApp'),
            x_align: Clutter.ActorAlign.START, can_focus: true});
        add.connect('clicked', () => {
            this._addingApp = !this._addingApp;
            this.refresh();
        });
        this._box.add_child(add);
        if (this._addingApp) {
            const known = new Set(s.excludedApps.map(a => a.bundle));
            for (const app of this._hooks.runningApps().filter(a => !known.has(a.bundle))) {
                const pick = new St.Button({style_class: 'pastille-choice', label: app.name, x_expand: true, can_focus: true});
                pick.connect('clicked', () => {
                    this._addingApp = false;
                    this._hooks.exclude(JSON.stringify(app));
                });
                this._box.add_child(pick);
            }
        }
        this._box.add_child(wrapped(w('settings.excludedNote'), 'pastille-settings-note'));

        this._box.add_child(this._heading(w('settings.ocr')));
        this._box.add_child(wrapped(view.ocr, 'pastille-settings-note'));
        this._box.add_child(wrapped(view.speed, 'pastille-settings-note'));
    }

    /** A shortcut as a button: clicked, the next shortcut typed replaces it. */
    _shortcut(key, label) {
        const listening = this.capturing === key;
        const button = new St.Button({style_class: listening ? 'pastille-button capturing' : 'pastille-button',
            label: listening ? this._hooks.word('settings.pressShortcut') : label,
            x_align: Clutter.ActorAlign.START, can_focus: true});
        button.connect('clicked', () => {
            this.capturing = listening ? false : key;
            this.refresh();
        });
        return button;
    }

    _heading(text) {
        return new St.Label({text, style_class: 'pastille-settings-heading'});
    }

    _choices(options, current, pick) {
        // Choices go on as many lines as they need, never cut.
        const buttons = options.map(([value, text]) => {
            const b = new St.Button({label: text, can_focus: true,
                style_class: value === current ? 'pastille-chip active' : 'pastille-chip'});
            b.connect('clicked', () => pick(value));
            return b;
        });
        return lines(buttons, 3, 'pastille-settings-choices');
    }

    _toggle(text, on, set) {
        const box = new St.BoxLayout({x_expand: true});
        const check = new St.Icon({icon_name: on ? 'checkbox-checked-symbolic' : 'checkbox-symbolic', icon_size: 16,
            style_class: 'pastille-check', y_align: Clutter.ActorAlign.START});
        box.add_child(check);
        box.add_child(wrapped(text, 'pastille-settings-toggle'));
        const b = new St.Button({child: box, style_class: 'pastille-settings-row', x_expand: true, can_focus: true,
            toggle_mode: true, checked: on, accessible_name: text});
        b.connect('clicked', () => set(!on));
        return b;
    }

    /** While capturing: a full shortcut is saved, Escape gives up, other keys are swallowed. */
    captureKey(event) {
        if (!this.capturing) return false;
        if (event.get_key_symbol() === Clutter.KEY_Escape) {
            this.capturing = false;
            this.refresh();
            return true;
        }
        const accel = shortcutOf(event);
        if (accel?.includes('+')) {
            const key = this.capturing;
            this.capturing = false;
            this._save({[key]: accel});
        }
        return true;
    }
});
