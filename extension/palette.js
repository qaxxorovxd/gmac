/* exported createPalette, css, mix */
'use strict';

const HUE_BINS = 24;
const MIN_CONTRAST = 4.5;
const BLUR_RADIUS = 3;
const BLUR_PASSES = 3;

function mix(a, b, amount) {
    return a.map((v, i) => v + (b[i] - v) * amount);
}

function css(color, alpha = 1) {
    return `rgba(${color.map(v => Math.round(v)).join(', ')}, ${alpha.toFixed(3)})`;
}

function luminance(color) {
    const [r, g, b] = color.map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
}

function toHsl([r, g, b]) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const l = (max + min) / 2;
    if (delta === 0)
        return [0, 0, l];

    const s = delta / (1 - Math.abs(2 * l - 1));
    let h;
    if (max === r)
        h = ((g - b) / delta + 6) % 6;
    else if (max === g)
        h = (b - r) / delta + 2;
    else
        h = (r - g) / delta + 4;
    return [h / 6, s, l];
}

function fromHsl([h, s, l]) {
    const a = s * Math.min(l, 1 - l);
    return [0, 8, 4].map(n => {
        const k = (n + h * 12) % 12;
        return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    });
}

function average(colors) {
    const sum = [0, 0, 0];
    for (const color of colors)
        color.forEach((v, i) => (sum[i] += v));
    return sum.map(v => v / Math.max(1, colors.length));
}

/** The most present vivid colour, made light or dark enough for buttons. */
function pickAccent(colors, dark) {
    const bins = Array.from({ length: HUE_BINS }, () => ({ weight: 0, sum: [0, 0, 0] }));
    for (const color of colors) {
        const [h, s, l] = toHsl(color);
        const weight = s * s * (1 - Math.abs(2 * l - 1));
        const bin = bins[Math.floor(h * HUE_BINS) % HUE_BINS];
        bin.weight += weight;
        color.forEach((v, i) => (bin.sum[i] += v * weight));
    }

    const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
    if (best.weight / colors.length < 0.01)
        return dark ? [138, 146, 160] : [92, 100, 114]; // a grey wallpaper

    const [h, s, l] = toHsl(best.sum.map(v => v / best.weight));
    const range = dark ? [0.56, 0.68] : [0.42, 0.52];
    return fromHsl([h, Math.clamp(s, 0.45, 0.85), Math.clamp(l, ...range)]);
}

function blur(colors, width, height) {
    const pass = (source, count, stride, lines, lineStride) => {
        const target = new Array(source.length);
        for (let line = 0; line < lines; line++) {
            for (let i = 0; i < count; i++) {
                const window = [];
                for (let d = -BLUR_RADIUS; d <= BLUR_RADIUS; d++) {
                    const at = Math.clamp(i + d, 0, count - 1);
                    window.push(source[line * lineStride + at * stride]);
                }
                target[line * lineStride + i * stride] = average(window);
            }
        }
        return target;
    };

    for (let i = 0; i < BLUR_PASSES; i++) {
        colors = pass(colors, width, 1, height, width);
        colors = pass(colors, height, width, width, 1);
    }
    return colors;
}

/** Raises the opacity until text can be read on top of every colour below. */
function readableAlpha(surface, text, below, alpha) {
    while (alpha < 1 && below.some(c => contrast(mix(c, surface, alpha), text) < MIN_CONTRAST))
        alpha += 0.02;
    return Math.min(1, alpha);
}

/**
 * @param {number[][]} colors - pixels of the scaled down wallpaper
 * @param {number} width - pixels per row
 * @param {boolean} dark - whether the system uses the dark style
 * @param {number} opacity - wanted opacity of windows and top bar, 0..1
 */
function createPalette(colors, width, dark, opacity) {
    const height = colors.length / width;
    const overall = average(colors);

    const darkSurface = mix([26, 26, 30], overall, 0.14);
    const lightSurface = mix([250, 250, 252], overall, 0.09);
    const darkText = [28, 28, 32];
    const lightText = [246, 246, 248];

    const surface = dark ? darkSurface : lightSurface;
    const text = dark ? lightText : darkText;

    // What windows are drawn on: the blurred wallpaper, pulled a little
    // towards the surface colour to keep it calm behind text.
    const backdrop = blur(colors, width, height)
        .map(c => mix(c, surface, dark ? 0.30 : 0.40));

    // The top bar lies directly on the wallpaper, so it follows its upper edge.
    const edge = colors.slice(0, width * Math.max(1, Math.round(height * 0.05)));
    const darkBar = dark || luminance(average(edge)) < 0.40;
    const barSurface = darkBar ? darkSurface : lightSurface;
    const barText = darkBar ? lightText : darkText;

    const accent = pickAccent(colors, dark);
    return {
        dark,
        surface,
        text,
        alpha: readableAlpha(surface, text, backdrop, opacity),
        barSurface,
        barText,
        barAlpha: readableAlpha(barSurface, barText, edge, opacity),
        // Menus float over other windows without a blur behind them.
        menuAlpha: Math.min(1, opacity + 0.26),
        accent,
        accentText: contrast(accent, [255, 255, 255]) >= 3 ? [255, 255, 255] : darkText,
        overview: mix([30, 30, 34], overall, 0.16),
        backdrop,
        width,
        height,
    };
}
