// SPDX-License-Identifier: MIT
// A board as a folder (TASK-37): board.md to read it without Pastille, board.json to import it
// back without loss, and its images beside them, each under its hash. The native sides only pick
// the folder and write or read these files.

const FORMAT = 'pastille-board';
const KINDS = ['text', 'link', 'code', 'image', 'file'];
const IMAGE_NAME = /^images\/[A-Za-z0-9_-]{1,128}\.png$/;
const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const pad = n => String(n).padStart(2, '0');

/** A name every file system takes: no slash, colon or other reserved character. */
function safeName(name) {
    const clean = String(name).replace(/[/\\:*?"<>|\p{Cc}]/gu, '-').replace(/\s+/g, ' ').trim();
    return clean.replace(/^\.+/, '').slice(0, 80) || 'Board';
}

function imageName(item) {
    const hash = String(item.hash).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128) || 'image';
    return `images/${hash}.png`;
}

/** Code in a fence longer than any run of backticks inside it. */
function fenced(text) {
    const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(m => m[0].length));
    const fence = '`'.repeat(longest + 1);
    return `${fence}\n${text}\n${fence}`;
}

function markdownOf(item) {
    const text = item.text ?? '';
    switch (item.kind) {
    case 'code': return fenced(text);
    case 'link': return `<${text.trim()}>`;
    case 'image': return `![${(item.ocrText ?? item.name ?? '').replace(/[[\]\n]/g, ' ').trim()}](${imageName(item)})`;
    case 'file': return (item.files?.length ? item.files : [text]).map(path => `- ${path}`).join('\n');
    default: return COLOUR.test(text.trim()) ? `\`${text.trim()}\`` : text;
    }
}

function boardMarkdown(board) {
    const parts = board.items.map(item => (item.name ? `## ${item.name}\n\n` : '') + markdownOf(item));
    return `# ${board.name}\n\n${parts.join('\n\n---\n\n')}\n`;
}

/**
 * The folder a board exports to: its name, the text files to write in it, and the images to copy
 * there from the history's store.
 * @returns {{folder: string, files: {name: string, text: string}[], images: {name: string, path: string}[]}}
 */
export function boardFolder(board, now = Date.now()) {
    const day = new Date(now);
    const items = board.items.map(({id: _id, imagePath, ...rest}) => (imagePath ? {...rest, image: imageName(rest)} : rest));
    const json = JSON.stringify({format: FORMAT, version: 1, name: board.name, items}, null, 2);
    return {
        folder: `${safeName(board.name)} ${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
        files: [{name: 'board.md', text: boardMarkdown(board)}, {name: 'board.json', text: `${json}\n`}],
        images: board.items.filter(i => i.imagePath).map(i => ({name: imageName(i), path: i.imagePath})),
    };
}

function refuse(why) {
    return new Error(`not a Pastille board: ${why}`);
}

function readItem(raw) {
    if (!raw || typeof raw !== 'object' || !KINDS.includes(raw.kind) || typeof (raw.text ?? '') !== 'string' ||
        typeof raw.hash !== 'string' || (raw.image !== undefined && !IMAGE_NAME.test(raw.image)))
        throw refuse('a copy is damaged');
    return raw;
}

/**
 * The state with the board of a folder added: `json` is its board.json (untrusted), `images` maps
 * each image's name in the folder to where the native side stored it.
 */
export function boardFromFolder(state, json, images, newId) {
    let data;
    try {
        data = JSON.parse(json);
    } catch {
        throw refuse('board.json is not JSON');
    }
    if (!data || data.format !== FORMAT || data.version !== 1)
        throw refuse('unknown format');
    if (typeof data.name !== 'string' || !Array.isArray(data.items))
        throw refuse('no name or no copies');
    const items = data.items.map(readItem).map(({image, ...rest}) => {
        const path = image ? images[image] : undefined;
        return {...rest, id: newId(), ...(path ? {imagePath: path} : {})};
    });
    return {...state, boards: [...state.boards, {id: newId(), name: data.name, items}]};
}
