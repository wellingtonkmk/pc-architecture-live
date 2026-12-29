#!/usr/bin/env python3
"""Localhost-only Windows 11 live telemetry server for Live PC Architecture Flow.

Usage:
    python win11_collector.py
    python win11_collector.py --port 8765 --no-browser

Requirements:
    pip install psutil
    # Optional (recommended for NVIDIA RTX 4060 Ti / Ada & modern RTX cards):
    pip install nvidia-ml-py

Features:
    - Binds strictly to 127.0.0.1 (never exposed to your local network).
    - Server-Sent Events (/api/stream) push + read-only JSON (/api/metrics).
    - Idle throttling: slows background loops automatically when no browser tab
      is connected so overhead stays near zero.
    - GPU detection priority:
        1. pynvml (nvidia-ml-py) direct C-API (<1 ms, zero subprocess spawn,
           includes PCIe Gen/Width, NVENC/NVDEC, clocks, power, fan, throttle flags)
        2. nvidia-smi rich query -> basic 5-field fallback (multi-GPU aware)
        3. Persistent Windows typeperf.exe stream (AMD/Intel/universal GPUs,
           avoids spawning PowerShell repeatedly) -> PowerShell fallback
    - Per-process CPU %, RAM MB, thread count, and Disk Read/Write KB/s deltas.
    - Per-disk and per-NIC throughput breakdowns alongside system totals.
"""

from __future__ import annotations

import argparse
import collections
import csv
import ctypes
import io
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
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
RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", BASE_DIR))
WEB_DIR = RESOURCE_DIR / "web"
HTML_FILE = BASE_DIR / "pc_architecture_live.html"
STATIC_ALLOWLIST = {"offline.css"}

WEB_ALLOWED_EXTS = {".html", ".css", ".js", ".svg", ".png", ".webmanifest", ".json"}
WEB_MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}

ALLOWED_EXACT_ORIGINS = {
    "https://pc.idihome.net",
}


def _allowed_origin_value(origin: str | None) -> str | None:
    """Return a canonical allowlisted Origin literal (preventing CR/LF splitting), or None."""
    if not origin or "\r" in origin or "\n" in origin:
        return None
    orig = origin.strip().rstrip("/")
    if orig in ALLOWED_EXACT_ORIGINS:
        return "https://pc.idihome.net"
    try:
        parsed = urllib.parse.urlparse(orig)
        if parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
            return None
        scheme = {"http": "http", "https": "https"}.get(parsed.scheme.lower())
        host = {
            "127.0.0.1": "127.0.0.1",
            "localhost": "localhost",
            "::1": "[::1]",
        }.get((parsed.hostname or "").lower())
        if scheme is None or host is None:
            return None
        port = parsed.port
        if port is not None:
            if not (1 <= port <= 65535):
                return None
            return f"{scheme}://{host}:{int(port)}"
        return f"{scheme}://{host}"
    except Exception:
        return None


def _is_allowed_origin(origin: str | None) -> bool:
    """Allow strictly pc.idihome.net or local loopback origins (no wildcard *.workers.dev)."""
    return _allowed_origin_value(origin) is not None


def _is_allowed_host(host_header: str | None) -> bool:
    """Allow only loopback Host headers to protect against DNS rebinding."""
    if not host_header:
        return True
    raw = host_header.strip()
    try:
        parsed = urllib.parse.urlparse(f"http://{raw}")
        host = (parsed.hostname or "").lower()
        return host in ("127.0.0.1", "localhost", "::1")
    except Exception:
        return False


def _build_web_asset_index() -> dict[str, Path]:
    """Pre-index allowed static files under web/ so request paths are pure dict lookups."""
    index: dict[str, Path] = {}
    if not WEB_DIR.is_dir():
        return index
    web_root = WEB_DIR.resolve()
    for p in web_root.rglob("*"):
        if not p.is_file() or p.is_symlink() or p.suffix.lower() not in WEB_ALLOWED_EXTS:
            continue
        try:
            rel = p.resolve().relative_to(web_root).as_posix()
        except ValueError:
            continue
        index[f"/{rel}"] = p.resolve()
    if "/index.html" in index:
        index["/"] = index["/index.html"]
        index["/pc_architecture_live.html"] = index["/index.html"]
    return index


WEB_ASSET_INDEX: dict[str, Path] = _build_web_asset_index()
STATIC_ASSET_MAP: dict[str, Path] = {
    "/offline.css": (BASE_DIR / "offline.css").resolve(),
}


def _resolve_web_asset(req_path: str) -> Path | None:
    """Safely look up a pre-indexed file inside web/ (zero path joining on request input)."""
    key = req_path.split("?", 1)[0]
    if not key.startswith("/"):
        key = "/" + key
    return WEB_ASSET_INDEX.get(key)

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

IDLE_THRESHOLD_SEC = 15.0
STREAM_INTERVAL_SEC = 0.75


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
    val = raw.strip().strip('"')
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
        skip_words = ("microsoft basic", "virtual", "parsec", "citrix", "remote display", "idd")
        real = [n for n in names if not any(w in n.lower() for w in skip_words)]
        pool = real or names
        for vendor in ("nvidia", "radeon", "arc"):
            for n in pool:
                if vendor in n.lower():
                    return n
        return pool[0]
    except Exception:
        return ""


def _pick_primary_gpu(gpus: list[dict]) -> dict | None:
    if not gpus:
        return None
    primary = max(gpus, key=lambda g: (g["util_pct"] > 0, g.get("vram_total_gb") or 0.0, g["util_pct"]))
    primary["gpus_count"] = len(gpus)
    return primary


PCIE_GT_PER_S = {1: 2.5, 2: 5.0, 3: 8.0, 4: 16.0, 5: 32.0, 6: 64.0}


def _pcie_bandwidth_gb_s(gen: int | None, width: int | None) -> float | None:
    """Return theoretical unidirectional payload GB/s for a PCIe link."""
    if not gen or not width or gen not in PCIE_GT_PER_S or width <= 0:
        return None
    gt = PCIE_GT_PER_S[gen]
    eff = 0.8 if gen <= 2 else (128.0 / 130.0)
    return round((gt * width * eff) / 8.0, 2)


def _empty_gpu_dict(name: str = "GPU N/A", source: str = "none") -> dict:
    return {
        "available": False,
        "source": source,
        "name": name,
        "util_pct": 0.0,
        "mem_ctrl_pct": None,
        "video_decode_pct": None,
        "video_encode_pct": None,
        "vram_used_gb": None,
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
        "pcie_max_gb_s": None,
        "throttles": [],
        "gpus_count": 0,
    }


def _decode_nvml_throttles(pynvml_mod, reasons: int) -> list[str]:
    flags = []
    mapping = (
        ("nvmlClocksEventReasonSwPowerCap", "Power Cap"),
        ("nvmlClocksThrottleReasonSwPowerCap", "Power Cap"),
        ("nvmlClocksEventReasonHwThermalSlowdown", "Thermal"),
        ("nvmlClocksThrottleReasonHwThermalSlowdown", "Thermal"),
        ("nvmlClocksEventReasonSwThermalSlowdown", "SW Thermal"),
        ("nvmlClocksThrottleReasonSwThermalSlowdown", "SW Thermal"),
        ("nvmlClocksEventReasonHwPowerBrakeSlowdown", "Power Brake"),
        ("nvmlClocksThrottleReasonHwPowerBrakeSlowdown", "Power Brake"),
    )
    seen = set()
    for attr, label in mapping:
        mask = getattr(pynvml_mod, attr, 0)
        if mask and (reasons & mask) and label not in seen:
            seen.add(label)
            flags.append(label)
    return flags


