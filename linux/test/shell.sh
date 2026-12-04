#!/usr/bin/env bash
# The extension in a real GNOME Shell, headless and thrown away: its own D-Bus session, home,
# keyring and Wayland display, so the session you work in is never touched. A GTK 4 app stands in
# for the app you paste into. Checks: the extension starts, records a copy made in that app, opens
# the palette with its shortcut, and Enter pastes the copy into the app (a native Wayland app).
#   linux/test/shell.sh            (builds first; needs gnome-shell, gnome-keyring, gjs, GTK 4)
set -euo pipefail
cd "$(dirname "$0")/../.."

UUID=pastille@perloudo.github.io
HELPER=pastille-test-helper@perloudo.github.io

if [[ "${PASTILLE_IN_SESSION:-}" != 1 ]]; then
    linux/build.sh >/dev/null
    # Everything the test session starts, the bus and the services it activates included,
    # inherits this throwaway home: nothing reaches your own settings, keyring or files.
    ROOT="$(mktemp -d "${TMPDIR:-/tmp}/pastille-shell-XXXXXX")"
    export PASTILLE_ROOT="$ROOT" HOME="$ROOT/home" XDG_DATA_HOME="$ROOT/home/.local/share"
    export XDG_CONFIG_HOME="$ROOT/home/.config" XDG_CACHE_HOME="$ROOT/home/.cache" XDG_RUNTIME_DIR="$ROOT/run"
    export XDG_STATE_HOME="$ROOT/home/.local/state" GSETTINGS_BACKEND=keyfile
    export XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland
    unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS GNOME_KEYRING_CONTROL SSH_AUTH_SOCK XDG_SESSION_ID
    mkdir -p "$XDG_DATA_HOME/gnome-shell/extensions" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$XDG_STATE_HOME"
    chmod 700 "$XDG_RUNTIME_DIR"
    export PASTILLE_IN_SESSION=1
    status=0
    dbus-run-session -- "$0" "$@" || status=$?
    # Removed once the session's bus and every service it started are gone: some (the keyring,
    # the document portal) still write a moment after the bus, so a few passes.
    if [[ "${KEEP:-}" == 1 ]]; then echo "# kept $ROOT"
    else for _ in 1 2 3 4 5; do rm -rf "$ROOT"; sleep 1; [[ -e "$ROOT" ]] || break; done; fi
    exit "$status"
fi

