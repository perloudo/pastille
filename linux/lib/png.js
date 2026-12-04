// SPDX-License-Identifier: MIT
// The same image in fewer bytes: an image whose every pixel is opaque (a screenshot, most often) is
// written without its alpha channel, a quarter of its samples that say nothing. Not one pixel
// changes; an image with any transparency, or any other PNG than 8-bit RGBA, is kept as it is.
// It all runs in slices of a few milliseconds (encoding on a GdkPixbuf thread), so the shell keeps
// drawing while a screenshot is compacted.

import GdkPixbuf from 'gi://GdkPixbuf';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RGBA = 6;
/** Lets the shell draw a frame between two slices of work: a screen at 2× is 5 million pixels. */
const SLICE_US = 4000;
/** PNG bytes fed to the decoder at a time; a slice ends once SLICE_US has passed. */
const CHUNK = 16 * 1024;

const nextIdle = () => new Promise(resolve => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

/** 8-bit RGBA, read from the IHDR chunk: the only PNG that may lose a channel without losing a bit. */
function is8BitRgba(png) {
    return png.length > 26 && SIGNATURE.every((b, i) => png[i] === b) && png[24] === 8 && png[25] === RGBA;
}

/** Writes `pixbuf` as PNG into `stream`, on a worker thread (its finish function is static: no _promisify). */
function savePng(pixbuf, stream, keys, values) {
    return new Promise((resolve, reject) => {
        pixbuf.save_to_streamv_async(stream, 'png', keys, values, null, (_, result) => {
            try {
                resolve(GdkPixbuf.Pixbuf.save_to_stream_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

/** Decodes `png` a chunk at a time (GdkPixbuf decodes a stream on the calling thread, not its own). */
async function decode(png) {
    const loader = GdkPixbuf.PixbufLoader.new_with_type('png');
    try {
        let sliceStart = GLib.get_monotonic_time();
        for (let at = 0; at < png.length; at += CHUNK) {
            loader.write_bytes(new GLib.Bytes(png.subarray(at, at + CHUNK)));
            if (GLib.get_monotonic_time() - sliceStart > SLICE_US) {
                await nextIdle();
                sliceStart = GLib.get_monotonic_time();
            }
        }
    } finally {
        loader.close();
    }
    return loader.get_pixbuf();
}

/**
 * The pixels without their alpha, or null when any pixel is not fully opaque: one pass does both,
 * in slices of a few milliseconds; the two copies GJS makes (out of and into GLib's memory) are
 * slices of their own.
 * @param {GdkPixbuf.Pixbuf} pixbuf  8-bit RGBA
 * @returns {Promise<GdkPixbuf.Pixbuf|null>}
 */
async function withoutAlpha(pixbuf) {
    const data = pixbuf.read_pixel_bytes().toArray();
    await nextIdle();
    const [width, height, stride] = [pixbuf.get_width(), pixbuf.get_height(), pixbuf.get_rowstride()];
    const rgb = new Uint8Array(width * height * 3);
    let to = 0;
    let sliceStart = GLib.get_monotonic_time();
    for (let y = 0; y < height; y++) {
        const end = y * stride + width * 4;
        for (let at = y * stride; at < end; at += 4) {
            if (data[at + 3] !== 255) return null;
            rgb[to++] = data[at];
            rgb[to++] = data[at + 1];
            rgb[to++] = data[at + 2];
        }
        if (GLib.get_monotonic_time() - sliceStart > SLICE_US) {
            await nextIdle();
            sliceStart = GLib.get_monotonic_time();
        }
    }
    // Copying the pixels into GLib's memory is a slice of its own (about 12 ms at 2×).
    await nextIdle();
    return GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(rgb), GdkPixbuf.Colorspace.RGB, false, 8, width, height, width * 3);
}

/**
 * @param {Uint8Array} png
 * @returns {Promise<Uint8Array>} the image without its alpha channel when that is smaller, else `png` itself
 */
export async function compactPng(png) {
    if (!is8BitRgba(png)) return png;
    try {
        const source = await decode(png);
        const opaque = source.get_has_alpha() && source.get_bits_per_sample() === 8 ? await withoutAlpha(source) : null;
        if (!opaque) return png;
        // The colour profile goes along, so the colours mean the same.
        const profile = source.get_option('icc-profile');
        const sink = Gio.MemoryOutputStream.new_resizable();
        await savePng(opaque, sink, profile ? ['icc-profile'] : [], profile ? [profile] : []);
        sink.close(null);
        const out = sink.steal_as_bytes().toArray();
        return out.length < png.length ? out : png;
    } catch {
        // An image GdkPixbuf cannot read or write is kept exactly as it was copied.
        return png;
    }
}

/** Width and height from the IHDR chunk, or null for anything but a PNG. */
function headerSize(png) {
    if (png.length < 24 || !SIGNATURE.every((b, i) => png[i] === b)) return null;
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    return {width: view.getUint32(16), height: view.getUint32(20)};
}

/** Decodes `png` at `size` at most, on a GdkPixbuf thread, its proportions kept. */
function decodeAtScale(png, size) {
    const stream = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(png));
    return new Promise((resolve, reject) => {
        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, size, size, true, null, (_, result) => {
            try {
                resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

/**
 * The image as a row shows it, `size` pixels at most on its longer side, as a PNG of a few kilobytes:
 * what is kept ready while the palette is closed, so that it opens with its thumbnails drawn (TASK-3).
 * An image already that small is returned as it is; null when it cannot be read.
 * @param {Uint8Array} png
 * @param {number} size
 * @returns {Promise<Uint8Array|null>}
 */
export async function rowThumbnail(png, size) {
    const shown = headerSize(png);
    if (!shown) return null;
    if (shown.width <= size && shown.height <= size) return png;
    try {
        const pixbuf = await decodeAtScale(png, size);
        const sink = Gio.MemoryOutputStream.new_resizable();
        await savePng(pixbuf, sink, [], []);
        sink.close(null);
        return sink.steal_as_bytes().toArray();
    } catch {
        return null;
    }
}