class NvmlReader:
    """Zero-subprocess NVIDIA telemetry reader via nvidia-ml-py (pynvml)."""

    def __init__(self) -> None:
        self._mod = None
        self._handles: list = []
        self.available = False
        try:
            import pynvml  # type: ignore[import-not-found]

            pynvml.nvmlInit()
            count = pynvml.nvmlDeviceGetCount()
            if count > 0:
                self._mod = pynvml
                self._handles = [pynvml.nvmlDeviceGetHandleByIndex(i) for i in range(count)]
                self.available = True
        except Exception:
            self.available = False

    def _safe(self, fn, default=None):
        try:
            return fn()
        except Exception:
            return default

    def read(self) -> dict | None:
        if not self.available or not self._mod:
            return None
        m = self._mod
        gpus: list[dict] = []
        for h in self._handles:
            raw_name = self._safe(lambda: m.nvmlDeviceGetName(h), "NVIDIA GPU")
            name = raw_name.decode("utf-8", errors="replace") if isinstance(raw_name, bytes) else str(raw_name)
            util = self._safe(lambda: m.nvmlDeviceGetUtilizationRates(h))
            mem = self._safe(lambda: m.nvmlDeviceGetMemoryInfo(h))
            enc = self._safe(lambda: m.nvmlDeviceGetEncoderUtilization(h))
            dec = self._safe(lambda: m.nvmlDeviceGetDecoderUtilization(h))
            temp = self._safe(lambda: m.nvmlDeviceGetTemperature(h, m.NVML_TEMPERATURE_GPU))
            power_mw = self._safe(lambda: m.nvmlDeviceGetPowerUsage(h))
            limit_mw = self._safe(lambda: m.nvmlDeviceGetEnforcedPowerLimit(h))
            clk_gpu = self._safe(lambda: m.nvmlDeviceGetClockInfo(h, m.NVML_CLOCK_GRAPHICS))
            clk_mem = self._safe(lambda: m.nvmlDeviceGetClockInfo(h, m.NVML_CLOCK_MEM))
            clk_vid = self._safe(lambda: m.nvmlDeviceGetClockInfo(h, m.NVML_CLOCK_VIDEO))
            fan = self._safe(lambda: m.nvmlDeviceGetFanSpeed(h))
            pstate_num = self._safe(lambda: m.nvmlDeviceGetPerformanceState(h))
            pcie_gen = self._safe(lambda: m.nvmlDeviceGetCurrPcieLinkGeneration(h))
            pcie_width = self._safe(lambda: m.nvmlDeviceGetCurrPcieLinkWidth(h))
            throttle_mask = self._safe(lambda: m.nvmlDeviceGetCurrentClocksEventReasons(h))
            if throttle_mask is None:
                throttle_mask = self._safe(lambda: m.nvmlDeviceGetCurrentClocksThrottleReasons(h), 0)

            pcie_label = None
            if pcie_gen is not None and pcie_width is not None:
                pcie_label = f"PCIe Gen{pcie_gen} x{pcie_width}"
            elif pcie_width is not None:
                pcie_label = f"PCIe x{pcie_width}"

            gpus.append(
                {
                    "available": True,
                    "source": "pynvml",
                    "name": name,
                    "util_pct": float(util.gpu) if util is not None else 0.0,
                    "mem_ctrl_pct": float(util.memory) if util is not None else None,
                    "video_encode_pct": float(enc[0]) if enc is not None else None,
                    "video_decode_pct": float(dec[0]) if dec is not None else None,
                    "vram_used_gb": round(mem.used / (1024**3), 2) if mem is not None else None,
                    "vram_total_gb": round(mem.total / (1024**3), 2) if mem is not None else None,
                    "temp_c": float(temp) if temp is not None else None,
                    "power_w": round(power_mw / 1000.0, 1) if power_mw is not None else None,
                    "power_limit_w": round(limit_mw / 1000.0, 0) if limit_mw is not None else None,
                    "clock_gpu_mhz": int(clk_gpu) if clk_gpu is not None else None,
                    "clock_mem_mhz": int(clk_mem) if clk_mem is not None else None,
                    "clock_video_mhz": int(clk_vid) if clk_vid is not None else None,
                    "fan_pct": float(fan) if fan is not None else None,
                    "pstate": f"P{pstate_num}" if pstate_num is not None else None,
                    "pcie_gen": int(pcie_gen) if pcie_gen is not None else None,
                    "pcie_width": int(pcie_width) if pcie_width is not None else None,
                    "pcie_label": pcie_label,
                    "pcie_max_gb_s": _pcie_bandwidth_gb_s(int(pcie_gen) if pcie_gen is not None else None, int(pcie_width) if pcie_width is not None else None),
                    "throttles": _decode_nvml_throttles(m, int(throttle_mask or 0)),
                }
            )
        return _pick_primary_gpu(gpus)

    def close(self) -> None:
        if self.available and self._mod:
            try:
                self._mod.nvmlShutdown()
            except Exception:
                pass
            self.available = False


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
        util_mem = _parse_num(data.get("utilization.memory"))
        pwr = _parse_num(data.get("power.draw"))
        pwr_lim = _parse_num(data.get("power.limit"))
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
                "mem_ctrl_pct": max(0.0, min(100.0, util_mem)) if util_mem is not None else None,
                "video_decode_pct": None,
                "video_encode_pct": None,
                "vram_used_gb": round(mem_used / 1024.0, 2) if mem_used is not None else None,
                "vram_total_gb": round(mem_total / 1024.0, 2) if mem_total is not None else None,
                "temp_c": _parse_num(data.get("temperature.gpu")),
                "power_w": round(pwr, 1) if pwr is not None else None,
                "power_limit_w": round(pwr_lim, 0) if pwr_lim is not None else None,
                "clock_gpu_mhz": _parse_int(data.get("clocks.current.graphics")),
                "clock_mem_mhz": _parse_int(data.get("clocks.current.memory")),
                "clock_video_mhz": _parse_int(data.get("clocks.current.video")),
                "fan_pct": _parse_num(data.get("fan.speed")),
                "pstate": pstate,
                "pcie_gen": pcie_gen,
                "pcie_width": pcie_width,
                "pcie_label": pcie_label,
                "pcie_max_gb_s": _pcie_bandwidth_gb_s(pcie_gen, pcie_width),
                "throttles": [],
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
        return _pick_primary_gpu(gpus), use_rich
    except Exception:
        if use_rich:
            return _read_nvidia_smi(exe, use_rich=False)
        return None, False


def _parse_typeperf_row(headers: list[str], values: list[str], cached_name: str) -> dict | None:
    if len(headers) < 2 or len(values) < 2:
        return None
    sum_3d = 0.0
    sum_vd = 0.0
    sum_ve = 0.0
    max_ded_bytes = 0.0
    matched = False
    for h, v in zip(headers[1:], values[1:]):
        num = _parse_num(v)
        if num is None:
            continue
        hl = h.lower()
        if "engtype_3d" in hl:
            sum_3d += num
            matched = True
        elif "engtype_videodecode" in hl:
            sum_vd += num
            matched = True
        elif "engtype_videoencode" in hl:
            sum_ve += num
            matched = True
        elif "dedicated usage" in hl:
            if num > max_ded_bytes:
                max_ded_bytes = num
            matched = True
    if not matched:
        return None
    util_3d = max(0.0, min(100.0, sum_3d))
    util_vd = max(0.0, min(100.0, sum_vd))
    util_ve = max(0.0, min(100.0, sum_ve))
    gpu = _empty_gpu_dict(name=cached_name or "Windows GPU", source="typeperf")
    gpu.update(
        {
            "available": True,
            "util_pct": max(util_3d, util_vd, util_ve),
            "video_decode_pct": round(util_vd, 1),
            "video_encode_pct": round(util_ve, 1),
            "vram_used_gb": round(max_ded_bytes / (1024**3), 2),
            "gpus_count": 1,
        }
    )
    return gpu


class TypeperfGpuStream:
    """Persistent typeperf.exe GPU reader for AMD/Intel/universal Windows 11 GPUs."""

    def __init__(self, cached_name: str) -> None:
        self._cached_name = cached_name
        self._proc: subprocess.Popen | None = None
        self._headers: list[str] = []
        self._latest: dict | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.failed = False

    def start(self) -> bool:
        if sys.platform != "win32" or not shutil.which("typeperf"):
            self.failed = True
            return False
        cmd = [
            "typeperf",
            r"\GPU Engine(*engtype_3D)\Utilization Percentage",
            r"\GPU Engine(*engtype_VideoDecode)\Utilization Percentage",
            r"\GPU Engine(*engtype_VideoEncode)\Utilization Percentage",
            r"\GPU Adapter Memory(*)\Dedicated Usage",
            "-si",
            "2",
        ]
        try:
            kwargs: dict = {
                "stdout": subprocess.PIPE,
                "stderr": subprocess.DEVNULL,
                "text": True,
                "errors": "replace",
                "bufsize": 1,
            }
            if sys.platform == "win32":
                kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            self._proc = subprocess.Popen(cmd, **kwargs)
            self._thread = threading.Thread(target=self._reader_loop, daemon=True)
            self._thread.start()
            return True
        except Exception:
            self.failed = True
            return False

    def _reader_loop(self) -> None:
        assert self._proc is not None and self._proc.stdout is not None
        try:
            for line in self._proc.stdout:
                if self._stop.is_set():
                    break
                line = line.strip()
                if not line or not line.startswith('"'):
                    continue
                row = next(csv.reader(io.StringIO(line)), [])
                if not self._headers:
                    self._headers = row
                    continue
                parsed = _parse_typeperf_row(self._headers, row, self._cached_name)
                if parsed is not None:
                    with self._lock:
                        self._latest = parsed
        except Exception:
            pass
        finally:
            self.failed = True

    def latest(self) -> dict | None:
        with self._lock:
            return dict(self._latest) if self._latest else None

    def stop(self) -> None:
        self._stop.set()
        if self._proc and self._proc.poll() is None:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=1.5)
            except Exception:
                try:
                    self._proc.kill()
                except Exception:
                    pass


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
        gpu = _empty_gpu_dict(name=cached_name or "Windows GPU", source="win-counters")
        gpu.update(
            {
                "available": True,
                "util_pct": max(util_3d, util_vd),
                "video_decode_pct": round(util_vd, 1),
                "vram_used_gb": round(mem_gb, 2),
                "gpus_count": 1,
            }
        )
        return gpu
    except Exception:
        return None


