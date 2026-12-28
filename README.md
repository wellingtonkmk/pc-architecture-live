# Live PC Architecture Flow

An interactive visualizer showing how a computer's CPU receives jobs (OS scheduler, system calls, hardware interrupts) and how L1/L2/L3 cache, DDR5 RAM, PCIe, GPU, and I/O cards (NVMe SSD, NIC, USB) work together in real time.

Includes a lightweight **Windows 11 localhost collector** (`win11_collector.py`) that streams live hardware metrics from your own PC into the visualizer—with rich `nvidia-smi` telemetry tuned for modern NVIDIA cards (such as the **RTX 4060 Ti**) and automatic fallbacks for **AMD, Intel, and older GPUs**.

## Quick Start (Windows 11)

1. Double-click **`start_visualizer.bat`**, or run manually:
   ```powershell
   python -m pip install -r requirements.txt
   python win11_collector.py
   ```
2. Your default browser opens to `http://127.0.0.1:8765/`.
3. Toggle **Source: Live PC** ↔ **Source: Sim** in the top bar anytime.

## What’s Collected (Live Mode)

- **OS Scheduler / Top Processes:** Top active Windows apps feeding jobs to CPU cores (PID, CPU %, RAM MB)
- **CPU:** Overall & per-core utilization (auto-adapts to your logical core count), clock GHz, kernel interrupts/s, context switches/s, syscalls/s
- **RAM:** Used / total GB and live activity pulses
- **Disk / NVMe I/O:** Read & write MB/s and IOPS (drives animated DMA paths to RAM)
- **Network Card (NIC):** RX / TX KB/s or MB/s and packets/s
- **GPU (all vendors supported):**
  - **NVIDIA (`nvidia-smi`):** Core %, Memory Controller %, VRAM used/total, temp (°C), power draw/limit (W), core/memory/video clocks (MHz), fan speed (including Zero-RPM `0%`), P-state (`P0`/`P8`), and live **PCIe generation & link width** (e.g. `PCIe Gen4 x8` on RTX 4060 Ti under load). Automatically falls back to a basic 5-field query on older drivers and picks the primary active/discrete card on multi-GPU PCs.
  - **AMD / Intel / Fallback:** Built-in Windows 11 performance counters for 3D engine %, Video Decode %, and dedicated VRAM.

> **Note on OS-private metrics:** Exact L1/L2/L3 cache hit rates and raw physical PCIe packets are not exposed to standard Windows user-mode APIs, so cache hit rate displays as `OS N/A` in Live mode and bus animations represent real device throughput and activity.

## Privacy & Security

- The server binds strictly to **`127.0.0.1`** (localhost only) and never exposes process lists or metrics to your network.
- All endpoints (`/`, `/api/metrics`, `/api/health`) are strictly read-only.

## Options

```powershell
python win11_collector.py --port 8765 --no-browser
```

## Standalone Simulation Mode

You can also open `pc_architecture_live.html` directly in any modern browser without Python to explore the interactive hardware simulation (`Game Frame`, `Load File (SSD)`, `Net Packet`, `Save File`, `Key / Mouse`, `Compile Task`).
