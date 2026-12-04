// SPDX-License-Identifier: MIT
// Pastille's page in GNOME's Extensions app (prefs.js), built as the Extensions app builds it,
// with that app's own code, and used: each change is written to the extension's GSettings keys.
//   gjs -m linux/test/prefs.test.js <built extension folder>     (needs a display; shell.sh runs it)

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const [dir] = ARGV;
if (!dir) throw new Error('usage: prefs.test.js <built extension folder>');
let failures = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failures++;
    print(`${ok ? 'ok' : 'not ok'} - prefs: ${name}${ok || !detail ? '' : `: ${detail}`}`);
};

// The Extensions app's code, where its ExtensionPreferences lives.
Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();
Adw.init();
const metadata = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${dir}/metadata.json`)[1]));
const {default: Prefs} = await import(Gio.File.new_for_path(`${dir}/prefs.js`).get_uri());
const prefs = new Prefs({...metadata, uuid: metadata.uuid, path: dir, dir: Gio.File.new_for_path(dir)});
const window = new Adw.PreferencesWindow();
prefs.fillPreferencesWindow(window);
const settings = window._settings;

/** Every row of the page, depth first. */
const rows = [];
const walk = widget => {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        if (child instanceof Adw.PreferencesRow) rows.push(child);
        walk(child);
    }
};
walk(window);
const switches = rows.filter(r => r instanceof Adw.SwitchRow);
check('a switch for each of the palette\'s toggles', switches.length === 6, String(switches.length));
check('each says what the palette says', switches.every(r => r.title.length > 3 && !r.title.startsWith('settings.')),
    switches.map(r => r.title).join(' | '));

const compact = switches.find(r => /compact/i.test(r.title));
check('compact mode, off as the palette has it', compact && compact.active === settings.get_boolean('compact'));
compact.active = !compact.active;
check('turned on, it is written for the palette', settings.get_boolean('compact') === compact.active);

const keep = rows.find(r => r instanceof Adw.ComboRow);
keep.selected = 3;
check('how long copies stay: one month', settings.get_int('keep-days') === 30, String(settings.get_int('keep-days')));

const shortcut = rows.find(r => r instanceof Adw.EntryRow);
check('the shortcut, as the palette writes it', shortcut.text === 'Super+V', shortcut.text);
shortcut.text = 'Ctrl+Space';
shortcut.emit('apply');
check('a shortcut typed and applied is written as GNOME writes it', settings.get_strv('open-shortcut')[0] === '<Control>space',
    settings.get_strv('open-shortcut').join());
shortcut.text = 'nonsense';
shortcut.emit('apply');
check('a shortcut GNOME cannot hold is refused', settings.get_strv('open-shortcut')[0] === '<Control>space' &&
    shortcut.has_css_class('error'));
Gio.Settings.sync();
System.exit(failures ? 1 : 0);
