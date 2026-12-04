// SPDX-License-Identifier: MIT
// What opens over the list, one at a time, as the palette's code describes it (ViewOverlay): the
// actions and the boards (a filter and a list), the preview, the editor, the card that holds back a
// risky command, the permission card, and the settings. As Overlays.swift does on the Mac.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {codeMarkup, fileLines, foundMarkup, shownSize} from './preview.js';
import {SettingsPane} from './settings.js';

const label = (text, style_class, {wrap = false, ...props} = {}) => {
    const l = new St.Label({text: text ?? '', style_class, ...props});
    if (wrap) {
        l.clutter_text.line_wrap = true;
        l.clutter_text.line_wrap_mode = 2; // Pango.WrapMode.WORD_CHAR
        l.clutter_text.ellipsize = 0; // Pango.EllipsizeMode.NONE
    }
    return l;
};

const button = (text, style_class, onClick) => {
    const b = new St.Button({label: text, style_class, can_focus: true, reactive: true});
    b.connect('clicked', () => onClick());
    return b;
};

export const OverlayPane = GObject.registerClass(
class PastilleOverlayPane extends St.BoxLayout {
    /**
     * @param {object} hooks  the palette's host calls, and the shell's services:
     *   setOverlayQuery, choose, closeOverlay, pasteAnyway, openAccessSettings, copyInstead,
     *   thumbnail(path, size), imageSize(path), settingsHooks
     */
    _init(hooks) {
        super._init({style_class: 'pastille-overlay', vertical: true, x_expand: true, y_expand: true, reactive: true});
        this._hooks = hooks;
        this._kind = null;
        this._field = null;
        this.hide();
    }

    /** The field with the keyboard when the overlay has one: its filter or the text being edited. */
    get field() {
        return this._field;
    }

    get kind() {
        return this._kind;
    }

    show(overlay) {
        if (!overlay) {
            this._clear();
            this._kind = null;
            this.hide();
            return;
        }
        const kind = overlay.kind;
        if (kind !== this._kind) {
            this._clear();
            this._kind = kind;
            this._build(overlay);
        }
        this._update(overlay);
        super.show();
    }

    _clear() {
        this.destroy_all_children();
        this._field = null;
        this._list = null;
        this._settings = null;
        this._title = null;
    }

    _build(overlay) {
        this._title = label('', 'pastille-overlay-title');
        this.add_child(this._title);
        switch (overlay.kind) {
        case 'actions':
        case 'boards':
        case 'help': {
            this._field = new St.Entry({style_class: 'pastille-overlay-field', can_focus: true, x_expand: true});
            this._field.clutter_text.connect('text-changed', () => this._hooks.setOverlayQuery(this._field.get_text()));
            this._hooks.watchKeys(this._field.clutter_text);
            this._list = new St.BoxLayout({vertical: true, style_class: 'pastille-choices'});
            const scroll = new St.ScrollView({hscrollbar_policy: St.PolicyType.NEVER, y_expand: true, child: this._list});
            this.add_child(this._field);
            this.add_child(scroll);
            break;
        }
        case 'preview':
            this._keys = label('', 'pastille-keys');
            this._body = new St.BoxLayout({vertical: true, style_class: 'pastille-preview-body'});
            this.add_child(this._keys);
            this.add_child(new St.ScrollView({hscrollbar_policy: St.PolicyType.NEVER, y_expand: true, child: this._body}));
            break;
        // A password (TASK-38): one line, drawn masked; what is typed never comes back from the palette.
        case 'secret':
            this._hint = label('', 'pastille-keys');
            this._field = new St.Entry({style_class: 'pastille-overlay-field', can_focus: true, x_expand: true});
            this._field.clutter_text.password_char = '\u2022';
            this._field.clutter_text.connect('text-changed', () => this._hooks.setOverlayQuery(this._field.get_text()));
            this._hooks.watchKeys(this._field.clutter_text);
            this.add_child(this._field);
            this.add_child(this._hint);
            break;
        case 'edit':
            this._hint = label('', 'pastille-keys');
            this._field = new St.Entry({style_class: 'pastille-edit-field', can_focus: true, x_expand: true, y_expand: true});
            this._field.clutter_text.single_line_mode = false;
            this._field.clutter_text.activatable = false;
            this._field.clutter_text.line_wrap = true;
            this._field.clutter_text.connect('text-changed', () => this._hooks.setOverlayQuery(this._field.get_text()));
            this._hooks.watchKeys(this._field.clutter_text);
            this.add_child(this._field);
            this.add_child(this._hint);
            break;
        case 'access':
        case 'warn':
            this._text = label('', 'pastille-overlay-text', {wrap: true});
            this._note = label('', 'pastille-overlay-note', {wrap: true});
            this._buttons = new St.BoxLayout({style_class: 'pastille-overlay-buttons', x_align: Clutter.ActorAlign.END});
            this.add_child(this._text);
            this.add_child(this._note);
            this.add_child(this._buttons);
            break;
        case 'settings':
            this._settings = new SettingsPane(this._hooks.settingsHooks);
            this.add_child(this._settings);
            break;
        }
    }

    _update(overlay) {
        switch (overlay.kind) {
        case 'actions':
        case 'boards':
        case 'help':
            this._title.text = overlay.title;
            this._field.hint_text = overlay.placeholder;
            if (this._field.get_text() !== overlay.query) this._field.set_text(overlay.query);
            this._list.destroy_all_children();
            overlay.choices.forEach((choice, i) => {
                const row = new St.BoxLayout({x_expand: true});
                row.add_child(label(choice.label, 'pastille-choice-label', {x_expand: true}));
                if (choice.keys) row.add_child(label(choice.keys, 'pastille-keys'));
                const b = new St.Button({child: row, style_class: i === overlay.index ? 'pastille-choice chosen' : 'pastille-choice',
                    x_expand: true, reactive: true, can_focus: false});
                b.connect('clicked', () => this._hooks.choose(i));
                this._list.add_child(b);
            });
            break;
        case 'preview':
            this._title.text = overlay.title;
            this._keys.text = overlay.keys;
            this._body.destroy_all_children();
            for (const actor of this._previewActors(overlay.preview)) this._body.add_child(actor);
            break;
        case 'edit':
            this._title.text = overlay.title;
            this._hint.text = overlay.hint;
            if (this._field.get_text() !== overlay.text) this._field.set_text(overlay.text);
            break;
        case 'secret':
            this._title.text = overlay.title;
            this._hint.text = overlay.hint;
            if (overlay.empty && this._field.get_text() !== '') this._field.set_text('');
            break;
        case 'access':
            this._title.text = overlay.title;
            this._text.text = overlay.text;
            this._note.text = overlay.waiting;
            this._buttons.destroy_all_children();
            this._buttons.add_child(button(overlay.copy, 'pastille-button', () => this._hooks.copyInstead()));
            this._buttons.add_child(button(overlay.open, 'pastille-button default', () => this._hooks.openAccessSettings()));
            break;
        case 'warn':
            this._title.text = overlay.title;
            this._text.text = overlay.text;
            this._note.text = overlay.note;
            this._buttons.destroy_all_children();
            this._buttons.add_child(button(overlay.proceed, 'pastille-button danger', () => this._hooks.pasteAnyway()));
            this._buttons.add_child(button(overlay.cancel, 'pastille-button default', () => this._hooks.closeOverlay()));
            break;
        case 'settings':
            this._title.text = this._hooks.settingsHooks.word('settings.title');
            this._settings.refresh();
            break;
        }
    }

    /** The actors that show a copy by its type, as Overlays.swift shows it. */
    _previewActors(preview) {
        const text = (shown, style_class) => {
            const l = label(shown, style_class, {wrap: true});
            l.clutter_text.selectable = true;
            return l;
        };
        switch (preview.type) {
        case 'text': {
            if (!preview.found) return [text(preview.text, 'pastille-preview-text')];
            const found = text('', 'pastille-preview-text');
            found.clutter_text.set_markup(foundMarkup(preview.text, preview.found));
            return [found];
        }
        case 'code': {
            const code = text('', 'pastille-preview-text mono');
            code.clutter_text.set_markup(codeMarkup(preview.text, preview.marks, preview.found));
            return [code];
        }
        case 'colour': {
            const swatch = new St.Widget({style_class: 'pastille-preview-swatch', height: 120, x_expand: true});
            swatch.set_style(`background-color: ${preview.colour};`);
            return [swatch, text(preview.colour, 'pastille-preview-text mono')];
        }
        case 'link': return [label(preview.site, 'pastille-preview-site'), text(preview.url, 'pastille-preview-text mono')];
        case 'image': {
            const gicon = this._hooks.thumbnail(preview.path);
            return [gicon ? new St.Icon({gicon, icon_size: shownSize(this._hooks.imageSize(preview.path)), style_class: 'pastille-preview-image'})
                : label('…', 'pastille-overlay-note')];
        }
        case 'file': return preview.files.flatMap(file => {
            const [name, where] = fileLines(file);
            return [label(name, 'pastille-preview-site'), text(where, 'pastille-overlay-note')];
        });
        default: throw new Error(`pastille: unknown preview ${preview.type}`);
        }
    }

    /** The settings pane catches a shortcut being typed: every key goes to it then. */
    get capturing() {
        return Boolean(this._settings?.capturing);
    }

    captureKey(event) {
        return this._settings?.captureKey(event) ?? false;
    }
});
