from __future__ import annotations

import json
import sys
import threading
import time
import types
import urllib.request
from pathlib import Path
from types import SimpleNamespace

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _ensure_psutil_stub():
    if "psutil" in sys.modules:
        return
    fake = types.ModuleType("psutil")
    fake.NoSuchProcess = type("NoSuchProcess", (Exception,), {})
    fake.AccessDenied = type("AccessDenied", (Exception,), {})
    fake.ZombieProcess = type("ZombieProcess", (Exception,), {})
    cnt = {"i": 0}
    fake.cpu_percent = lambda interval=None, percpu=False: [12.5, 44.0, 8.0, 61.2] if percpu else 31.4
    fake.cpu_count = lambda logical=True: 4
    fake.cpu_freq = lambda: SimpleNamespace(current=3950.0)

    def cpu_stats():
        cnt["i"] += 1
        return SimpleNamespace(
            interrupts=10000 + cnt["i"] * 4200,
            ctx_switches=50000 + cnt["i"] * 25000,
            syscalls=90000 + cnt["i"] * 60000,
        )

    fake.cpu_stats = cpu_stats
    fake.virtual_memory = lambda: SimpleNamespace(percent=52.0, total=32 * (1024**3), available=15 * (1024**3))
    fake.disk_io_counters = lambda perdisk=False: {
        "NVMe0": SimpleNamespace(
            read_bytes=1024 * 1024 * 10 * cnt["i"],
            write_bytes=1024 * 1024 * 2 * cnt["i"],
            read_count=100 * cnt["i"],
            write_count=20 * cnt["i"],
        ),
        "SSD1": SimpleNamespace(
            read_bytes=1024 * 1024 * cnt["i"],
            write_bytes=0,
            read_count=5 * cnt["i"],
            write_count=0,
        ),
    } if perdisk else None
    fake.net_io_counters = lambda pernic=False: {
        "Ethernet": SimpleNamespace(
            bytes_recv=1024 * 600 * cnt["i"],
            bytes_sent=1024 * 120 * cnt["i"],
            packets_recv=400 * cnt["i"],
            packets_sent=150 * cnt["i"],
        ),
    } if pernic else None

    class FakeProc:
        def __init__(self, pid, name, cpu, rss, threads, rb, wb):
            self.pid = pid
            self.info = {
                "pid": pid,
                "name": name,
                "memory_info": SimpleNamespace(rss=rss),
                "num_threads": threads,
            }
            self._cpu = cpu
            self._rb = rb
            self._wb = wb

        def cpu_percent(self, _):
            return self._cpu

        def io_counters(self):
            cnt["i"] += 0
            return SimpleNamespace(read_bytes=self._rb, write_bytes=self._wb)

    fake.process_iter = lambda attrs: [
        FakeProc(100, "chrome.exe", 64.0, 900 * 1024 * 1024, 28, 1024 * 500, 1024 * 50),
        FakeProc(200, "Code.exe", 20.0, 500 * 1024 * 1024, 16, 1024 * 100, 1024 * 20),
        FakeProc(0, "System Idle Process", 300.0, 0, 4, 0, 0),
    ]
    sys.modules["psutil"] = fake


_ensure_psutil_stub()
import win11_collector as wc  # noqa: E402


def test_parse_nvidia_rtx_4060_ti():
    row = "NVIDIA GeForce RTX 4060 Ti, 48, 31, 3584, 8188, 56, 98.4, 160.0, 2535, 9001, 1950, 0, P0, 4, 8"
    parsed = wc._parse_nvidia_rows(row, wc.NVIDIA_RICH_FIELDS)
    assert len(parsed) == 1
    g = parsed[0]
    assert g["name"] == "NVIDIA GeForce RTX 4060 Ti"
    assert g["pcie_label"] == "PCIe Gen4 x8"
    assert g["mem_ctrl_pct"] == 31.0
    assert g["fan_pct"] == 0.0
    assert g["power_w"] == 98.4
    assert g["power_limit_w"] == 160.0
    assert g["clock_gpu_mhz"] == 2535
    assert g["clock_video_mhz"] == 1950
    assert g["pstate"] == "P0"
    assert g["pcie_max_gb_s"] == 15.75


