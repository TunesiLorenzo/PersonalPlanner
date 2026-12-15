"""Generate the app icons (PNG + SVG) with no dependencies. Run: python tools/make_icons.py"""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (15, 18, 21)
ACCENT = (130, 184, 165)


def coverage(size, x, y, rounded):
    """Return (bg_alpha, accent_alpha) at pixel center (x, y), using 4x4 supersampling."""
    c = size / 2
    r_out, r_in, r_dot = size * 0.27, size * 0.20, size * 0.075
    corner = size * 0.22
    bg = acc = 0
    for sy in range(4):
        for sx in range(4):
            px, py = x + (sx + 0.5) / 4, y + (sy + 0.5) / 4
            inside_bg = True
            if rounded:
                qx = max(corner - px, px - (size - corner), 0)
                qy = max(corner - py, py - (size - corner), 0)
                inside_bg = qx * qx + qy * qy <= corner * corner
            if not inside_bg:
                continue
            bg += 1
            d = math.hypot(px - c, py - c)
            if r_in <= d <= r_out or d <= r_dot:
                acc += 1
    return bg / 16, acc / 16


def png(size, rounded):
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            a_bg, a_acc = coverage(size, x, y, rounded)
            if a_bg == 0:
                row += bytes((0, 0, 0, 0))
                continue
            t = a_acc / a_bg
            rgb = [round(BG[i] * (1 - t) + ACCENT[i] * t) for i in range(3)]
            row += bytes((*rgb, round(255 * a_bg)))
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", raw) + chunk(b"IEND", b""))


SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="22" fill="#0f1215"/>
<circle cx="50" cy="50" r="23.5" fill="none" stroke="#82b8a5" stroke-width="7"/>
<circle cx="50" cy="50" r="7.5" fill="#82b8a5"/>
</svg>
"""

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    (OUT / "icon-192.png").write_bytes(png(192, rounded=True))
    (OUT / "icon-512.png").write_bytes(png(512, rounded=True))
    (OUT / "icon-maskable-512.png").write_bytes(png(512, rounded=False))
    (OUT / "apple-touch-icon.png").write_bytes(png(180, rounded=False))
    (OUT / "icon.svg").write_text(SVG)
    print("icons written to", OUT)
