/* exported shellStyle, gtk3Style, gtk4Style */
'use strict';

const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const { css, mix } = Me.imports.palette;

const HEADER = '/* Written by GMac from the wallpaper colours. Changes are lost. */\n';
const RADIUS = 12;

function shellStyle(p) {
    const text = alpha => css(p.text, alpha);
    const bar = alpha => css(p.barText, alpha);
    const accent = css(p.accent);
    const accentText = css(p.accentText);
    const surface = css(p.surface, p.menuAlpha);
    const white = alpha => css([255, 255, 255], alpha);

    return `${HEADER}
#panel, #panel.solid {
    background-color: ${css(p.barSurface, p.barAlpha)};
    box-shadow: none;
}
#panel .panel-button { color: ${bar(1)}; }
#panel .panel-button:hover { box-shadow: inset 0 0 0 100px ${bar(0.12)}; }
#panel .panel-button:active, #panel .panel-button:focus,
#panel .panel-button:checked, #panel .panel-button:overview {
    box-shadow: inset 0 0 0 100px ${bar(0.2)};
}
#panel .panel-button.clock-display { box-shadow: none; }
#panel .panel-button.clock-display .clock { color: ${bar(1)}; }
#panel .panel-button.clock-display:hover .clock { box-shadow: inset 0 0 0 100px ${bar(0.12)}; }
#panel .panel-button.clock-display:active .clock { box-shadow: inset 0 0 0 100px ${bar(0.2)}; }

#panel:overview { background-color: transparent; }
#panel:overview .panel-button,
#panel:overview .panel-button.clock-display .clock { color: ${white(0.95)}; }
#panel:overview .panel-button:hover { box-shadow: inset 0 0 0 100px ${white(0.12)}; }
#panel:overview .panel-button:overview,
#panel:overview .panel-button:active,
#panel:overview .panel-button:checked { box-shadow: inset 0 0 0 100px ${white(0.2)}; }

#overviewGroup { background-color: ${css(p.overview)}; }
.search-entry, .search-entry:hover, .search-entry:focus {
    background-color: ${white(0.12)};
    border-color: transparent;
    color: ${white(0.95)};
}
.search-entry:focus { box-shadow: inset 0 0 0 2px ${accent}; }
.search-entry .search-entry-icon, .search-entry StLabel.hint-text { color: ${white(0.7)}; }

#dash .dash-background, .dash-background {
    background-color: transparent;
    border-color: transparent;
    box-shadow: none;
}
/* Without a background, the grid button needs a shadow on light pictures. */
.show-apps .show-apps-icon { icon-shadow: 0 1px 4px rgba(0, 0, 0, 0.7); }
.app-well-app-running-dot { background-color: ${accent}; }
.dash-label {
    background-color: ${surface};
    color: ${text(1)};
}

.popup-menu { color: ${text(1)}; }
.popup-menu-content, .candidate-popup-content, .switcher-list,
.modal-dialog, .osd-window, .notification-banner,
.workspace-switcher-container {
    background-color: ${surface};
    border: 1px solid ${text(0.12)};
    color: ${text(1)};
}
.popup-menu-item { color: ${text(1)}; }
.popup-menu-item:hover, .popup-menu-item:focus, .popup-menu-item:active {
    background-color: ${accent} !important;
    color: ${accentText};
}
.popup-menu-item:checked { background-color: ${text(0.08)} !important; }
.popup-menu-item:checked:hover, .popup-menu-item:checked:focus {
    background-color: ${accent} !important;
}
.popup-menu-item:insensitive { color: ${text(0.5)}; }
.popup-inactive-menu-item { color: ${text(1)}; }
.popup-sub-menu { background-color: ${text(0.06)}; }
.popup-separator-menu-item .popup-separator-menu-item-separator {
    background-color: ${text(0.14)};
}

.slider {
    color: ${accent};
    -barlevel-background-color: ${text(0.15)};
    -barlevel-active-background-color: ${accent};
}
.level { -barlevel-active-background-color: ${accent}; -barlevel-background-color: ${text(0.15)}; }

StEntry, StEntry:hover, StEntry:focus {
    background-color: ${text(0.08)};
    border-color: transparent;
    box-shadow: none;
    color: ${text(1)};
    selection-background-color: ${accent};
    selected-color: ${accentText};
}
StEntry:focus { box-shadow: inset 0 0 0 2px ${accent}; }
StEntry StLabel.hint-text { color: ${text(0.6)}; }

.switcher-list .item-box:selected, .switcher-list .item-box:outlined {
    background-color: ${text(0.14)};
    color: ${text(1)};
}
.button, .modal-dialog-button {
    background-color: ${text(0.08)};
    border-color: transparent;
    box-shadow: none;
    color: ${text(1)};
}
.button:hover, .button:focus,
.modal-dialog-button:hover, .modal-dialog-button:focus { background-color: ${text(0.16)}; }
.modal-dialog-button:default { background-color: ${accent}; color: ${accentText}; }
.headline, .message-dialog-title, .message-dialog-description,
.end-session-dialog-battery-warning { color: ${text(1)}; }

.message, .events-button, .world-clocks-button, .weather-button {
    background-color: ${text(0.06)};
    border-color: transparent;
    box-shadow: none;
    color: ${text(1)};
}
.message:hover, .message:focus, .events-button:hover, .events-button:focus,
.world-clocks-button:hover, .world-clocks-button:focus,
.weather-button:hover, .weather-button:focus { background-color: ${text(0.12)}; }
.message .message-title, .message .message-body,
.message-list-placeholder, .no-events-label { color: ${text(1)}; }
.message .message-secondary-bin { color: ${text(0.7)}; }
/* A banner is a message too, but floats on its own. */
.notification-banner, .notification-banner:hover, .notification-banner:focus {
    background-color: ${css(p.surface, Math.max(0.92, p.menuAlpha))};
    border: 1px solid ${text(0.12)};
}
.message-list { border-color: ${text(0.12)}; }

.calendar { background-color: transparent; border-color: transparent; box-shadow: none; }
.calendar .calendar-month-header .calendar-month-label { color: ${text(1)}; }
.calendar .calendar-day { color: ${text(1)}; }
.calendar .calendar-day-heading, .calendar .calendar-week-number { color: ${text(0.6)}; }
.calendar .calendar-day.calendar-other-month { color: ${text(0.4)}; }
.calendar .calendar-day:hover, .calendar .calendar-day:focus { background-color: ${text(0.1)}; }
.calendar .calendar-day.calendar-today,
.calendar .calendar-day.calendar-today:hover,
.calendar .calendar-day.calendar-today:selected {
    background-color: ${accent};
    color: ${accentText};
}
.datemenu-today-button, .datemenu-today-button .day-label,
.datemenu-today-button .date-label { color: ${text(1)}; }
.datemenu-today-button:hover, .datemenu-today-button:focus { background-color: ${text(0.1)}; }
`;
}