def test_pcie_bandwidth_math():
    assert wc._pcie_bandwidth_gb_s(1, 8) == 2.0
    assert wc._pcie_bandwidth_gb_s(3, 16) == 15.75
    assert wc._pcie_bandwidth_gb_s(4, 8) == 15.75
    assert wc._pcie_bandwidth_gb_s(4, 16) == 31.51
    assert wc._pcie_bandwidth_gb_s(5, 4) == 15.75
    assert wc._pcie_bandwidth_gb_s(None, 8) is None


def test_pick_primary_multi_gpu_prefers_discrete():
    multi = (
        "NVIDIA T400 4GB, 0, 0, 120, 4096, 40, 10.0, 30.0, 300, 405, 540, 30, P8, 3, 16\n"
        "NVIDIA GeForce RTX 4060 Ti, 0, 1, 512, 8188, 38, 12.1, 160.0, 210, 405, 540, 0, P8, 1, 8"
    )
    rows = wc._parse_nvidia_rows(multi, wc.NVIDIA_RICH_FIELDS)
    primary = wc._pick_primary_gpu(rows)
    assert primary is not None
    assert primary["name"] == "NVIDIA GeForce RTX 4060 Ti"
    assert primary["gpus_count"] == 2


def test_parse_nvidia_handles_not_supported_and_na():
    row = "GeForce GTX 1060 6GB, 15, [Not Supported], 1024, 6144, 49, [N/A], [N/A], 1506, 4004, [N/A], [N/A], P0, 3, 16"
    g = wc._parse_nvidia_rows(row, wc.NVIDIA_RICH_FIELDS)[0]
    assert g["mem_ctrl_pct"] is None
    assert g["power_w"] is None
    assert g["fan_pct"] is None
    assert g["pcie_label"] == "PCIe Gen3 x16"


def test_parse_typeperf_row_amd_intel():
    headers = [
        "(PDH-CSV 4.0)",
        r"\\PC\GPU Engine(pid_1_engtype_3D)\Utilization Percentage",
        r"\\PC\GPU Engine(pid_2_engtype_VideoDecode)\Utilization Percentage",
        r"\\PC\GPU Engine(pid_3_engtype_VideoEncode)\Utilization Percentage",
        r"\\PC\GPU Adapter Memory(luid_0)\Dedicated Usage",
    ]
    values = ["12/28/2026 15:00:00.000", "24.5", "18.2", "5.0", str(2 * 1024**3)]
    g = wc._parse_typeperf_row(headers, values, "AMD Radeon RX 7600")
    assert g is not None
    assert g["source"] == "typeperf"
    assert g["util_pct"] == 24.5
    assert g["video_decode_pct"] == 18.2
    assert g["video_encode_pct"] == 5.0
    assert g["vram_used_gb"] == 2.0


def test_nvml_throttle_decoder():
    class FakeNvml:
        nvmlClocksEventReasonSwPowerCap = 0x4
        nvmlClocksEventReasonHwThermalSlowdown = 0x40

    flags = wc._decode_nvml_throttles(FakeNvml, 0x4 | 0x40)
    assert "Power Cap" in flags
    assert "Thermal" in flags


def test_parse_windows_specs_dual_and_single_channel():
    dual_json = json.dumps({
        "cpu": "Intel Core i5-13600K",
        "board": "ASUSTeK COMPUTER INC. ROG STRIX Z790-F",
        "mem": [
            {"slot": "DIMM_A2", "cap": 17179869184, "spd": 6000},
            {"slot": "DIMM_B2", "cap": 17179869184, "spd": 6000},
        ],
        "disks": [{"name": "Samsung SSD 990 PRO 2TB", "bus": "NVMe", "media": "SSD", "size": 2000398934016}],
    })
    sp = wc._parse_windows_specs_json(dual_json)
    assert sp["available"] is True
    assert sp["cpu_name"] == "Intel Core i5-13600K"
    assert sp["ram_channel_mode"] == "Dual-Channel"
    assert sp["ram_speed_mts"] == 6000
    assert sp["disks"][0]["name"] == "Samsung SSD 990 PRO 2TB"

    single_json = json.dumps({
        "cpu": "AMD Ryzen 5 7600",
        "board": "MSI B650",
        "mem": {"slot": "DIMM_A2", "cap": 17179869184, "spd": 5200},
        "disks": [],
    })
    sp1 = wc._parse_windows_specs_json(single_json)
    assert sp1["ram_channel_mode"] == "Single-Channel"


