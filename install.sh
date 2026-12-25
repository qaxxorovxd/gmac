#!/usr/bin/env bash
# Installs GMac, or updates it when it is already installed.
#
#   curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash
#
# Options (add them after "bash -s --"):
#   --no-icons        leave the icon theme alone
#   --no-wallpapers   do not install the wallpapers
#   --uninstall       remove everything this script installed

set -euo pipefail

UUID="gmac@qaxxorovxd.github.io"
SUPPORTED_SHELL="42"
ARCHIVE_URL="https://codeload.github.com/qaxxorovxd/gmac/tar.gz/refs/heads/main"

# Third-party artwork by vinceliuice, pinned to versions that were checked.
ICONS_REF="73d8040da51a9ed74e47c7366e7e9ff437601a5c" # release 2026-09-10
ICONS_URL="https://codeload.github.com/vinceliuice/WhiteSur-icon-theme/tar.gz/$ICONS_REF"
WALLPAPERS_REF="5c1d7ca20b8de0a7efe443792c19e49277262e02"
WALLPAPERS_URL="https://raw.githubusercontent.com/vinceliuice/WhiteSur-wallpapers/$WALLPAPERS_REF/4k"
WALLPAPERS=(
    Monterey Monterey-light Monterey-morning Monterey-dark
    Ventura-light Ventura-dark Sonoma-light Sonoma-dark
    WhiteSur WhiteSur-light WhiteSur-morning WhiteSur-dark
)

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/gmac"
EXTENSIONS_DIR="$DATA_DIR/gnome-shell/extensions"
TARGET="$EXTENSIONS_DIR/$UUID"
STATE_DIR="$DATA_DIR/gmac"
ICONS_DIR="$DATA_DIR/icons"
WALLPAPER_DIR="$DATA_DIR/backgrounds/gmac"
WALLPAPER_LIST="$DATA_DIR/gnome-background-properties/gmac.xml"
PREVIEWER_SERVICE="/usr/share/dbus-1/services/org.gnome.NautilusPreviewer.service"

WITH_ICONS=1
WITH_WALLPAPERS=1
WORK_DIR=""

info() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mWarning:\033[0m %s\n' "$*" >&2; }
fail() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

cleanup() {
    if [ -n "$WORK_DIR" ]; then
        rm -rf -- "$WORK_DIR"
    fi
}

download() {
    curl -fsSL --retry 3 "$@"
}

find_schema_compiler() {
    local candidate
    if command -v glib-compile-schemas; then
        return 0
    fi
    for candidate in /usr/lib/*/glib-2.0/glib-compile-schemas; do
        if [ -x "$candidate" ]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done
    return 1
}

install_packages() {
    local missing=()
    find_schema_compiler >/dev/null || missing+=(libglib2.0-bin)
    [ -e "$PREVIEWER_SERVICE" ] || missing+=(gnome-sushi)
    if [ "$WITH_ICONS" = 1 ] && ! command -v gtk-update-icon-cache >/dev/null; then
        missing+=(gtk-update-icon-cache)
    fi
    [ "${#missing[@]}" -gt 0 ] || return 0

    info "Installing ${missing[*]} (you may be asked for your password)..."
    # When run through "curl | bash", sudo asks for the password on the terminal.
    if ! command -v apt-get >/dev/null ||
        ! sudo apt-get install -y "${missing[@]}" </dev/null; then
        warn "Could not install: ${missing[*]}. Try: sudo apt install ${missing[*]}"
    fi
}

# Adds the extension to (or removes it from) a GNOME list setting.
# gnome-extensions cannot do this for an extension the running shell has not
# seen yet, so the setting is written directly.
edit_list() {
    local key="$1" action="$2" current updated
    current="$(gsettings get org.gnome.shell "$key")"
    current="${current#@as }"

    case "$current" in
        *"'$UUID'"*)
            [ "$action" = add ] && return 0
            updated="$(printf '%s' "$current" |
                sed -e "s/'$UUID', //" -e "s/, '$UUID'//" -e "s/'$UUID'//")"
            [ "$updated" = "[]" ] && updated="@as []"
            ;;
        *)
            [ "$action" = remove ] && return 0
            if [ "$current" = "[]" ]; then
                updated="['$UUID']"
            else
                updated="${current%]}, '$UUID']"
            fi
            ;;
    esac
    gsettings set org.gnome.shell "$key" "$updated"
}

install_extension() {
    local source="$1/extension" compiler
    compiler="$(find_schema_compiler)" || fail "glib-compile-schemas was not found."
    "$compiler" --strict "$source/schemas"

    # The old version is only replaced once the new one is complete.
    mkdir -p "$EXTENSIONS_DIR"
    rm -rf -- "$TARGET"
    cp -r "$source" "$TARGET"

    edit_list disabled-extensions remove
    edit_list enabled-extensions add
    gsettings set org.gnome.shell disable-user-extensions false
}

install_wallpapers() {
    local source="$1/wallpapers" name file urls=()
    mkdir -p "$WALLPAPER_DIR" "$(dirname "$WALLPAPER_LIST")"
    cp "$source"/*.jpg "$WALLPAPER_DIR/"

    for name in "${WALLPAPERS[@]}"; do
        [ -e "$WALLPAPER_DIR/$name.jpg" ] || urls+=("$WALLPAPERS_URL/$name.jpg")
    done
    if [ "${#urls[@]}" -gt 0 ]; then
        # Downloaded elsewhere first, so a broken download is never kept.
        mkdir -p "$WORK_DIR/wallpapers"
        (cd "$WORK_DIR/wallpapers" &&
            download --parallel --fail-early --remote-name-all "${urls[@]}")
        mv "$WORK_DIR"/wallpapers/*.jpg "$WALLPAPER_DIR/"
    fi

    # This list is what makes them show up in Settings.
    {
        echo '<?xml version="1.0" encoding="UTF-8"?>'
        echo '<!DOCTYPE wallpapers SYSTEM "gnome-wp-list.dtd">'
        echo '<wallpapers>'
        for file in "$WALLPAPER_DIR"/*.jpg; do
            name="$(basename "$file" .jpg)"
            echo '  <wallpaper deleted="false">'
            echo "    <name>$name</name>"
            echo "    <filename>$file</filename>"
            echo '    <options>zoom</options>'
            echo '    <shade_type>solid</shade_type>'
            echo '    <pcolor>#000000</pcolor>'
            echo '    <scolor>#000000</scolor>'
            echo '  </wallpaper>'
        done
        echo '</wallpapers>'
    } >"$WALLPAPER_LIST"
}

install_icons() {
    local theme="WhiteSur"

    # A WhiteSur theme that is not ours stays as it is.
    if [ -d "$ICONS_DIR/WhiteSur" ] && [ ! -e "$STATE_DIR/icons-ref" ]; then
        info "WhiteSur icons are already installed, keeping them."
        return 0
    fi
    [ "$(cat "$STATE_DIR/icons-ref" 2>/dev/null)" != "$ICONS_REF" ] || return 0

    mkdir -p "$WORK_DIR/icons" "$ICONS_DIR" "$STATE_DIR"
    download "$ICONS_URL" | tar -xz -C "$WORK_DIR/icons" --strip-components=1
    # The theme's own installer expects this variable to exist.
    DESKTOP_SESSION="${DESKTOP_SESSION:-}" bash "$WORK_DIR/icons/install.sh" \
        --dest "$ICONS_DIR" >"$WORK_DIR/icons.log" 2>&1 ||
        { tail -n 5 "$WORK_DIR/icons.log" >&2; return 1; }

    # Switch only the first time: later on, the choice is the user's.
    if [ ! -e "$STATE_DIR/previous-icon-theme" ]; then
        gsettings get org.gnome.desktop.interface icon-theme >"$STATE_DIR/previous-icon-theme"
        case "$(gsettings get org.gnome.desktop.interface color-scheme)" in
            *dark*) theme="WhiteSur-dark" ;;
        esac
        gsettings set org.gnome.desktop.interface icon-theme "$theme"
    fi
    echo "$ICONS_REF" >"$STATE_DIR/icons-ref"
}

# The glass theme adds one line to gtk.css. Everything else in it is the user's.
remove_app_styles() {
    local folder
    for folder in "$CONFIG_DIR/gtk-3.0" "$CONFIG_DIR/gtk-4.0"; do
        rm -f -- "$folder/gmac.css"
        if [ -f "$folder/gtk.css" ]; then
            sed -i --follow-symlinks '/^@import url("gmac\.css");$/d' "$folder/gtk.css"
            grep -q '[^[:space:]]' "$folder/gtk.css" || rm -f -- "$folder/gtk.css"
        fi
    done
}

uninstall() {
    local key

    edit_list enabled-extensions remove
    rm -rf -- "$TARGET" "$CACHE_DIR"
    remove_app_styles

    for key in picture-uri picture-uri-dark; do
        case "$(gsettings get org.gnome.desktop.background "$key")" in
            *"/backgrounds/gmac/"*) gsettings reset org.gnome.desktop.background "$key" ;;
        esac
    done
    rm -rf -- "$WALLPAPER_DIR"
    rm -f -- "$WALLPAPER_LIST"

    if [ -e "$STATE_DIR/icons-ref" ]; then
        case "$(gsettings get org.gnome.desktop.interface icon-theme)" in
            *WhiteSur*)
                gsettings set org.gnome.desktop.interface icon-theme \
                    "$(cat "$STATE_DIR/previous-icon-theme")"
                ;;
        esac
        rm -rf -- "$ICONS_DIR/WhiteSur" "$ICONS_DIR/WhiteSur-light" "$ICONS_DIR/WhiteSur-dark"
    fi
    rm -rf -- "$STATE_DIR"

    info "GMac was removed. Log out and back in to finish."
}

install_or_update() {
    local shell_version action="installed" source wallpapers_job="" icons_job=""

    command -v gnome-shell >/dev/null || fail "GNOME Shell was not found."
    shell_version="$(gnome-shell --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
    [ "$shell_version" = "$SUPPORTED_SHELL" ] ||
        fail "GMac needs GNOME $SUPPORTED_SHELL (Ubuntu 22.04). You have GNOME $shell_version."
    [ ! -d "$TARGET" ] || action="updated"

    WORK_DIR="$(mktemp -d)"
    trap cleanup EXIT
    source="$WORK_DIR/gmac"
    mkdir "$source"

    info "Downloading GMac..."
    download "$ARCHIVE_URL" | tar -xz -C "$source" --strip-components=1
    [ -f "$source/extension/metadata.json" ] || fail "The download is incomplete."

    install_packages
    install_extension "$source"

    # Both mostly wait for the network, so they run side by side.
    if [ "$WITH_WALLPAPERS" = 1 ]; then
        info "Installing wallpapers..."
        (install_wallpapers "$source") &
        wallpapers_job=$!
    fi
    if [ "$WITH_ICONS" = 1 ]; then
        info "Installing WhiteSur icons (the first time takes a minute)..."
        (install_icons) &
        icons_job=$!
    fi
    if [ -n "$wallpapers_job" ]; then
        wait "$wallpapers_job" || warn "Some wallpapers are missing. Run this again to retry."
    fi
    if [ -n "$icons_job" ]; then
        wait "$icons_job" || warn "The icons were not installed. Run this again to retry."
    fi

    info "GMac was $action."
    if [ "${XDG_SESSION_TYPE:-}" = "x11" ]; then
        warn "You are in an X11 session. Touchpad gestures only work on Wayland:"
        warn "choose \"Ubuntu\", not \"Ubuntu on Xorg\", with the gear on the login screen."
    fi
    info "Log out and back in to start using it."
}

# Everything is inside functions, so a half downloaded script does nothing.
main() {
    local remove=0

    while [ "$#" -gt 0 ]; do
        case "$1" in
            --no-icons) WITH_ICONS=0 ;;
            --no-wallpapers) WITH_WALLPAPERS=0 ;;
            --uninstall) remove=1 ;;
            *) fail "Unknown option: $1" ;;
        esac
        shift
    done

    [ "$(id -u)" -ne 0 ] || fail "Run this without sudo."
    command -v gsettings >/dev/null || fail "gsettings was not found. Is this a GNOME desktop?"

    if [ "$remove" = 1 ]; then
        uninstall
    else
        install_or_update
    fi
}

main "$@"