ROOT="$PASTILLE_ROOT"
# A last check before anything is written: this must be the throwaway home, and settings must go
# to a file in it, never to dconf.
if [[ "$HOME" != "$ROOT/home" || "$GSETTINGS_BACKEND" != keyfile || "$ROOT" != /tmp/* && "$ROOT" != "${TMPDIR:-/tmp}"/* ]]; then
    echo "not ok - the test session is not isolated (HOME=$HOME); stopping before writing anything" >&2
    exit 1
fi
DISPLAY_NAME=pastille-test
LOG="$ROOT/shell.log"
OUT="$ROOT/target.txt"
PIDS=()
cleanup() {
    for pid in "${PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
    wait 2>/dev/null || true
}
trap cleanup EXIT

failures=0
ok() { echo "ok - $1"; }
fail() { echo "not ok - $1${2:+: $2}"; failures=$((failures + 1)); }

# A Pastille of before, installed as an app: running, opening at login, with a GNOME shortcut.
OLD_BIN="$HOME/.local/bin/pastille"
mkdir -p "$(dirname "$OLD_BIN")" "$XDG_CONFIG_HOME/autostart"
cp "$(command -v sleep)" "$OLD_BIN"
"$OLD_BIN" 300 &
OLD_PID=$!
printf '[Desktop Entry]\nType=Application\nName=Pastille\nExec=%s --hidden\n' "$OLD_BIN" > "$XDG_CONFIG_HOME/autostart/io.github.perloudo.pastille.desktop"
OLD_PATH=/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/pastille/
gsettings set org.gnome.settings-daemon.plugins.media-keys custom-keybindings "['/x/custom0/', '$OLD_PATH']"
gsettings set "org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:$OLD_PATH" binding '<Control>p'

PASTILLE_SKIP_NPM=1 scripts/install-linux.sh >"$ROOT/install.log" 2>&1 || { fail 'install failed' "$(cat "$ROOT/install.log")"; exit 1; }
sleep 0.3
if ! kill -0 "$OLD_PID" 2>/dev/null && [[ ! -e "$OLD_BIN" && ! -e "$XDG_CONFIG_HOME/autostart/io.github.perloudo.pastille.desktop" ]]
then ok 'the former app was stopped and removed'; else fail 'the former app is still there'; fi
if [[ "$(gsettings get org.gnome.settings-daemon.plugins.media-keys custom-keybindings)" == "['/x/custom0/']" ]]
then ok 'its GNOME shortcut is gone, the others stay'; else fail 'shortcuts' "$(gsettings get org.gnome.settings-daemon.plugins.media-keys custom-keybindings)"; fi
if [[ -f "$XDG_DATA_HOME/gnome-shell/extensions/$UUID/engine.js" ]]; then ok 'the extension is installed'; else fail 'the extension is not installed'; fi
cp -r linux/test/helper "$XDG_DATA_HOME/gnome-shell/extensions/$HELPER"
# The opening guard times main's extension in place of this one (scripts/linux-check.sh).
if [[ -n "${OPENING_GUARD_BUILD:-}" ]]; then
    rm -rf "$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
    cp -r "$OPENING_GUARD_BUILD" "$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
fi
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$HELPER', '$UUID']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
[[ -f "$XDG_CONFIG_HOME/glib-2.0/settings/keyfile" ]] || { echo 'not ok - settings did not go to the test keyfile' >&2; exit 1; }

# A keyring of its own, unlocked, as a session's is after login.
eval "$(printf 'test' | gnome-keyring-daemon --unlock --components=secrets --daemonize)"
export GNOME_KEYRING_CONTROL

gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 --wayland-display "$DISPLAY_NAME" >"$LOG" 2>&1 &
PIDS+=($!)


# Runs JavaScript in the test shell; prints what it returns (a JSON string).
ev() {
    local reply
    reply="$(gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1" 2>/dev/null)" || return 1
    [[ "$reply" == "(true, "* ]] || { echo "$reply" >&2; return 1; }
    reply="${reply#(true, \'}"
    printf '%s\n' "${reply%\')}"
}
# Waits until `ev "$1"` prints "true", for up to $2 tenths of a second.
until_true() {
    for _ in $(seq "${2:-100}"); do
        [[ "$(ev "$1" 2>/dev/null || true)" == true ]] && return 0
        sleep 0.1
    done
    return 1
}
EXT="Main.extensionManager.lookup('$UUID')"
# With SHOTS=<folder>, saves what the palette looks like at a step: shot <name>.
shot() {
    [[ -n "${SHOTS:-}" ]] || return 0
    mkdir -p "$SHOTS"
    ev "(() => { const p = $STATE._palette; const [x, y] = p.get_transformed_position(); const f = imports.gi.Gio.File.new_for_path('$SHOTS/$1.png'); const s = f.replace(null, false, 0, null); new imports.gi.Shell.Screenshot().screenshot_area(Math.round(x), Math.round(y), Math.round(p.width), Math.round(p.height), s, (o, r) => { o.screenshot_area_finish(r); s.close(null); }); return true; })()" >/dev/null || true
    sleep 0.5
}
# Presses keys on a virtual keyboard of the test shell, as a person would: press Control_L v
# holds Control, types v, lets both go.
press() {
    local keys
    keys="$(printf "'%s'," "$@")"
    ev "(() => { const C = imports.gi.Clutter; const k = globalThis.__pastilleTestKeyboard ??= C.get_default_backend().get_default_seat().create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE); let t = GLib.get_monotonic_time(); const keys = [${keys%,}].map(n => C['KEY_' + n]); if (keys.some(key => key === undefined)) throw new Error('unknown key'); for (const key of keys) k.notify_keyval(t += 1000, key, C.KeyState.PRESSED); for (const key of keys.reverse()) k.notify_keyval(t += 1000, key, C.KeyState.RELEASED); return true; })()" >/dev/null
}
# Types keys one after the other in a single turn of the shell, faster than it draws.
type_fast() {
    local keys
    keys="$(printf "'%s'," "$@")"
    ev "(() => { const C = imports.gi.Clutter; const k = globalThis.__pastilleTestKeyboard; let t = GLib.get_monotonic_time(); for (const name of [${keys%,}]) { const key = C['KEY_' + name]; if (key === undefined) throw new Error('unknown key ' + name); k.notify_keyval(t += 1000, key, C.KeyState.PRESSED); k.notify_keyval(t += 1000, key, C.KeyState.RELEASED); } return true; })()" >/dev/null
}
STATE="$EXT?.stateObj"

if until_true "global.context.unsafe_mode === true" 300; then ok 'a headless GNOME Shell runs, with the test helper'
else fail 'the test shell did not start'; tail -30 "$LOG"; exit 1; fi
ev "Main.overview.hide(); true" >/dev/null
# The virtual keyboard the tests type on, made once: a new device may miss its first keys.
press Shift_L

if until_true "Boolean($STATE?._host && $STATE?._palette)" 100; then ok 'the extension started'
else fail 'the extension did not start' "$(ev "JSON.stringify($EXT?.error ?? null)")"; grep -i pastille "$LOG" | tail -20; exit 1; fi

# One turn of the opening guard (benchmarks/, opening-guard): the extension in place, on 10,000
# copies its store's class reads from memory, prints `opening-guard <OPENING_GUARD_SIDE> <ms>`, the
# median of 20 cold openings (the palette let go before each, as the app does after a while), from
# open() to the palette painted. OPENING_GUARD_DELAY_MS adds that much to each.
if [[ -n "${OPENING_GUARD_SIDE:-}" ]]; then
    ev "(() => { const now = Date.now(); const items = []; for (let i = 0; i < 10000; i++) items.push({id: 'b' + i, kind: 'text', hash: 'h' + i, createdAt: now - i * 420000, app: {name: 'Mail', bundle: 'mail'}, text: 'Copie numéro ' + i + ', un texte de taille moyenne pour ressembler à un vrai historique, éàü.'}); const json = JSON.stringify({items, boards: [{id: 'favoris', name: 'Favoris', items: []}]}); const store = Object.getPrototypeOf($STATE._backend.store); store.loadState = async () => json; store.saveState = async () => {}; $STATE.disable(); $STATE.enable(); return true; })()" >/dev/null ||
        { fail 'the extension did not start again on 10,000 copies' "$(tail -5 "$LOG")"; exit 1; }
    until_true "JSON.parse($STATE._host.view(0, 1)).rowCount >= 10000" 600 ||
        { fail 'the history of 10,000 copies did not load' "$(tail -5 "$LOG")"; exit 1; }
    ms="$(ev "(() => {
        const p = $STATE._palette;
        const ms = [];
        for (let run = 0; run < 23; run++) {
            p.release();
            const t = GLib.get_monotonic_time();
            p.open(null);
            p.allocate(p.get_allocation_box());
            const [x, y] = p.get_transformed_position();
            global.stage.paint_to_content(new imports.gi.Mtk.Rectangle({x: Math.round(x), y: Math.round(y), width: Math.round(p.width), height: Math.round(p.height)}), 1, imports.gi.Clutter.PaintFlag.NO_CURSORS);
            if (${OPENING_GUARD_DELAY_MS:-0} > 0) GLib.usleep(${OPENING_GUARD_DELAY_MS:-0} * 1000);
            if (run >= 3) ms.push((GLib.get_monotonic_time() - t) / 1000);
            p.close();
        }
        ms.sort((a, b) => a - b);
        return ms[10].toFixed(2);
    })()" | tr -d "'\"")"
    [[ "$ms" =~ ^[0-9.]+$ ]] || { fail 'no opening timed' "$ms"; exit 1; }
    echo "opening-guard $OPENING_GUARD_SIDE $ms"
    exit "$failures"
fi

# With BENCH=1, a measurement instead of the checks: a person typing "185" key by key on a history
# of 1,000 copies (the Mac bench's), each key split into the engine (setQuery), the view (host.view),
# the drawing (the palette's widgets) and the display (layout and paint of the palette). Prints the
# median and the slowest of 16 runs, in ms, and the whole key. The same on 10,000 copies, then the
# opening, as the Mac's budget test times it (PaletteBudgetTests.swift): from open() to the palette
# painted, p50 and p95 of 20.
if [[ "${BENCH:-}" == 1 ]]; then
    ev "(() => { const b = $STATE._backend; const now = Date.now(); for (let i = 999; i >= 0; i--) { const text = 'Copie numéro ' + i + ', un texte de taille moyenne pour ressembler à un vrai historique, éàü.'; b.waiting.push({kind: 'text', text, hash: GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1), copiedAt: now - i * 420000, app: {name: 'Mail', bundle: 'mail'}}); } b.emit('clips'); return true; })()" >/dev/null
    until_true "JSON.parse($STATE._host.view(0, 1)).rowCount >= 1000" 200 || { fail 'the history did not fill'; exit 1; }
    # Each key typed on the open palette, on a history of $1 copies.
    typing() {
        ev "$STATE._palette.open(null); true" >/dev/null
        until_true "$STATE._palette.isOpen" 30 || { fail 'the palette did not open'; exit 1; }
        sleep 1
        for query in 1 18 185 '185 '; do
            result="$(ev "(() => {
                const p = $STATE._palette, h = $STATE._host;
                const display = () => {
                    p.allocate(p.get_allocation_box());
                    const [x, y] = p.get_transformed_position();
                    global.stage.paint_to_content(new imports.gi.Mtk.Rectangle({x: Math.round(x), y: Math.round(y), width: Math.round(p.width), height: Math.round(p.height)}), 1, imports.gi.Clutter.PaintFlag.NO_CURSORS);
                };
                const steps = {engine: [], view: [], draw: [], display: [], key: []};
                for (let run = 0; run < 16; run++) {
                    h.setQuery(''); p.render(); display();
                    let t = GLib.get_monotonic_time();
                    const typed = t;
                    const lap = () => { const now = GLib.get_monotonic_time(); const ms = (now - t) / 1000; t = now; return ms; };
                    h.setQuery('$query'); steps.engine.push(lap());
                    const vm = p._viewModel(); steps.view.push(lap());
                    p._draw(vm); steps.draw.push(lap());
                    display(); steps.display.push(lap());
                    steps.key.push((t - typed) / 1000);
                }
                h.setQuery(''); p.render();
                return Object.entries(steps).map(([name, ms]) => { ms.sort((a, b) => a - b); return name + ' ' + ms[8].toFixed(2) + ' / ' + ms[15].toFixed(2); }).join(', ');
            })()" | tr -d "'\"")"
            echo "# bench $1 copies, typed \"$query\": $result"
        done
        ev "$STATE._palette.close(); true" >/dev/null || { fail 'the palette did not close' "$(tail -5 "$LOG")"; exit 1; }
    }
    typing 1000
    # Copies arrive one by one into a history of 1,000 at most (core/src/model.js): 10,000, as the
    # Mac's budget test loads them, come from a saved history. The store's class reads this one
    # instead of the disk, and saves nothing, while the extension starts again.
    ev "(() => { const now = Date.now(); const items = []; for (let i = 0; i < 10000; i++) items.push({id: 'b' + i, kind: 'text', hash: 'h' + i, createdAt: now - i * 420000, app: {name: 'Mail', bundle: 'mail'}, text: 'Copie numéro ' + i + ', un texte de taille moyenne pour ressembler à un vrai historique, éàü.'}); const json = JSON.stringify({items, boards: [{id: 'favoris', name: 'Favoris', items: []}]}); const store = Object.getPrototypeOf($STATE._backend.store); store.loadState = async () => json; store.saveState = async () => {}; $STATE.disable(); $STATE.enable(); return true; })()" >/dev/null ||
        { fail 'the extension did not start again on 10,000 copies' "$(tail -5 "$LOG")"; exit 1; }
    until_true "JSON.parse($STATE._host.view(0, 1)).rowCount >= 10000" 600 ||
        { fail 'the history of 10,000 copies did not load' "$(grep 'pastille:' "$LOG" | tail -5)"; exit 1; }
    typing 10000
    # Warm: closed and opened again at once, as a person does all day. Cold: after the palette let its
    # rows and widgets go (extension.js, a moment after closing).
    for kind in warm cold; do
        result="$(ev "(() => {
            const p = $STATE._palette;
            const ms = [];
            for (let run = 0; run < 20; run++) {
                if ('$kind' === 'cold') p.release();
                const t = GLib.get_monotonic_time();
                p.open(null);
                p.allocate(p.get_allocation_box());
                const [x, y] = p.get_transformed_position();
                global.stage.paint_to_content(new imports.gi.Mtk.Rectangle({x: Math.round(x), y: Math.round(y), width: Math.round(p.width), height: Math.round(p.height)}), 1, imports.gi.Clutter.PaintFlag.NO_CURSORS);
                ms.push((GLib.get_monotonic_time() - t) / 1000);
                p.close();
            }
            ms.sort((a, b) => a - b);
            return ms[10].toFixed(1) + ' / ' + ms[Math.round(19 * 0.95)].toFixed(1);
        })()" | tr -d "'\"")"
        echo "# bench 10000 copies, $kind opening (p50 / p95 ms): $result"
    done
    # Errors count as in the checks. Clutter may warn that an actor "needs an allocation": the bench
    # paints out of the frame clock's cycle, which a real key never does.
    errors="$(grep -v '^DING:' "$LOG" | grep -c 'JS ERROR\|pastille: .*[Ee]rror' || true)"
    [[ "$errors" == 0 ]] || { fail "$errors errors in the shell log"; grep -v '^DING:' "$LOG" | grep -A3 'JS ERROR\|pastille: .*[Ee]rror' | head; }
    exit "$failures"
fi

if until_true "$STATE._backend.store.sealer.hasKey === true" 50; then ok 'the history key was created in the keyring'
else fail 'no history key'; fi

WAYLAND_DISPLAY="$DISPLAY_NAME" GDK_BACKEND=wayland gjs -m linux/test/target-app.js "$OUT" >"$ROOT/target.log" 2>&1 &
PIDS+=($!)
TARGET="global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === 'pastille.testtarget')"
if until_true "Boolean($TARGET)" 150; then
    # As a click on it would: a new window does not always take the focus in a shell nobody uses.
    ev "Main.activateWindow($TARGET); true" >/dev/null || true
fi
if until_true "global.display.focus_window?.get_wm_class() === 'pastille.testtarget'" 50; then ok 'a Wayland app has the focus'
else fail 'the target app did not get the focus' "windows: $(ev "JSON.stringify(global.get_window_actors().map(a => a.meta_window.get_wm_class()))" || true) $(cat "$ROOT/target.log")"; fi

# A copy made in that app (a selection source of the test, as an app's would be).
ev "global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('text/plain;charset=utf-8', new GLib.Bytes(new TextEncoder().encode('hello from a copy')))); true" >/dev/null
if until_true "JSON.parse($STATE._host.view()).rows.some(r => r.title === 'hello from a copy')" 50; then
    ok 'the copy is in the history'
else fail 'the copy was not recorded' "$(ev "$STATE._host.view()")"; fi
app="$(ev "JSON.parse($STATE._host.view()).rows.length + ' ' + JSON.stringify(JSON.parse($STATE._backend.store.sealer.hasKey ? 'true' : 'false'))")"
echo "# $app"

# A secret from a password manager is not kept, and is counted.
ev "(() => { const s = Meta.SelectionSourceMemory.new('x-kde-passwordManagerHint', new GLib.Bytes(new TextEncoder().encode('secret'))); global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, s); return true; })()" >/dev/null
sleep 0.5
if [[ "$(ev "JSON.parse($STATE._host.view()).rows.some(r => r.title === 'secret')")" == false ]]; then ok 'a password manager copy is not kept'
else fail 'a secret was kept'; fi

# The virtual keyboard reaches the app in front.
press x
for _ in $(seq 30); do [[ -s "$OUT" ]] && break; sleep 0.1; done
if [[ "$(cat "$OUT" 2>/dev/null)" == x ]]; then ok 'keys typed reach the app'; else fail 'typed keys do not reach the app' "'$(cat "$OUT" 2>/dev/null)'"; fi
press BackSpace
sleep 0.3
# Super+V, typed on the keyboard, opens the palette, and not GNOME's notification list, which
# keeps Super+M (TASK-23: Ctrl+P took Print from every app).
V_KEYCODE=55  # the V key: evdev 47, plus 8
if [[ "$(ev "[imports.gi.Clutter.ModifierType.MOD4_MASK, imports.gi.Clutter.ModifierType.SUPER_MASK].some(m => global.display.get_keybinding_action($V_KEYCODE, m) === $STATE._shortcutAction)")" == true ]]
then ok "Super+V is Pastille's shortcut"; else fail "Super+V is not bound to Pastille" "$(ev "[imports.gi.Clutter.ModifierType.MOD4_MASK, imports.gi.Clutter.ModifierType.SUPER_MASK].map(m => global.display.get_keybinding_action($V_KEYCODE, m)).join() + ' ours ' + $STATE._shortcutAction" || true)"; fi
press Super_L v || fail 'keys not pressed'
if until_true "$STATE._palette.isOpen && $STATE._palette.visible" 30; then ok 'the palette opens'
else fail 'the palette did not open'; grep 'pastille:' "$LOG" | tail -5; fi
if [[ "$(ev "Main.panel.statusArea.dateMenu.menu.isOpen")" == false ]]; then ok 'and the notification list stays closed'
else fail 'Super+V opened the notification list too'; fi
ROWS="$STATE._palette._list._canvas.get_children().filter(c => c instanceof imports.gi.St.Button)"
if until_true "$ROWS.length > 0" 30; then ok 'the palette draws its rows'; shot rows
else fail 'no row drawn' "$(ev "$STATE._palette._list._rows.length + ''")"; fi
# A row spans the list, and its title shows (rows once came out 0 px wide, as an empty row).
if until_true "(() => { const list = $STATE._palette._list; const row = $ROWS[0]; const title = row.get_child().get_children()[1].get_children()[0]; return row.width >= list.width - 24 && title.width > 40 && title.text.length > 0; })()" 30
then ok 'a row spans the list and its title shows'
else fail 'rows are drawn too narrow' "$(ev "(() => { const list = $STATE._palette._list; const row = $ROWS[0]; return [list.width, row.width, row.get_child().get_children()[1].width].join(' '); })()" || true)"; fi

# The system's style and High Contrast are followed as they change, with no restart (TASK-23).
BG="$STATE._palette.get_theme_node().get_background_color()"
if until_true "$BG.red < 64" 20; then ok 'the palette is dark in a dark session'
else fail 'the palette is not dark' "$(ev "$BG.red" || true)"; fi
gsettings set org.gnome.desktop.interface color-scheme prefer-light
if until_true "$BG.red > 200" 30; then ok 'the palette turns light with the system'; shot light
else fail 'the palette did not follow the light style' "$(ev "$BG.red" || true)"; fi
gsettings reset org.gnome.desktop.interface color-scheme
until_true "$BG.red < 64" 30 || fail 'the palette did not turn dark again'
gsettings set org.gnome.desktop.a11y.interface high-contrast true
if until_true "$STATE._palette.has_style_class_name('high-contrast') && $STATE._palette.get_theme_node().get_border_width(imports.gi.St.Side.TOP) === 2" 30
then ok 'High Contrast draws the palette with full lines'; shot high-contrast
else fail 'High Contrast is not followed'; fi
gsettings reset org.gnome.desktop.a11y.interface high-contrast
until_true "!$STATE._palette.has_style_class_name('high-contrast')" 30 || fail 'High Contrast stayed on'

# Compact mode: lower rows, the title alone and as wide, a third more rows in sight (TASK-22).
TITLE="$ROWS[0].get_child().get_children()[1].get_children()[0]"
LOOK="JSON.stringify([$ROWS[0].height, $TITLE.width, $TITLE.clutter_text.get_layout().is_ellipsized(), $STATE._palette._list._geometry.rowHeight, $STATE._palette._list.height])"
ev "globalThis.__pastilleNormal = $LOOK; true" >/dev/null
ev "$STATE._host.saveSettings(JSON.stringify({...$STATE._backend.settings, compact: true})); true" >/dev/null
if until_true "$ROWS[0].height === 30 && $ROWS[0].has_style_class_name('compact')" 30; then
    shot compact
    # [row height, title width, title cut, geometry row height, list height], normal then compact.
    SAME="(() => { const n = JSON.parse(globalThis.__pastilleNormal), c = JSON.parse($LOOK); const inSight = l => Math.floor(l[4] / l[3]); return c[1] >= n[1] - 1 && c[2] === n[2] && inSight(c) >= 1.3 * inSight(n); })()"
    if [[ "$(ev "$SAME")" == true ]]; then ok 'compact mode shows a third more rows, titles as wide'
    else fail 'compact rows do not show more, or cut their titles' "$(ev "globalThis.__pastilleNormal + ' ' + $LOOK" || true)"; fi
else fail 'compact mode is not drawn' "$(ev "$LOOK" || true)"; fi
ev "$STATE._host.saveSettings(JSON.stringify({...$STATE._backend.settings, compact: false})); true" >/dev/null
until_true "$ROWS[0].height === 40" 30 || fail 'compact mode stayed on'

# GNOME's Extensions app shows Pastille's settings (prefs.js): the shell writes them as GSettings
# keys, and a change made there reaches the palette, which keeps it (TASK-23).
EXT="$XDG_DATA_HOME/gnome-shell/extensions/$UUID"
held() { gsettings --schemadir "$EXT/schemas" get org.gnome.shell.extensions.pastille "$1"; }
ev "$STATE._host.saveSettings(JSON.stringify({...$STATE._backend.settings, compact: true})); true" >/dev/null
for _ in $(seq 30); do [[ "$(held compact)" == true ]] && break; sleep 0.1; done
if [[ "$(held compact)" == true && "$(held keep-days)" == 0 ]]; then ok "the palette's settings are written for the Extensions app"
else fail 'the settings are not written as GSettings keys' "compact $(held compact), keep-days $(held keep-days)"; fi
ev "$STATE._host.saveSettings(JSON.stringify({...$STATE._backend.settings, compact: false})); true" >/dev/null
for _ in $(seq 30); do [[ "$(held compact)" == false ]] && break; sleep 0.1; done
if WAYLAND_DISPLAY="$DISPLAY_NAME" GDK_BACKEND=wayland GI_TYPELIB_PATH=/usr/lib/gnome-shell/girepository-1.0 \
    LD_LIBRARY_PATH=/usr/lib/gnome-shell GSETTINGS_SCHEMA_DIR="$EXT/schemas" gjs -m linux/test/prefs.test.js "$EXT" 2>"$ROOT/prefs.log"
then :; else fail 'the Extensions app page' "$(tail -5 "$ROOT/prefs.log")"; fi
if until_true "(() => { const s = $STATE._backend.settings; return s.compact === true && s.keepDays === 30 && s.openShortcut === 'Ctrl+Space' && JSON.parse($STATE._host.view()).compact === true; })()" 30
then ok 'a change made in the Extensions app reaches the palette, which keeps it'
else fail 'the Extensions app does not reach the palette' "$(ev "JSON.stringify($STATE._backend.settings)" || true)"; fi
ev "$STATE._host.saveSettings(JSON.stringify({...$STATE._backend.settings, compact: false, keepDays: 0, openShortcut: 'Super+V'})); true" >/dev/null
until_true "$STATE._backend.settings.openShortcut === 'Super+V' && !$STATE._backend.settings.compact" 30 || fail 'the settings were not put back'
if [[ "$(held open-shortcut)" == "['<Super>v']" ]] && until_true "global.display.get_keybinding_action($V_KEYCODE, imports.gi.Clutter.ModifierType.MOD4_MASK) === $STATE._shortcutAction" 30
then ok "and back to Super+V, Pastille's again"; else fail 'the shortcut was not put back' "$(held open-shortcut)"; fi

# Drawn again, the palette keeps its widgets: no row, tab or filter is made anew.
WIDGETS="[...$ROWS, ...$STATE._palette._tabs.get_children(), ...$STATE._palette._chips.get_children()]"
ev "globalThis.__pastilleWidgets = $WIDGETS; $STATE._palette.render(); true" >/dev/null
made="$(ev "String($WIDGETS.filter(w => !globalThis.__pastilleWidgets.includes(w)).length) + ' of ' + $WIDGETS.length" | tr -d "'\"")"
if [[ "$made" == "0 of "* && "$made" != "0 of 0" ]]; then ok 'drawn again, the palette keeps its rows and tabs'
else fail 'drawn again, the palette made new widgets' "$made"; fi

# Enter, typed on the keyboard, pastes the focused copy into the app in front.
press Return || fail 'keys not pressed' 
for _ in $(seq 50); do [[ -s "$OUT" ]] && break; sleep 0.1; done
if [[ "$(cat "$OUT" 2>/dev/null)" == 'hello from a copy' ]]; then ok 'Enter pasted the copy into the Wayland app'
else fail 'nothing pasted into the app' "'$(cat "$OUT" 2>/dev/null)'"; fi
if until_true "!$STATE._palette.isOpen" 20; then ok 'the palette closed after pasting'
else fail 'the palette stayed open'; fi

# Copies pasted one by one: three copies made in order, a range picked in the palette, ⇧↵ pastes the
# oldest; then each Ctrl+V typed in the app pastes the next, and once they are all in, Ctrl+V is the
# app's own again. Between two pastes the test waits as a person going to the next field would:
# right after a paste, Pastille lets its own key through for a moment (linux/lib/pastekey.js).
next_field() { sleep 0.5; press Return; }
for word in Martin Lea lea@example.org; do
    ev "global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('text/plain;charset=utf-8', new GLib.Bytes(new TextEncoder().encode('$word')))); true" >/dev/null
    until_true "JSON.parse($STATE._host.view()).rows.find(r => r.id)?.title === '$word'" 50 || fail "the copy $word was not recorded"
done
press Control_L a; press BackSpace
for _ in $(seq 20); do [[ ! -s "$OUT" ]] && break; sleep 0.1; done
QUEUE_LABEL="$STATE._indicator._queue"
press Super_L v
until_true "$STATE._palette.isOpen && $STATE._palette.visible" 30 || fail 'the palette did not open for the queue'
press Shift_L Down; press Shift_L Down
press Shift_L Return
for _ in $(seq 50); do [[ "$(cat "$OUT" 2>/dev/null)" == Martin ]] && break; sleep 0.1; done
if [[ "$(cat "$OUT" 2>/dev/null)" == Martin ]]; then ok '⇧↵ pasted the oldest copy of the range first'
else fail '⇧↵ did not paste the first copy' "'$(cat "$OUT" 2>/dev/null)'"; fi
if until_true "$QUEUE_LABEL.visible && $QUEUE_LABEL.text === '1/3'" 30; then ok 'the top bar shows 1/3'
else fail 'no count in the top bar' "$(ev "$QUEUE_LABEL.text" || true)"; fi
next_field; press Control_L v
for _ in $(seq 50); do [[ "$(cat "$OUT" 2>/dev/null)" == $'Martin\nLea' ]] && break; sleep 0.1; done
if [[ "$(cat "$OUT" 2>/dev/null)" == $'Martin\nLea' ]]; then ok 'Ctrl+V in the app pasted the next copy'
else fail 'Ctrl+V did not paste the next copy' "'$(cat "$OUT" 2>/dev/null)'"; fi
next_field; press Control_L v
for _ in $(seq 50); do [[ "$(cat "$OUT" 2>/dev/null)" == $'Martin\nLea\nlea@example.org' ]] && break; sleep 0.1; done
if [[ "$(cat "$OUT" 2>/dev/null)" == $'Martin\nLea\nlea@example.org' ]]; then ok 'the third Ctrl+V pasted the last copy'
else fail 'the last copy was not pasted' "'$(cat "$OUT" 2>/dev/null)'"; fi
if until_true "$QUEUE_LABEL.visible && $QUEUE_LABEL.text === '3/3 ✓'" 30; then ok 'the top bar says every copy is in'
else fail 'the end was not said' "$(ev "$QUEUE_LABEL.text" || true)"; fi
if until_true "!$QUEUE_LABEL.visible" 60; then ok 'then the count is gone'
else fail 'the count stayed'; fi
sleep 0.5; press space; press Control_L v
for _ in $(seq 50); do [[ "$(cat "$OUT" 2>/dev/null)" == $'Martin\nLea\nlea@example.org lea@example.org' ]] && break; sleep 0.1; done
if [[ "$(cat "$OUT" 2>/dev/null)" == $'Martin\nLea\nlea@example.org lea@example.org' ]]; then ok "then Ctrl+V is the app's own again"
else fail 'Ctrl+V is still taken after the queue' "'$(cat "$OUT" 2>/dev/null)'"; fi

# Drag and drop with a pointer, as a person would (TASK-16): a row pastes when the button comes up,
# not down; dragged, it shows the boards to drop it on; in a board, rows reorder, and Ctrl+Z undoes.
ev "(() => { const C = imports.gi.Clutter; globalThis.__pastillePointer ??= C.get_default_backend().get_default_seat().create_virtual_device(C.InputDeviceType.POINTER_DEVICE); return true; })()" >/dev/null
pointer_to() { ev "(() => { globalThis.__pastillePointer.notify_absolute_motion(GLib.get_monotonic_time(), $1, $2); return true; })()" >/dev/null || true; sleep 0.12; }
pointer_button() { ev "(() => { globalThis.__pastillePointer.notify_button(GLib.get_monotonic_time(), imports.gi.Clutter.BUTTON_PRIMARY, imports.gi.Clutter.ButtonState.$1); return true; })()" >/dev/null || true; sleep 0.2; }
# The centre of the row of copy `index`, on the stage: "x y", or "none".
cell_center() { ev "(() => { const c = $STATE._palette._list._cells.find(c => c.actor.visible && c.row?.type === 'item' && c.row.index === $1); if (!c) return 'none'; const [x, y] = c.actor.get_transformed_position(); return [Math.round(x + c.actor.width / 2), Math.round(y + c.actor.height / 2)].join(' '); })()" | tr -d "'\""; }
TITLES="JSON.parse($STATE._host.view()).rows.filter(r => r.type === 'item').map(r => r.title)"
# Three copies to drag, made with the palette closed (a copy made while it shows is its own).
ev "$STATE._palette.close(); true" >/dev/null
for t in 'drag one' 'drag two' 'drag three'; do
    ev "global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('text/plain;charset=utf-8', new GLib.Bytes(new TextEncoder().encode('$t')))); true" >/dev/null
    until_true "JSON.parse($STATE._host.view()).rows.some(r => r.title === '$t')" 30 || fail "the copy $t was not recorded"
done
press Super_L v
until_true "$STATE._palette.isOpen" 30 || fail 'the palette did not reopen'
ev "$STATE._host.setTab('history'); true" >/dev/null
until_true "$ROWS.filter(r => r.visible).length >= 3" 30 || fail 'not enough rows to drag'
read -r X Y <<< "$(cell_center 0)"
pointer_to "$X" "$Y"
pointer_button PRESSED
if [[ "$(ev "$STATE._palette.isOpen")" == true ]]; then ok 'a row pressed does not paste yet'
else fail 'a row pasted on the button going down'; fi
pointer_button RELEASED
if until_true "!$STATE._palette.isOpen" 30; then ok 'it pastes when the button comes up'
else fail 'a click did not paste'; fi
# The paste lands in the app before the palette opens again.
for _ in $(seq 50); do [[ "$(cat "$OUT" 2>/dev/null)" == *'drag three' ]] && break; sleep 0.1; done
sleep 0.5
press Super_L v
until_true "$STATE._palette.isOpen && $ROWS.filter(r => r.visible).length >= 3" 30 || fail 'the palette did not reopen'

ev "globalThis.__pastilleDragged = $TITLES[1]; true" >/dev/null
read -r X Y <<< "$(cell_center 1)"
[[ "$X" =~ ^[0-9]+$ ]] || { fail 'the second row is not in sight'; X=0 Y=0; }
pointer_to "$X" "$Y"
pointer_button PRESSED
for step in 4 8 12 16 24; do pointer_to "$X" $((Y + step)); done
if until_true "$STATE._palette._dropBar.visible && $STATE._palette._dropBar.get_children().length > 0" 20; then
    ok 'dragging a copy shows the boards to drop it on'; shot drag
else fail 'no boards to drop on' "$(ev "$STATE._palette._dropBar?.visible + ''" || true)"; fi
read -r BX BY <<< "$(ev "(() => { const b = $STATE._palette._dropBar.get_children().find(c => c._pastilleBoard === 'favoris'); if (!b) return '0 0'; const [x, y] = b.get_transformed_position(); return [Math.round(x + b.width / 2), Math.round(y + b.height / 2)].join(' '); })()" | tr -d "'\"")"
for step in 1 2 3; do pointer_to $((X + (BX - X) * step / 3)) $(((Y + 24) + (BY - Y - 24) * step / 3)); done
pointer_button RELEASED
ev "$STATE._host.setTab('boards'); $STATE._host.setBoard('favoris'); true" >/dev/null
if until_true "$TITLES.includes(globalThis.__pastilleDragged) && $STATE._palette.isOpen && !$STATE._palette._dropBar.visible" 30
then ok 'a copy dropped on a board is pinned there, and the palette stays open'
else fail 'the drop did not pin the copy' "$(ev "JSON.stringify($TITLES)" || true)"; fi

# Reordered in the board: the last copy dragged onto the first one's place, then Ctrl+Z.
ev "$STATE._host.setTab('history'); [0, 1, 2].forEach(i => $STATE._host.pinToBoard(i, 'favoris')); $STATE._host.setTab('boards'); $STATE._host.setBoard('favoris'); true" >/dev/null
sleep 0.3
ev "globalThis.__pastilleBefore = $TITLES; true" >/dev/null
last="$(ev "$TITLES.length - 1" | tr -d "'\"")"
read -r X Y <<< "$(cell_center "$last")"
read -r TX TY <<< "$(cell_center 0)"
if [[ "$X" == none || "$TX" == none ]]; then fail 'the board rows are not in sight' "$(ev "JSON.stringify($TITLES)" || true)"; else
    pointer_to "$X" "$Y"
    pointer_button PRESSED
    for step in 1 2 3 4 5 6; do pointer_to "$X" $((Y + (TY - Y) * step / 6)); done
    pointer_button RELEASED
    if until_true "$TITLES[0] === globalThis.__pastilleBefore.at(-1)" 30; then ok 'a copy dragged in its board goes where it was dropped'
    else fail 'the board was not reordered' "$(ev "JSON.stringify([globalThis.__pastilleBefore, $TITLES])" || true)"; fi
    press Control_L z
    if until_true "JSON.stringify($TITLES) === JSON.stringify(globalThis.__pastilleBefore)" 30; then ok 'and Ctrl+Z puts it back'
    else fail 'Ctrl+Z did not undo the move' "$(ev "JSON.stringify($TITLES)" || true)"; fi
fi
ev "$STATE._host.setTab('history'); $STATE._palette.close(); true" >/dev/null

# The history is sealed on disk.
sleep 1.5
state="$XDG_DATA_HOME/io.github.perloudo.pastille/state.json"
if [[ -f "$state" ]] && head -c 10 "$state" | grep -q PASTILLE1 && ! grep -q 'hello from a copy' "$state"; then ok 'the history is sealed on disk'
else fail 'the history is not sealed' "$(head -c 40 "$state" 2>/dev/null)"; fi

# The extension stops cleanly and starts again with the same history.
# Disabled (from the Extensions app, or by the lock screen), it gives Super+V back to GNOME's
# notification list; enabled again, it takes it again (TASK-23).
TRAY="new imports.gi.Gio.Settings({schema_id: 'org.gnome.shell.keybindings'}).get_strv('toggle-message-tray')"
ev "Main.extensionManager.disableExtension('$UUID'); true" >/dev/null
if until_true "$TRAY.includes('<Super>v')" 30; then ok 'disabled, it gives Super+V back to the notification list'
else fail 'disabled, it kept Super+V from the notification list' "$(ev "$TRAY.join()" || true)"; fi
sleep 0.5
ev "Main.extensionManager.enableExtension('$UUID'); true" >/dev/null
if until_true "Boolean($STATE?._host) && JSON.parse($STATE._host.view()).rows.some(r => r.title === 'hello from a copy')" 100; then
    ok 'disabled then enabled, it finds its history again'
else fail 'the history did not come back after a restart'; fi
if until_true "!$TRAY.includes('<Super>v') && global.display.get_keybinding_action($V_KEYCODE, imports.gi.Clutter.ModifierType.MOD4_MASK) === $STATE._shortcutAction" 30
then ok 'enabled again, Super+V is Pastille'"'"'s again'; else fail 'enabled again, Super+V is not Pastille'"'"'s' "$(ev "$TRAY.join()" || true)"; fi

# The palette's views, driven by the keyboard as a person would (the palette holds the keyboard
# while it is open, so typed keys reach it).
press Super_L v
until_true "$STATE._palette.isOpen" 20 || fail 'the palette did not reopen'
VIEW="JSON.parse($STATE._host.view())"
press h; press e; press l
if until_true "$VIEW.query === 'hel' && $VIEW.rows.every(r => r.type !== 'item' || /hel/i.test(r.title))" 30; then ok 'typing searches'
else fail 'typing did not search' "$(ev "$VIEW.query" || true)"; fi
# Keys typed faster than the palette draws: none is lost, and the list is the whole search's.
type_fast l o space f r o m
if until_true "$STATE._palette._search.get_text() === 'hello from' && $VIEW.query === 'hello from' && $VIEW.rows.find(r => r.type === 'item')?.title === 'hello from a copy'" 30
then ok 'keys typed fast are all kept'
else fail 'keys typed fast were lost' "$(ev "$STATE._palette._search.get_text() + ' / ' + $VIEW.query" || true)"; fi
press Control_L k
if until_true "$STATE._palette._overlay.kind === 'actions' && $STATE._palette._overlay._list.get_n_children() > 0" 30; then ok 'Ctrl+K shows the actions'; shot actions
else fail 'no actions' "$(ev "JSON.stringify($VIEW.overlay)" || true)"; fi
press Down; press Escape
until_true "$STATE._palette._overlay.kind === null" 20 && ok 'Escape closes the actions' || fail 'the actions stayed'
press Control_L y
if until_true "$STATE._palette._overlay.kind === 'preview' && $STATE._palette._overlay._body.get_n_children() > 0" 30; then ok 'Ctrl+Y previews the copy'; shot preview
else fail 'no preview' "$(ev "JSON.stringify($VIEW.overlay)" || true)"; fi
press Escape
press Control_L comma
if until_true "$STATE._palette._overlay.kind === 'settings' && $STATE._palette._overlay._settings._box.get_n_children() > 10" 30; then ok 'Ctrl+, shows the settings'; shot settings
else fail 'no settings' "$(ev "JSON.stringify($VIEW.overlay)" || true)"; fi
press Escape
press Control_L a; press BackSpace
press space
if until_true "$STATE._palette._overlay.kind === 'preview' && $VIEW.query === ''" 30; then ok 'Space, with nothing typed, previews the copy'
else fail 'Space did not preview' "$(ev "JSON.stringify([$VIEW.query, $STATE._palette._overlay.kind])" || true)"; fi
press space
if until_true "$STATE._palette._overlay.kind === null" 30; then ok 'Space closes the preview'; else fail 'Space did not close the preview'; fi
press x; press space
if until_true "$VIEW.query === 'x ' && $STATE._palette._overlay.kind === null" 30; then ok 'a Space typed in a search is a space'
else fail 'the space did not reach the search' "$(ev "JSON.stringify($VIEW.query)" || true)"; fi
press Control_L a; press BackSpace
press Tab
if until_true "$VIEW.tab === 'boards' && $STATE._palette._boardBar.visible" 30; then ok 'Tab goes to the boards'; shot boards
else fail 'no boards tab' "$(ev "$VIEW.tab" || true)"; fi
press Tab; press Escape
until_true "!$STATE._palette.isOpen" 20 && ok 'Escape closes the palette' || fail 'the palette stayed open'

# A palette closed a moment gives its rows and their widgets back; they come back when it reopens.
HELD="(() => { const list = $STATE._palette._list; return list._rows.size + list._canvas.get_n_children() - 2 + $STATE._palette._overlay.get_n_children(); })()"
if until_true "$HELD === 0" 80; then ok 'a closed palette holds no row'
else fail 'a closed palette still holds its rows' "$(ev "$HELD + ''" || true)"; fi
press Super_L v
if until_true "$STATE._palette.isOpen && $ROWS.length > 0" 30; then ok 'its rows come back when it reopens'
else fail 'no row after reopening'; fi
press Escape
until_true "!$STATE._palette.isOpen" 20 || fail 'the palette stayed open'

# An image copied: kept sealed, shown as a thumbnail and in the preview.
PNG="$(pwd)/macos/Tests/PastilleKitTests/Fixtures/ocr-text.png"
ev "(() => { const [, png] = GLib.file_get_contents('$PNG'); global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('image/png', new GLib.Bytes(png))); return true; })()" >/dev/null
if until_true "$VIEW.rows.some(r => r.type === 'item' && r.kind === 'image' && r.imagePath)" 50; then ok 'a copied image is in the history'
else fail 'the image was not recorded'; fi
IMAGE="$VIEW.rows.find(r => r.kind === 'image').imagePath"
if [[ "$(ev "(() => { const [, b] = GLib.file_get_contents($IMAGE); return new TextDecoder().decode(b.subarray(0, 9)) === 'PASTILLE1'; })()")" == true ]]
then ok 'the image is sealed on disk'; else fail 'the image is in clear'; fi
# A screenshot (opaque, with an alpha channel, as GNOME writes it) is kept without its alpha channel.
SCREEN="$ROOT/screen.png"
ev "(() => { const s = imports.gi.Gio.File.new_for_path('$SCREEN').replace(null, false, 0, null); new imports.gi.Shell.Screenshot().screenshot(false, s, (o, r) => { o.screenshot_finish(r); s.close(null); }); return true; })()" >/dev/null
for _ in $(seq 50); do [[ -s "$SCREEN" ]] && break; sleep 0.1; done
ev "(() => { const [, png] = GLib.file_get_contents('$SCREEN'); global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('image/png', new GLib.Bytes(png))); return true; })()" >/dev/null
SHOT_KEPT="(async () => { const path = $VIEW.rows.find(r => r.kind === 'image').imagePath; const png = await $STATE._backend.store.readPng(path); globalThis.__pastilleShot = [png.length, png[25]]; })()"
until_true "$VIEW.rows.filter(r => r.type === 'item' && r.kind === 'image').length === 2" 80 || fail 'the screenshot was not recorded'
ev "$SHOT_KEPT; true" >/dev/null
until_true "Boolean(globalThis.__pastilleShot)" 30 || true
screen_type="$(od -An -tu1 -j25 -N1 "$SCREEN" | tr -d ' ')"
kept="$(ev "JSON.stringify(globalThis.__pastilleShot ?? null)" | tr -d '"')"
echo "# screenshot: $(stat -c %s "$SCREEN") bytes, colour type $screen_type; kept: $kept"
if [[ "$screen_type" == 6 && "$kept" =~ ^\[([0-9]+),2\]$ && "${BASH_REMATCH[1]}" -lt "$(stat -c %s "$SCREEN")" ]]
then ok 'a screenshot is kept without its alpha channel, smaller'
else fail 'the screenshot kept its alpha channel' "$kept"; fi

press Super_L v
until_true "$STATE._palette.isOpen" 20 || fail 'the palette did not open'
if until_true "$STATE._thumbnails.size > 0" 30; then ok 'its thumbnail is drawn'; else fail 'no thumbnail'; fi
press Control_L y
if until_true "$STATE._palette._overlay.kind === 'preview' && $STATE._palette._overlay._body.get_first_child() instanceof imports.gi.St.Icon" 30
then ok 'Ctrl+Y shows the image'; shot image-preview; else fail 'the image preview is missing'; fi
if until_true "$STATE._palette._overlay._body.get_first_child().icon_size === Math.min(300, Math.max(...imports.gi.GdkPixbuf.Pixbuf.get_file_info('$SCREEN').slice(1)))" 30
then ok 'the image is shown no larger than the sheet'; else fail 'the image is not at its size' "$(ev "$STATE._palette._overlay._body.get_first_child().icon_size + ''" || true)"; fi
press Escape
press Escape
# Code copied: the preview colours it.
ev "global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('text/plain;charset=utf-8', new GLib.Bytes(new TextEncoder().encode('const total = 42; return total;')))); true" >/dev/null
until_true "$VIEW.rows.some(r => r.type === 'item' && r.kind === 'code')" 50 || fail 'the code was not recorded'
press Super_L v
until_true "$STATE._palette.isOpen" 20 || fail 'the palette did not open'
press Control_L y
if until_true "$STATE._palette._overlay.kind === 'preview' && $STATE._palette._overlay._body.get_first_child().clutter_text.use_markup && $STATE._palette._overlay._body.get_first_child().get_text().startsWith('const total')" 30
then ok 'Ctrl+Y colours code'; shot code-preview; else fail 'the code is not coloured' "$(ev "JSON.stringify($VIEW.overlay)" || true)"; fi
press Escape

# A 20 MP image (5472 × 3648, a camera's), as macos/Tests/PastilleTests/PreviewTests.swift measures it:
# from Ctrl+Y to the first frame painted with the image, its thumbnails forgotten before each run, so
# each run reads, unseals, decodes and draws it again. Timed inside the shell (one Eval would only see
# its own start): GNOME Shell here draws with Mesa's software renderer, not a graphics card.
press Escape
ev "$STATE._palette.close(); true" >/dev/null
ev "(() => { const P = imports.gi.GdkPixbuf; const W = 5472, H = 3648; const src = P.Pixbuf.new(P.Colorspace.RGB, false, 8, W, H); for (let i = 0; i < 64; i++) src.new_subpixbuf((i % 8) * W / 8, Math.floor(i / 8) * H / 8, W / 8, H / 8).fill(((i % 8) * 32) * 0x1000000 + Math.floor(i / 8) * 32 * 0x10000 + 0x80ff); const [, png] = src.save_to_bufferv('png', [], []); global.display.get_selection().set_owner(Meta.SelectionType.SELECTION_CLIPBOARD, Meta.SelectionSourceMemory.new('image/png', new GLib.Bytes(png))); return true; })()" >/dev/null
until_true "$VIEW.rows.filter(r => r.type === 'item' && r.kind === 'image').length === 3" 100 || fail 'the 20 MP image was not recorded'
press Super_L v
until_true "$STATE._palette.isOpen" 20 || fail 'the palette did not open'
sleep 1
TIME_20MP="(async () => {
    const St = imports.gi.St, S = $STATE, P = S._palette;
    const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
    const key = k => S._host.key({key: k, meta: k === 'y', ctrl: false, alt: false, shift: false},
        {typingElsewhere: false, queryTextSelected: false, queryAllSelected: false});
    const runs = [];
    for (let i = 0; i < 7; i++) {
        S._thumbnails.clear();
        const t0 = GLib.get_monotonic_time();
        key('y');
        for (let n = 0; n < 5000; n++) {
            const icon = P._overlay._body?.get_first_child();
            if (icon instanceof St.Icon && icon.get_first_child()?.content) break;
            await wait(1);
        }
        await new Promise(r => { const id = global.stage.connect('after-paint', () => { global.stage.disconnect(id); r(); }); global.stage.queue_redraw(); });
        runs.push(Math.round((GLib.get_monotonic_time() - t0) / 100) / 10);
        key('Escape');
        await wait(300);
    }
    globalThis.__pastille20mp = runs;
})()"
ev "$TIME_20MP; true" >/dev/null
until_true "Array.isArray(globalThis.__pastille20mp)" 300 || fail 'the 20 MP preview was not timed'
runs="$(ev "JSON.stringify(globalThis.__pastille20mp)" | tr -d '"')"
echo "# a 20 MP image previewed, Ctrl+Y to painted, in ms: $runs"
PARTS_20MP="(async () => {
    const S = $STATE, path = $VIEW.rows.find(r => r.kind === 'image').imagePath, parts = [];
    for (let i = 0; i < 5; i++) {
        const t0 = GLib.get_monotonic_time();
        const png = await S._backend.store.readPng(path);
        const t1 = GLib.get_monotonic_time();
        imports.gi.GdkPixbuf.Pixbuf.new_from_stream_at_scale(imports.gi.Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(png)), 300, 300, true, null);
        parts.push([Math.round((t1 - t0) / 1000), Math.round((GLib.get_monotonic_time() - t1) / 1000)]);
    }
    globalThis.__pastille20mpParts = parts;
})()"
ev "$PARTS_20MP; true" >/dev/null
until_true "Array.isArray(globalThis.__pastille20mpParts)" 100 || true
echo "# its parts, [read and unseal, decode at 300 px] in ms: $(ev "JSON.stringify(globalThis.__pastille20mpParts)" | tr -d '"')"

# The shortcut, changed in the settings by typing a new one, opens the palette at once.
press Control_L comma
until_true "$STATE._palette._overlay.kind === 'settings'" 20 || fail 'no settings'
ev "(() => { const pane = $STATE._palette._overlay._settings; pane.capturing = true; pane.refresh(); return true; })()" >/dev/null
press Control_L Shift_L v
if until_true "$STATE._backend.settings.openShortcut === 'Ctrl+Shift+V' && $STATE._settings.get_strv('open-shortcut')[0] === '<Control><Shift>v'" 30
then ok 'a shortcut typed in the settings is saved and bound'; else fail 'the shortcut did not change' "$(ev "$STATE._backend.settings.openShortcut" || true)"; fi
press Escape; press Escape
until_true "!$STATE._palette.isOpen" 20 || ev "$STATE._palette.close(); true" >/dev/null
press Control_L Shift_L v
if until_true "$STATE._palette.isOpen" 30; then ok 'the new shortcut opens the palette'; else fail 'the new shortcut does nothing'; fi
press Escape

# A pastille:// link opens the palette on its search, through the desktop entry and D-Bus.
ev "$STATE._palette.close(); true" >/dev/null
gio open 'pastille://search?q=hello' >/dev/null 2>&1 || true
if until_true "$STATE._palette.isOpen && $STATE._palette._search.get_text() === 'hello'" 50; then ok 'a pastille:// link opens the palette on its search'
else fail 'the link did nothing' "$(ev "$STATE._palette._search.get_text()" || true)"; fi
ev "$STATE._palette.close(); true" >/dev/null

# Any error of the shell's own JavaScript (not of the desktop icons' separate process) counts:
# an error in an extension's signal handler is logged without the extension's name on its line.
errors="$(grep -v '^DING:' "$LOG" | grep -c 'JS ERROR\|pastille: .*[Ee]rror' || true)"
if [[ "$errors" == 0 ]]; then ok 'no error in the shell log'
else fail "$errors errors in the shell log"; grep -v '^DING:' "$LOG" | grep -A3 'JS ERROR\|pastille: .*[Ee]rror' | head -24; fi

[[ "$failures" == 0 ]] && echo '# all passed' || echo "# $failures failed"
exit "$failures"