def test_loopback_url_guard():
    assert wc._is_loopback_url("http://127.0.0.1:8085/data.json") is True
    assert wc._is_loopback_url("http://localhost:8085/data.json") is True
    assert wc._is_loopback_url("http://[::1]:8085/data.json") is True
    assert wc._is_loopback_url("http://example.com/data.json") is False
    assert wc._is_loopback_url("file:///etc/passwd") is False


def test_parse_sensor_value():
    assert wc._parse_sensor_value("62.5 °C") == 62.5
    assert wc._parse_sensor_value("95.2 W") == 95.2
    assert wc._parse_sensor_value("1,240 RPM") == 1240.0
    assert wc._parse_sensor_value("42,5 °C") == 42.5
    assert wc._parse_sensor_value("N/A") is None


def test_parse_lhm_json():
    sample = {
        "Text": "Computer",
        "Children": [
            {
                "Text": "ASUS ROG STRIX Z790-F",
                "ImageURL": "images_icon/mainboard.png",
                "Children": [
                    {
                        "Text": "Nuvoton NCT6798D",
                        "SensorId": "/lpc/nct6798d/0",
                        "Children": [
                            {
                                "Text": "Temperatures",
                                "Children": [
                                    {"Text": "VRM MOS", "Value": "54.0 °C", "Type": "Temperature"},
                                    {"Text": "Motherboard", "Value": "36.0 °C", "Type": "Temperature"},
                                ],
                            },
                            {
                                "Text": "Fans",
                                "Children": [
                                    {"Text": "CPU Fan", "Value": "1,180 RPM", "Type": "Fan"},
                                    {"Text": "Case Fan #1", "Value": "0 RPM", "Type": "Fan"},
                                ],
                            },
                        ],
                    }
                ],
            },
            {
                "Text": "Intel Core i5-13600K",
                "ImageURL": "images_icon/cpu.png",
                "Children": [
                    {
                        "Text": "Temperatures",
                        "Children": [
                            {"Text": "CPU Package", "Value": "61.5 °C", "Type": "Temperature"},
                        ],
                    },
                    {
                        "Text": "Powers",
                        "Children": [
                            {"Text": "CPU Package", "Value": "88.4 W", "Type": "Power"},
                        ],
                    },
                ],
            },
            {
                "Text": "Samsung SSD 990 PRO 2TB",
                "ImageURL": "images_icon/hdd.png",
                "Children": [
                    {
                        "Text": "Temperatures",
                        "Children": [
                            {"Text": "Composite Temperature", "Value": "41.0 °C", "Type": "Temperature"},
                            {"Text": "Warning Temperature", "Value": "84.0 °C", "Type": "Temperature"},
                        ],
                    }
                ],
            },
            {
                "Text": "Generic Memory",
                "ImageURL": "images_icon/ram.png",
                "Children": [
                    {
                        "Text": "Temperatures",
                        "Children": [
                            {"Text": "DIMM #1", "Value": "39.0 °C", "Type": "Temperature"},
                        ],
                    }
                ],
            },
        ],
    }
    parsed = wc._parse_lhm_json(json.dumps(sample))
    assert parsed["available"] is True
    assert parsed["source"] == "lhm"
    assert parsed["cpu_temp_c"] == 61.5
    assert parsed["cpu_power_w"] == 88.4
    assert parsed["vrm_temp_c"] == 54.0
    assert parsed["motherboard_temp_c"] == 36.0
    assert parsed["fan_rpms"] == [{"name": "CPU Fan", "rpm": 1180}]
    assert parsed["ssd_temp_c"] == 41.0
    assert parsed["ram_temp_c"] == 39.0


