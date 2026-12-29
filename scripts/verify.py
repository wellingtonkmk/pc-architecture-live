#!/usr/bin/env python3
"""Unified verification script for pc-architecture-live.

Checks:
1. Python compilation (win11_collector.py, tests/test_collector.py, scripts/verify.py)
2. pytest suite
3. Modular web/ checks:
   - DOM ID integrity (every $('id') in web/src/*.js exists in web/index.html)
   - #mobo-svg XML well-formedness
   - manifest.webmanifest valid JSON
   - Every ES module in web/src/ passes `node --check` and has valid relative imports
4. Worker script syntax (`node --check worker/index.js`)
5. Legacy standalone pc_architecture_live.html sanity check (if present)
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
WEB_HTML = WEB / "index.html"
WORKER_JS = ROOT / "worker" / "index.js"
LEGACY_HTML = ROOT / "pc_architecture_live.html"


def run(cmd: list[str], label: str) -> None:
    print(f"==> {label}")
    res = subprocess.run(cmd, cwd=ROOT)
    if res.returncode != 0:
        sys.exit(res.returncode)


def check_html_and_svg(html_path: Path, js_sources: str, label: str) -> None:
    html = html_path.read_text(encoding="utf-8")
    html_ids = set(re.findall(r'id="([^"]+)"', html))
    js_ids = set(re.findall(r"\$\('([^']+)'\)", js_sources))
    missing = sorted(js_ids - html_ids)
    if missing:
        print(f"ERROR [{label}]: Missing DOM IDs referenced by JS: {missing}")
        sys.exit(1)
    print(f"    [{label}] DOM IDs OK ({len(js_ids)} referenced, 0 missing)")

    msvg = re.search(r'(<svg id="mobo-svg".*?</svg>)', html, re.S)
    if not msvg:
        print(f"ERROR [{label}]: #mobo-svg not found")
        sys.exit(1)
    ET.fromstring(msvg.group(1))
    print(f"    [{label}] Motherboard SVG XML OK")


def main() -> None:
    run([sys.executable, "-m", "py_compile", "win11_collector.py", "tests/test_collector.py", "scripts/verify.py"], "Python syntax check")
    run(["pytest", "-v"], "Pytest suite")

    print("==> Modular web/ PWA checks")
    js_files = sorted((WEB / "src").rglob("*.js"))
    all_js = []
    for jf in js_files:
        txt = jf.read_text(encoding="utf-8")
        all_js.append(txt)
        with tempfile.NamedTemporaryFile(suffix=".mjs", mode="w", encoding="utf-8") as f:
            f.write(txt)
            f.flush()
            r = subprocess.run(["node", "--check", f.name], capture_output=True, text=True)
        if r.returncode != 0:
            print(f"ERROR syntax in {jf}:\n{r.stderr}")
            sys.exit(r.returncode)
        for spec in re.findall(r"""from\s+['"]([^'"]+)['"]""", txt):
            target = (jf.parent / spec).resolve()
            if not target.is_file():
                print(f"ERROR broken import in {jf.relative_to(ROOT)} -> {spec}")
                sys.exit(1)
    print(f"    ES modules OK ({len(js_files)} files, syntax + relative imports)")

    check_html_and_svg(WEB_HTML, "\n".join(all_js), "web/")

    manifest = json.loads((WEB / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert manifest.get("name") and manifest.get("icons"), "Invalid manifest.webmanifest"
    print("    PWA manifest.webmanifest OK")

    r = subprocess.run(["node", "--check", str(WORKER_JS)], capture_output=True, text=True)
    if r.returncode != 0:
        print(f"ERROR in worker/index.js:\n{r.stderr}")
        sys.exit(r.returncode)
    print("    worker/index.js syntax OK")

    if LEGACY_HTML.is_file():
        legacy = LEGACY_HTML.read_text(encoding="utf-8")

        class _InlineScriptExtractor(HTMLParser):
            def __init__(self) -> None:
                super().__init__(convert_charrefs=False)
                self._in_script = False
                self._buf: list[str] = []
                self.scripts: list[str] = []

            def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
                if tag.lower() == "script" and not attrs:
                    self._in_script = True
                    self._buf = []

            def handle_data(self, data: str) -> None:
                if self._in_script:
                    self._buf.append(data)

            def handle_endtag(self, tag: str) -> None:
                if tag.lower() == "script" and self._in_script:
                    self._in_script = False
                    self.scripts.append("".join(self._buf))

        parser = _InlineScriptExtractor()
        parser.feed(legacy)
        inline_js = parser.scripts[0] if parser.scripts else None
        if inline_js:
            check_html_and_svg(LEGACY_HTML, inline_js, "legacy HTML")
            with tempfile.NamedTemporaryFile(suffix=".js", mode="w", encoding="utf-8") as f:
                f.write(inline_js)
                f.flush()
                r = subprocess.run(["node", "--check", f.name], capture_output=True, text=True)
                if r.returncode != 0:
                    print(r.stderr)
                    sys.exit(r.returncode)
            print("    [legacy HTML] Inline JS syntax OK")

    print("\n==> File size summary")
    for rel in ("win11_collector.py", "worker/index.js", "web/index.html", "web/styles/app.css", "tests/test_collector.py", "README.md"):
        p = ROOT / rel
        if p.exists():
            lines = len(p.read_text(encoding="utf-8").splitlines())
            print(f"    {rel:26s} {lines:5d} lines  ({p.stat().st_size // 1024:3d} KB)")
    print("\nALL VERIFICATION CHECKS PASSED")


if __name__ == "__main__":
    main()
