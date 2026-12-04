// SPDX-License-Identifier: MIT
// Pastille's page in GNOME's Extensions app: the shortcut, how long copies stay, and the switches
// of the palette's own settings. It writes the extension's GSettings keys; the shell gives each
// change to the palette (extension.js, lib/prefs-keys.js), whose settings stay where they were.

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {PREFS, shortcutOf} from './lib/prefs-keys.js';
import {KEEP_DAYS, accelerator, isShortcut} from './lib/settings.js';
import {WORDS} from './prefs-words.js';

const lang = GLib.get_language_names().some(l => l.startsWith('fr')) ? 'fr' : 'en';
const w = key => WORDS[lang][key] ?? WORDS.en[key] ?? key;

export default class PastillePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        const page = new Adw.PreferencesPage({title: w('settings.title'), icon_name: 'edit-paste-symbolic'});
        const group = new Adw.PreferencesGroup();
        page.add(group);

        // The shortcut, typed as the palette writes it ("Super+V"), applied with Enter.
        const shortcut = new Adw.EntryRow({title: w('settings.open'), show_apply_button: true,
            text: shortcutOf(settings.get_strv('open-shortcut')[0]) ?? ''});
        shortcut.connect('apply', () => {
            const typed = shortcut.text.trim();
            if (isShortcut(typed)) {
                shortcut.remove_css_class('error');
                settings.set_strv('open-shortcut', [accelerator(typed)]);
            } else {
                shortcut.add_css_class('error');
            }
        });
        group.add(shortcut);

        const keep = new Adw.ComboRow({title: w('settings.keep'),
            model: Gtk.StringList.new(KEEP_DAYS.map(d => w(`keep.${d}`)))});
        keep.selected = Math.max(0, KEEP_DAYS.indexOf(settings.get_int('keep-days')));
        keep.connect('notify::selected', () => settings.set_int('keep-days', KEEP_DAYS[keep.selected] ?? 0));
        group.add(keep);

        for (const {field, key, type} of PREFS) {
            if (type !== 'b') continue;
            const row = new Adw.SwitchRow({title: w(`settings.${field}`)});
            settings.bind(key, row, 'active', 0);
            group.add(row);
        }
        window.add(page);
    }
}