def test_parse_hwinfo_csv_tail():
    hdr = '"Date","Time","CPU Package [°C]","CPU Package Power [W]","VR MOS [°C]","Motherboard [°C]","CPU [RPM]","Drive Temperature [°C]","DIMM Temperature [°C]"'
    row = '"28.12.2026","16:00:01.000","64.0","92.5","56.0","37.0","1350","43.0","40.0"'
    parsed = wc._parse_hwinfo_csv_tail(hdr, row)
    assert parsed["available"] is True
    assert parsed["source"] == "hwinfo-csv"
    assert parsed["cpu_temp_c"] == 64.0
    assert parsed["cpu_power_w"] == 92.5
    assert parsed["vrm_temp_c"] == 56.0
    assert parsed["motherboard_temp_c"] == 37.0
    assert parsed["fan_rpms"][0]["rpm"] == 1350
    assert parsed["ssd_temp_c"] == 43.0
    assert parsed["ram_temp_c"] == 40.0


def test_parse_dpc_isr_and_presentmon():
    dpc_hdr = ["(PDH-CSV 4.0)", r"\\PC\Processor(_Total)\% DPC Time", r"\\PC\Processor(_Total)\% Interrupt Time"]
    dpc_val = ["12/28/2026 16:00:00.000", "0.42", "0.19"]
    assert wc._parse_dpc_isr_row(dpc_hdr, dpc_val) == (0.42, 0.19)

    pm_hdr = ["Application", "ProcessID", "MsBetweenPresents"]
    assert wc._parse_presentmon_row(pm_hdr, ["Cyberpunk2077.exe", "1234", "16.67"]) == ("Cyberpunk2077.exe", 16.67)

    pm_v2_hdr = ["ProcessName", "FrameTime"]
    assert wc._parse_presentmon_row(pm_v2_hdr, ["eldenring.exe", "8.33"]) == ("eldenring.exe", 8.33)

    fps, avg_ms, low_1 = wc._summarize_frame_times([10.0] * 99 + [25.0])
    assert fps is not None and 96.0 < fps < 100.0
    assert avg_ms == 10.15
    assert low_1 == 40.0

    # Disabled PresentMon stays idle with zero overhead
    pm = wc.PresentMonReader(enabled=False)
    pm.start()
    assert pm.status == "disabled"
    assert pm.latest()["fps"] is None


def test_cors_origin_allowlist():
    assert wc._is_allowed_origin("https://pc.idihome.net") is True
    assert wc._is_allowed_origin("https://idihome.net") is False
    assert wc._is_allowed_origin("http://127.0.0.1:8765") is True
    assert wc._is_allowed_origin("http://localhost:3000") is True
    assert wc._is_allowed_origin("http://[::1]:8765") is True
    assert wc._is_allowed_origin("https://pc-arch.example.workers.dev") is False
    assert wc._is_allowed_origin("https://evil.workers.dev") is False
    assert wc._is_allowed_origin("https://evil.example.com") is False
    assert wc._is_allowed_origin("http://pc.idihome.net.evil.com") is False
    assert wc._allowed_origin_value("https://pc.idihome.net\r\nX-Injected: 1") is None
    assert wc._allowed_origin_value("http://127.0.0.1:8765") == "http://127.0.0.1:8765"
    assert wc._allowed_origin_value("http://[::1]:8765") == "http://[::1]:8765"
    assert wc._allowed_origin_value("http://127.0.0.1:99999") is None


def test_host_header_allowlist():
    assert wc._is_allowed_host("127.0.0.1:8765") is True
    assert wc._is_allowed_host("localhost:8765") is True
    assert wc._is_allowed_host("[::1]:8765") is True
    assert wc._is_allowed_host("127.0.0.1") is True
    assert wc._is_allowed_host("evil.example.com") is False
    assert wc._is_allowed_host("127.0.0.1.evil.com:8765") is False


