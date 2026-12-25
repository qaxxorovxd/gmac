# GMac

The best parts of the macOS workflow, on GNOME. Windows, menus and the top bar keep the look of your own theme (Yaru, Adwaita or any other). WhiteSur icons and 29 wallpapers in 4K come with it.

**Needs** GNOME 42 (Ubuntu 22.04). Touchpad gestures need a Wayland session.

## Install or update

One command does both:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash
```

It installs GMac if you don't have it, and updates it to the latest version if you do. Your settings are kept.

Then **log out and back in**. New code only starts after that.

To skip the icons or the wallpapers:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash -s -- --no-icons --no-wallpapers
```

## Features

| Feature | How to use it |
| --- | --- |
| **Fullscreen Spaces** | Make a window fullscreen (usually `F11`) and it moves to its own desktop. Leave fullscreen and it comes back. |
| **Mission Control** | Swipe up with 3 or 4 fingers. |
| **App Exposé** | Swipe down with 3 or 4 fingers, or press `Ctrl+Super+↓`. |
| **Switch desktops** | Swipe left or right with 3 or 4 fingers. |
| **Quick Look** | Select a file in Files and press `Space`. |
| **Spotlight** | Press `Ctrl+Space` or click the magnifier in the top bar. |
| **Stage Manager** | Click its button in the top bar or press `Ctrl+Super+S`. It is off at first. |

### Top bar

- **Logo menu**, left corner: About This Computer, System Settings, App Store, Force Quit, Sleep, Restart, Shut Down, Lock Screen and Log Out. Force Quit closes the app you pick at once, without saving.
- **Stage Manager button**: turns it on or off, and is highlighted while it is on.
- **Spotlight button**: opens the search.

### Spotlight

Type an app, a file name or a calculation (`12*(3+4)`, `sqrt(2)`, `200*15%`).

- `↑` `↓` to choose, `Enter` to open. On a calculation, `Enter` copies the result.
- `Ctrl+Enter` opens a new window of an app, or the folder of a file.
- `Ctrl+Y` shows a file in Quick Look.

Files are searched by name in your home folder. Hidden folders are skipped.

### Stage Manager

- Click a group on the left to bring it on stage. The current one takes its place.
- `Shift`-click a group, or drag it to the middle, to add it to the current stage.
- Drag a window onto the strip to take it off the stage.
- Right-click a group to separate or close its windows.

## Wallpapers

Pick one in **Settings → Background**. Your current wallpaper is not changed.

![The wallpapers made for GMac](docs/wallpapers.jpg)

These 17 were made for GMac by [`tools/make_wallpapers.py`](tools/make_wallpapers.py). The installer downloads 12 more in the style of Big Sur, Monterey, Ventura and Sonoma from [WhiteSur-wallpapers](https://github.com/vinceliuice/WhiteSur-wallpapers).

## Settings

Turn single features on or off and change the shortcuts:

```bash
gnome-extensions prefs gmac@qaxxorovxd.github.io
```

If `Ctrl+Space` gets in the way of autocomplete in your code editor, change it there.

To go back to Ubuntu's own icons:

```bash
gsettings reset org.gnome.desktop.interface icon-theme
```

## Troubleshooting

Check the session type. Gestures need `wayland`:

```bash
echo $XDG_SESSION_TYPE
```

Status and errors:

```bash
gnome-extensions info gmac@qaxxorovxd.github.io
journalctl --user -b -o cat | grep -i -A5 gmac
```

## Uninstall

This also removes the wallpapers and icons, and brings back your previous icon theme:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash -s -- --uninstall
```

## Credits

[WhiteSur icons](https://github.com/vinceliuice/WhiteSur-icon-theme) (GPL-3.0) and [WhiteSur wallpapers](https://github.com/vinceliuice/WhiteSur-wallpapers) (MIT) are by vinceliuice. They are downloaded from their own repositories and are not part of this one. GMac is not affiliated with Apple.
