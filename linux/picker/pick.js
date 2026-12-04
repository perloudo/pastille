// SPDX-License-Identifier: MIT
// The file pickers of the GNOME extension (TASK-37, TASK-38), run as a process of its own: GNOME
// Shell cannot show a GTK window itself. Prints the path picked, or nothing when the person cancels.
// Usage: gjs -m pick.js <folder|save|open> <title> <accept label> [file name]

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

const [mode, title, accept, name] = ARGV;
Gtk.init();
const loop = GLib.MainLoop.new(null, false);
const dialog = new Gtk.FileDialog({title, accept_label: accept, modal: true});
if (mode === 'save' && name) dialog.initial_name = name;
if (mode === 'open') {
    const filter = new Gtk.FileFilter({name: 'Pastille'});
    filter.add_pattern('*.pastille');
    const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
    filters.append(filter);
    dialog.filters = filters;
}
const [start, finish] = {folder: ['select_folder', 'select_folder_finish'], save: ['save', 'save_finish'], open: ['open', 'open_finish']}[mode] ??
    ['select_folder', 'select_folder_finish'];
dialog[start](null, null, (_dialog, result) => {
    try {
        const path = dialog[finish](result)?.get_path();
        if (path) print(path);
    } catch {
        // Cancelled: nothing printed, nothing done.
    }
    loop.quit();
});
loop.run();