def test_resolve_web_asset_blocks_traversal():
    assert wc._resolve_web_asset("/") is not None
    assert wc._resolve_web_asset("/src/main.js") is not None
    assert wc._resolve_web_asset("/manifest.webmanifest") is not None
    assert wc._resolve_web_asset("/../win11_collector.py") is None
    assert wc._resolve_web_asset("/src/../../README.md") is None


def test_linux_drm_gpu_and_hwmon(tmp_path):
    # Mock /sys/class/drm/card0/device
    dev = tmp_path / "drm" / "card0" / "device"
    dev.mkdir(parents=True)
    (dev / "gpu_busy_percent").write_text("42\n")
    (dev / "mem_info_vram_used").write_text(str(3 * 1024**3))
    (dev / "mem_info_vram_total").write_text(str(8 * 1024**3))
    (dev / "uevent").write_text("DRIVER=amdgpu\nPCI_CLASS=30000\n")
    g = wc._read_linux_drm_gpu(tmp_path / "drm")
    assert g is not None
    assert g["source"] == "linux-drm"
    assert g["util_pct"] == 42.0
    assert g["vram_used_gb"] == 3.0
    assert g["vram_total_gb"] == 8.0

    # Mock /sys/class/hwmon
    h0 = tmp_path / "hwmon" / "hwmon0"
    h0.mkdir(parents=True)
    (h0 / "name").write_text("k10temp\n")
    (h0 / "temp1_label").write_text("Tctl\n")
    (h0 / "temp1_input").write_text("58500\n")

    h1 = tmp_path / "hwmon" / "hwmon1"
    h1.mkdir(parents=True)
    (h1 / "name").write_text("nvme\n")
    (h1 / "temp1_label").write_text("Composite\n")
    (h1 / "temp1_input").write_text("41000\n")

    h2 = tmp_path / "hwmon" / "hwmon2"
    h2.mkdir(parents=True)
    (h2 / "name").write_text("nct6798\n")
    (h2 / "temp1_label").write_text("VRM\n")
    (h2 / "temp1_input").write_text("51000\n")
    (h2 / "fan1_label").write_text("CPU Fan\n")
    (h2 / "fan1_input").write_text("1250\n")

    sn = wc._read_linux_hwmon(tmp_path / "hwmon")
    assert sn is not None
    assert sn["source"] == "hwmon"
    assert sn["cpu_temp_c"] == 58.5
    assert sn["ssd_temp_c"] == 41.0
    assert sn["vrm_temp_c"] == 51.0
    assert sn["fan_rpms"] == [{"name": "CPU Fan", "rpm": 1250}]


def test_parse_macos_hardware_and_ioreg_gpu():
    sp_json = json.dumps({
        "SPHardwareDataType": [
            {"chip_type": "Apple M3 Pro", "machine_name": "MacBook Pro", "machine_model": "Mac15,6"}
        ],
        "SPDisplaysDataType": [
            {"sppci_model": "Apple M3 Pro", "spdisplays_vram_shared": "18 GB"}
        ],
    })
    specs, gpu_name, vram_gb = wc._parse_macos_hardware_json(sp_json)
    assert specs["available"] is True
    assert specs["cpu_name"] == "Apple M3 Pro"
    assert specs["board_name"] == "MacBook Pro (Mac15,6)"
    assert gpu_name == "Apple M3 Pro"
    assert vram_gb == 18.0

    ioreg_sample = """
    +-o AGXAcceleratorG15S  <class AGXAcceleratorG15S, id 0x100000412>
      {
        "PerformanceStatistics" = {"Device Utilization %"=34,"Renderer Utilization %"=29,"In use system memory"=2147483648,"Temperature(C)"=48}
      }
    """
    g = wc._parse_macos_ioreg_gpu(ioreg_sample, cached_name=gpu_name, vram_total_gb=vram_gb)
    assert g is not None
    assert g["available"] is True
    assert g["source"] == "ioreg"
    assert g["util_pct"] == 34.0
    assert g["vram_used_gb"] == 2.0
    assert g["vram_total_gb"] == 18.0
    assert g["temp_c"] == 48.0