def _compute_counter_deltas(curr_map: dict, prev_map: dict, dt: float) -> tuple[list[dict], dict]:
    """Generic helper returning (per_item_rates, totals) for psutil perdisk/pernic dicts."""
    items: list[dict] = []
    totals = {"a": 0.0, "b": 0.0, "ops": 0.0}
    for name, curr in curr_map.items():
        prev = prev_map.get(name)
        if prev is None:
            continue
        if hasattr(curr, "read_bytes"):
            da = max(0.0, (curr.read_bytes - prev.read_bytes) / dt / (1024 * 1024))
            db = max(0.0, (curr.write_bytes - prev.write_bytes) / dt / (1024 * 1024))
            dops = max(0.0, ((curr.read_count - prev.read_count) + (curr.write_count - prev.write_count)) / dt)
            items.append({"name": name, "read_mb_s": round(da, 2), "write_mb_s": round(db, 2), "iops": round(dops, 1)})
        else:
            da = max(0.0, (curr.bytes_recv - prev.bytes_recv) / dt / 1024.0)
            db = max(0.0, (curr.bytes_sent - prev.bytes_sent) / dt / 1024.0)
            dops = max(0.0, ((curr.packets_recv - prev.packets_recv) + (curr.packets_sent - prev.packets_sent)) / dt)
            items.append({"name": name, "rx_kb_s": round(da, 1), "tx_kb_s": round(db, 1), "pps": round(dops, 1)})
        totals["a"] += da
        totals["b"] += db
        totals["ops"] += dops
    return items, totals


def _parse_windows_specs_json(raw_json: str) -> dict:
    """Parse combined CIM hardware spec JSON into normalized frontend dict."""
    empty = {
        "available": False,
        "cpu_name": None,
        "board_name": None,
        "ram_sticks": [],
        "ram_speed_mts": None,
        "ram_channel_mode": None,
        "disks": [],
    }
    if not raw_json or not raw_json.strip():
        return empty
    try:
        data = json.loads(raw_json)
    except Exception:
        return empty

    cpu_name = (data.get("cpu") or "").strip() or None
    board_name = " ".join(str(data.get("board") or "").split()) or None

    raw_mem = data.get("mem") or []
    if isinstance(raw_mem, dict):
        raw_mem = [raw_mem]
    sticks = []
    speeds = []
    for m in raw_mem:
        cap = _parse_num(str(m.get("cap") or ""))
        spd = _parse_int(str(m.get("spd") or ""))
        if spd and spd > 0:
            speeds.append(spd)
        sticks.append(
            {
                "slot": str(m.get("slot") or "").strip() or "DIMM",
                "gb": round(cap / (1024**3), 0) if cap else None,
                "mts": spd,
            }
        )
    channel_mode = "Dual-Channel" if len(sticks) >= 2 else ("Single-Channel" if len(sticks) == 1 else None)
    if len(sticks) >= 4:
        channel_mode = "Dual-Channel (4 DIMMs)"

    raw_disks = data.get("disks") or []
    if isinstance(raw_disks, dict):
        raw_disks = [raw_disks]
    disks = []
    for dk in raw_disks:
        sz = _parse_num(str(dk.get("size") or ""))
        disks.append(
            {
                "name": str(dk.get("name") or "").strip() or "Drive",
                "bus": str(dk.get("bus") or "").strip() or None,
                "media": str(dk.get("media") or "").strip() or None,
                "gb": round(sz / (1024**3), 0) if sz else None,
            }
        )

    return {
        "available": bool(cpu_name or board_name or sticks or disks),
        "cpu_name": cpu_name,
        "board_name": board_name,
        "ram_sticks": sticks[:8],
        "ram_speed_mts": max(speeds) if speeds else None,
        "ram_channel_mode": channel_mode,
        "disks": disks[:6],
    }


def _detect_windows_specs() -> dict:
    if sys.platform != "win32":
        return _parse_windows_specs_json("")
    ps_script = (
        "$cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name); "
        "$bb = Get-CimInstance Win32_BaseBoard | Select-Object -First 1; "
        "$board = ($bb.Manufacturer + ' ' + $bb.Product).Trim(); "
        "$mem = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { "
        "@{ slot=$_.DeviceLocator; cap=$_.Capacity; spd=$(if($_.ConfiguredClockSpeed){$_.ConfiguredClockSpeed}else{$_.Speed}) } }); "
        "$disks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue | ForEach-Object { "
        "@{ name=$_.FriendlyName; bus=[string]$_.BusType; media=[string]$_.MediaType; size=$_.Size } }); "
        "@{ cpu=$cpu; board=$board; mem=$mem; disks=$disks } | ConvertTo-Json -Depth 4 -Compress"
    )
    try:
        out = _run_hidden(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
            timeout=6.0,
        )
        return _parse_windows_specs_json(out)
    except Exception:
        return _parse_windows_specs_json("")


DEFAULT_LHM_URL = "http://127.0.0.1:8085/data.json"
_NUM_RE = re.compile(r"-?\d+(?:[.,]\d+)?")


def _is_admin() -> bool:
    """Return True when running with administrator/root privileges."""
    try:
        if sys.platform == "win32":
            return bool(ctypes.windll.shell32.IsUserAnAdmin())
        if hasattr(os, "geteuid"):
            return os.geteuid() == 0
    except Exception:
        return False
    return False


def _is_loopback_url(url: str) -> bool:
    """Restrict HTTP sensor polling strictly to localhost/loopback addresses."""
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        host = (parsed.hostname or "").lower()
        return host in ("127.0.0.1", "localhost", "::1")
    except Exception:
        return False


def _empty_sensors_dict(source: str | None = None) -> dict:
    return {
        "available": False,
        "source": source,
        "cpu_temp_c": None,
        "cpu_power_w": None,
        "vrm_temp_c": None,
        "motherboard_temp_c": None,
        "fan_rpms": [],
        "ssd_temp_c": None,
        "ssd_temps": [],
        "ram_temp_c": None,
    }


