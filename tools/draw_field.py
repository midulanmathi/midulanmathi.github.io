"""Engrave two interfering circular waves on a fixed character lattice.

python3 tools/draw_field.py regenerates the still and 8×6 motion plate.
No font, image library, randomness or browser rendering required.
"""
from math import exp, hypot, sin, tau
from pathlib import Path
from struct import pack
from zlib import compress, crc32

ROOT = Path(__file__).resolve().parents[1]
W, H = 512, 272
COLS, ROWS = 8, 6
# Transparent paper, then six phosphor intensities. Each mark fits a 4×4 cell.
INK = ['000000', '284877', '365c92', '497ab1', '6698cb', '94bce0', 'c1dcf3']
TYPE = {'.': (0, 0, 4), ':': (4, 0, 4), '-': (0, 0, 14),
        '/': (2, 4, 8), '\\': (8, 4, 2), '+': (4, 14, 4), '=': (14, 0, 14)}


def stamp(image, x, y, glyph, ink):
    for j, bits in enumerate(TYPE[glyph]):
        for i in range(3):
            if bits & (8 >> i):
                image[(y * 4 + j) * W + x * 4 + i] = ink


def plate(phase):
    image = bytearray(W * H)
    skyline = [None] * (W // 4)
    # Near-to-far scan conversion: the crest of a wave hides the sheet behind it.
    for row in range(23):
        y = -1 + row / 11
        last = None
        for col in range(77):
            x = -1 + col / 38
            a, b = hypot(x + .45, (y - .16) * .79), hypot(x - .46, (y + .18) * .79)
            wave = exp(-1.35 * a) * sin(10.7 * a - phase) + exp(-1.35 * b) * sin(10.7 * b - phase + 1.1)
            # Dim outer samples gradually break into isolated dots, like an etching.
            u = round(63 + 38 * x + 20 * y)
            v = round(34 + 7 * x - 19 * y - 12 * wave)
            slope = 0 if last is None else v - last
            last = v
            lower = skyline[u]
            if not 0 <= v < H // 4 or (lower is not None and v >= lower):
                continue
            skyline[u] = v
            ink = min(6, max(1, round(3.7 - 1.6 * y + 2 * wave - slope)))
            for hatch in range(v + 1, min(lower or v, v + 4)):
                if (col + hatch) % 3 == 0:
                    stamp(image, u, hatch, '.', max(1, ink - 2))
            glyph = '/' if slope < 0 else '\\' if slope > 0 else '-'
            if ink == 1:
                glyph = '.'
            elif not col % 8:
                glyph = ':' if ink < 4 else '+'
            stamp(image, u, v, glyph, ink)
    return image


def png(path, width, height, pixels):
    def chunk(name, data):
        return pack('>I', len(data)) + name + data + pack('>I', crc32(name + data))
    scan = b''.join(b'\0' + pixels[y:y + width] for y in range(0, len(pixels), width))
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', pack('>2I5B', width, height, 8, 3, 0, 0, 0))
                     + chunk(b'PLTE', bytes.fromhex(''.join(INK))) + chunk(b'tRNS', b'\0')
                     + chunk(b'IDAT', compress(scan, 9)) + chunk(b'IEND', b''))


if __name__ == '__main__':
    stride = W * COLS
    atlas = bytearray(stride * H * ROWS)
    for f in range(COLS * ROWS):
        frame = plate(tau * f / (COLS * ROWS))
        if not f:
            png(ROOT / 'field-still.png', W, H, frame)
        x, y = (f % COLS) * W, (f // COLS) * H
        for line in range(H):
            start = (line + y) * stride + x
            atlas[start:start + W] = frame[line * W:(line + 1) * W]
    png(ROOT / 'field-frames.png', stride, H * ROWS, atlas)