def test_http_endpoints_and_sse_stream():
    col = wc.TelemetryCollector(lhm_url=None)
    srv = wc.ThreadingHTTPServer(("127.0.0.1", 0), wc.make_handler(col))
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        time.sleep(0.9)
        html = urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2).read().decode()
        assert "Live PC Architecture Flow" in html

        with urllib.request.urlopen(f"http://127.0.0.1:{port}/src/main.js", timeout=2) as js_resp:
            assert "javascript" in js_resp.headers.get("Content-Type", "")
            assert "initLiveBridge" in js_resp.read().decode()

        with urllib.request.urlopen(f"http://127.0.0.1:{port}/manifest.webmanifest", timeout=2) as mf_resp:
            mf = json.loads(mf_resp.read().decode())
            assert mf["short_name"] == "PC Arch Live"

        # Verify CORS + Private Network Access preflight for https://pc.idihome.net
        opt_req = urllib.request.Request(
            f"http://127.0.0.1:{port}/api/metrics",
            method="OPTIONS",
            headers={"Origin": "https://pc.idihome.net", "Access-Control-Request-Private-Network": "true"},
        )
        with urllib.request.urlopen(opt_req, timeout=2) as opt_resp:
            assert opt_resp.status == 204
            assert opt_resp.headers.get("Access-Control-Allow-Origin") == "https://pc.idihome.net"
            assert opt_resp.headers.get("Access-Control-Allow-Private-Network") == "true"

        health = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2).read().decode())
        assert health["ok"] is True
        assert "is_admin" in health
        assert "sensors_available" in health
        assert health["presentmon_status"] == "disabled"

        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/metrics", headers={"Origin": "https://pc.idihome.net"})
        with urllib.request.urlopen(req, timeout=2) as mresp:
            assert mresp.headers.get("Access-Control-Allow-Origin") == "https://pc.idihome.net"
            snap = json.loads(mresp.read().decode())
        assert "specs" in snap
        assert "access" in snap and "is_admin" in snap["access"]
        assert "sensors" in snap
        assert "etw" in snap and snap["etw"]["presentmon_status"] == "disabled"
        assert snap["access"]["proc_total"] == 2
        assert snap["cpu"]["core_count"] == 4
        assert len(snap["disk"]["devices"]) == 2
        assert len(snap["net"]["interfaces"]) == 1
        assert snap["processes"][0]["name"] == "chrome.exe"
        assert "threads" in snap["processes"][0]
        assert "io_read_kb_s" in snap["processes"][0]

        # Disallowed Host header (DNS rebinding) must return 403
        bad_host_req = urllib.request.Request(f"http://127.0.0.1:{port}/api/metrics", headers={"Host": "evil.example.com"})
        try:
            urllib.request.urlopen(bad_host_req, timeout=2)
            assert False, "Expected HTTP 403 for disallowed Host header"
        except urllib.error.HTTPError as e:
            assert e.code == 403

        # Disallowed *.workers.dev origin must not receive CORS header
        bad_orig_req = urllib.request.Request(f"http://127.0.0.1:{port}/api/health", headers={"Origin": "https://evil.workers.dev"})
        with urllib.request.urlopen(bad_orig_req, timeout=2) as br:
            assert br.headers.get("Access-Control-Allow-Origin") is None

        # SSE stream returns valid `data: {...}` line immediately
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/stream", timeout=3) as resp:
            first_line = resp.readline().decode("utf-8").strip()
            assert first_line.startswith("data: ")
            payload = json.loads(first_line[6:])
            assert "cpu" in payload and "gpu" in payload and "sensors" in payload and "etw" in payload
    finally:
        col.stop()
        srv.shutdown()
        srv.server_close()


def test_read_lhm_url_blocks_redirects():
    from http.server import BaseHTTPRequestHandler, HTTPServer

    class RedirectHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", "https://evil.example.com/data.json")
            self.end_headers()

    srv = HTTPServer(("127.0.0.1", 0), RedirectHandler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        assert wc._read_lhm_url(f"http://127.0.0.1:{port}/data.json", timeout=1.0) is None
    finally:
        srv.shutdown()
        srv.server_close()