def _parse_sensor_value(raw: str | None) -> float | None:
    """Parse formatted sensor strings like '62.5 °C', '95.2 W', or '1,240 RPM'."""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s or s.upper() in ("N/A", "-", "VALUE"):
        return None
    # Handle comma thousands separator (e.g. '1,240 RPM') and European decimal comma ('42,5')
    if "," in s and "." in s:
        s = s.replace(",", "")
    elif re.match(r"^-?\d{1,3}(,\d{3})+(\s|$|[A-Za-z%°])", s):
        s = s.replace(",", "")
    else:
        s = s.replace(",", ".")
    m = _NUM_RE.search(s)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def _parse_lhm_json(raw_json: str) -> dict:
    """Recursively parse LibreHardwareMonitor Remote Web Server data.json."""
    out = _empty_sensors_dict(source=None)
    if not raw_json or not raw_json.strip():
        return out
    try:
        root = json.loads(raw_json)
    except Exception:
        return out

    cpu_pkg_temp = None
    cpu_any_temp = None
    cpu_pkg_pwr = None
    cpu_any_pwr = None
    vrm_temp = None
    mobo_temp = None
    ram_temp = None
    fans: list[dict] = []
    ssds: list[dict] = []

    def walk(node: dict, hw_ctx: str = "", hw_name: str = "", group: str = "") -> None:
        nonlocal cpu_pkg_temp, cpu_any_temp, cpu_pkg_pwr, cpu_any_pwr
        nonlocal vrm_temp, mobo_temp, ram_temp
        if not isinstance(node, dict):
            return
        text = str(node.get("Text") or "").strip()
        tl = text.lower()
        img = str(node.get("ImageURL") or "").lower()
        sid = str(node.get("SensorId") or "").lower()
        stype = str(node.get("Type") or "").lower()
        val_raw = node.get("Value")

        # Update hardware / section context while descending
        next_hw = hw_ctx
        next_hw_name = hw_name
        next_group = group
        if "cpu" in img or sid.startswith("/amdcpu") or sid.startswith("/intelcpu") or (
            any(k in tl for k in ("amd ryzen", "intel core", "xeon", "threadripper")) and not node.get("SensorId")
        ):
            next_hw = "cpu"
            next_hw_name = text or hw_name
        elif "mainboard" in img or "chip" in img or any(sid.startswith(p) for p in ("/lpc/", "/motherboard")):
            next_hw = "mobo"
            next_hw_name = text or hw_name
        elif "hdd" in img or "ssd" in img or sid.startswith("/nvme") or sid.startswith("/hdd"):
            next_hw = "storage"
            next_hw_name = text or hw_name
        elif "ram" in img or sid.startswith("/ram"):
            next_hw = "ram"
            next_hw_name = text or hw_name
        elif "nvidia" in img or "ati" in img or "amd" in img and "gpu" in tl or sid.startswith("/gpu"):
            next_hw = "gpu"
            next_hw_name = text or hw_name

        if tl in ("temperatures", "powers", "fans", "loads", "clocks", "voltages"):
            next_group = tl

        val_str = str(val_raw or "").strip()
        num = _parse_sensor_value(val_str) if val_str and not node.get("Children") else None
        if num is not None:
            is_temp = stype == "temperature" or "°c" in val_str.lower() or next_group == "temperatures"
            is_pwr = stype == "power" or (val_str.lower().endswith("w") and "mw" not in val_str.lower()) or next_group == "powers"
            is_fan = stype == "fan" or "rpm" in val_str.lower() or next_group == "fans"

            if next_hw == "cpu":
                if is_temp and 0 < num < 130:
                    if any(k in tl for k in ("package", "tctl", "tdie", "cpu die")):
                        if cpu_pkg_temp is None or num > cpu_pkg_temp:
                            cpu_pkg_temp = round(num, 1)
                    elif cpu_any_temp is None or ("core average" in tl):
                        cpu_any_temp = round(num, 1)
                elif is_pwr and 0 <= num < 600:
                    if "package" in tl or "ppt" in tl:
                        if cpu_pkg_pwr is None or num > cpu_pkg_pwr:
                            cpu_pkg_pwr = round(num, 1)
                    elif cpu_any_pwr is None:
                        cpu_any_pwr = round(num, 1)
            elif next_hw == "mobo":
                if is_temp and 0 < num < 130:
                    if any(k in tl for k in ("vrm", "mos", "vr loop", "vr vcc")):
                        vrm_temp = round(num, 1) if vrm_temp is None or num > vrm_temp else vrm_temp
                    elif any(k in tl for k in ("system", "motherboard", "mainboard", "pch", "chipset", "temperature #1")):
                        mobo_temp = round(num, 1) if mobo_temp is None else mobo_temp
                elif is_fan and num > 0:
                    fans.append({"name": text or "Fan", "rpm": int(round(num))})
            elif next_hw == "storage" and is_temp and 0 < num < 110:
                if any(k in tl for k in ("temperature", "composite", "drive")) and "warning" not in tl and "critical" not in tl:
                    label = next_hw_name or text or "SSD"
                    if not any(d["name"] == label for d in ssds):
                        ssds.append({"name": label[:32], "temp_c": round(num, 1)})
            elif next_hw == "ram" and is_temp and 0 < num < 110:
                ram_temp = round(num, 1) if ram_temp is None or num > ram_temp else ram_temp

        children = node.get("Children") or []
        if isinstance(children, list):
            for ch in children:
                walk(ch, next_hw, next_hw_name, next_group)

    walk(root)

    cpu_temp = cpu_pkg_temp if cpu_pkg_temp is not None else cpu_any_temp
    cpu_pwr = cpu_pkg_pwr if cpu_pkg_pwr is not None else cpu_any_pwr
    ssd_temps = ssds[:4]
    has_any = any(x is not None for x in (cpu_temp, cpu_pwr, vrm_temp, mobo_temp, ram_temp)) or bool(fans) or bool(ssd_temps)
    if not has_any:
        return out
    return {
        "available": True,
        "source": "lhm",
        "cpu_temp_c": cpu_temp,
        "cpu_power_w": cpu_pwr,
        "vrm_temp_c": vrm_temp,
        "motherboard_temp_c": mobo_temp,
        "fan_rpms": fans[:4],
        "ssd_temp_c": ssd_temps[0]["temp_c"] if ssd_temps else None,
        "ssd_temps": ssd_temps,
        "ram_temp_c": ram_temp,
    }


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_NO_REDIRECT_OPENER = urllib.request.build_opener(_NoRedirectHandler())


def _read_lhm_url(url: str, timeout: float = 1.2) -> dict | None:
    if not url or not _is_loopback_url(url):
        return None
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with _NO_REDIRECT_OPENER.open(req, timeout=timeout) as resp:
            raw = resp.read(2 * 1024 * 1024).decode("utf-8", errors="replace")
        parsed = _parse_lhm_json(raw)
        return parsed if parsed["available"] else None
    except Exception:
        return None


def _parse_hwinfo_csv_tail(header_line: str, data_line: str) -> dict:
    """Parse latest row from an HWiNFO64 CSV sensor log."""
    out = _empty_sensors_dict(source=None)
    if not header_line or not data_line:
        return out
    headers = next(csv.reader(io.StringIO(header_line)), [])
    values = next(csv.reader(io.StringIO(data_line)), [])
    if len(headers) < 3 or len(values) < 3:
        return out

    cpu_temp = cpu_pwr = vrm_temp = mobo_temp = ram_temp = None
    fans: list[dict] = []
    ssds: list[dict] = []

    for h, v in zip(headers, values):
        hl = h.strip().lower()
        num = _parse_sensor_value(v)
        if num is None:
            continue
        is_c = "[°c]" in hl or "[c]" in hl
        is_w = "[w]" in hl
        is_rpm = "[rpm]" in hl

        if is_c and 0 < num < 130:
            if cpu_temp is None and any(k in hl for k in ("cpu package", "cpu (tctl/tdie)", "core temperatures", "cpu die")):
                cpu_temp = round(num, 1)
            elif vrm_temp is None and any(k in hl for k in ("vr mos", "vrm", "mosfet")):
                vrm_temp = round(num, 1)
            elif mobo_temp is None and any(k in hl for k in ("motherboard", "system", "pch")):
                mobo_temp = round(num, 1)
            elif ram_temp is None and any(k in hl for k in ("dimm", "spd hub", "memory")):
                ram_temp = round(num, 1)
            elif "drive temperature" in hl or ("nvme" in hl and "temp" in hl):
                name = re.sub(r"\s*\[.*?\]\s*", "", h).strip() or "Drive"
                ssds.append({"name": name[:32], "temp_c": round(num, 1)})
        elif is_w and 0 <= num < 600:
            if cpu_pwr is None and any(k in hl for k in ("cpu package power", "cpu ppt", "cpu power")):
                cpu_pwr = round(num, 1)
        elif is_rpm and num > 0:
            if any(k in hl for k in ("cpu", "sys", "cha", "pump", "fan")):
                name = re.sub(r"\s*\[.*?\]\s*", "", h).strip() or "Fan"
                fans.append({"name": name[:24], "rpm": int(round(num))})

    ssd_temps = ssds[:4]
    has_any = any(x is not None for x in (cpu_temp, cpu_pwr, vrm_temp, mobo_temp, ram_temp)) or bool(fans) or bool(ssd_temps)
    if not has_any:
        return out
    return {
        "available": True,
        "source": "hwinfo-csv",
        "cpu_temp_c": cpu_temp,
        "cpu_power_w": cpu_pwr,
        "vrm_temp_c": vrm_temp,
        "motherboard_temp_c": mobo_temp,
        "fan_rpms": fans[:4],
        "ssd_temp_c": ssd_temps[0]["temp_c"] if ssd_temps else None,
        "ssd_temps": ssd_temps,
        "ram_temp_c": ram_temp,
    }


def _read_hwinfo_csv(path: Path) -> dict | None:
    try:
        if not path.is_file():
            return None
        with path.open("rb") as f:
            header = f.readline().decode("utf-8", errors="replace").strip()
            f.seek(0, os.SEEK_END)
            size = f.tell()
            read_len = min(size, 65536)
            f.seek(max(0, size - read_len))
            tail = f.read().decode("utf-8", errors="replace").splitlines()
        lines = [ln.strip() for ln in tail if ln.strip()]
        if len(lines) < 2 or lines[-1] == header:
            return None
        parsed = _parse_hwinfo_csv_tail(header, lines[-1])
        return parsed if parsed["available"] else None
    except Exception:
        return None


def _empty_etw_dict(pm_enabled: bool = False, pm_status: str = "disabled") -> dict:
    return {
        "presentmon_enabled": pm_enabled,
        "presentmon_status": pm_status,
        "fps": None,
        "frame_time_ms": None,
        "low_1pct_fps": None,
        "process": None,
        "dpc_pct": None,
        "isr_pct": None,
    }


def _parse_dpc_isr_row(headers: list[str], values: list[str]) -> tuple[float | None, float | None]:
    dpc = None
    isr = None
    for h, v in zip(headers[1:], values[1:]):
        num = _parse_num(v)
        if num is None:
            continue
        hl = h.lower()
        if "dpc time" in hl:
            dpc = round(max(0.0, min(100.0, num)), 2)
        elif "interrupt time" in hl:
            isr = round(max(0.0, min(100.0, num)), 2)
    return dpc, isr


