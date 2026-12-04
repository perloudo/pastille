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
import {monitorFor, palettePosition} from './placement.js';

/** The fade on opening and closing, as the shell's own popups: short, and nothing waits for it. */
const FADE_MS = 80;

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
        this._anchor = null;
        this._fromIcon = false;
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._monitorsChanged());

        const searchRow = new St.BoxLayout({style_class: 'pastille-search-row', x_expand: true});
        searchRow.add_child(new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 16, style_class: 'pastille-lens',
            y_align: Clutter.ActorAlign.CENTER}));
        this._search = new St.Entry({style_class: 'pastille-search', can_focus: true, x_expand: true});
        this._search.clutter_text.connect('text-changed', () => {
            if (this._drawing) return;
            this.call(() => this._host.setQuery(this._search.get_text()));
        });
        searchRow.add_child(this._search);
        this.add_child(searchRow);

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

    /**
     * Opens where the person works: on the focused window's monitor (or the pointer's), under
     * `anchor` (the top bar icon's box) when it is on that monitor. Opened by a click on the icon, it
     * hangs under the icon.
     */
    open(anchor, {fromIcon = false} = {}) {
        if (this.isOpen) return;
        this._anchor = anchor;
        this._fromIcon = fromIcon;
        this._place();
        // A short fade in: the palette is there and takes the keys from the start (TASK-12). The shell's
        // ease follows the Animations switch: off, there is no fade.
        this.remove_transition('opacity');
        this.opacity = 0;
        this.show();
        this.ease({opacity: 255, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this.isOpen = true;
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        if (this._grab.get_seat_state() === Clutter.GrabState.NONE) {
            // Another grab holds the keyboard (a menu, the lock screen): the palette does not open.
            this._log('warn', 'the keyboard is held elsewhere: the palette does not open');
            Main.popModal(this._grab);
            this._grab = null;
            this.remove_transition('opacity');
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
        // The keyboard is given back at once; only the picture fades out.
        this.ease({opacity: 0, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => { if (!this.isOpen) this.hide(); }});
        this.emit('closed');
    }

    /** Lets the rows and the overlay's widgets go while the palette stays closed; opening draws them again. */
    release() {
        if (this.isOpen) return;
        this._list.release();
        this._overlay.show(null);
    }

    _place() {
        const {layoutManager} = Main;
        const {monitors} = layoutManager;
        if (!monitors.length) return;
        const index = this._fromIcon && this._anchor
            ? monitorFor(monitors.length, layoutManager.findIndexForActor(Main.panel), layoutManager.primaryIndex)
            : monitorFor(monitors.length, global.display.focus_window?.get_monitor(), global.display.get_current_monitor());
        const area = layoutManager.getWorkAreaForMonitor(index);
        const {x, y} = palettePosition(monitors[index], area, WIDTH, HEIGHT, this._anchor);
        this.set_position(x, y);
    }

    /** A monitor plugged in or out while the palette is open: it moves to where it can be seen. */
    _monitorsChanged() {
        if (this.isOpen) this._place();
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
        this._list.show(vm.rows, vm.rowsFrom, vm.rowCount, vm.sectionRows, vm.focusRow, this._followFocus);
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
        if (press.key === 'Tab' && this._overlay.moveFocus(press.shift)) return Clutter.EVENT_STOP;
        if (press.key === 'ArrowUp' || press.key === 'ArrowDown') this._followFocus = true;
        const handled = this.call(() => this._host.key(press, where));
        return handled ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    /** Closes and goes, with every widget. */
    dispose() {
        Main.layoutManager.disconnect(this._monitorsId);
        this.close();
        Main.layoutManager.removeChrome(this);
        this.destroy();
    }
});
