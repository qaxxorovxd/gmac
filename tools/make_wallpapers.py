#!/usr/bin/env python3
"""Draws the GMac wallpapers. They are original, generated artwork.

    python3 tools/make_wallpapers.py [output folder] [width]

Needs numpy and Pillow.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image


def rgb(code):
    return np.array([int(code[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


def ramp(t, colors):
    """Smooth colour gradient; t is 0..1."""
    stops = np.linspace(0, 1, len(colors))
    table = np.stack([rgb(c) for c in colors])
    t = np.clip(t, 0, 1)
    return np.stack([np.interp(t, stops, table[:, i]) for i in range(3)],
                    -1).astype(np.float32)


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def grid(width, height):
    """x is 0..16/9 and y is 0..1, both growing right and down."""
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    return x / height, y / height


def mix(base, color, alpha):
    return base + (color - base) * alpha[..., None]


def curve(x, rng, octaves=3):
    total = np.zeros_like(x)
    for i in range(octaves):
        total += np.sin(x * rng.uniform(1.0, 2.0) * (1.6 ** i) + rng.uniform(0, 6.28)) / (2 ** i)
    return total


def waves(x, y, rng, colors):
    """Broad folded ribbons, each with a lit crest and a soft shadow."""
    image = ramp(y * 0.8 + x * 0.12, colors[:2])
    pixel = float(y[1, 0] - y[0, 0])
    layers = colors[2:]
    for i, color in enumerate(layers):
        level = 0.24 + 0.74 * i / len(layers)
        tilt = rng.uniform(-0.16, 0.16)
        edge = level + tilt * (x - 0.9) + 0.085 * curve(x, rng)
        depth = y - edge
        image *= (1 - 0.30 * np.exp(-np.clip(-depth, 0, None) / 0.05) * (depth < 0))[..., None]
        fill = ramp(np.clip(depth / 0.5, 0, 1), [color, colors[(i + 3) % len(colors)]])
        light = np.exp(-np.clip(depth, 0, None) / 0.035) * 0.16
        fill = fill + (1 - fill) * light[..., None]
        image = mix(image, fill, smooth(depth / pixel / 1.6 + 0.5))
    return image


def flow(x, y, rng, colors):
    """Liquid colour made by bending a gradient several times."""
    u, v = x.copy(), y.copy()
    for i in range(4):
        k = 1.25 * 1.45 ** i
        a, b = rng.uniform(0, 6.28, 2)
        u, v = (u + 0.30 / (i + 1) * np.sin(k * v * 2.1 + a),
                v + 0.30 / (i + 1) * np.sin(k * u * 1.7 + b))
    t = 0.5 + 0.5 * np.sin(1.9 * u + 2.3 * v + rng.uniform(0, 6.28))
    image = ramp(t, colors)
    sheen = 0.5 + 0.5 * np.sin(5.0 * u - 3.2 * v)
    return image * (0.86 + 0.20 * sheen[..., None])


def petals(x, y, rng, colors):
    """Large overlapping discs that open from the lower edge."""
    image = ramp(y, colors[:2])
    pixel = float(y[1, 0] - y[0, 0])
    layers = colors[2:]
    count = int(rng.integers(6, 11))
    phase, lean, size = rng.uniform(0, 1), rng.uniform(-0.45, 0.45), rng.uniform(0.85, 1.2)
    for i in range(count):
        angle = np.pi * (0.06 + 0.88 * ((phase + i * 0.618) % 1))
        reach = 0.62 - 0.30 * i / count
        cx = 0.89 + lean + 1.15 * reach * np.cos(angle)
        cy = 1.10 - 0.95 * reach * np.sin(angle)
        radius = size * (0.50 - 0.20 * i / count)
        distance = np.hypot(x - cx, y - cy) - radius
        image *= (1 - 0.22 * np.exp(-np.clip(distance, 0, None) / 0.06) * (distance > 0))[..., None]
        shade = np.clip(-distance / radius, 0, 1)
        fill = ramp(shade, [layers[i % len(layers)], layers[(i + 1) % len(layers)]])
        rim = np.exp(-np.clip(-distance, 0, None) / 0.02) * 0.22
        fill = fill + (1 - fill) * rim[..., None]
        image = mix(image, fill, 0.93 * smooth(-distance / pixel / 1.6 + 0.5))
    return image


def ridges(x, y, rng, colors):
    """Quiet mountains fading into haze under a low sun."""
    sky, sun, far, near = colors[:3], colors[3], colors[4], colors[5]
    image = ramp(y / 0.72, sky)
    pixel = float(y[1, 0] - y[0, 0])
    cx, cy = rng.uniform(0.55, 1.25), rng.uniform(0.30, 0.42)
    distance = np.hypot(x - cx, y - cy)
    image = mix(image, rgb(sun), 0.45 * np.exp(-(distance / 0.26) ** 1.3))
    image = mix(image, rgb(sun), smooth((0.075 - distance) / pixel / 1.6 + 0.5))
    count = 6
    for i in range(count):
        near_ness = i / (count - 1)
        height = 0.50 + 0.42 * near_ness ** 1.15
        rough = 0.045 * curve(x * 1.7, rng, 5) + 0.018 * curve(x * 6, rng, 3) * (0.4 + near_ness)
        depth = y - (height + rough)
        color = ramp(np.full_like(x, near_ness), [far, near])
        haze = np.clip(depth / 0.30, 0, 1) * (1 - near_ness) * 0.45
        color = mix(color, rgb(sky[2]), haze)
        image = mix(image, color, smooth(depth / pixel / 1.6 + 0.5))
    return image


WALLPAPERS = {
    'Coast': (waves, 11, '0b1f4b 3f6fd8 5aa9f0 2f6fe0 6a4fd0 d0508f f07f6a'),
    'Dusk': (waves, 23, '1a1036 5b2a86 8e3fa8 d0487f f0725c f7a55a 4a2378'),
    'Lagoon': (waves, 35, '05263b 0e7c86 27b3a5 7fe0c0 1c8fb0 0e5a8a 0a3558'),
    'Graphite': (waves, 47, '17181c 3a3d45 5a5e69 2c2f37 43474f 24262c 121316'),
    'Blossom': (waves, 52, 'ffe9ec ffc7d3 ff9fb6 f77fa6 c98be0 9aa6f2 ffd9c9'),
    'Silk': (flow, 3, '0d1b4c 2b5fd9 8fc7ff f3d9ff d873c8 5a2a9c'),
    'Ember': (flow, 14, '2a0a1c 8c1c3f e8503a ffb35c ffe6b0 c23a5a'),
    'Mint': (flow, 27, '063a3a 14918a 7fe3c4 eafff2 6cc6e8 1f5f9c'),
    'Orchid': (flow, 38, '1b0f3b 5a2fa8 b06ae6 ffc4ec ff8fa8 7a3fc2'),
    'Midnight': (flow, 49, '05060f 101a3d 263f86 4a6fc0 1a2350 070914'),
    'Tangerine': (petals, 5, 'ffe3c2 ffb27a ff8a3c f2553d ffb347 e23d6b'),
    'Iris': (petals, 6, '0c1236 2a2f7a 4757d6 8a63e8 c78bf5 3a8df0'),
    'Fern': (petals, 7, '06281f 0f5a45 1d9a6c 73cf8a c9f0a4 178a8a'),
    'Dawn': (ridges, 8, '6f8fd6 f3b7b0 ffe0bd fff3d6 c79bb0 3c2f5c'),
    'Summit': (ridges, 19, '3f86d9 9cc9f2 e6f3fb ffffff 8db4d6 1c3c5e'),
    'Sunset': (ridges, 31, '2b1b57 c9486b ffb06b ffe9a8 a8476f 1c1033'),
    'Moonlight': (ridges, 44, '060b1f 16264f 3f5c93 e9f0ff 30497c 050914'),
}


def draw(job):
    name, folder, width = job
    style, seed, colors = WALLPAPERS[name]
    height = width * 9 // 16
    rng = np.random.default_rng(seed)
    image = style(*grid(width, height), rng, colors.split())
    # A little noise keeps wide gradients free of visible bands.
    image = image * 255 + rng.normal(0, 0.8, image.shape[:2]).astype(np.float32)[..., None]
    path = os.path.join(folder, f'{name}.jpg')
    Image.fromarray(np.clip(image + 0.5, 0, 255).astype(np.uint8)).save(
        path, quality=90, optimize=True)
    return path


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else 'wallpapers'
    width = int(sys.argv[2]) if len(sys.argv) > 2 else 3840
    os.makedirs(folder, exist_ok=True)
    with ProcessPoolExecutor(min(3, os.cpu_count() or 1)) as pool:
        for path in pool.map(draw, [(name, folder, width) for name in WALLPAPERS]):
            print(path)


if __name__ == '__main__':
    main()
