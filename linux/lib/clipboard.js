// SPDX-License-Identifier: MIT
// The clipboard, from inside the compositor: GNOME Shell sees every copy of every app, Wayland or
// X11, as it happens (Meta.Selection's owner-changed), reads any format, and writes one.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';

import {formatFor, readClip} from './clips.js';

const CLIPBOARD = Meta.SelectionType.SELECTION_CLIPBOARD;
/** A copy larger than this is not read (an image of a whole screen at 2× stays well under). */
const MAX_READ = 64 * 1024 * 1024;

export class Clipboard {
    /**
     * @param {object} deps
     * @param {(snapshot: object, read: Function) => Promise<void>} deps.onCopy
     * @param {() => ({name: string, bundle: string, title?: string}|null)} deps.front  the app in front
     * @param {() => boolean} deps.paletteShown
     * @param {(level: string, message: string) => void} deps.log
     */
    constructor({onCopy, front, paletteShown, log}) {
        this.onCopy = onCopy;
        this.front = front;
        this.paletteShown = paletteShown;
        this.log = log;
        this.selection = null;
        this.changedId = 0;
        this.ownSource = null;
    }

    start() {
        this.selection = global.display.get_selection();
        this.changedId = this.selection.connect('owner-changed', (_selection, type, source) => {
            if (type !== CLIPBOARD || !source) return;
            this.changed(source).catch(e => this.log('error', `copy not read: ${e.stack ?? e}`));
        });
    }

    stop() {
        if (this.selection && this.changedId) this.selection.disconnect(this.changedId);
        this.selection = null;
        this.changedId = 0;
        this.ownSource = null;
    }

    async changed(source) {
        const types = source.get_mimetypes() ?? [];
        const app = this.front();
        const snapshot = {
            own: source === this.ownSource || this.paletteShown(),
            types,
            app: app ? {name: app.name, bundle: app.bundle} : undefined,
            source: app?.title ? {title: app.title} : undefined,
        };
        await this.onCopy(snapshot, ({saveImage}) => this.read(types, saveImage));
    }

    /** Reads one format of the current clipboard. */
    transfer(mimetype) {
        return new Promise((resolve, reject) => {
            const stream = Gio.MemoryOutputStream.new_resizable();
            this.selection.transfer_async(CLIPBOARD, mimetype, -1, stream, null, (selection, result) => {
                try {
                    selection.transfer_finish(result);
                    stream.close(null);
                    const bytes = stream.steal_as_bytes().toArray();
                    if (bytes.length > MAX_READ) throw new Error(`${mimetype} too large`);
                    resolve(bytes);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    /** Files, else text (with its HTML), else an image: what the copy is (clips.js reads it). */
    read(types, saveImage) {
        return readClip(types, mimetype => this.transfer(mimetype), saveImage);
    }

    /** Puts the content on the clipboard; the copy it makes is known as Pastille's own. */
    write(content, png) {
        const [type, bytes] = formatFor(content, png);
        const source = Meta.SelectionSourceMemory.new(type, new GLib.Bytes(bytes));
        this.ownSource = source;
        (this.selection ?? global.display.get_selection()).set_owner(CLIPBOARD, source);
    }
}
