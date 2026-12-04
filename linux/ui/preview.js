// SPDX-License-Identifier: MIT
// What the preview sheet needs from GNOME to show a copy by its type (app/src/preview.ts): code in
// Pango markup, a file's size, an image's size read from its header without decoding it.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

/** The largest side an image is shown at, in the sheet: a smaller one keeps its own size. */
export const PREVIEW_IMAGE_SIZE = 300;

/** GNOME's palette (Adwaita) for the pieces of code, readable on the palette's dark and light themes. */
const CODE_COLOURS = {keyword: '#c061cb', string: '#e66100', number: '#3584e4', comment: '#9a9996'};

const markupOf = text => GLib.markup_escape_text(text, -1);

/** The range of a sorted list that holds offset `at`, moving the list's cursor forward only. */
function holding(list, cursor, at) {
    while (cursor.i < list.length && list[cursor.i].to <= at) cursor.i++;
    const range = list[cursor.i];
    return range && range.from <= at ? range : null;
}

/**
 * Text as Pango markup (UTF-16 offsets, as JavaScript counts): each coloured piece of code in its
 * colour, each place a search found (TASK-59.5) in bold, the rest escaped.
 */
export function codeMarkup(text, marks, found = []) {
    const cuts = [...new Set([0, text.length, ...marks.flatMap(m => [m.from, m.to]), ...found.flatMap(f => [f.from, f.to])])]
        .filter(at => at >= 0 && at <= text.length).sort((a, b) => a - b);
    const [inMark, inFound] = [{i: 0}, {i: 0}];
    let markup = '';
    for (let k = 0; k + 1 < cuts.length; k++) {
        const [from, to] = [cuts[k], cuts[k + 1]];
        let piece = markupOf(text.slice(from, to));
        const mark = holding(marks, inMark, from);
        if (mark) piece = `<span foreground="${CODE_COLOURS[mark.token]}">${piece}</span>`;
        if (holding(found, inFound, from)) piece = `<b>${piece}</b>`;
        markup += piece;
    }
    return markup;
}

/** Text as Pango markup, the places a search found in bold. */
export const foundMarkup = (text, found) => codeMarkup(text, [], found);

/** A file's two lines: its name, then its folder and, for a file still there, its size as GNOME writes it. */
export function fileLines({path, name, folder}) {
    let info;
    try {
        info = Gio.File.new_for_path(path).query_info('standard::type,standard::size', Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) throw e;
        return [name, folder];
    }
    return info.get_file_type() === Gio.FileType.REGULAR ? [name, `${folder} · ${GLib.format_size(info.get_size())}`] : [name, folder];
}

/** The width and height a PNG's header gives, or null for anything else. */
export function pngSize(bytes) {
    const png = bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[12] === 0x49 && bytes[13] === 0x48;
    if (!png) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {width: view.getUint32(16), height: view.getUint32(20)};
}

/** The size an image is drawn at: its own, or the sheet's when it is larger or not known yet. */
export function shownSize(size) {
    return size ? Math.min(PREVIEW_IMAGE_SIZE, Math.max(size.width, size.height)) : PREVIEW_IMAGE_SIZE;
}