class DpcIsrStream:
    """Lightweight persistent typeperf.exe stream for Windows DPC/ISR % time."""

    def __init__(self) -> None:
        self._proc: subprocess.Popen | None = None
        self._headers: list[str] = []
        self._latest: tuple[float | None, float | None] = (None, None)
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> bool:
        if sys.platform != "win32" or not shutil.which("typeperf"):
            return False
        cmd = [
            "typeperf",
            r"\Processor(_Total)\% DPC Time",
            r"\Processor(_Total)\% Interrupt Time",
            "-si",
            "2",
        ]
        try:
            kwargs: dict = {
                "stdout": subprocess.PIPE,
                "stderr": subprocess.DEVNULL,
                "text": True,
                "errors": "replace",
                "bufsize": 1,
            }
            if sys.platform == "win32":
                kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            self._proc = subprocess.Popen(cmd, **kwargs)
            self._thread = threading.Thread(target=self._reader_loop, daemon=True)
            self._thread.start()
            return True
        except Exception:
            return False

    def _reader_loop(self) -> None:
        assert self._proc is not None and self._proc.stdout is not None
        try:
            for line in self._proc.stdout:
                if self._stop.is_set():
                    break
                line = line.strip()
                if not line or not line.startswith('"'):
                    continue
                row = next(csv.reader(io.StringIO(line)), [])
                if not self._headers:
                    self._headers = row
                    continue
                dpc, isr = _parse_dpc_isr_row(self._headers, row)
                if dpc is not None or isr is not None:
                    with self._lock:
                        self._latest = (dpc, isr)
        except Exception:
            pass

    def latest(self) -> tuple[float | None, float | None]:
        with self._lock:
            return self._latest

    def stop(self) -> None:
        self._stop.set()
        if self._proc and self._proc.poll() is None:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=1.5)
            except Exception:
                try:
                    self._proc.kill()
                except Exception:
                    pass


def _find_presentmon(custom_path: str | None = None) -> str | None:
    if custom_path:
        p = Path(custom_path)
        return str(p) if p.is_file() else None
    for name in ("PresentMon", "PresentMon64", "PresentMon-2.0.0-x64", "PresentMonConsoleApplication"):
        found = shutil.which(name)
        if found:
            return found
    for local_name in ("PresentMon.exe", "PresentMon64.exe"):
        candidate = BASE_DIR / local_name
        if candidate.is_file():
            return str(candidate)
    return None


def _parse_presentmon_row(headers: list[str], values: list[str]) -> tuple[str | None, float | None]:
    """Parse one PresentMon v1/v2 CSV row into (process_name, frame_time_ms)."""
    if len(headers) < 2 or len(values) < 2:
        return None, None
    hl = [h.strip().lower() for h in headers]
    proc_name = None
    ft_ms = None
    for k in ("application", "processname"):
        if k in hl:
            idx = hl.index(k)
            if idx < len(values):
                proc_name = values[idx].strip() or None
                break
    for k in ("msbetweenpresents", "frametime"):
        if k in hl:
            idx = hl.index(k)
            if idx < len(values):
                num = _parse_num(values[idx])
                if num is not None and 0.1 < num < 2000.0:
                    ft_ms = num
                break
    return proc_name, ft_ms


def _summarize_frame_times(samples: list[float]) -> tuple[float | None, float | None, float | None]:
    """Return (avg_fps, avg_frame_time_ms, low_1pct_fps) from frame time ms list."""
    if not samples:
        return None, None, None
    avg_ms = sum(samples) / len(samples)
    avg_fps = round(1000.0 / avg_ms, 1) if avg_ms > 0 else None
    s = sorted(samples)
    p99_idx = max(0, min(len(s) - 1, int(len(s) * 0.99)))
    p99_ms = s[p99_idx]
    low_1pct = round(1000.0 / p99_ms, 1) if p99_ms > 0 else None
    return avg_fps, round(avg_ms, 2), low_1pct


class PresentMonReader:
    """Opt-in PresentMon ETW reader for real FPS, frame times, and 1% lows."""

    def __init__(self, enabled: bool = False, custom_path: str | None = None, is_admin: bool = False) -> None:
        self.enabled = enabled or bool(custom_path)
        self._exe = _find_presentmon(custom_path) if self.enabled else None
        self._is_admin = is_admin
        self._proc: subprocess.Popen | None = None
        self._headers: list[str] = []
        self._samples: collections.deque[float] = collections.deque(maxlen=120)
        self._last_proc: str | None = None
        self._last_ts = 0.0
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.status = "disabled"

    def start(self) -> None:
        if not self.enabled:
            self.status = "disabled"
            return
        if not self._exe:
            self.status = "not_found"
            return
        if sys.platform != "win32":
            self.status = "unsupported"
            return
        if not self._is_admin:
            self.status = "requires_admin"
            return
        cmd = [self._exe, "--output_stdout", "--stop_existing_session", "--no_console_stats"]
        try:
            kwargs: dict = {
                "stdout": subprocess.PIPE,
                "stderr": subprocess.DEVNULL,
                "text": True,
                "errors": "replace",
                "bufsize": 1,
                "creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000),
            }
            self._proc = subprocess.Popen(cmd, **kwargs)
            self.status = "active"
            self._thread = threading.Thread(target=self._reader_loop, daemon=True)
            self._thread.start()
        except Exception:
            self.status = "error"

    def _reader_loop(self) -> None:
        assert self._proc is not None and self._proc.stdout is not None
        try:
            for line in self._proc.stdout:
                if self._stop.is_set():
                    break
                line = line.strip()
                if not line:
                    continue
                row = next(csv.reader(io.StringIO(line)), [])
                if not self._headers:
                    if any("msbetweenpresents" in c.lower() or "frametime" in c.lower() for c in row):
                        self._headers = row
                    continue
                proc_name, ft_ms = _parse_presentmon_row(self._headers, row)
                if ft_ms is not None:
                    with self._lock:
                        self._samples.append(ft_ms)
                        if proc_name:
                            self._last_proc = proc_name
                        self._last_ts = time.monotonic()
        except Exception:
            self.status = "error"

    def latest(self) -> dict:
        with self._lock:
            stale = (time.monotonic() - self._last_ts) > 3.5 if self._last_ts else True
            samples = list(self._samples) if not stale else []
            proc = self._last_proc if not stale else None
        fps, ft_ms, low_1 = _summarize_frame_times(samples)
        return {
            "presentmon_enabled": self.enabled,
            "presentmon_status": self.status,
            "fps": fps,
            "frame_time_ms": ft_ms,
            "low_1pct_fps": low_1,
            "process": proc,
        }

    def stop(self) -> None:
        self._stop.set()
        if self._proc and self._proc.poll() is None:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=1.5)
            except Exception:
                try:
                    self._proc.kill()
                except Exception:
                    pass


def _read_text_safe(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return ""


def _detect_linux_specs() -> dict:
    """Read basic Linux CPU, board, and block-device metadata without root."""
    cpu_name = None
    try:
        for line in Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="replace").splitlines():
            if line.lower().startswith("model name") and ":" in line:
                cpu_name = line.split(":", 1)[1].strip() or None
                break
    except OSError:
        pass

    vendor = _read_text_safe(Path("/sys/class/dmi/id/board_vendor"))
    board = _read_text_safe(Path("/sys/class/dmi/id/board_name"))
    board_name = " ".join(p for p in (vendor, board) if p and p.lower() != "default string").strip() or None

    disks = []
    block_dir = Path("/sys/block")
    if block_dir.is_dir():
        for dev in sorted(block_dir.iterdir()):
            name = dev.name
            if not (name.startswith("nvme") or name.startswith("sd")):
                continue
            model = _read_text_safe(dev / "device" / "model") or name
            sz_raw = _read_text_safe(dev / "size")
            sz_gb = None
            if sz_raw.isdigit():
                sz_gb = round((int(sz_raw) * 512) / (1024**3), 0)
            disks.append(
                {
                    "name": model[:40],
                    "bus": "NVMe" if name.startswith("nvme") else "SATA",
                    "media": "SSD" if name.startswith("nvme") else "Disk",
                    "gb": sz_gb,
                }
            )

    return {
        "available": bool(cpu_name or board_name or disks),
        "cpu_name": cpu_name,
        "board_name": board_name,
        "ram_sticks": [],
        "ram_speed_mts": None,
        "ram_channel_mode": None,
        "disks": disks[:6],
    }


def _read_linux_drm_gpu(drm_root: Path = Path("/sys/class/drm")) -> dict | None:
    """Read AMD/Intel Linux GPU telemetry from sysfs without root or external binaries."""
    if not drm_root.is_dir():
        return None
    gpus: list[dict] = []
    for card in sorted(drm_root.glob("card[0-9]*")):
        dev = card / "device"
        if not dev.is_dir():
            continue
        busy_raw = _read_text_safe(dev / "gpu_busy_percent")
        vram_used_raw = _read_text_safe(dev / "mem_info_vram_used")
        vram_total_raw = _read_text_safe(dev / "mem_info_vram_total")
        if not busy_raw and not vram_total_raw:
            continue
        uevent = _read_text_safe(dev / "uevent")
        driver = "Linux GPU"
        for ln in uevent.splitlines():
            if ln.startswith("DRIVER="):
                driver = ln.split("=", 1)[1].strip() or driver
                break
        busy = _parse_num(busy_raw) or 0.0
        v_used = _parse_num(vram_used_raw)
        v_total = _parse_num(vram_total_raw)
        g = _empty_gpu_dict(name=f"{driver.upper()} GPU ({card.name})", source="linux-drm")
        g.update(
            {
                "available": True,
                "util_pct": max(0.0, min(100.0, busy)),
                "vram_used_gb": round(v_used / (1024**3), 2) if v_used is not None else None,
                "vram_total_gb": round(v_total / (1024**3), 2) if v_total is not None else None,
            }
        )
        gpus.append(g)
    return _pick_primary_gpu(gpus)


