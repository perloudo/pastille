#!/usr/bin/env bash
# Installs Pastille for the current user, without root: a GNOME Shell extension in
# ~/.local/share/gnome-shell/extensions, and a launcher for pastille:// links. The history,
# its key in the keyring and the settings stay where they are, so an earlier Pastille's copies
# come along. A Pastille installed before as a separate app (until 0.5) is stopped and removed.
#   scripts/install-linux.sh              install, or update
#   scripts/install-linux.sh --uninstall  remove all of it but the history
set -euo pipefail
cd "$(dirname "$0")/.."

ID=io.github.perloudo.pastille
UUID=pastille@perloudo.github.io
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG="${XDG_CONFIG_HOME:-$HOME/.config}"
EXTENSIONS="$DATA/gnome-shell/extensions"
DESKTOP="$DATA/applications/$ID.desktop"
OLD_BIN="$HOME/.local/bin/pastille"
OLD_ICON="$DATA/icons/hicolor/128x128/apps/$ID.png"
OLD_SHORTCUT=/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/pastille/

# The former app: processes named pastille whose program is the one installed here (a pattern
# would also match this script's command line, and another user's or test's Pastille is left alone).
stop_old_app() {
    local pid
    for pid in $(pgrep -x pastille -u "$(id -u)" || true); do
        [[ "$(readlink -f "/proc/$pid/exe" 2>/dev/null)" == "$(readlink -f "$OLD_BIN" 2>/dev/null)" ]] && kill "$pid"
    done
    return 0
}

# The former app's GNOME shortcut, which ran `pastille --toggle`: the extension binds the key itself.
forget_old_shortcut() {
    command -v gsettings >/dev/null || return 0
    local list rest
    list="$(gsettings get org.gnome.settings-daemon.plugins.media-keys custom-keybindings 2>/dev/null)" || return 0
    gsettings reset-recursively "org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:$OLD_SHORTCUT" 2>/dev/null || true
    rest="$(printf '%s' "$list" | sed -e "s#'$OLD_SHORTCUT'##" -e 's/, ,/,/; s/\[, /[/; s/, \]/]/; s/^@as //')"
    [[ "$rest" == "$list" ]] || gsettings set org.gnome.settings-daemon.plugins.media-keys custom-keybindings "$rest"
}

remove_old_app() {
    stop_old_app
    forget_old_shortcut
    rm -f "$OLD_BIN" "$OLD_ICON" "$CONFIG/autostart/$ID.desktop"
}

# Super+V, taken from GNOME's notification list while it opened Pastille, goes back to it.
give_back_tray_key() {
    local schemas="${EXTENSIONS:?}/$UUID/schemas" tray
    [[ -d "$schemas" ]] || return 0
    [[ "$(gsettings --schemadir "$schemas" get org.gnome.shell.extensions.pastille freed-message-tray-key 2>/dev/null)" == true ]] || return 0
    tray="$(gsettings get org.gnome.shell.keybindings toggle-message-tray)"
    [[ "$tray" == *"'<Super>v'"* ]] || gsettings set org.gnome.shell.keybindings toggle-message-tray "${tray%]}, '<Super>v']"
    gsettings --schemadir "$schemas" set org.gnome.shell.extensions.pastille freed-message-tray-key false
}

if [[ "${1:-}" == "--uninstall" ]]; then
    remove_old_app
    gnome-extensions disable "$UUID" 2>/dev/null || true
    give_back_tray_key
    rm -rf "${EXTENSIONS:?}/$UUID" "$DESKTOP"
    command -v update-desktop-database >/dev/null && update-desktop-database -q "$DATA/applications" || true
    echo "Pastille uninstalled; it leaves GNOME Shell at the next login. The history stays in $DATA/$ID; remove that folder to forget it."
    exit 0
fi

version="$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)"
if [[ -z "$version" || "$version" -lt 46 ]]; then
    echo "Pastille needs GNOME Shell 46 or later (found: ${version:-none})." >&2
    exit 1
fi

[[ "${PASTILLE_SKIP_NPM:-}" == 1 ]] || npm ci --silent
built="$(linux/build.sh)"

remove_old_app
rm -rf "${EXTENSIONS:?}/$UUID"
mkdir -p "$EXTENSIONS"
cp -r "$built" "$EXTENSIONS/$UUID"

mkdir -p "$(dirname "$DESKTOP")"
cat > "$DESKTOP" <<DESKTOP_ENTRY
[Desktop Entry]
Type=Application
Name=Pastille
Comment=Clipboard history and boards, kept on this computer
Exec=gdbus call --session --dest org.gnome.Shell --object-path /io/github/perloudo/Pastille --method io.github.perloudo.Pastille.Open %u
Icon=edit-paste-symbolic
Categories=Utility;
MimeType=x-scheme-handler/pastille;
NoDisplay=true
DESKTOP_ENTRY
update-desktop-database -q "$DATA/applications" 2>/dev/null || true
xdg-mime default "$ID.desktop" x-scheme-handler/pastille 2>/dev/null || true

# A shell started before the install does not know the extension yet: `gnome-extensions enable`
# then fails, so the extension goes in the list the shell reads at login.
if ! gnome-extensions enable "$UUID" 2>/dev/null; then
    enabled="$(gsettings get org.gnome.shell enabled-extensions)"
    if [[ "$enabled" != *"'$UUID'"* ]]; then
        if [[ "$enabled" == "@as []" || "$enabled" == "[]" ]]; then enabled="['$UUID']"
        else enabled="${enabled%]}, '$UUID']"; fi
        gsettings set org.gnome.shell enabled-extensions "$enabled"
    fi
    disabled="$(gsettings get org.gnome.shell disabled-extensions)"
    if [[ "$disabled" == *"'$UUID'"* ]]; then
        disabled="$(printf '%s' "$disabled" | sed -e "s#'$UUID'##" -e 's/, ,/,/; s/\[, /[/; s/, \]/]/; s/^@as //')"
        gsettings set org.gnome.shell disabled-extensions "$disabled"
    fi
fi

command -v tesseract >/dev/null || \
    echo "Tip: sudo apt install tesseract-ocr tesseract-ocr-fra  (search finds images by their text)"
if gnome-extensions info "$UUID" 2>/dev/null | grep -q 'State: ACTIVE'; then
    echo "Pastille updated: log out and back in to run the new version (GNOME Shell loads extensions at login)."
else
    echo "Pastille installed: log out and back in, then open it with Super+V (change it in its settings) or from its icon in the top bar."
fi