/** Colours shared by both toolkits. */
function toolkitColors(p) {
    const text = alpha => css(p.text, alpha);
    return {
        text,
        window: css(p.surface, p.alpha),
        // Popups have no blurred backdrop, so they stay nearly solid.
        popup: css(mix(p.surface, p.text, 0.03), 0.96),
        accent: css(p.accent),
        accentText: css(p.accentText),
    };
}

function gtk4Style(p) {
    const { text, window, popup, accent, accentText } = toolkitColors(p);
    return `${HEADER}
@define-color accent_color ${accent};
@define-color accent_bg_color ${accent};
@define-color accent_fg_color ${accentText};
@define-color window_bg_color ${window};
@define-color window_fg_color ${text(1)};
@define-color view_bg_color transparent;
@define-color view_fg_color ${text(1)};
@define-color headerbar_bg_color transparent;
@define-color headerbar_backdrop_color transparent;
@define-color headerbar_fg_color ${text(1)};
@define-color headerbar_border_color ${text(0.15)};
@define-color headerbar_shade_color ${text(0.1)};
@define-color card_bg_color ${text(0.07)};
@define-color card_fg_color ${text(1)};
@define-color card_shade_color ${text(0.1)};
@define-color dialog_bg_color ${popup};
@define-color dialog_fg_color ${text(1)};
@define-color popover_bg_color ${popup};
@define-color popover_fg_color ${text(1)};
popover listview, popover list { background-color: transparent; }
`;
}

