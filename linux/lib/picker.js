// SPDX-License-Identifier: MIT
// A folder or a file picked by the person (TASK-37, TASK-38): GNOME Shell cannot show a GTK dialog
// itself, so a small GTK 4 process does (linux/picker/pick.js, GtkFileDialog) and prints the path.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async', 'communicate_utf8_finish');

/** For each purpose: the dialog's kind, its title and its button, in English and in French. */
const PURPOSES = {
    export: ['folder', ['Export the board to', 'Export'], ['Exporter le tableau dans', 'Exporter']],
    import: ['folder', ['Import the board of a folder', 'Import'], ['Importer le tableau d’un dossier', 'Importer']],
    backup: ['save', ['Back up the history', 'Save'], ['Sauvegarder l’historique', 'Enregistrer']],
    restore: ['open', ['Restore a backup', 'Restore'], ['Restaurer une sauvegarde', 'Restaurer']],
};

/** The path picked for `purpose`, or null when cancelled or impossible; `name` is a file name to save under. */
export async function pick(purpose, lang, argv, name = '') {
    const [mode, en, fr] = PURPOSES[purpose] ?? PURPOSES.import;
    const [title, accept] = lang === 'fr' ? fr : en;
    const proc = Gio.Subprocess.new([...argv, mode, title, accept, name], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const [stdout] = await proc.communicate_utf8_async(null, null);
    const path = (stdout ?? '').trim();
    return proc.get_successful() && GLib.path_is_absolute(path) && !path.includes('\n') ? path : null;
}
