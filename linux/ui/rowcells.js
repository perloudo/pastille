// SPDX-License-Identifier: MIT
// The widgets of one row, made once and drawn again with each row that comes in their place, as
// the Mac app's table reuses its cells: a typed key changes texts and styles, it does not build a
// button, its boxes, its labels and its handlers for every row in sight. Each setter runs only when
// its value changes, since a style class or a text set again is laid out and styled again.

import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {ROW_HEIGHT, SECTION_HEIGHT} from './rowgeometry.js';

/** The thumbnail's size, in a row and in a compact row. */
const THUMB = 28;
const COMPACT_THUMB = 22;

const GLYPHS = {link: 'insert-link-symbolic', code: 'utilities-terminal-symbolic', image: 'image-x-generic-symbolic',
    file: 'text-x-generic-symbolic', text: 'format-justify-left-symbolic'};

/** Sets `actor[key]` to `value` unless it already is. */
export function put(actor, key, value) {
    if (actor[key] !== value) actor[key] = value;
}

/** A section title: "Today", "Yesterday"… */
export class SectionCell {
    constructor() {
        this.actor = new St.Label({style_class: 'pastille-section', height: SECTION_HEIGHT, x_expand: true,
            y_align: Clutter.ActorAlign.END});
    }

    /** @param {{sectionHeight: number}} [heights]  the list's geometry */
    update(row, heights) {
        put(this.actor, 'text', row.title);
        if (heights) put(this.actor, 'height', heights.sectionHeight);
    }
}

/** A copy: its glyph or thumbnail, its title, its detail, its number, and what a pointer does to it. */
export class ItemCell {
    /**
     * @param {object} hooks
     * @param {(cell: ItemCell, event: Clutter.Event) => boolean} hooks.enter
     * @param {(cell: ItemCell, event: Clutter.Event) => boolean} hooks.motion
     * @param {(cell: ItemCell, event: Clutter.Event) => boolean} hooks.press
     * @param {(cell: ItemCell, event: Clutter.Event) => boolean} hooks.release
     * @param {(path: string, size: number) => Gio.Icon|null} hooks.thumbnail  null while it loads
     */
    constructor(hooks) {
        this._thumbnail = hooks.thumbnail;
        /** The row drawn, read by the handlers when they run. */
        this.row = null;
        this._glyphBox = new St.Bin({style_class: 'pastille-glyph-box', y_align: Clutter.ActorAlign.CENTER});
        this._title = new St.Label();
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._detail = new St.Label({style_class: 'pastille-detail', visible: false});
        this._detail.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        const texts = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        texts.add_child(this._title);
        texts.add_child(this._detail);
        this._number = new St.Label({style_class: 'pastille-number', y_align: Clutter.ActorAlign.CENTER, visible: false});
        const box = new St.BoxLayout({style_class: 'pastille-row-box', x_expand: true});
        box.add_child(this._glyphBox);
        box.add_child(texts);
        box.add_child(this._number);
        this.actor = new St.Button({child: box, height: ROW_HEIGHT, x_expand: true, reactive: true, can_focus: false,
            track_hover: true});
        this.actor.connect('enter-event', (_a, event) => hooks.enter(this, event));
        this.actor.connect('motion-event', (_a, event) => hooks.motion(this, event));
        this.actor.connect('button-press-event', (_a, event) => hooks.press(this, event));
        this.actor.connect('button-release-event', (_a, event) => hooks.release(this, event));
        /** The glyph widgets, made when first needed. */
        this._icon = null;
        this._thumb = null;
        this._compact = false;
        this._swatch = null;
    }

    /**
     * @param {{rowHeight: number, sectionHeight: number}} [heights]  the list's geometry: a compact
     *   list's row is lower and shows its title alone
     */
    update(row, heights) {
        this.row = row;
        const compact = Boolean(heights) && heights.rowHeight < ROW_HEIGHT;
        this._compact = compact;
        if (heights) put(this.actor, 'height', heights.rowHeight);
        put(this.actor, 'style_class',
            `pastille-row${compact ? ' compact' : ''}${row.focused ? ' focused' : ''}${row.marked ? ' marked' : ''}`);
        put(this._title, 'style_class', row.mono ? 'pastille-title mono' : 'pastille-title');
        put(this._title, 'text', row.title);
        put(this._detail, 'visible', Boolean(row.detail) && !compact);
        if (row.detail) put(this._detail, 'text', row.detail);
        put(this._number, 'visible', Boolean(row.number));
        if (row.number) put(this._number, 'text', row.number);
        this._showGlyph(this._glyph(row));
    }

    _showGlyph(glyph) {
        if (this._glyphBox.child !== glyph) this._glyphBox.child = glyph;
    }

    /** A thumbnail for an image once it is loaded, a colour's swatch, else the kind's symbol. */
    _glyph(row) {
        const gicon = row.imagePath ? this._thumbnail(row.imagePath, THUMB) : null;
        if (gicon) {
            this._thumb ??= new St.Icon({style_class: 'pastille-thumb', icon_size: THUMB});
            put(this._thumb, 'icon_size', this._compact ? COMPACT_THUMB : THUMB);
            put(this._thumb, 'gicon', gicon);
            return this._thumb;
        }
        if (row.swatch) {
            this._swatch ??= new St.Widget({style_class: 'pastille-swatch', width: 18, height: 18,
                y_align: Clutter.ActorAlign.CENTER});
            const style = `background-color: ${row.swatch};`;
            if (this._swatch.get_style() !== style) this._swatch.set_style(style);
            return this._swatch;
        }
        this._icon ??= new St.Icon({style_class: 'pastille-glyph', icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        put(this._icon, 'icon_name', GLYPHS[row.kind] ?? GLYPHS.text);
        return this._icon;
    }
}
