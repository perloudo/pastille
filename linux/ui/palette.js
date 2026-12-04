// SPDX-License-Identifier: MIT
// The palette on screen, drawn with GNOME Shell's own widgets from what the palette's code
// describes (host.view()), as Palette.swift draws it with AppKit: the search field, the filters,
// the tabs, the list, the status line and what opens over the list. It takes the keyboard while it
// is open and gives it back on closing, so the app in front never loses the focus.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {RowList} from './list.js';
import {put} from './rowcells.js';
import {OverlayPane} from './overlays.js';
import {pressOf} from './keys.js';
import {lines} from './lines.js';

/** The palette's size, the web palette's and the Mac one's. */
export const WIDTH = 360;
export const HEIGHT = 480;

export const Palette = GObject.registerClass({
    Signals: {'closed': {}},
}, class PastillePalette extends St.BoxLayout {
    /**
     * @param {object} deps
     * @param {object} deps.host  the palette's code (PastilleHost)
     * @param {(path: string, size: number) => Gio.Icon|null} deps.thumbnail
     * @param {(path: string) => {width: number, height: number}|null} deps.imageSize  known once its thumbnail is
     * @param {object} deps.settingsHooks
     * @param {(level: string, message: string) => void} deps.log
     */
    _init({host, thumbnail, imageSize, settingsHooks, log}) {
        super._init({style_class: 'pastille-palette', vertical: true, reactive: true, width: WIDTH, height: HEIGHT,
            visible: false});
        this._host = host;
        this._log = log;
        this._grab = null;
        this._renderId = 0;
        /** What was drawn last of the parts made again only when they change (_changed). */
        this._drawn = {};
        this._followFocus = false;
        this.isOpen = false;

        // Accessibility → High Contrast, followed as it changes: the stylesheet's .high-contrast rules.
        const settings = St.Settings.get();
        const followContrast = () => {
            if (settings.high_contrast) this.add_style_class_name('high-contrast');
            else this.remove_style_class_name('high-contrast');
        };
        const contrastId = settings.connect('notify::high-contrast', followContrast);
        this.connect('destroy', () => settings.disconnect(contrastId));
        followContrast();

        const searchRow = new St.BoxLayout({style_class: 'pastille-search-row', x_expand: true});
        searchRow.add_child(new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 16, style_class: 'pastille-lens',
            y_align: Clutter.ActorAlign.CENTER}));
        this._search = new St.Entry({style_class: 'pastille-search', can_focus: true, x_expand: true});
        this._search.clutter_text.connect('text-changed', () => {
            if (this._drawing) return;
            this.call(() => this._host.setQuery(this._search.get_text()));
        });
        searchRow.add_child(this._search);
        // While a copy is dragged, the boards to drop it on cover the search row (TASK-16): the
        // list under them stays where it was, so its rows stay where the pointer found them.
        this._dropBar = new St.BoxLayout({style_class: 'pastille-drop-bar', x_expand: true, visible: false,
            y_align: Clutter.ActorAlign.FILL});
        const top = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        top.add_child(searchRow);
        top.add_child(this._dropBar);
        this.add_child(top);
        /** What a dragged row can do, from the last drawing. */
        this._drag = {boards: [], reorder: false};

        this._chips = new St.BoxLayout({style_class: 'pastille-chips'});
        this._tabs = new St.BoxLayout({style_class: 'pastille-tabs'});
        this._boardBar = new St.BoxLayout({style_class: 'pastille-board-bar', x_expand: true});
        this._snippet = new St.Entry({style_class: 'pastille-snippet', can_focus: true, x_expand: true});
        this._snippet.clutter_text.connect('activate', () => {
            const text = this._snippet.get_text();
            if (!text.trim()) return;
            this._snippet.set_text('');
            this.call(() => this._host.addSnippet(text));
        });
        const head = new St.BoxLayout({vertical: true, style_class: 'pastille-head', x_expand: true});
        head.add_child(this._chips);
        head.add_child(this._tabs);
        head.add_child(this._boardBar);
        this.add_child(head);

        const middle = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true});
        this._list = new RowList({
            onHover: i => this.call(() => this._host.hover(i)),
            onClick: (i, shift, ctrl) => this.call(() => this._host.click(i, shift, ctrl)),
            onDragStart: () => this._dragStart(),
            onDragMove: (x, y) => this._dragMove(x, y),
            onDrop: (i, x, y) => this._drop(i, x, y),
            rowsAt: (from, count) => this.call(() => JSON.parse(this._host.rows(from, count))) ?? [],
            thumbnail,
        });
        this._empty = new St.Label({style_class: 'pastille-empty', x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER, visible: false});
        this._empty.clutter_text.line_wrap = true;
        this._overlay = new OverlayPane({
            setOverlayQuery: text => this.call(() => this._host.setOverlayQuery(text)),
            choose: i => this.call(() => this._host.choose(i)),
            closeOverlay: () => this.call(() => this._host.closeOverlay()),
            pasteAnyway: () => this.call(() => this._host.pasteAnyway()),
            openAccessSettings: () => this.call(() => this._host.openAccessSettings()),
            copyInstead: () => this.call(() => this._host.copyInstead()),
            thumbnail,
            imageSize,
            settingsHooks,
            watchKeys: actor => this.watchKeys(actor),
        });
        middle.add_child(this._list);
        middle.add_child(this._empty);
        middle.add_child(this._overlay);
        this.add_child(middle);

        const foot = new St.BoxLayout({style_class: 'pastille-foot', x_expand: true});
        this._status = new St.Label({style_class: 'pastille-status', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._status.clutter_text.ellipsize = 3;
        this._actions = new St.Button({style_class: 'pastille-actions', can_focus: false, reactive: true});
        this._actions.connect('clicked', () => this.call(() => this._host.openActions()));
        foot.add_child(this._status);
        foot.add_child(this._actions);
        this.add_child(foot);

        // Keys: each field hands them to the palette's routing before it types them (a handler of
        // key-press-event runs before the text's own), and what reaches the palette from its
        // buttons does the same. A click outside closes the palette.
        this.watchKeys(this._search.clutter_text);
        this.watchKeys(this._snippet.clutter_text);
        this.connect('key-press-event', (_actor, event) => this._key(event));
        this.connect('captured-event', (_actor, event) => this._pointer(event));
        Main.layoutManager.addTopChrome(this);
    }

    /** Runs a call into the palette's code; an error closes nothing and reaches the journal. */
    call(fn) {
        try {
            return fn();
        } catch (e) {
            this._log('error', `palette: ${e?.stack ?? e}`);
            return undefined;
        }
    }

    // ── Opening and closing ──────────────────────────────────────────────

    /** Opens under `anchor` (the panel icon's box), on the primary monitor. */
    open(anchor) {
        if (this.isOpen) return;
        this._place(anchor);
        this.show();
        this.isOpen = true;
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        if (this._grab.get_seat_state() === Clutter.GrabState.NONE) {
            // Another grab holds the keyboard (a menu, the lock screen): the palette does not open.
            this._log('warn', 'the keyboard is held elsewhere: the palette does not open');
            Main.popModal(this._grab);
            this._grab = null;
            this.hide();
            this.isOpen = false;
            return;
        }
        this.call(() => this._host.emit('opened', JSON.stringify({at: Date.now()})));
        this.render();
        this._search.grab_key_focus();
    }

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        if (this._renderId) {
            GLib.source_remove(this._renderId);
            this._renderId = 0;
        }
        if (this._grab) Main.popModal(this._grab);
        this._grab = null;
        this._list.cancelDrag();
        this._endDrag();
        this.hide();
        this.emit('closed');
    }

    /** Lets the rows and the overlay's widgets go while the palette stays closed; opening draws them again. */
    release() {
        if (this.isOpen) return;
        this._list.release();
        this._overlay.show(null);
    }

    _place(anchor) {
        const monitor = Main.layoutManager.primaryMonitor;
        const panelBottom = Main.panel.get_transformed_position()[1] + Main.panel.height;
        let x = monitor.x + (monitor.width - WIDTH) / 2;
        if (anchor) x = Math.min(Math.max(anchor.x + anchor.width / 2 - WIDTH / 2, monitor.x + 6), monitor.x + monitor.width - WIDTH - 6);
        this.set_position(Math.round(x), Math.round(Math.max(panelBottom, monitor.y) + 6));
    }

    // ── Drawing ──────────────────────────────────────────────────────────

    /** Draws again once the current change is complete; a closed palette is not drawn. */
    setNeedsRender() {
        if (!this.isOpen || this._renderId) return;
        this._renderId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._renderId = 0;
            this.render();
            return GLib.SOURCE_REMOVE;
        });
    }

    render() {
        if (!this.isOpen) return;
        const vm = this._viewModel();
        if (vm) this._draw(vm);
    }

    /** What the palette's code says to draw: the rows in sight and a page around them. */
    _viewModel() {
        const [from, count] = this._list.wantedRows();
        return this.call(() => JSON.parse(this._host.view(from, count)));
    }

    _draw(vm) {
        this._drawing = true;
        try {
            this._search.hint_text = vm.placeholder;
            if (this._search.get_text() !== vm.query) this._search.set_text(vm.query);
        } finally {
            this._drawing = false;
        }
        // Filters, tabs and boards are made again only when they change, not at every key.
        if (this._changed('chips', vm.chips)) this._drawChips(vm.chips);
        if (this._changed('tabs', [vm.tabs, vm.tab])) this._drawTabs(vm.tabs, vm.tab);
        if (this._changed('board', vm.board)) this._drawBoard(vm.board);
        this._drag = vm.drag ?? this._drag;
        this._list.show(vm.rows, vm.rowsFrom, vm.rowCount, vm.sectionRows, vm.focusRow, this._followFocus, vm.compact);
        this._followFocus = false;
        // A text or a style set again is laid out again: each is set only when it changes.
        put(this._empty, 'visible', Boolean(vm.empty) && !vm.overlay);
        put(this._empty, 'text', vm.empty ? `${vm.empty.title}\n${vm.empty.text}` : '');
        put(this._status, 'text', vm.status);
        put(this._status, 'style_class', vm.flash ? 'pastille-status flash' : 'pastille-status');
        put(this._actions, 'label', `${vm.actionsKeys}  ${vm.actionsLabel}`);
        put(this._list, 'visible', !vm.overlay);
        this._overlay.show(vm.overlay);
        this._placeKeyboard(vm);
    }

    /** The keyboard goes where the palette's state says: an overlay's field, else the search. */
    _placeKeyboard(vm) {
        const focus = global.stage.get_key_focus();
        const inSnippet = focus === this._snippet.clutter_text;
        if (vm.overlay && this._overlay.field) {
            if (focus !== this._overlay.field.clutter_text) this._overlay.field.grab_key_focus();
        } else if (!vm.overlay && !inSnippet && focus !== this._search.clutter_text) {
            this._search.grab_key_focus();
        } else if (vm.overlay && !this._overlay.field && !this.contains(focus)) {
            this.grab_key_focus();
        }
    }

    /** Whether `value` differs from the one drawn last under `name`; remembers it. */
    _changed(name, value) {
        const key = JSON.stringify(value ?? null);
        if (this._drawn[name] === key) return false;
        this._drawn[name] = key;
        return true;
    }

    _drawChips(chips) {
        this._chips.destroy_all_children();
        this._chips.visible = chips.length > 0;
        for (const chip of chips) {
            const b = new St.Button({label: `${chip.token}  ×`, style_class: 'pastille-chip', can_focus: false});
            b.connect('clicked', () => this.call(() => this._host.setQuery(chip.without)));
            this._chips.add_child(b);
        }
    }

    _drawTabs(tabs, active) {
        this._tabs.destroy_all_children();
        for (const tab of tabs) {
            const b = new St.Button({label: tab.label, can_focus: false,
                style_class: tab.id === active ? 'pastille-tab active' : 'pastille-tab'});
            b.connect('clicked', () => this.call(() => this._host.setTab(tab.id)));
            this._tabs.add_child(b);
        }
    }

    // ── Dragging a copy (TASK-16) ────────────────────────────────────────

    /** A row is dragged: the boards it can be dropped on show over the search row. */
    _dragStart() {
        this._dropBar.destroy_all_children();
        for (const b of this._drag.boards) {
            const button = new St.Button({label: b.label, style_class: 'pastille-drop-board', can_focus: false});
            button._pastilleBoard = b.id;
            this._dropBar.add_child(button);
        }
        this._dropBar.visible = this._drag.boards.length > 0;
    }

    /** The board under (x, y) on the stage, while the boards show. */
    _boardAt(x, y) {
        if (!this._dropBar.visible) return null;
        return this._dropBar.get_children().find(b => {
            const [bx, by] = b.get_transformed_position();
            return x >= bx && x < bx + b.width && y >= by && y < by + b.height;
        }) ?? null;
    }

    _dragMove(x, y) {
        const over = this._boardAt(x, y);
        for (const b of this._dropBar.get_children())
            put(b, 'style_class', b === over ? 'pastille-drop-board over' : 'pastille-drop-board');
    }

    /** Let go on a board: pinned there. Let go on a row of a whole board: moved to its place. */
    _drop(index, x, y) {
        const board = this._boardAt(x, y);
        const to = board || !this._drag.reorder ? -1 : this._list.indexAt(x, y);
        this._endDrag();
        if (board) this.call(() => this._host.pinToBoard(index, board._pastilleBoard));
        else if (to >= 0 && to !== index) this.call(() => this._host.moveInBoard(index, to));
    }

    _endDrag() {
        this._dropBar.visible = false;
        this._dropBar.destroy_all_children();
    }

    _drawBoard(board) {
        const snippetHadFocus = global.stage.get_key_focus() === this._snippet.clutter_text;
        this._snippet.get_parent()?.remove_child(this._snippet);
        this._boardBar.destroy_all_children();
        this._boardBar.visible = Boolean(board);
        if (!board) return;
        // The boards go on as many lines as they need.
        const buttons = board.boards.map(b => {
            const button = new St.Button({label: b.label, can_focus: false,
                style_class: b.id === board.active ? 'pastille-board active' : 'pastille-board'});
            button.connect('clicked', () => this.call(() => this._host.setBoard(b.id)));
            return button;
        });
        const add = new St.Button({label: '+', style_class: 'pastille-board', can_focus: false,
            accessible_name: board.newLabel});
        add.connect('clicked', () => this.call(() => this._host.newBoard()));
        const names = lines([...buttons, add], 4, 'pastille-boards');
        const row = new St.BoxLayout({vertical: true, x_expand: true});
        row.add_child(names);
        if (board.saved) {
            row.add_child(new St.Label({text: board.saved, style_class: 'pastille-saved'}));
        } else {
            this._snippet.hint_text = board.snippetPlaceholder;
            row.add_child(this._snippet);
            if (snippetHadFocus) this._snippet.grab_key_focus();
        }
        this._boardBar.add_child(row);
        if (board.keys) this._boardBar.add_child(new St.Label({text: board.keys, style_class: 'pastille-keys',
            y_align: Clutter.ActorAlign.START}));
    }

    // ── Keys ─────────────────────────────────────────────────────────────

    /** Hands the keys typed in `actor` (a field's text) to the palette before the field has them. */
    watchKeys(actor) {
        actor.connect('key-press-event', (_actor, event) => this._key(event));
    }

    _pointer(event) {
        const type = event.type();
        if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN) return Clutter.EVENT_PROPAGATE;
        // A click outside the palette closes it.
        const [x, y] = event.get_coords();
        const [px, py] = this.get_transformed_position();
        if (x < px || y < py || x > px + this.width || y > py + this.height) this.close();
        return Clutter.EVENT_PROPAGATE;
    }

    _key(event) {
        // A key a field let through reaches the palette too: it is routed once.
        const stamp = `${event.get_time()}:${event.get_key_symbol()}`;
        if (stamp === this._lastKey) return Clutter.EVENT_PROPAGATE;
        this._lastKey = stamp;
        if (this._overlay.capturing) return this._overlay.captureKey(event) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        const press = pressOf(event);
        if (!press.key) return Clutter.EVENT_PROPAGATE;
        const focus = global.stage.get_key_focus();
        const text = this._search.clutter_text;
        const selection = focus === text ? text.get_selection() ?? '' : '';
        const where = {
            typingElsewhere: focus === this._snippet.clutter_text,
            queryTextSelected: selection.length > 0,
            queryAllSelected: selection.length > 0 && selection === this._search.get_text(),
        };
        if (press.key === 'ArrowUp' || press.key === 'ArrowDown') this._followFocus = true;
        const handled = this.call(() => this._host.key(press, where));
        return handled ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    /** Closes and goes, with every widget. */
    dispose() {
        this.close();
        Main.layoutManager.removeChrome(this);
        this.destroy();
    }
});
