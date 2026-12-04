// SPDX-License-Identifier: MIT
// A board's folder on disk (TASK-37): what the palette wrote (core/src/boardfolder.js) goes into a
// new folder, its images unsealed beside it; a folder read back gives board.json and its images,
// sealed again in the history's store. Every name is checked: the palette's are trusted no more
// than a folder's.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {sha256Hex} from './clips.js';

const FILE_NAME = /^board\.(?:md|json)$/;
const IMAGE_NAME = /^images\/[A-Za-z0-9_-]{1,128}\.png$/;
const MAX_JSON = 20 * 1024 * 1024;
const MAX_IMAGE = 50 * 1024 * 1024;
const enc = new TextEncoder();

const validFolder = name => typeof name === 'string' && name.length > 0 && name.length <= 120 &&
    !/[/\\]/.test(name) && !name.includes('\0') && name !== '.' && name !== '..';

/** A folder named `name` in `parent`, or `name 2`, `name 3`…: an export never replaces another. */
function newFolder(parent, name) {
    for (let n = 1; n < 1000; n++) {
        const dir = Gio.File.new_for_path(GLib.build_filenamev([parent, n === 1 ? name : `${name} ${n}`]));
        try {
            dir.make_directory(null);
            return dir;
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) throw e;
        }
    }
    throw new Error('no free folder name');
}

async function writeFile(file, bytes) {
    await file.replace_contents_bytes_async(new GLib.Bytes(bytes), null, false, Gio.FileCreateFlags.NONE, null);
}

/** Writes the board's files and images in a new folder of `parent`; its path. */
export async function writeBoardFolder(parent, {folder, files, images}, store) {
    if (!validFolder(folder) || !Array.isArray(files) || !Array.isArray(images) ||
        !files.every(f => FILE_NAME.test(f?.name) && typeof f.text === 'string') ||
        !images.every(i => IMAGE_NAME.test(i?.name) && typeof i.path === 'string'))
        throw new Error('invalid board folder');
    const pngs = await Promise.all(images.map(i => store.readPng(i.path)));
    const dir = newFolder(parent, folder);
    for (const f of files) await writeFile(dir.get_child(f.name), enc.encode(f.text));
    if (images.length) dir.get_child('images').make_directory(null);
    for (const [i, image] of images.entries()) await writeFile(dir.resolve_relative_path(image.name), pngs[i]);
    return dir.get_path();
}

async function readLimited(file, max) {
    const info = file.query_info('standard::size,standard::type', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > max) throw new Error('file refused');
    const [bytes] = await file.load_contents_async(null);
    return bytes;
}

/** board.json of the folder, and each of its images stored (sealed) in the history: name → path. */
export async function readBoardFolder(path, store) {
    const dir = Gio.File.new_for_path(path);
    const json = new TextDecoder().decode(await readLimited(dir.get_child('board.json'), MAX_JSON));
    const images = {};
    const folder = dir.get_child('images');
    if (folder.query_exists(null)) {
        const list = folder.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        for (let info = list.next_file(null); info; info = list.next_file(null)) {
            const name = `images/${info.get_name()}`;
            if (!IMAGE_NAME.test(name)) continue;
            const png = await readLimited(folder.get_child(info.get_name()), MAX_IMAGE);
            images[name] = await store.savePng(sha256Hex(png), png);
        }
    }
    return {json, images};
}
