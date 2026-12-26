# GMac

The best parts of the macOS workflow, on GNOME, with a glass theme that takes its colors from your wallpaper. WhiteSur icons and 29 wallpapers in 4K come with it.

**Needs** GNOME 42 (Ubuntu 22.04). Touchpad gestures need a Wayland session.

## Install or update

One command does both:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash
```

It installs GMac if you don't have it, and updates it to the latest version if you do. Your settings are kept.

Then **log out and back in**. New code only starts after that.

To skip the icons, wallpapers or terminal colors:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash -s -- --no-icons --no-wallpapers --no-terminal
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
| **Dock magnification** | Move the pointer over the dock: icons grow below it and their neighbors move aside. |
| **Find the pointer** | Move the mouse quickly back and forth and the pointer grows for a moment. |
| **Stage Manager** | Click its button in the top bar or press `Ctrl+Super+S`. It is off at first. |

### Glass theme

![The glass theme with a light and a dark wallpaper](docs/theme.jpg)

- Windows and the top bar are 60% opaque, over a blurred copy of the wallpaper. If text would be hard to read, they get a little more solid.
- Highlights, switches and menus use the main color of the wallpaper. Change the wallpaper and the colors follow.
- It follows the light and dark style in **Settings → Appearance**.
- The dock has no background.

Good to know:

- The top bar, menus and dock change at once. **Apps change the next time they start**, and Files keeps running in the background, so log out and back in to refresh everything.
- Apps that draw their own background (Chrome, VS Code, Snap apps such as Firefox) cannot be themed. They are made 90% opaque as a whole.
- Both values can be changed in the [settings](#settings). Turn **Glass Theme** off there to get your own theme back.
- It adds one line to `~/.config/gtk-3.0/gtk.css` and `~/.config/gtk-4.0/gtk.css`. Your own rules in them are kept.

### Lock screen

![The lock screen](docs/lock-screen.jpg)

The date and a large clock at the top, your picture and password at the bottom, over your sharp wallpaper. Press `Super+L` to see it. Only the looks change: the password is still checked by GNOME itself, and no other part of GMac runs while the screen is locked.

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

## Terminal

The installer adds a **macOS Dark** profile to GNOME Terminal, in the system colors of macOS dark mode, and makes it the default. It keeps the font and other options of your current profile. New windows use it at once.

Your own profile is not changed. To go back, open the terminal's **Preferences**, click the arrow next to your profile and choose **Set as default**. Updates leave your choice alone.

## Settings

Turn single features on or off, set the opacity and dock magnification, and change the shortcuts:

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

This also removes the theme, wallpapers, icons and terminal profile, and brings back your previous icon theme and profile:

```bash
curl -fsSL https://raw.githubusercontent.com/qaxxorovxd/gmac/main/install.sh | bash -s -- --uninstall
```

## Credits

The terminal colors are based on *Apple System Colors* from [iTerm2-Color-Schemes](https://github.com/mbadolato/iTerm2-Color-Schemes) (MIT).

[WhiteSur icons](https://github.com/vinceliuice/WhiteSur-icon-theme) (GPL-3.0) and [WhiteSur wallpapers](https://github.com/vinceliuice/WhiteSur-wallpapers) (MIT) are by vinceliuice. They are downloaded from their own repositories and are not part of this one. GMac is not affiliated with Apple.
