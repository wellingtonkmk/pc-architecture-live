#!/usr/bin/env python3
"""Localhost-only Windows 11 live telemetry server for Live PC Architecture Flow.

Usage:
    python win11_collector.py
    python win11_collector.py --port 8765 --no-browser

Requirements:
    pip install psutil

Notes:
    - Binds strictly to 127.0.0.1 (never exposed to your local network).
    - Reads real CPU, per-core usage, RAM, disk I/O, network I/O, kernel
      interrupts/syscalls, top processes, and GPU load (NVIDIA via nvidia-smi,
      or AMD/Intel/NVIDIA 3D engine via built-in Windows 11 performance counters).
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    import psutil
except ImportError:
    print("Missing dependency: psutil")
    print("Install it with:  python -m pip install psutil")
    sys.exit(1)

BASE_DIR = Path(__file__).resolve().parent
HTML_FILE = BASE_DIR / "pc_architecture_live.html"

NVIDIA_RICH_FIELDS = (
    "name",
    "utilization.gpu",
    "utilization.memory",
    "memory.used",
    "memory.total",
    "temperature.gpu",
    "power.draw",
    "power.limit",
    "clocks.current.graphics",
    "clocks.current.memory",
    "clocks.current.video",
    "fan.speed",
    "pstate",
    "pcie.link.gen.current",
    "pcie.link.width.current",
)

NVIDIA_BASIC_FIELDS = (
    "name",
    "utilization.gpu",
    "memory.used",
    "memory.total",
    "temperature.gpu",
)


def _run_hidden(cmd: list[str], timeout: float = 2.5) -> str:
    kwargs: dict = {
        "capture_output": True,
        "text": True,
        "timeout": timeout,
        "errors": "replace",
    }
    if sys.platform == "win32":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    res = subprocess.run(cmd, **kwargs)
    if res.returncode != 0:
        return ""
    return res.stdout.strip()


def _parse_num(raw: str | None) -> float | None:
    if raw is None:
        return None
    val = raw.strip()
    if not val or val.upper() in ("N/A", "[N/A]", "[NOT SUPPORTED]", "UNKNOWN ERROR"):
        return None
    try:
        return float(val)
    except ValueError:
        return None


def _parse_int(raw: str | None) -> int | None:
    num = _parse_num(raw)
    return int(round(num)) if num is not None else None


def _find_nvidia_smi() -> str | None:
    found = shutil.which("nvidia-smi")
    if found:
        return found
    if sys.platform == "win32":
        sys_root = os.environ.get("SystemRoot", r"C:\Windows")
        prog_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        for candidate in (
            Path(sys_root) / "System32" / "nvidia-smi.exe",
            Path(prog_files) / "NVIDIA Corporation" / "NVSMI" / "nvidia-smi.exe",
        ):
            if candidate.is_file():
                return str(candidate)
    return None


def _detect_gpu_name_windows() -> str:
    if sys.platform != "win32":
        return ""
    try:
        out = _run_hidden(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join '|'",
            ],
            timeout=3.5,
        )
        if not out:
            return ""
        names = [n.strip() for n in out.splitlines()[0].split("|") if n.strip()]
        if not names:
            return ""
        # Prefer real hardware GPUs over basic/virtual display adapters
        skip_words = ("microsoft basic", "virtual", "parsec", "citrix", "remote display", "idd")
        real = [n for n in names if not any(w in n.lower() for w in skip_words)]
        pool = real or names
        # Prefer discrete GPU vendors if multiple adapters exist (e.g., RTX 4060 Ti + iGPU)
        for vendor in ("nvidia", "radeon", "arc"):
            for n in pool:
                if vendor in n.lower():
                    return n
        return pool[0]
    except Exception:
        return ""


def _parse_nvidia_rows(out: str, fields: tuple[str, ...]) -> list[dict]:
    reader = csv.reader(io.StringIO(out))
    parsed: list[dict] = []
    for row in reader:
        if len(row) < 4:
            continue
        data = {fields[i]: row[i].strip() for i in range(min(len(fields), len(row)))}
        mem_used = _parse_num(data.get("memory.used"))
        mem_total = _parse_num(data.get("memory.total"))
        util_gpu = _parse_num(data.get("utilization.gpu"))
        pcie_gen = _parse_int(data.get("pcie.link.gen.current"))
        pcie_width = _parse_int(data.get("pcie.link.width.current"))
        pstate_raw = (data.get("pstate") or "").strip()
        pstate = pstate_raw if pstate_raw and not pstate_raw.startswith("[") else None

        pcie_label = None
        if pcie_gen is not None and pcie_width is not None:
            pcie_label = f"PCIe Gen{pcie_gen} x{pcie_width}"
        elif pcie_width is not None:
            pcie_label = f"PCIe x{pcie_width}"

        parsed.append(
            {
                "available": True,
                "source": "nvidia-smi",
                "name": data.get("name") or "NVIDIA GPU",
                "util_pct": max(0.0, min(100.0, util_gpu if util_gpu is not None else 0.0)),
                "mem_ctrl_pct": (
                    max(0.0, min(100.0, _parse_num(data.get("utilization.memory"))))
                    if _parse_num(data.get("utilization.memory")) is not None
                    else None
                ),
                "video_decode_pct": None,
                "vram_used_gb": round(mem_used / 1024.0, 2) if mem_used is not None else None,
                "vram_total_gb": round(mem_total / 1024.0, 2) if mem_total is not None else None,
                "temp_c": _parse_num(data.get("temperature.gpu")),
                "power_w": round(_parse_num(data.get("power.draw")), 1) if _parse_num(data.get("power.draw")) is not None else None,
                "power_limit_w": round(_parse_num(data.get("power.limit")), 0) if _parse_num(data.get("power.limit")) is not None else None,
                "clock_gpu_mhz": _parse_int(data.get("clocks.current.graphics")),
                "clock_mem_mhz": _parse_int(data.get("clocks.current.memory")),
                "clock_video_mhz": _parse_int(data.get("clocks.current.video")),
                "fan_pct": _parse_num(data.get("fan.speed")),
                "pstate": pstate,
                "pcie_gen": pcie_gen,
                "pcie_width": pcie_width,
                "pcie_label": pcie_label,
            }
        )
    return parsed


def _read_nvidia_smi(exe: str, use_rich: bool = True) -> tuple[dict | None, bool]:
    """Return (primary_gpu_dict, rich_query_supported)."""
    fields = NVIDIA_RICH_FIELDS if use_rich else NVIDIA_BASIC_FIELDS
    query = ",".join(fields)
    try:
        out = _run_hidden(
            [exe, f"--query-gpu={query}", "--format=csv,noheader,nounits"],
            timeout=2.0,
        )
        if not out:
            if use_rich:
                return _read_nvidia_smi(exe, use_rich=False)
            return None, False
        gpus = _parse_nvidia_rows(out, fields)
        if not gpus:
            if use_rich:
                return _read_nvidia_smi(exe, use_rich=False)
            return None, False
        # Pick primary GPU: prefer active utilization, break ties by largest VRAM (discrete over iGPU)
        primary = max(gpus, key=lambda g: (g["util_pct"] > 0, g["vram_total_gb"] or 0.0, g["util_pct"]))
        primary["gpus_count"] = len(gpus)
        return primary, use_rich
    except Exception:
        if use_rich:
            return _read_nvidia_smi(exe, use_rich=False)
        return None, False


def _read_windows_gpu_counters(cached_name: str) -> dict | None:
    if sys.platform != "win32":
        return None
    ps_script = (
        "$u3d = (Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage' -ErrorAction SilentlyContinue)"
        ".CounterSamples | Measure-Object -Property CookedValue -Sum; "
        "$uvd = (Get-Counter '\\GPU Engine(*engtype_VideoDecode)\\Utilization Percentage' -ErrorAction SilentlyContinue)"
        ".CounterSamples | Measure-Object -Property CookedValue -Sum; "
        "$md = (Get-Counter '\\GPU Adapter Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue)"
        ".CounterSamples | Measure-Object -Property CookedValue -Maximum; "
        "Write-Output ('{0}|{1}|{2}' -f [math]::Round(($u3d.Sum),1), [math]::Round(($uvd.Sum),1), [math]::Round(($md.Maximum/1GB),2))"
    )
    try:
        out = _run_hidden(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
            timeout=3.5,
        )
        if not out or "|" not in out:
            return None
        parts = out.splitlines()[-1].split("|")
        if len(parts) < 3:
            return None
        util_3d = max(0.0, min(100.0, _parse_num(parts[0]) or 0.0))
        util_vd = max(0.0, min(100.0, _parse_num(parts[1]) or 0.0))
        mem_gb = max(0.0, _parse_num(parts[2]) or 0.0)
        return {
            "available": True,
            "source": "win-counters",
            "name": cached_name or "Windows GPU",
            "util_pct": max(util_3d, util_vd),
            "mem_ctrl_pct": None,
            "video_decode_pct": util_vd if util_vd > 0 else 0.0,
            "vram_used_gb": round(mem_gb, 2),
            "vram_total_gb": None,
            "temp_c": None,
            "power_w": None,
            "power_limit_w": None,
            "clock_gpu_mhz": None,
            "clock_mem_mhz": None,
            "clock_video_mhz": None,
            "fan_pct": None,
            "pstate": None,
            "pcie_gen": None,
            "pcie_width": None,
            "pcie_label": None,
            "gpus_count": 1,
        }
    except Exception:
        return None


class TelemetryCollector:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stop = threading.Event()

        # Prime psutil counters
        psutil.cpu_percent(interval=None, percpu=True)
        self._last_time = time.monotonic()
        self._last_disk = psutil.disk_io_counters()
        self._last_net = psutil.net_io_counters()
        self._last_cpu_stats = psutil.cpu_stats()

        self._nvidia_exe = _find_nvidia_smi()
        self._nvidia_rich_ok = True
        self._cached_gpu_name = _detect_gpu_name_windows()
        self._gpu_data: dict = {"available": False, "source": "none", "name": self._cached_gpu_name or "GPU N/A"}
        self._top_procs: list[dict] = []
        self._snapshot: dict = self._build_fast_snapshot()

        self._threads = [
            threading.Thread(target=self._gpu_loop, daemon=True),
            threading.Thread(target=self._proc_loop, daemon=True),
        ]
        for t in self._threads:
            t.start()

    def stop(self) -> None:
        self._stop.set()

    def _gpu_loop(self) -> None:
        while not self._stop.is_set():
            data = None
            if self._nvidia_exe:
                data, rich_ok = _read_nvidia_smi(self._nvidia_exe, use_rich=self._nvidia_rich_ok)
                self._nvidia_rich_ok = rich_ok
            if data is None and sys.platform == "win32":
                data = _read_windows_gpu_counters(self._cached_gpu_name)
            if data is not None:
                with self._lock:
                    self._gpu_data = data
            self._stop.wait(1.25 if self._nvidia_exe else 2.5)

    def _proc_loop(self) -> None:
        # Prime per-process CPU% once
        logical_cpus = max(1, psutil.cpu_count(logical=True) or 1)
        for p in psutil.process_iter(["pid", "name"]):
            try:
                p.cpu_percent(None)
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        self._stop.wait(0.8)

        while not self._stop.is_set():
            rows = []
            for p in psutil.process_iter(["pid", "name", "memory_info"]):
                try:
                    name = (p.info.get("name") or "").strip()
                    if not name or name.lower() in ("system idle process", "idle"):
                        continue
                    cpu_raw = p.cpu_percent(None)
                    cpu_norm = min(100.0, cpu_raw / logical_cpus)
                    mem_info = p.info.get("memory_info")
                    mem_mb = round((mem_info.rss / (1024 * 1024)), 0) if mem_info else 0
                    rows.append(
                        {
                            "pid": p.info["pid"],
                            "name": name,
                            "cpu_pct": round(cpu_norm, 1),
                            "mem_mb": int(mem_mb),
                        }
                    )
                except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                    continue
            rows.sort(key=lambda r: (r["cpu_pct"], r["mem_mb"]), reverse=True)
            with self._lock:
                self._top_procs = rows[:6]
            self._stop.wait(1.8)

    def _build_fast_snapshot(self) -> dict:
        now = time.monotonic()
        dt = max(0.1, now - self._last_time)
        self._last_time = now

        per_core = [round(v, 1) for v in psutil.cpu_percent(interval=None, percpu=True)]
        cpu_pct = round(sum(per_core) / len(per_core), 1) if per_core else 0.0
        freq = psutil.cpu_freq()
        cpu_ghz = round(freq.current / 1000.0, 2) if freq and freq.current else None

        stats = psutil.cpu_stats()
        irq_per_s = max(0, int((stats.interrupts - self._last_cpu_stats.interrupts) / dt))
        ctx_per_s = max(0, int((stats.ctx_switches - self._last_cpu_stats.ctx_switches) / dt))
        sys_per_s = max(0, int((stats.syscalls - self._last_cpu_stats.syscalls) / dt))
        self._last_cpu_stats = stats

        vm = psutil.virtual_memory()

        disk = psutil.disk_io_counters()
        read_mb_s = write_mb_s = read_iops = write_iops = 0.0
        if disk and self._last_disk:
            read_mb_s = max(0.0, (disk.read_bytes - self._last_disk.read_bytes) / dt / (1024 * 1024))
            write_mb_s = max(0.0, (disk.write_bytes - self._last_disk.write_bytes) / dt / (1024 * 1024))
            read_iops = max(0.0, (disk.read_count - self._last_disk.read_count) / dt)
            write_iops = max(0.0, (disk.write_count - self._last_disk.write_count) / dt)
        self._last_disk = disk

        net = psutil.net_io_counters()
        rx_kb_s = tx_kb_s = rx_pps = tx_pps = 0.0
        if net and self._last_net:
            rx_kb_s = max(0.0, (net.bytes_recv - self._last_net.bytes_recv) / dt / 1024.0)
            tx_kb_s = max(0.0, (net.bytes_sent - self._last_net.bytes_sent) / dt / 1024.0)
            rx_pps = max(0.0, (net.packets_recv - self._last_net.packets_recv) / dt)
            tx_pps = max(0.0, (net.packets_sent - self._last_net.packets_sent) / dt)
        self._last_net = net

        with self._lock:
            gpu = dict(self._gpu_data)
            procs = list(self._top_procs)

        return {
            "ts": time.time(),
            "platform": sys.platform,
            "hostname": os.environ.get("COMPUTERNAME") or (os.uname().nodename if hasattr(os, "uname") else "Windows-PC"),
            "cpu": {
                "overall_pct": cpu_pct,
                "per_core": per_core,
                "core_count": len(per_core),
                "freq_ghz": cpu_ghz,
                "irq_per_s": irq_per_s,
                "ctx_per_s": ctx_per_s,
                "syscalls_per_s": sys_per_s,
            },
            "ram": {
                "used_pct": round(vm.percent, 1),
                "used_gb": round((vm.total - vm.available) / (1024**3), 2),
                "total_gb": round(vm.total / (1024**3), 2),
            },
            "disk": {
                "read_mb_s": round(read_mb_s, 2),
                "write_mb_s": round(write_mb_s, 2),
                "iops": round(read_iops + write_iops, 1),
            },
            "net": {
                "rx_kb_s": round(rx_kb_s, 1),
                "tx_kb_s": round(tx_kb_s, 1),
                "pps": round(rx_pps + tx_pps, 1),
            },
            "gpu": gpu,
            "processes": procs,
        }

    def snapshot(self) -> dict:
        with self._lock:
            if time.monotonic() - self._last_time < 0.35 and self._snapshot:
                return self._snapshot
        snap = self._build_fast_snapshot()
        with self._lock:
            self._snapshot = snap
        return snap


def make_handler(collector: TelemetryCollector):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            # Keep terminal quiet and readable
            return

        def _send_bytes(self, code: int, body: bytes, content_type: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            path = self.path.split("?", 1)[0]
            if path in ("/", "/index.html", "/pc_architecture_live.html"):
                if not HTML_FILE.exists():
                    self._send_bytes(404, b"pc_architecture_live.html not found next to win11_collector.py", "text/plain; charset=utf-8")
                    return
                ctype = mimetypes.guess_type(str(HTML_FILE))[0] or "text/html"
                self._send_bytes(200, HTML_FILE.read_bytes(), f"{ctype}; charset=utf-8")
                return
            if path == "/api/metrics":
                payload = json.dumps(collector.snapshot()).encode("utf-8")
                self._send_bytes(200, payload, "application/json; charset=utf-8")
                return
            if path == "/api/health":
                self._send_bytes(200, b'{"ok":true}', "application/json; charset=utf-8")
                return
            self._send_bytes(404, b"Not found", "text/plain; charset=utf-8")

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description="Live Windows 11 PC telemetry bridge for Live PC Architecture Flow.")
    parser.add_argument("--port", type=int, default=8765, help="Localhost port (default: 8765)")
    parser.add_argument("--no-browser", action="store_true", help="Do not automatically open the browser")
    args = parser.parse_args()

    collector = TelemetryCollector()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(collector))
    url = f"http://127.0.0.1:{args.port}/"

    print("=" * 60)
    print(" Live PC Architecture Flow — Windows 11 Telemetry Server")
    print("=" * 60)
    print(f" URL (localhost only): {url}")
    print(f" Metrics API:          {url}api/metrics")
    print(" Press Ctrl+C to stop.")
    print("=" * 60)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping telemetry server...")
    finally:
        collector.stop()
        server.server_close()


if __name__ == "__main__":
    main()
