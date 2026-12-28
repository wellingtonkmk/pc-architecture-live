# Live PC Architecture Flow

An interactive visualizer showing how a computer's CPU receives jobs (OS scheduler, system calls, hardware interrupts) and how L1/L2/L3 cache, DDR5 RAM, PCIe, GPU, and I/O cards (NVMe SSD, NIC, USB) work together in real time.

Includes a lightweight **Windows 11 localhost collector** (`win11_collector.py`) with direct **`pynvml`** telemetry for NVIDIA cards (such as the **RTX 4060 Ti**), automatic **`nvidia-smi`** fallback, and persistent **`typeperf.exe`** streaming for **AMD, Intel, and universal GPUs**.

## Quick Start (Windows 11)

1. Double-click **`start_visualizer.bat`**, or run manually:
   ```powershell
   python -m pip install psutil
   # Optional (recommended for NVIDIA RTX 4060 Ti — <1 ms C-API, zero subprocess spawn):
   python -m pip install nvidia-ml-py
   python win11_collector.py
   ```
2. Your browser opens to `http://127.0.0.1:8765/`.
3. Toggle **Source: Live PC** ↔ **Source: Sim** in the top bar anytime.

## Key Features

- **ATX Motherboard Layout Mode (`Layout: Motherboard`):** Interactive bus-level PCB schematic showing **Dual-Channel DDR5 (`CH-A A1/A2` + `CH-B B1/B2`)**, **CPU-direct PCIe** (`GPU` slot with **live physical x8/x16 lane pins** + `M.2_1` NVMe), the **`DMI 4.0 x8`** link to the **PCH Chipset**, and chipset-routed **`M.2_2`**, **`PCIe x4`**, **`SATA 1–4`**, **`2.5GbE NIC`**, and **`USB 3.2 / Audio / IRQ`** lines — plus one-click bus filters (`All`, `DDR5 Dual-Ch`, `CPU PCIe`, `DMI ↔ PCH`, `DMA Path`, `IRQ Lines`).
- **Deep Dive Silicon & Protocol Labs (`Layout: Deep Dive`):** 4 interactive labs going all the way down to the silicon and wire level:
  1. **CPU Pipeline:** Out-of-order superscalar core (`I-Cache → Branch Predictor → x86 Decode → μOp Cache → Rename/RAT → ROB → Scheduler → 6 Execution Ports`) with live μOps, **`Inject Branch Miss`** pipeline flush, **`Force L3 Miss`**, and log-scale latency ladder (`L1D ~1 ns` → `NVMe ~60 µs`).
  2. **DDR5 Timing:** 4× 32-bit sub-channels (`128-bit` dual-channel), Bank Groups (`BG0–BG3`), and live **`PRE/tRP/ACT/tRCD/RD/tCL/BL16`** waveform comparing **Row HIT (~14 ns)** vs **Row MISS (~46 ns)**.
  3. **PCIe Stack:** `TLP → DLLP (SEQ/LCRC/ACK/Credits) → PHY (128b/130b)` with live lane striping and exact bandwidth math (`pcie_max_gb_s` from `win11_collector.py`, e.g., **RTX 4060 Ti `Gen4 x8 = 15.75 GB/s uni / 31.51 GB/s bi`** vs `x16` / `Gen5 x4`).
  4. **DMA & MSI-X:** Zero-copy NVMe/NIC **Submission Queue (`SQ`)**, **MMIO Doorbell**, **DMA Data Buffer**, **Completion Queue (`CQ`)**, and **`MSI-X` MWr TLP to Local APIC (`0xFEE0_0000`) → Kernel ISR → DPC**.
- **Low-overhead frontend:** Cached DOM refs and bus anchor geometry (recomputed only on resize), dirty-checked updates that preserve tooltips, outer-halo packet rendering (no slow `shadowBlur`), and automatic pause when the browser tab is hidden.
- **SSE Live Streaming + Reconnect:** Streams updates over `/api/stream` (with `/api/metrics` fallback), displays a `Reconnecting…` indicator if the collector stops, and auto-throttles background collector loops after 15 s with no open client.
- **60-sample sparklines:** Live rolling history charts inside CPU, RAM, GPU, NVMe SSD, Network, and Interrupt cards.
- **Click-to-inspect processes:** Click any active Windows app pill in the OS Scheduler card to view PID, CPU %, working-set RAM, thread count, and per-process disk Read/Write KB/s.
- **Per-disk & per-NIC selectors:** Switch between `All Drives` / individual drives and `All Interfaces` / individual NICs right inside the NVMe and Network cards.
- **RTX 4060 Ti & all-GPU support:**
  - **`pynvml` / `nvidia-smi`:** Core %, Memory Controller %, VRAM used/total (with warning color at ≥85% / ≥94%), temp (°C), power draw/limit (W), core/mem/video clocks (MHz), **NVENC/NVDEC** engines, throttle flags, fan % (Zero-RPM `0%` aware), P-state (`P0`/`P8`), and live **PCIe Gen & link width** (e.g., `PCIe Gen4 x8` on RTX 4060 Ti). Automatically picks the primary discrete GPU on multi-GPU systems and falls back to a basic query on older drivers.
  - **AMD / Intel / Fallback:** Persistent Windows `typeperf.exe` stream for 3D, Video Decode, Video Encode, and Dedicated VRAM (with PowerShell fallback).
- **Offline CSS fallback:** Serves `offline.css` automatically if the Tailwind script cannot be reached on an offline PC.

> **Note on OS-private metrics:** L1/L2/L3 cache hit rates and raw physical PCIe packets are not exposed to standard Windows user-mode APIs, so cache hit rate displays as `OS N/A` in Live mode and bus animations represent real throughput and activity.

## Privacy & Security

- Binds strictly to **`127.0.0.1`** (localhost only).
- All routes (`/`, `/offline.css`, `/api/stream`, `/api/metrics`, `/api/health`) are read-only with a strict basename allowlist.

## Testing & CI

```bash
python -m py_compile win11_collector.py tests/test_collector.py
pytest -v
```

GitHub Actions (`.github/workflows/ci.yml`) runs Python syntax checks, `pytest`, and `node --check` on inline JavaScript on every push and pull request.