function gtk3Style(p, glassEditor) {
    const { text, window, popup, accent, accentText } = toolkitColors(p);
    // The desktop icons are a GTK window that has to stay invisible.
    const windows = 'window.background:not(.popup):not(.desktopwindow)';
    return `${HEADER}
@define-color theme_bg_color ${window};
@define-color theme_fg_color ${text(1)};
@define-color theme_base_color ${window};
@define-color theme_text_color ${text(1)};
@define-color theme_selected_bg_color ${accent};
@define-color theme_selected_fg_color ${accentText};

${windows} {
    background-color: ${window};
    background-image: none;
    color: ${text(1)};
}
window.csd:not(.maximized):not(.fullscreen):not(.tiled):not(.popup) > decoration,
window.background.csd.unified:not(.maximized):not(.fullscreen):not(.tiled) {
    border-radius: ${RADIUS}px;
}
/* GTK does not draw the window colour below a separate title bar. */
window.background.csd:not(.unified):not(.maximized):not(.fullscreen):not(.tiled):not(.popup) {
    border-radius: 0 0 ${RADIUS}px ${RADIUS}px;
}

/* Some themes fill this layer, which lies below the whole window. */
window decoration, window.background.csd decoration, dialog.background.csd decoration {
    background-color: transparent;
    background-image: none;
}

/* Everything inside a window shows the window's own colour. */
window headerbar, window .titlebar, window headerbar:backdrop, window .titlebar:backdrop,
window searchbar > revealer > box, window .search-bar, window actionbar > revealer > box,
window toolbar, window .toolbar, window statusbar, window .pathbar,
window stack, window notebook, window notebook > header, window notebook > stack,
window viewport, window scrolledwindow, window .sidebar, window placessidebar,
window placessidebar list, window .view:not(.sourceview), window .view:not(.sourceview):backdrop, window iconview,
window treeview.view, window treeview.view header button, window list, window .content-view,
window textview:not(.sourceview), window textview:not(.sourceview) text,
window list > row:not(:selected):not(:hover), window flowbox,
window .background:not(popover):not(menu) {
    background-color: transparent;
    background-image: none;
}
window headerbar, window .titlebar, window notebook > header, window .sidebar,
window actionbar > revealer > box, window toolbar, window searchbar > revealer > box {
    border-color: ${text(0.12)};
    box-shadow: none;
}
window headerbar, window headerbar label, window .titlebar, window .view:not(.sourceview),
window textview:not(.sourceview) text, window treeview.view, window .sidebar, window list > row {
    color: ${text(1)};
}
window headerbar:backdrop label, window .sidebar:backdrop { color: ${text(0.75)}; }
window.csd > .titlebar, window.csd > .titlebar:backdrop {
    background-color: ${window};
    background-image: none;
}
separator { background-color: ${text(0.12)}; background-image: none; }
paned > separator {
    min-width: 1px;
    min-height: 1px;
    margin: 0;
    padding: 0;
    border: none;
}
${glassEditor ? `window textview.sourceview, window textview.sourceview text,
window textview.sourceview border { background-color: transparent; }` : ''}

/* Selected things use the accent colour. */
window .view:not(.sourceview):selected, window iconview:selected, window treeview.view:selected,
window textview text selection, entry selection, label selection, menuitem:hover,
modelbutton:hover, calendar:selected {
    background-color: ${accent};
    background-image: none;
    color: ${accentText};
}
menuitem:hover > *, modelbutton:hover > * { color: ${accentText}; }
window list > row:hover { background-color: ${text(0.06)}; background-image: none; }
window list > row:selected, window placessidebar row:selected {
    background-color: ${text(0.14)};
    background-image: none;
    color: ${text(1)};
}
window list > row:selected label, window list > row:selected image { color: ${text(1)}; }

/* Controls */
window button:not(.flat):not(.suggested-action):not(.destructive-action):not(.titlebutton),
window entry, window spinbutton {
    background-color: ${text(0.08)};
    background-image: none;
    border-color: transparent;
    box-shadow: none;
    color: ${text(1)};
    text-shadow: none;
}
window button:not(.flat):not(.suggested-action):not(.destructive-action):not(.titlebutton):hover {
    background-color: ${text(0.14)};
}
window button:not(.suggested-action):not(.destructive-action):checked,
window button:not(.suggested-action):not(.destructive-action):active {
    background-color: ${text(0.2)};
    background-image: none;
}
window button:disabled label, window button:disabled image { color: ${text(0.4)}; }
window entry:focus { box-shadow: inset 0 0 0 2px ${accent}; }
window button.suggested-action {
    background-color: ${accent};
    background-image: none;
    border-color: transparent;
    color: ${accentText};
}
switch:checked, check:checked, radio:checked, scale highlight, progressbar progress,
levelbar block.filled {
    background-color: ${accent};
    background-image: none;
    border-color: transparent;
}
notebook > header tab:checked { box-shadow: inset 0 -3px ${accent}; }
scrollbar, scrollbar trough { background-color: transparent; border-color: transparent; }

/* Popups */
menu, .menu, .context-menu, popover.background, .csd.popup menu {
    background-color: ${popup};
    background-image: none;
    border-color: ${text(0.14)};
    color: ${text(1)};
}
popover.background list, popover.background scrolledwindow, popover.background viewport,
popover.background stack { background-color: transparent; }

/* On top of the window colour, so together they come out a little darker. */
vte-terminal { -TerminalScreen-background-darkness: ${(p.alpha * 0.8).toFixed(2)}; }
`;
}