def _read_linux_hwmon(hwmon_root: Path = Path("/sys/class/hwmon")) -> dict | None:
    """Read CPU/NVMe/motherboard temps and fan RPMs from Linux /sys/class/hwmon."""
    if not hwmon_root.is_dir():
        return None
    cpu_temp = vrm_temp = mobo_temp = None
    fans: list[dict] = []
    ssds: list[dict] = []

    for hm in sorted(hwmon_root.glob("hwmon*")):
        chip = _read_text_safe(hm / "name").lower()
        if not chip:
            continue
        for tf in sorted(hm.glob("temp*_input")):
            raw = _read_text_safe(tf)
            if not raw.isdigit():
                continue
            deg = int(raw) / 1000.0
            if not (0 < deg < 130):
                continue
            lbl_file = tf.with_name(tf.name.replace("_input", "_label"))
            lbl = _read_text_safe(lbl_file).lower()
            if any(k in chip for k in ("coretemp", "k10temp", "zenpower", "cpu_thermal")):
                if any(k in lbl for k in ("package", "tctl", "tdie")) or cpu_temp is None or deg > cpu_temp:
                    cpu_temp = round(deg, 1)
            elif "nvme" in chip:
                if "composite" in lbl or not ssds:
                    ssds.append({"name": chip.upper(), "temp_c": round(deg, 1)})
            elif any(k in chip for k in ("nct", "it87", "f718", "acpitz", "asus")):
                if any(k in lbl for k in ("vrm", "mos", "vr ")):
                    vrm_temp = round(deg, 1) if vrm_temp is None or deg > vrm_temp else vrm_temp
                elif mobo_temp is None:
                    mobo_temp = round(deg, 1)

        for ff in sorted(hm.glob("fan*_input")):
            raw = _read_text_safe(ff)
            if not raw.isdigit():
                continue
            rpm = int(raw)
            if rpm <= 0:
                continue
            lbl_file = ff.with_name(ff.name.replace("_input", "_label"))
            lbl = _read_text_safe(lbl_file) or f"{chip} {ff.stem}"
            fans.append({"name": lbl[:24], "rpm": rpm})

    ssd_temps = ssds[:4]
    has_any = any(x is not None for x in (cpu_temp, vrm_temp, mobo_temp)) or bool(fans) or bool(ssd_temps)
    if not has_any:
        return None
    return {
        "available": True,
        "source": "hwmon",
        "cpu_temp_c": cpu_temp,
        "cpu_power_w": None,
        "vrm_temp_c": vrm_temp,
        "motherboard_temp_c": mobo_temp,
        "fan_rpms": fans[:4],
        "ssd_temp_c": ssd_temps[0]["temp_c"] if ssd_temps else None,
        "ssd_temps": ssd_temps,
        "ram_temp_c": None,
    }


_IOREG_INT_RE = re.compile(r'"([^"]+)"\s*=\s*(\d+)')


def _parse_macos_hardware_json(raw_json: str) -> tuple[dict, str, float | None]:
    """Parse system_profiler SPHardwareDataType SPDisplaysDataType -json output."""
    specs = {
        "available": False,
        "cpu_name": None,
        "board_name": None,
        "ram_sticks": [],
        "ram_speed_mts": None,
        "ram_channel_mode": None,
        "disks": [],
    }
    gpu_name = ""
    vram_total_gb = None
    if not raw_json or not raw_json.strip():
        return specs, gpu_name, vram_total_gb
    try:
        data = json.loads(raw_json)
    except Exception:
        return specs, gpu_name, vram_total_gb

    hw_list = data.get("SPHardwareDataType") or []
    if hw_list and isinstance(hw_list[0], dict):
        hw = hw_list[0]
        specs["cpu_name"] = (hw.get("chip_type") or hw.get("cpu_type") or "").strip() or None
        m_name = (hw.get("machine_name") or "").strip()
        m_model = (hw.get("machine_model") or "").strip()
        if m_name and m_model:
            specs["board_name"] = f"{m_name} ({m_model})"
        else:
            specs["board_name"] = m_name or m_model or None
        if specs["cpu_name"] or specs["board_name"]:
            specs["available"] = True

    disp_list = data.get("SPDisplaysDataType") or []
    for disp in disp_list:
        if not isinstance(disp, dict):
            continue
        nm = (disp.get("sppci_model") or disp.get("_name") or "").strip()
        if nm and not gpu_name:
            gpu_name = nm
        raw_vram = disp.get("spdisplays_vram") or disp.get("spdisplays_vram_shared") or ""
        m = re.search(r"(\d+(?:\.\d+)?)\s*(GB|MB)", str(raw_vram), re.I)
        if m and vram_total_gb is None:
            val = float(m.group(1))
            vram_total_gb = round(val / 1024.0, 2) if m.group(2).upper() == "MB" else round(val, 2)

    return specs, gpu_name, vram_total_gb


def _detect_macos_hw() -> tuple[dict, str, float | None]:
    if sys.platform != "darwin":
        return _parse_macos_hardware_json("")
    out = ""
    try:
        out = _run_hidden(
            ["system_profiler", "SPHardwareDataType", "SPDisplaysDataType", "-json"],
            timeout=6.0,
        )
    except Exception:
        out = ""
    specs, gpu_name, vram_gb = _parse_macos_hardware_json(out)
    if not specs.get("cpu_name"):
        try:
            cpu_brand = _run_hidden(["sysctl", "-n", "machdep.cpu.brand_string"], timeout=2.0)
            if cpu_brand:
                specs["cpu_name"] = cpu_brand
                specs["available"] = True
        except Exception:
            pass
    if not specs.get("board_name"):
        try:
            model = _run_hidden(["sysctl", "-n", "hw.model"], timeout=2.0)
            if model:
                specs["board_name"] = model
                specs["available"] = True
        except Exception:
            pass
    return specs, gpu_name, vram_gb


def _parse_macos_ioreg_gpu(raw_text: str, cached_name: str = "", vram_total_gb: float | None = None) -> dict | None:
    """Parse `ioreg -r -d 1 -w 0 -c IOAccelerator` PerformanceStatistics without sudo."""
    if not raw_text:
        return None
    best: dict | None = None
    # Split blocks per IOAccelerator entry so multi-GPU Intel+AMD Macs pick discrete/active
    blocks = re.split(r"\+-o\s+", raw_text)
    for blk in blocks:
        if "PerformanceStatistics" not in blk:
            continue
        m_dict = re.search(r'"PerformanceStatistics"\s*=\s*\{([^}]+)\}', blk)
        if not m_dict:
            continue
        kv = {k.lower(): int(v) for k, v in _IOREG_INT_RE.findall(m_dict.group(1))}
        util = kv.get("device utilization %")
        if util is None:
            util = kv.get("renderer utilization %")
        if util is None:
            continue
        vram_bytes = kv.get("vram,usedbytes") or kv.get("vramusedbytes") or kv.get("in use system memory")
        temp_c = kv.get("temperature(c)")
        fan_pct = kv.get("fan speed(%)")
        clk_gpu = kv.get("core clock(mhz)")
        clk_mem = kv.get("memory clock(mhz)")
        pwr_w = kv.get("total power(w)")

        g = _empty_gpu_dict(name=cached_name or "macOS GPU", source="ioreg")
        g.update(
            {
                "available": True,
                "util_pct": float(max(0, min(100, util))),
                "vram_used_gb": round(vram_bytes / (1024**3), 2) if vram_bytes is not None else None,
                "vram_total_gb": vram_total_gb,
                "temp_c": float(temp_c) if temp_c is not None and 0 < temp_c < 130 else None,
                "fan_pct": float(fan_pct) if fan_pct is not None and 0 <= fan_pct <= 100 else None,
                "clock_gpu_mhz": int(clk_gpu) if clk_gpu else None,
                "clock_mem_mhz": int(clk_mem) if clk_mem else None,
                "power_w": float(pwr_w) if pwr_w is not None and 0 <= pwr_w < 600 else None,
                "gpus_count": 1,
            }
        )
        if best is None or g["util_pct"] > best["util_pct"] or (g["vram_used_gb"] or 0) > (best["vram_used_gb"] or 0):
            best = g
    return best


def _read_macos_gpu(cached_name: str, vram_total_gb: float | None = None) -> dict | None:
    if sys.platform != "darwin" or not shutil.which("ioreg"):
        return None
    try:
        out = _run_hidden(["ioreg", "-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"], timeout=2.5)
        return _parse_macos_ioreg_gpu(out, cached_name=cached_name, vram_total_gb=vram_total_gb)
    except Exception:
        return None


