#!/usr/bin/env python3
"""Generate crisp PWA icons (SVG + PNG) for Live PC Architecture Flow."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parents[1] / "web" / "icons"
OUT_DIR.mkdir(parents=True, exist_ok=True)

ICON_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="chip" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#22c55e"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="108" fill="url(#bg)"/>
  <!-- PCB Bus Traces -->
  <g stroke="#38bdf8" stroke-width="14" stroke-linecap="round" opacity="0.8">
    <path d="M96 176 H156"/>
    <path d="M96 256 H156"/>
    <path d="M96 336 H156"/>
    <path d="M356 176 H416"/>
    <path d="M356 256 H416"/>
    <path d="M356 336 H416"/>
    <path d="M176 96 V156"/>
    <path d="M256 96 V156"/>
    <path d="M336 96 V156"/>
    <path d="M176 356 V416"/>
    <path d="M256 356 V416"/>
    <path d="M336 356 V416"/>
  </g>
  <!-- Outer Socket -->
  <rect x="148" y="148" width="216" height="216" rx="30" fill="#0f172a" stroke="url(#chip)" stroke-width="18"/>
  <!-- Quad Core Dies -->
  <rect x="184" y="184" width="60" height="60" rx="10" fill="#38bdf8"/>
  <rect x="268" y="184" width="60" height="60" rx="10" fill="#22c55e"/>
  <rect x="184" y="268" width="60" height="60" rx="10" fill="#a78bfa"/>
  <rect x="268" y="268" width="60" height="60" rx="10" fill="#f59e0b"/>
</svg>
"""


def render_png(size: int, filename: str, rounded: bool = True) -> None:
    img = Image.new("RGBA", (size, size), (15, 23, 42, 255) if not rounded else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = size / 512.0

    def p(v: float) -> int:
        return int(round(v * s))

    bg_rect = [0, 0, size - 1, size - 1]
    if rounded:
        d.rounded_rectangle(bg_rect, radius=p(108), fill=(15, 23, 42, 255))
    else:
        d.rectangle(bg_rect, fill=(15, 23, 42, 255))

    trace_col = (56, 189, 248, 220)
    tw = max(2, p(14))
    for y in (176, 256, 336):
        d.line([(p(92), p(y)), (p(156), p(y))], fill=trace_col, width=tw)
        d.line([(p(356), p(y)), (p(420), p(y))], fill=trace_col, width=tw)
    for x in (176, 256, 336):
        d.line([(p(x), p(92)), (p(x), p(156))], fill=trace_col, width=tw)
        d.line([(p(x), p(356)), (p(x), p(420))], fill=trace_col, width=tw)

    d.rounded_rectangle([p(148), p(148), p(364), p(364)], radius=p(30), fill=(15, 23, 42, 255), outline=(56, 189, 248, 255), width=max(2, p(18)))
    d.rounded_rectangle([p(184), p(184), p(244), p(244)], radius=p(10), fill=(56, 189, 248, 255))
    d.rounded_rectangle([p(268), p(184), p(328), p(244)], radius=p(10), fill=(34, 197, 94, 255))
    d.rounded_rectangle([p(184), p(268), p(244), p(328)], radius=p(10), fill=(167, 139, 250, 255))
    d.rounded_rectangle([p(268), p(268), p(328), p(328)], radius=p(10), fill=(245, 158, 11, 255))

    img.save(OUT_DIR / filename, format="PNG")


def main() -> None:
    (OUT_DIR / "icon.svg").write_text(ICON_SVG, encoding="utf-8")
    render_png(192, "icon-192.png", rounded=True)
    render_png(512, "icon-512.png", rounded=True)
    render_png(180, "apple-touch-icon.png", rounded=False)
    print(f"Generated icons in {OUT_DIR}")


if __name__ == "__main__":
    main()
