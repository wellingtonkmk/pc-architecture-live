#!/usr/bin/env python3
"""Unified verification script for pc-architecture-live.

Checks:
1. Python compilation (win11_collector.py, tests/test_collector.py, scripts/verify.py)
2. pytest suite
3. Inline SVG XML well-formedness (#mobo-svg)
4. JavaScript DOM ID integrity (every $('id') exists in HTML)
5. Inline JavaScript syntax via `node --check`
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML = ROOT / "pc_architecture_live.html"


def run(cmd: list[str], label: str) -> None:
    print(f"==> {label}")
    res = subprocess.run(cmd, cwd=ROOT)
    if res.returncode != 0:
        sys.exit(res.returncode)


def main() -> None:
    run([sys.executable, "-m", "py_compile", "win11_collector.py", "tests/test_collector.py", "scripts/verify.py"], "Python syntax check")
    run(["pytest", "-v"], "Pytest suite")

    print("==> HTML / SVG / DOM ID / JS checks")
    html = HTML.read_text(encoding="utf-8")

    html_ids = set(re.findall(r'id="([^"]+)"', html))
    js_ids = set(re.findall(r"\$\('([^']+)'\)", html))
    missing = sorted(js_ids - html_ids)
    if missing:
        print(f"ERROR: Missing DOM IDs referenced by JS: {missing}")
        sys.exit(1)
    print(f"    DOM IDs OK ({len(js_ids)} referenced, 0 missing)")

    msvg = re.search(r'(<svg id="mobo-svg".*?</svg>)', html, re.S)
    if not msvg:
        print("ERROR: #mobo-svg not found")
        sys.exit(1)
    ET.fromstring(msvg.group(1))
    print("    Motherboard SVG XML OK")

    m = re.search(r"<script>(.*)</script>", html, re.S)
    if not m:
        print("ERROR: inline <script> not found")
        sys.exit(1)
    with tempfile.NamedTemporaryFile(suffix=".js", mode="w", encoding="utf-8") as f:
        f.write(m.group(1))
        f.flush()
        r = subprocess.run(["node", "--check", f.name], capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stderr)
            sys.exit(r.returncode)
    print("    Inline JS syntax OK")

    print("\n==> File size summary")
    for rel in ("win11_collector.py", "pc_architecture_live.html", "offline.css", "tests/test_collector.py", "README.md"):
        p = ROOT / rel
        if p.exists():
            lines = len(p.read_text(encoding="utf-8").splitlines())
            print(f"    {rel:26s} {lines:5d} lines  ({p.stat().st_size // 1024:3d} KB)")
    print("\nALL VERIFICATION CHECKS PASSED")


if __name__ == "__main__":
    main()