class TelemetryCollector:
    def __init__(
        self,
        lhm_url: str | None = DEFAULT_LHM_URL,
        hwinfo_csv: str | None = None,
        enable_presentmon: bool = False,
        presentmon_path: str | None = None,
    ) -> None:
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._client_event = threading.Event()
        self._last_client_ts = time.monotonic()

        self.is_admin = _is_admin()
        self._lhm_url = (lhm_url or "").strip() or None
        self._hwinfo_csv = Path(hwinfo_csv) if hwinfo_csv else None

        # Prime psutil counters
        psutil.cpu_percent(interval=None, percpu=True)
        self._last_time = time.monotonic()
        self._last_disk_map = self._safe_disk_map()
        self._last_net_map = self._safe_net_map()
        self._last_cpu_stats = psutil.cpu_stats()

        self._nvml = NvmlReader()
        self._nvidia_exe = None if self._nvml.available else _find_nvidia_smi()
        self._nvidia_rich_ok = True
        self._cached_gpu_name = "" if (self._nvml.available or self._nvidia_exe) else _detect_gpu_name_windows()
        self._macos_vram_total_gb: float | None = None
        self._typeperf: TypeperfGpuStream | None = None
        if not self._nvml.available and not self._nvidia_exe and sys.platform == "win32":
            tp = TypeperfGpuStream(self._cached_gpu_name)
            if tp.start():
                self._typeperf = tp

        self._dpc_stream: DpcIsrStream | None = None
        if sys.platform == "win32":
            ds = DpcIsrStream()
            if ds.start():
                self._dpc_stream = ds

        self._presentmon = PresentMonReader(
            enabled=enable_presentmon,
            custom_path=presentmon_path,
            is_admin=self.is_admin,
        )
        self._presentmon.start()

        self._specs: dict = _parse_windows_specs_json("")
        self._gpu_data: dict = _empty_gpu_dict(name=self._cached_gpu_name or "GPU N/A")
        self._sensors: dict = _empty_sensors_dict()
        self._access: dict = {
            "is_admin": self.is_admin,
            "proc_total": 0,
            "proc_access_denied": 0,
            "io_access_denied": 0,
        }
        self._top_procs: list[dict] = []
        self._proc_io_prev: dict[int, tuple[int, int, float]] = {}
        self._snapshot: dict = self._build_fast_snapshot()

        self._threads = [
            threading.Thread(target=self._specs_once, daemon=True),
            threading.Thread(target=self._gpu_loop, daemon=True),
            threading.Thread(target=self._proc_loop, daemon=True),
            threading.Thread(target=self._sensors_loop, daemon=True),
        ]
        for t in self._threads:
            t.start()

    def _specs_once(self) -> None:
        if sys.platform == "win32":
            specs = _detect_windows_specs()
        elif sys.platform.startswith("linux"):
            specs = _detect_linux_specs()
        elif sys.platform == "darwin":
            specs, gpu_name, vram_gb = _detect_macos_hw()
            if gpu_name and not self._cached_gpu_name:
                self._cached_gpu_name = gpu_name
            if vram_gb is not None:
                self._macos_vram_total_gb = vram_gb
        else:
            return
        with self._lock:
            self._specs = specs

    def _sensors_loop(self) -> None:
        # Poll LibreHardwareMonitor (localhost only), HWiNFO64 CSV, or Linux /sys/class/hwmon
        is_linux = sys.platform.startswith("linux")
        if not self._lhm_url and not self._hwinfo_csv and not is_linux:
            return
        # Short initial delay so HTTP server comes up instantly
        self._stop.wait(0.4)
        lhm_backoff = 0.0
        while not self._stop.is_set():
            if self._is_idle():
                self._wait_or_wake(4.0)
                continue

            data = None
            interval = 2.0
            if self._hwinfo_csv:
                data = _read_hwinfo_csv(self._hwinfo_csv)
            if data is None and self._lhm_url and time.monotonic() >= lhm_backoff:
                data = _read_lhm_url(self._lhm_url)
                if data is None:
                    # Back off so absent LHM adds zero network churn
                    lhm_backoff = time.monotonic() + 15.0
                    interval = 4.0
            if data is None and is_linux:
                data = _read_linux_hwmon()
                interval = 2.0

            with self._lock:
                self._sensors = data if data is not None else _empty_sensors_dict()
            self._stop.wait(interval)

    @staticmethod
    def _safe_disk_map() -> dict:
        try:
            return psutil.disk_io_counters(perdisk=True) or {}
        except Exception:
            return {}

    @staticmethod
    def _safe_net_map() -> dict:
        try:
            return psutil.net_io_counters(pernic=True) or {}
        except Exception:
            return {}

    def touch_client(self) -> None:
        self._last_client_ts = time.monotonic()
        self._client_event.set()

    def _is_idle(self) -> bool:
        return (time.monotonic() - self._last_client_ts) > IDLE_THRESHOLD_SEC

    def _wait_or_wake(self, seconds: float) -> None:
        self._client_event.wait(timeout=seconds)
        self._client_event.clear()

    def stop(self) -> None:
        self._stop.set()
        self._client_event.set()
        self._nvml.close()
        if self._typeperf:
            self._typeperf.stop()
        if self._dpc_stream:
            self._dpc_stream.stop()
        self._presentmon.stop()

    def _gpu_loop(self) -> None:
        while not self._stop.is_set():
            if self._is_idle():
                self._wait_or_wake(4.0)
                continue

            data = None
            interval = 2.0
            if self._nvml.available:
                data = self._nvml.read()
                interval = 0.75
            elif self._nvidia_exe:
                data, rich_ok = _read_nvidia_smi(self._nvidia_exe, use_rich=self._nvidia_rich_ok)
                self._nvidia_rich_ok = rich_ok
                interval = 1.25
            elif self._typeperf and not self._typeperf.failed:
                data = self._typeperf.latest()
                interval = 1.25
            elif sys.platform == "win32":
                data = _read_windows_gpu_counters(self._cached_gpu_name)
                interval = 2.5
            elif sys.platform.startswith("linux"):
                data = _read_linux_drm_gpu()
                interval = 1.5
            elif sys.platform == "darwin":
                data = _read_macos_gpu(self._cached_gpu_name, self._macos_vram_total_gb)
                interval = 1.5

            if data is not None:
                with self._lock:
                    self._gpu_data = data
            self._stop.wait(interval)

    def _proc_loop(self) -> None:
        logical_cpus = max(1, psutil.cpu_count(logical=True) or 1)
        now0 = time.monotonic()
        for p in psutil.process_iter(["pid", "name"]):
            try:
                p.cpu_percent(None)
                if hasattr(p, "io_counters"):
                    ioc = p.io_counters()
                    self._proc_io_prev[p.pid] = (ioc.read_bytes, ioc.write_bytes, now0)
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess, OSError):
                pass
        self._stop.wait(0.8)

        while not self._stop.is_set():
            if self._is_idle():
                self._wait_or_wake(4.0)
                continue

            now = time.monotonic()
            seen_pids: set[int] = set()
            rows = []
            proc_total = 0
            proc_denied = 0
            io_denied = 0
            for p in psutil.process_iter(["pid", "name", "memory_info", "num_threads"]):
                try:
                    pid = p.info["pid"]
                    seen_pids.add(pid)
                    name = (p.info.get("name") or "").strip()
                    if not name or name.lower() in ("system idle process", "idle"):
                        continue
                    proc_total += 1
                    cpu_norm = min(100.0, p.cpu_percent(None) / logical_cpus)
                    mem_info = p.info.get("memory_info")
                    mem_mb = int(round(mem_info.rss / (1024 * 1024))) if mem_info else 0
                    threads = int(p.info.get("num_threads") or 0)

                    io_r_kb = io_w_kb = 0.0
                    try:
                        ioc = p.io_counters()
                        prev = self._proc_io_prev.get(pid)
                        self._proc_io_prev[pid] = (ioc.read_bytes, ioc.write_bytes, now)
                        if prev is not None and now > prev[2]:
                            dt_p = now - prev[2]
                            io_r_kb = max(0.0, (ioc.read_bytes - prev[0]) / dt_p / 1024.0)
                            io_w_kb = max(0.0, (ioc.write_bytes - prev[1]) / dt_p / 1024.0)
                    except psutil.AccessDenied:
                        io_denied += 1
                    except (psutil.NoSuchProcess, AttributeError, OSError):
                        pass

                    rows.append(
                        {
                            "pid": pid,
                            "name": name,
                            "cpu_pct": round(cpu_norm, 1),
                            "mem_mb": mem_mb,
                            "threads": threads,
                            "io_read_kb_s": round(io_r_kb, 1),
                            "io_write_kb_s": round(io_w_kb, 1),
                        }
                    )
                except psutil.AccessDenied:
                    proc_denied += 1
                    continue
                except (psutil.NoSuchProcess, psutil.ZombieProcess):
                    continue

            # Prune exited PIDs to keep memory flat
            stale = [pid for pid in self._proc_io_prev if pid not in seen_pids]
            for pid in stale:
                del self._proc_io_prev[pid]

            # Rank by CPU + meaningful disk I/O bursts so I/O-heavy apps also surface
            rows.sort(
                key=lambda r: (
                    r["cpu_pct"] + min(15.0, (r["io_read_kb_s"] + r["io_write_kb_s"]) / 512.0),
                    r["mem_mb"],
                ),
                reverse=True,
            )
            with self._lock:
                self._top_procs = rows[:6]
                self._access = {
                    "is_admin": self.is_admin,
                    "proc_total": proc_total,
                    "proc_access_denied": proc_denied,
                    "io_access_denied": io_denied,
                }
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
        irq_per_s = max(0, int((getattr(stats, "interrupts", 0) - getattr(self._last_cpu_stats, "interrupts", 0)) / dt))
        ctx_per_s = max(0, int((getattr(stats, "ctx_switches", 0) - getattr(self._last_cpu_stats, "ctx_switches", 0)) / dt))
        sys_per_s = max(0, int((getattr(stats, "syscalls", 0) - getattr(self._last_cpu_stats, "syscalls", 0)) / dt))
        self._last_cpu_stats = stats

        vm = psutil.virtual_memory()

        curr_disks = self._safe_disk_map()
        disk_items, disk_tot = _compute_counter_deltas(curr_disks, self._last_disk_map, dt)
        disk_items.sort(key=lambda x: x["read_mb_s"] + x["write_mb_s"], reverse=True)
        self._last_disk_map = curr_disks

        curr_nets = self._safe_net_map()
        net_items, net_tot = _compute_counter_deltas(curr_nets, self._last_net_map, dt)
        net_items.sort(key=lambda x: x["rx_kb_s"] + x["tx_kb_s"], reverse=True)
        self._last_net_map = curr_nets

        dpc_pct, isr_pct = self._dpc_stream.latest() if self._dpc_stream else (None, None)
        etw = self._presentmon.latest()
        etw["dpc_pct"] = dpc_pct
        etw["isr_pct"] = isr_pct

        with self._lock:
            gpu = dict(self._gpu_data)
            procs = list(self._top_procs)
            specs = dict(self._specs)
            sensors = dict(self._sensors)
            access = dict(self._access)

        return {
            "ts": time.time(),
            "platform": sys.platform,
            "hostname": os.environ.get("COMPUTERNAME") or (os.uname().nodename if hasattr(os, "uname") else "Windows-PC"),
            "specs": specs,
            "access": access,
            "sensors": sensors,
            "etw": etw,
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
                "read_mb_s": round(disk_tot["a"], 2),
                "write_mb_s": round(disk_tot["b"], 2),
                "iops": round(disk_tot["ops"], 1),
                "devices": disk_items[:6],
            },
            "net": {
                "rx_kb_s": round(net_tot["a"], 1),
                "tx_kb_s": round(net_tot["b"], 1),
                "pps": round(net_tot["ops"], 1),
                "interfaces": net_items[:6],
            },
            "gpu": gpu,
            "processes": procs,
        }

    def snapshot(self) -> dict:
        self.touch_client()
        with self._lock:
            if time.monotonic() - self._last_time < 0.35 and self._snapshot:
                return self._snapshot
        snap = self._build_fast_snapshot()
        with self._lock:
            self._snapshot = snap
        return snap


