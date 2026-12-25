#!/usr/bin/env bash
# Installs GMac, or updates it when it is already installed.
#
#   curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash
#
# To remove it:
#   curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash -s -- --uninstall

set -euo pipefail

UUID="gmac@qaxxorovxd.github.io"
ARCHIVE_URL="https://codeload.github.com/qaxxorovxd/gmac/tar.gz/refs/heads/main"
EXTENSIONS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
TARGET="$EXTENSIONS_DIR/$UUID"
SUPPORTED_SHELL="42"
WORK_DIR=""

info() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m   %s\n' "$*" >&2; }
fail() { printf '\033[1;31mXato:\033[0m %s\n' "$*" >&2; exit 1; }

cleanup() {
    if [ -n "$WORK_DIR" ]; then
        rm -rf -- "$WORK_DIR"
    fi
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

apt_install() {
    command -v apt-get >/dev/null || return 1
    # When run through "curl | bash", sudo asks for the password on the terminal.
    sudo apt-get install -y "$@" </dev/null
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

uninstall() {
    edit_list enabled-extensions remove
    if [ -d "$TARGET" ]; then
        rm -rf -- "$TARGET"
        info "GMac o'chirildi. Tizimdan chiqib, qayta kiring."
    else
        info "GMac o'rnatilmagan ekan."
    fi
}

install_or_update() {
    local shell_version compiler source action="o'rnatildi"

    command -v gnome-shell >/dev/null || fail "GNOME Shell topilmadi."
    shell_version="$(gnome-shell --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')"
    [ "$shell_version" = "$SUPPORTED_SHELL" ] ||
        fail "GMac GNOME $SUPPORTED_SHELL (Ubuntu 22.04) uchun. Sizda GNOME $shell_version."

    WORK_DIR="$(mktemp -d)"
    trap cleanup EXIT

    info "Yuklab olinmoqda..."
    curl -fsSL --retry 3 "$ARCHIVE_URL" | tar -xz -C "$WORK_DIR" --strip-components=1
    source="$WORK_DIR/extension"
    [ -f "$source/metadata.json" ] || fail "Yuklab olingan arxivda extension yo'q."

    if ! compiler="$(find_schema_compiler)"; then
        info "libglib2.0-bin o'rnatilmoqda..."
        apt_install libglib2.0-bin || fail "Buni o'rnating: sudo apt install libglib2.0-bin"
        compiler="$(find_schema_compiler)" || fail "glib-compile-schemas topilmadi."
    fi
    "$compiler" --strict "$source/schemas"

    # The old version is only replaced once the new one is complete.
    mkdir -p "$EXTENSIONS_DIR"
    if [ -d "$TARGET" ]; then
        action="yangilandi"
        rm -rf -- "$TARGET"
    fi
    cp -r "$source" "$TARGET"

    if [ ! -e /usr/share/dbus-1/services/org.gnome.NautilusPreviewer.service ]; then
        info "Quick Look uchun gnome-sushi o'rnatilmoqda (parol so'ralishi mumkin)..."
        apt_install gnome-sushi ||
            warn "gnome-sushi o'rnatilmadi. Quick Look uchun: sudo apt install gnome-sushi"
    fi

    edit_list disabled-extensions remove
    edit_list enabled-extensions add
    gsettings set org.gnome.shell disable-user-extensions false

    info "GMac $action."
    if [ "${XDG_SESSION_TYPE:-}" = "x11" ]; then
        warn "Siz X11 sessiyasidasiz: barmoq gesture'lari faqat Wayland'da ishlaydi."
        warn "Kirish oynasida ⚙ tugmasidan \"Ubuntu\"ni tanlang (\"Ubuntu on Xorg\" emas)."
    fi
    info "Endi tizimdan chiqib (Log Out), qayta kiring."
}

# Everything is inside functions, so a half downloaded script does nothing.
main() {
    [ "$(id -u)" -ne 0 ] || fail "sudo'siz ishga tushiring."
    command -v gsettings >/dev/null || fail "gsettings topilmadi. Bu GNOME tizimimi?"

    case "${1:-}" in
        --uninstall) uninstall ;;
        "") install_or_update ;;
        *) fail "Noma'lum parametr: $1" ;;
    esac
}

main "$@"
