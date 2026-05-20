#!/usr/bin/env python3
"""
Generate the three PNG icons (16, 48, 128) required by manifest.json using
only the Python standard library — no Pillow / external deps.

The icon is a rounded blue square with a small white "sparkle" glyph, so it
reads at both 16x16 (toolbar) and 128x128 (extension manager) without any
font dependencies.

Re-run with `python3 generate_icons.py` from this folder whenever you want
to regenerate the PNGs.
"""

import os
import struct
import zlib

# GitHub Primer "accent.fg" blue (#0969da) gradient → darker blue.
TOP_R, TOP_G, TOP_B = 0x09, 0x69, 0xDA
BOT_R, BOT_G, BOT_B = 0x05, 0x4D, 0xA6
FG = (0xFF, 0xFF, 0xFF, 0xFF)
BG_NONE = (0, 0, 0, 0)


def lerp(a: int, b: int, t: float) -> int:
    return int(round(a + (b - a) * t))


def rounded_square_mask(x: int, y: int, w: int, h: int, radius: int) -> bool:
    """Return True if (x, y) is inside a rounded square of size w x h."""
    if x < radius and y < radius:
        dx, dy = radius - 1 - x, radius - 1 - y
        return dx * dx + dy * dy <= (radius - 1) ** 2
    if x >= w - radius and y < radius:
        dx, dy = x - (w - radius), radius - 1 - y
        return dx * dx + dy * dy <= (radius - 1) ** 2
    if x < radius and y >= h - radius:
        dx, dy = radius - 1 - x, y - (h - radius)
        return dx * dx + dy * dy <= (radius - 1) ** 2
    if x >= w - radius and y >= h - radius:
        dx, dy = x - (w - radius), y - (h - radius)
        return dx * dx + dy * dy <= (radius - 1) ** 2
    return True


def sparkle_alpha(x: int, y: int, size: int) -> float:
    """Return foreground alpha (0..1) for a 4-point sparkle centered in `size`."""
    cx = cy = (size - 1) / 2.0
    dx = x - cx
    dy = y - cy

    # Two crossing "diamond" shapes — one big, one small at 45 degrees.
    def diamond(stretch: float, thickness: float, rotated: bool) -> float:
        if rotated:
            rx = (dx + dy) * 0.7071
            ry = (dy - dx) * 0.7071
        else:
            rx, ry = dx, dy
        # |x|/a + |y|/b <= 1 defines a diamond; smaller "thickness" means
        # the points stretch further.
        a = size * stretch
        b = size * thickness
        val = abs(rx) / a + abs(ry) / b
        # Anti-alias around the boundary.
        return max(0.0, min(1.0, 1.0 - (val - 0.85) * 8.0))

    big = diamond(stretch=0.40, thickness=0.07, rotated=False)
    small = diamond(stretch=0.20, thickness=0.04, rotated=True)
    return max(big, small)


def render(size: int) -> bytes:
    """Render an RGBA image of `size`x`size` and return raw pixel bytes."""
    radius = max(2, size // 5)
    pixels = bytearray()
    for y in range(size):
        t = y / max(1, size - 1)
        bg = (
            lerp(TOP_R, BOT_R, t),
            lerp(TOP_G, BOT_G, t),
            lerp(TOP_B, BOT_B, t),
            255,
        )
        for x in range(size):
            inside = rounded_square_mask(x, y, size, size, radius)
            if not inside:
                pixels.extend(BG_NONE)
                continue
            a = sparkle_alpha(x, y, size)
            if a <= 0:
                pixels.extend(bg)
            else:
                # Blend white sparkle on top of the gradient bg.
                r = lerp(bg[0], FG[0], a)
                g = lerp(bg[1], FG[1], a)
                b = lerp(bg[2], FG[2], a)
                pixels.extend((r, g, b, 255))
    return bytes(pixels)


def _chunk(tag: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def write_png(path: str, size: int, rgba: bytes) -> None:
    """Write `rgba` (size*size*4 bytes) to `path` as a valid PNG."""
    signature = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(
        ">IIBBBBB",
        size,  # width
        size,  # height
        8,  # bit depth
        6,  # color type: RGBA
        0,  # compression
        0,  # filter
        0,  # interlace
    )
    # Each scanline must be prefixed with a filter byte (0 = None).
    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])
    idat = zlib.compress(bytes(raw), 9)
    png = (
        signature
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", idat)
        + _chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def main() -> None:
    here = os.path.dirname(os.path.abspath(__file__))
    for size in (16, 48, 128):
        rgba = render(size)
        out = os.path.join(here, f"icon{size}.png")
        write_png(out, size, rgba)
        print(f"Wrote {out} ({size}x{size})")


if __name__ == "__main__":
    main()