def make_handler(collector: TelemetryCollector):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args) -> None:
            return

        def _write_cors_headers(self) -> None:
            allowed = _allowed_origin_value(self.headers.get("Origin"))
            if allowed is not None:
                self.send_header("Access-Control-Allow-Origin", allowed)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept")
                self.send_header("Access-Control-Allow-Private-Network", "true")

        def _check_host(self) -> bool:
            if not _is_allowed_host(self.headers.get("Host")):
                self._send_bytes(403, b"Forbidden host", "text/plain; charset=utf-8")
                return False
            return True

        def _send_bytes(self, code: int, body: bytes, content_type: str, cors: bool = False) -> None:
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if cors:
                self._write_cors_headers()
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            if not self._check_host():
                return
            path = self.path.split("?", 1)[0]
            if path.startswith("/api/"):
                self.send_response(204)
                self._write_cors_headers()
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self._send_bytes(404, b"Not found", "text/plain; charset=utf-8")

        def do_GET(self) -> None:
            if not self._check_host():
                return
            path = self.path.split("?", 1)[0]

            if path == "/api/metrics":
                payload = json.dumps(collector.snapshot()).encode("utf-8")
                self._send_bytes(200, payload, "application/json; charset=utf-8", cors=True)
                return

            if path == "/api/stream":
                self.close_connection = True
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Connection", "close")
                self.send_header("X-Accel-Buffering", "no")
                self._write_cors_headers()
                self.end_headers()
                try:
                    while not collector._stop.is_set():
                        snap = collector.snapshot()
                        msg = f"data: {json.dumps(snap)}\n\n".encode("utf-8")
                        self.wfile.write(msg)
                        self.wfile.flush()
                        time.sleep(STREAM_INTERVAL_SEC)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                    return
                return

            if path == "/api/health":
                collector.touch_client()
                with collector._lock:
                    s_avail = bool(collector._sensors.get("available"))
                    s_src = collector._sensors.get("source")
                health = {
                    "ok": True,
                    "platform": sys.platform,
                    "is_admin": collector.is_admin,
                    "sensors_available": s_avail,
                    "sensors_source": s_src,
                    "presentmon_status": collector._presentmon.status,
                }
                self._send_bytes(200, json.dumps(health).encode("utf-8"), "application/json; charset=utf-8", cors=True)
                return

            # Prefer modular PWA assets under web/ (pre-indexed allowlist, bundled via PyInstaller --add-data)
            web_asset = _resolve_web_asset(path)
            if web_asset is not None:
                ctype = WEB_MIME_MAP.get(web_asset.suffix.lower(), "application/octet-stream")
                self._send_bytes(200, web_asset.read_bytes(), ctype)
                return

            # Legacy fallback to single-file HTML / offline.css
            if path in ("/", "/index.html", "/pc_architecture_live.html") and HTML_FILE.exists():
                self._send_bytes(200, HTML_FILE.read_bytes(), "text/html; charset=utf-8")
                return

            static_asset = STATIC_ASSET_MAP.get(path)
            if static_asset is not None and static_asset.is_file():
                ctype = WEB_MIME_MAP.get(static_asset.suffix.lower(), "text/css; charset=utf-8")
                self._send_bytes(200, static_asset.read_bytes(), ctype)
                return

            self._send_bytes(404, b"Not found", "text/plain; charset=utf-8")

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description="Localhost-only Windows/Linux/macOS telemetry bridge for Live PC Architecture Flow.")
    parser.add_argument("--port", type=int, default=8765, help="Localhost port (default: 8765)")
    parser.add_argument("--no-browser", action="store_true", help="Do not automatically open the browser")
    parser.add_argument("--lhm-url", default=DEFAULT_LHM_URL, help=f"LibreHardwareMonitor localhost JSON URL (default: {DEFAULT_LHM_URL})")
    parser.add_argument("--no-sensors", action="store_true", help="Disable LibreHardwareMonitor / HWiNFO64 sensor polling")
    parser.add_argument("--hwinfo-csv", default=None, help="Optional path to an active HWiNFO64 CSV sensor log file")
    parser.add_argument("--presentmon", action="store_true", help="Enable opt-in PresentMon ETW FPS/frame-time capture (requires Admin)")
    parser.add_argument("--presentmon-path", default=None, help="Optional explicit path to PresentMon.exe")
    args = parser.parse_args()

    lhm_url = None if args.no_sensors else args.lhm_url
    hwinfo_csv = None if args.no_sensors else args.hwinfo_csv

    collector = TelemetryCollector(
        lhm_url=lhm_url,
        hwinfo_csv=hwinfo_csv,
        enable_presentmon=args.presentmon,
        presentmon_path=args.presentmon_path,
    )
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(collector))
    url = f"http://127.0.0.1:{args.port}/"
    os_name = "Windows 11" if sys.platform == "win32" else ("macOS" if sys.platform == "darwin" else "Linux")
    gpu_backend = (
        "pynvml (direct C-API)"
        if collector._nvml.available
        else (
            "nvidia-smi"
            if collector._nvidia_exe
            else (
                "typeperf stream"
                if collector._typeperf
                else ("ioreg IOAccelerator" if sys.platform == "darwin" else ("linux-drm / sysfs" if sys.platform.startswith("linux") else "win-counters / none"))
            )
        )
    )
    priv_label = "Administrator (elevated)" if collector.is_admin else "Standard user (no elevation needed)"
    sensors_label = (
        "disabled"
        if args.no_sensors
        else (
            "Linux /sys/class/hwmon"
            if sys.platform.startswith("linux")
            else ("macOS native (no sudo)" if sys.platform == "darwin" else (f"HWiNFO CSV + LHM ({lhm_url})" if hwinfo_csv else f"auto-probe LHM ({lhm_url})"))
        )
    )

    print("=" * 64)
    print(f" Live PC Architecture Flow — {os_name} Telemetry Server")
    print("=" * 64)
    print(f" URL (localhost only): {url}")
    print(f" Stream API (SSE):     {url}api/stream")
    print(f" JSON API:             {url}api/metrics")
    print(f" GPU backend:          {gpu_backend}")
    print(f" Privilege:            {priv_label}")
    print(f" Sensors bridge:       {sensors_label}")
    print(f" PresentMon ETW:       {collector._presentmon.status}")
    print(" Press Ctrl+C to stop.")
    print("=" * 64)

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
