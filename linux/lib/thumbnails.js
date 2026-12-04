// SPDX-License-Identifier: MIT
// The images of the palette: a small one for each row, read as its row comes into sight, and the image
// itself for the preview. A row never holds the image itself: a screenshot is megabytes, its row 28 px.
// Both are kept up to a few, the least recently drawn let go first, so scrolling a long history costs
// the rows in sight, not every image scrolled past (TASK-7). Closed, the palette keeps only the small
// images of the rows its next opening shows first (TASK-3).

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {rowThumbnail} from './png.js';
import {pngSize} from '../ui/preview.js';

/** Rows draw their image at 28 px, twice for a screen at 2×. */
export const ROW_THUMBNAIL_PX = 56;
/** Small images kept: the rows of a few pages around the ones in sight, about 10 KB each. */
const MAX_ROWS = 120;
/** Images themselves kept, for the preview: the last few shown. */
const MAX_IMAGES = 4;

const icon = bytes => Gio.BytesIcon.new(new GLib.Bytes(bytes));

export class Thumbnails {
    /**
     * @param {object} deps
     * @param {(path: string) => Promise<Uint8Array|null>} deps.read  the image's PNG
     * @param {() => void} deps.changed  an image asked for is now read: the rows are drawn again
     * @param {(level: string, message: string) => void} deps.log
     */
    constructor({read, changed, log}) {
        this._read = read;
        this._changed = changed;
        this._log = log;
        /** @type {Map<string, Gio.BytesIcon>} small images by path, the most recently drawn last */
        this.rows = new Map();
        /** @type {Map<string, {icon: Gio.BytesIcon, size: object|null}>} images themselves, likewise */
        this.images = new Map();
        /** The paths whose small image stays while the palette is closed. */
        this.ready = new Set();
        this._loading = new Map();
    }

    /** A row's small image; null while it is read. */
    row(path) {
        return this._get(this.rows, path) ?? this._load(`row:${path}`, async () => {
            const png = await this._read(path);
            const small = png && await rowThumbnail(png, ROW_THUMBNAIL_PX);
            if (small) this._put(this.rows, path, icon(small), MAX_ROWS);
        });
    }

    /** The image itself, for the preview; null while it is read. */
    image(path) {
        return this._get(this.images, path)?.icon ?? this._load(`image:${path}`, async () => {
            const png = await this._read(path);
            if (png) this._put(this.images, path, {icon: icon(png), size: pngSize(png)}, MAX_IMAGES);
        });
    }

    /** The size of an image, known once the image itself is read. */
    imageSize(path) {
        return this.images.get(path)?.size ?? null;
    }

    /** Reads the small images of `paths`, those an opening shows first, to keep them while closed. */
    async keepReady(paths) {
        this.ready = new Set(paths);
        for (const path of paths) {
            if (!this.ready.has(path)) return;
            this.row(path);
            await this.loaded();
        }
    }

    /** The palette closed: only the small images kept ready stay. */
    release() {
        this.images.clear();
        for (const path of [...this.rows.keys()]) if (!this.ready.has(path)) this.rows.delete(path);
    }

    clear() {
        this.images.clear();
        this.rows.clear();
        this.ready = new Set();
    }

    /** Resolves once the images being read are. */
    async loaded() {
        await Promise.all([...this._loading.values()]);
    }

    /** The bytes the kept images hold. */
    get heldBytes() {
        let bytes = 0;
        for (const kept of this.rows.values()) bytes += kept.get_bytes().get_size();
        for (const kept of this.images.values()) bytes += kept.icon.get_bytes().get_size();
        return bytes;
    }

    _get(map, path) {
        const kept = map.get(path);
        if (kept === undefined) return null;
        map.delete(path);
        map.set(path, kept);
        return kept;
    }

    _put(map, path, value, max) {
        map.delete(path);
        map.set(path, value);
        for (const oldest of map.keys()) {
            if (map.size <= max) break;
            if (map === this.rows && this.ready.has(oldest)) continue;
            map.delete(oldest);
        }
    }

    _load(key, read) {
        if (!this._loading.has(key)) {
            const done = read()
                .then(() => this._changed())
                .catch(e => this._log('warn', `image not shown: ${e.message}`))
                .finally(() => this._loading.delete(key));
            this._loading.set(key, done);
        }
        return null;
    }
}
