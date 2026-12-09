"""Ordered Bayer 4x4 cobalt-phosphor CRT dithering utility for portfolio artwork.

Converts source portraits, film posters, game covers, and album sleeves into
crisp, small, palette-quantized PNGs that belong to the site's blue CRT visual
language. Run via:

    uv run --with pillow --with numpy python3 tools/dither_media.py ...
"""
from collections import deque
from pathlib import Path
import argparse
import numpy as np
from PIL import Image, ImageEnhance, ImageOps

# 6-tone cobalt phosphor ramp (dark tube shadow -> bright phosphor highlight)
PALETTE_COBALT = np.array([
    [9, 20, 44],      # 0: deep tube shadow
    [22, 45, 88],     # 1: dark cobalt
    [45, 82, 138],    # 2: mid phosphor
    [84, 133, 198],   # 3: bright midtone
    [146, 192, 240],  # 4: highlight
    [224, 238, 255],  # 5: phosphor peak
], dtype=np.uint8)

# 6-tone cobalt + subtle hue-tinted ramp (keeps ~24% original hue on covers so
# iconic album/film color cues still read while staying unmistakably CRT-blue)
BAYER_4X4 = (np.array([
    [0,  8,  2, 10],
    [12, 4, 14,  6],
    [3, 11,  1,  9],
    [15, 7, 13,  5],
], dtype=np.float32) + 0.5) / 16.0 - 0.5


def bayer_dither_luma(gray: np.ndarray, palette: np.ndarray, spread: float = 0.85) -> np.ndarray:
    """Map grayscale [0..1] array to RGB uint8 via 4x4 Bayer ordered dithering."""
    h, w = gray.shape
    levels = len(palette) - 1
    tile = np.tile(BAYER_4X4, (h // 4 + 1, w // 4 + 1))[:h, :w]
    dithered = np.clip(gray * levels + tile * spread, 0, levels)
    idx = np.rint(dithered).astype(np.int32)
    return palette[idx]


def process_portrait(src: Path, dst: Path, size: int = 64) -> None:
    """Flood-fill white background to transparent and Bayer-dither into 8-bit cobalt."""
    im = Image.open(src).convert("RGB")
    # Crop slightly tighter square around face/shoulders (bottom-anchored so shoulders sit cleanly)
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = max(0, (h - side) // 2)
    im = im.crop((left, top, left + side, top + side))

    # Work at 256x256 for clean flood-fill edge detection before pixel downsample
    work = im.resize((256, 256), Image.Resampling.LANCZOS)
    arr = np.asarray(work, dtype=np.float32)
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    # BFS flood-fill from image border for near-white studio background
    bg = np.zeros((256, 256), dtype=bool)
    q = deque()
    for x in range(256):
        for y in (0, 255):
            if luma[y, x] >= 236 and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(256):
        for x in (0, 255):
            if luma[y, x] >= 236 and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < 256 and 0 <= nx < 256 and not bg[ny, nx]:
                if luma[ny, nx] >= 224:
                    bg[ny, nx] = True
                    q.append((ny, nx))

    # Dilate background mask by 1px to kill any light fringe halo around hair/ears
    bg_pad = np.pad(bg, 1, mode="edge")
    bg_dil = (
        bg_pad[1:-1, 1:-1] | bg_pad[:-2, 1:-1] | bg_pad[2:, 1:-1] |
        bg_pad[1:-1, :-2] | bg_pad[1:-1, 2:]
    )
    fg_mask = Image.fromarray(((~bg_dil).astype(np.uint8) * 255), mode="L")
    fg_mask_small = fg_mask.resize((size, size), Image.Resampling.BILINEAR)
    alpha = (np.asarray(fg_mask_small) >= 145).astype(np.uint8) * 255

    # Contrast-tuned grayscale downsample for sharp 8-bit readability (preserve eye/hair detail)
    gray_im = work.convert("L")
    gray_im = ImageEnhance.Contrast(gray_im).enhance(1.12)
    gray_im = ImageEnhance.Sharpness(gray_im).enhance(1.25)
    gray_small = gray_im.resize((size, size), Image.Resampling.BOX)
    g = np.asarray(gray_small, dtype=np.float32) / 255.0
    # Lift deep shadows slightly so hair curls & eyes read cleanly on dark CRT glass
    g = np.power(np.clip(g, 0.0, 1.0), 0.78) * 0.94 + 0.04

    rgb = bayer_dither_luma(g, PALETTE_COBALT, spread=0.80)
    rgba = np.dstack([rgb, alpha])
    out = Image.fromarray(rgba, mode="RGBA")
    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst, optimize=True)


def process_cover(src: Path, dst: Path, width: int, height: int, tint_keep: float = 0.22) -> None:
    """Crop-fit cover art to width x height and apply cobalt-phosphor Bayer dither."""
    im = Image.open(src).convert("RGB")
    im = ImageOps.fit(im, (width, height), method=Image.Resampling.LANCZOS, centering=(0.5, 0.45))
    im = ImageEnhance.Contrast(im).enhance(1.18)
    im = ImageEnhance.Sharpness(im).enhance(1.2)

    arr = np.asarray(im, dtype=np.float32) / 255.0
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    # Normalize slight extreme dark/light clips while keeping mood
    lo, hi = np.percentile(luma, [2, 98])
    if hi - lo > 0.15:
        luma = np.clip((luma - lo) / (hi - lo), 0.0, 1.0)
    luma = np.power(luma, 0.94)

    cobalt = bayer_dither_luma(luma, PALETTE_COBALT, spread=0.78).astype(np.float32)

    if tint_keep > 0.0:
        # Subtle phosphor-filtered color bleed from original artwork so iconic hues
        # (Kiss Land green, Enter the Void magenta, 2001 HAL red) remain recognizable
        src_255 = arr * 255.0
        blended = cobalt * (1.0 - tint_keep) + src_255 * tint_keep
        # Re-apply subtle 2px horizontal CRT scanline modulation
        blended[1::2, :, :] *= 0.91
        rgb = np.clip(np.rint(blended), 0, 255).astype(np.uint8)
    else:
        cobalt[1::2, :, :] *= 0.91
        rgb = np.clip(np.rint(cobalt), 0, 255).astype(np.uint8)

    out = Image.fromarray(rgb, mode="RGB").quantize(colors=48, method=Image.Quantize.MEDIANCUT)
    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst, optimize=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p1 = sub.add_parser("portrait")
    p1.add_argument("src", type=Path)
    p1.add_argument("dst", type=Path)
    p1.add_argument("--size", type=int, default=64)

    p2 = sub.add_parser("cover")
    p2.add_argument("src", type=Path)
    p2.add_argument("dst", type=Path)
    p2.add_argument("--width", type=int, required=True)
    p2.add_argument("--height", type=int, required=True)
    p2.add_argument("--tint", type=float, default=0.22)

    args = ap.parse_args()
    if args.cmd == "portrait":
        process_portrait(args.src, args.dst, size=args.size)
    else:
        process_cover(args.src, args.dst, width=args.width, height=args.height, tint_keep=args.tint)


if __name__ == "__main__":
    main()
