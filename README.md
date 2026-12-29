# Live PC Architecture Flow

An interactive visualizer showing how a computer's CPU receives jobs (OS scheduler, system calls, hardware interrupts) and how L1/L2/L3 cache, dual-channel DDR5 RAM, PCIe, GPU, and I/O cards (NVMe SSD, NIC, USB) work together in real time—from high-level block flow down to individual silicon pipeline stages, DRAM timing waveforms, PCIe packet layers, and MSI-X interrupts.

- **Hosted PWA (`https://pc.idihome.net`):** Works on **Windows, Linux, macOS, iPhone (Safari), and Android (Chrome)** — *Add to Home Screen* for offline Simulation, Motherboard, all 5 Deep Dive labs, and browser-detected device specs.
- **Localhost-only live agent (`win11_collector.py` / standalone binaries):** Runs on **Windows 10/11** (`pynvml` / `nvidia-smi` / `typeperf` / LHM / HWiNFO64 / PresentMon), **Linux** (`pynvml` / `nvidia-smi` / `/sys/class/drm` AMD & Intel / `/sys/class/hwmon` temps & fans), and **macOS** (Apple Silicon & Intel via `psutil` + `system_profiler` + `ioreg IOAccelerator`, zero `sudo`). **No telemetry ever leaves your machine.**

---

## Quick Start

### Hosted Web App (`pc.idihome.net`) — Any Device
Open **`https://pc.idihome.net`** on Windows, Linux, macOS, iPhone, or Android:
- Without an agent running, the app shows your **real browser-exposed specs** (`This Device (Browser)`) and runs full **Interactive Simulation**, **Motherboard**, and all **5 Deep Dive labs**.
- On a **Windows 10/11, Linux, or macOS computer** running the local agent on `127.0.0.1:8765`, clicking **Connect Local Agent** (or refreshing in Chrome/Edge) streams **that machine's own live metrics** straight over localhost (CORS + Private Network Access enabled — **zero cloud relay**). For Firefox/Safari, click **Open Local Direct (`http://127.0.0.1:8765/`)**.

### Standalone Agent Binaries (No Python Required)
Built automatically by `.github/workflows/release-agent.yml` on `v*` tag pushes or manual dispatch (**[GitHub Releases](https://github.com/wellingtonkmk/pc-architecture-live/releases/latest)** — sign in to GitHub while the repository is private):

| OS | Direct Download (`latest`) | Size | How to run |
|---|---|---|---|
| **Windows 10 / 11** | [`pc-architecture-agent.exe`](https://github.com/wellingtonkmk/pc-architecture-live/releases/latest/download/pc-architecture-agent.exe) | ~9 MB | Double-click or run from terminal |
| **Linux** | [`pc-architecture-agent-linux`](https://github.com/wellingtonkmk/pc-architecture-live/releases/latest/download/pc-architecture-agent-linux) | ~22 MB | `chmod +x pc-architecture-agent-linux && ./pc-architecture-agent-linux` |
| **macOS** *(Apple Silicon / Intel)* | [`pc-architecture-agent-macos`](https://github.com/wellingtonkmk/pc-architecture-live/releases/latest/download/pc-architecture-agent-macos) | ~8 MB | `chmod +x pc-architecture-agent-macos && ./pc-architecture-agent-macos` |

> **First-run OS warnings (unsigned binaries):**
> - **Windows SmartScreen:** Shows *"Windows protected your PC"* on first launch because `pc-architecture-agent.exe` is an unsigned PyInstaller build (no paid Authenticode certificate yet). Click **More info → Run anyway** once — or run the readable Python script (`start_visualizer.bat` / `python win11_collector.py`) instead.
> - **macOS Gatekeeper:** If blocked, run `xattr -d com.apple.quarantine pc-architecture-agent-macos` once (or right-click → **Open**).

### Running from Source (Python)
**Windows 10 / 11** (or double-click `start_visualizer.bat`):
```powershell
python -m pip install psutil
# Optional (recommended for NVIDIA RTX 4060 Ti — <1 ms C-API, zero subprocess spawn):
python -m pip install nvidia-ml-py
python win11_collector.py
```

**Linux (zero root required):**
```bash
python3 -m pip install psutil
# Optional for NVIDIA GPUs:
python3 -m pip install nvidia-ml-py
python3 win11_collector.py
```
Reads `pynvml`/`nvidia-smi` for NVIDIA, `/sys/class/drm/card*/device/` for AMD/Intel GPUs, and `/sys/class/hwmon` for CPU/NVMe/VRM temps & fans.

**macOS (Apple Silicon & Intel, zero `sudo` required):**
```bash
python3 -m pip install psutil
python3 win11_collector.py
```
Reads CPU/RAM/Disk/Net via `psutil`, chip/model via `system_profiler` / `sysctl`, and GPU utilization via `ioreg IOAccelerator`. *(On macOS, per-process Disk I/O and CPU temps are OS-private without `sudo`/privileged tools.)*

**CLI options:**
```powershell
python win11_collector.py --port 8765 --no-browser
# Optional: custom LibreHardwareMonitor localhost URL (auto-probed by default)
python win11_collector.py --lhm-url http://127.0.0.1:8085/data.json
# Optional: tail an active HWiNFO64 CSV sensor log (no Python Admin required)
python win11_collector.py --hwinfo-csv "C:\Logs\hwinfo.csv"
# Optional: opt-in PresentMon ETW FPS/frame-time capture (requires Administrator)
python win11_collector.py --presentmon
# Disable external sensor polling entirely
python win11_collector.py --no-sensors
```

**Standalone Simulation Mode (no Python required):**
Open `pc_architecture_live.html` directly (or visit `https://pc.idihome.net`) in any modern browser to explore all three views and trigger sample workloads (`Game Frame`, `Load File (SSD)`, `Net Packet`, `Save File`, `Key / Mouse`, `Compile Task`).

---

## The 3 Interactive Layout Modes

Click the **`Layout`** button in the top bar to cycle between three zoom levels—all share the same **Playback (`Pause`/`Play`/`Step`/`Speed`)**, **Inspector panel**, **Live Event Trace**, and **Live Windows 11 telemetry**:

| Mode | What it shows | Best for |
|---|---|---|
| **`Layout: Diagram`** | High-level job flow across OS Scheduler, CPU cores, L3 cache, RAM, PCIe hub, GPU, and I/O cards with 60-sample sparklines and per-disk/NIC selectors. | Seeing the big picture & watching your live Windows 11 apps/metrics. |
| **`Layout: Motherboard`** | Authentic **ATX PCB layout** showing **Dual-Channel DDR5 (`CH-A A1/A2 ★` & `CH-B B1/B2 ★`)**, CPU-direct **`PCIe Slot 1` (live x8/x16 lane pins)** + **`M.2_1`**, **`DMI 4.0 x8 → PCH`**, and chipset-routed **`M.2_2`**, **`PCIe x4`**, **`SATA 1–4`**, **`2.5GbE NIC`**, and **`USB 3.2 / Audio / IRQ`**. | Understanding *physical* routing: what connects directly to the CPU vs. through the chipset. |
| **`Layout: Deep Dive`** | 4 interactive silicon & wire-level protocol labs (`1. CPU Pipeline`, `2. DDR5 Timing`, `3. PCIe Stack`, `4. DMA & MSI-X`). | Understanding *how* CPUs, DRAM, PCIe, DMA, and interrupts actually work under the hood. |

---

## Deep Dive Mode Guide (Understanding Every Lab)

Click **`Layout: Deep Dive`** and use the 4 tabs along the top of the canvas. **Click any box** inside a lab to open its technical breakdown in the right-hand Inspector panel.

### 1. CPU Pipeline — Out-of-Order Superscalar Core

Modern CPUs do not execute one instruction start-to-finish before starting the next. They split complex x86-64 instructions into tiny RISC-like **micro-operations (μOps)**, predict branches ahead of time, execute ready μOps **out of order**, and commit results strictly **in order** so programs stay correct.

```mermaid
flowchart LR
  IC["I-Cache\n(32 KB)"] --> BP["Branch Predictor\n(TAGE / BTB)"]
  BP --> DEC["x86 Decode\n(4-6 wide)"]
  DEC --> DSB["uOp Cache\n(DSB)"]
  DSB --> RAT["Rename / RAT\n(16 -> 200+ regs)"]
  RAT --> ROB["Reorder Buffer\n(256-512 ops)"]
  ROB --> RS["Scheduler / RS"]
  RS --> P["Execution Ports\nALU0/1 · AVX · AGU · Br"]
```

| Block | Role | Key Spec |
|---|---|---|
| **I-Cache (32 KB)** | Feeds raw machine-code bytes every cycle so the front-end doesn't stall. | ~1 ns access |
| **Branch Predictor (TAGE / BTB)** | Guesses which way `if`/`else` jumps will go *before* they execute. | 97–99% accurate; miss costs **~15–20 cycles** |
| **x86 Decode** | Converts variable-length x86 instructions (1–15 bytes) into uniform μOps. | 4–6 instructions/cycle |
| **μOp Cache (DSB)** | Caches already-decoded μOps for hot loops so decoders can save power. | ~2K–4K μOps/core |
| **Rename / RAT** | Maps 16 architectural registers onto 200+ physical registers to remove false data dependencies. | Enables true parallelism |
| **Reorder Buffer (ROB)** | Holds every in-flight speculative μOp and retires them in original program order. | Instant rollback on mispredict |
| **Scheduler / RS** | Dispatches μOps to free execution ports the instant their inputs are ready. | Hides cache latency |
| **6 Execution Ports** | **`ALU 0/1`** (integer/shift/bit), **`AVX / FPU`** (256-bit SIMD), **`AGU-Load` / `AGU-Store`** (cache addresses), **`Branch`** (verifies prediction). | Run in parallel each cycle |

**Interactive buttons to try:**
- **`Inject Branch Miss`**: Simulates a mispredicted branch—highlights the front-end and OoO stages in red/amber, discards wrong-path speculative μOps, and logs the ~18-cycle recovery penalty.
- **`Force L3 Miss`**: Fires a cache-miss pulse down the **Memory Hierarchy Latency Ladder** from `L1D` → `L2` → `L3` → `DDR5`.

**Why the latency ladder is log-scaled (human-time analogy):**
If **1 CPU clock / L1 hit (~1 ns)** felt like **1 second**:
- **`L1D · 48 KB` (~1 ns)** = 1 second (already on your desk)
- **`L2 · 1–2 MB` (~4 ns)** = 4 seconds (arm's reach)
- **`L3 · 32 MB` (~14 ns)** = 14 seconds (down the hallway)
- **`DDR5 RAM` (~75 ns)** = **1.25 minutes** (walking across the building)
- **`NVMe SSD` (~60 µs)** = **~16.7 hours** (flying across the country!)

That gap is why CPU caches, branch prediction, out-of-order execution, and DMA exist.

---

### 2. DDR5 Timing — Sub-Channels, Bank Groups & Waveforms

A classic misconception is that RAM is one flat array of bytes. In reality, DDR5 splits each 64-bit DIMM into **two independent 32-bit sub-channels**, so a Dual-Channel kit (`A2 + B2`) forms **4 × 32-bit sub-channels (128-bit total)**. Each sub-channel is organized into **Bank Groups (`BG0–BG3`)**, and each bank holds a 2D grid of rows and columns with a fast **Row Buffer**.

**Timing symbols on the waveform:**

| Signal / Term | Meaning |
|---|---|
| **`CLK`** | Differential memory clock governing command and burst timing. |
| **`PRE` + `tRP`** | **Precharge** — closes the currently open row inside a bank and waits **`tRP`** before opening another. |
| **`ACT` + `tRCD`** | **Activate** — copies the requested row into the bank's sense amplifiers (Row Buffer) and waits **`tRCD`**. |
| **`RD` + `tCL`** | **Read + CAS Latency (`tCL`)** — picks the starting column and waits `tCL` before the first data beat appears. |
| **`BL16`** | **Burst Length 16** — streams 16 beats over a 32-bit sub-channel = **64 bytes** (one complete CPU cache line!). |
| **`DQ`** | Data lines carrying the alternating high-speed burst beats. |

**Interactive buttons to try:**
- **`Row HIT (~14ns)`**: The requested row is *already open* in the bank's Row Buffer, so the controller skips `PRE` and `ACT` and goes straight to **`RD → tCL → BL16`**.
- **`Row MISS (~46ns)`**: The wrong row is open, forcing the slow **`PRE → tRP → ACT → tRCD → RD → tCL → BL16`** sequence (~3× slower!).
- **`Dual-Ch Burst`**: Interleaves requests across all **4 × 32-bit sub-channels** (`A0`, `A1`, `B0`, `B1`) in parallel to maximize real-world throughput.

---

### 3. PCIe Stack — `TLP → DLLP → PHY` & Live Lane Striping

PCIe is **not** a shared parallel ribbon cable—it is a layered, packet-switched, point-to-point serial network running right across your motherboard PCB. Every command to your GPU or NVMe drive is wrapped through 3 protocol layers before hitting the copper wires:

```mermaid
flowchart TB
  L3["Layer 3 · TLP (Transaction Layer Packet)\nHeader (12-16 B) + Payload (up to MPS) + ECRC (4 B)"]
  L2["Layer 2 · DLLP (Data Link Layer)\nSeq# (2 B) + Wrapped TLP + LCRC (4 B) · ACK/NAK & Flow Credits"]
  L1["Layer 1 · PHY (Physical Layer)\n128b/130b Encoding · Scrambling · Striped across x4 / x8 / x16 Lanes"]
  L3 --> L2 --> L1
```

- **Layer 3 — `TLP` (Transaction Layer):** Creates logical packets like **`MRd32`** (memory read), **`MWr64`** (DMA memory write), **`CplD`** (completion with data), or **`MSI-X`** (interrupt). Consumer PCs usually use a **256 B Max Payload Size (MPS)**.
- **Layer 2 — `DLLP` (Data Link Layer):** Adds a sequence number (`SEQ#`) and 32-bit link checksum (`LCRC`). Receivers return **`ACK` / `NAK` DLLPs** (auto-retrying corrupted packets) and advertise **flow-control credits** so senders never overflow buffers.
- **Layer 1 — `PHY` (Physical Layer):** Encodes bytes using **`8b/10b`** (Gen1/2, 80% efficient) or **`128b/130b`** (Gen3–6, ~98.5% efficient), scrambles bits to reduce EMI, and **stripes bytes (`B0`, `B1`, `B2`…) simultaneously** across every active lane (`L00`–`L07` for `x8`, `L00`–`L15` for `x16`).

**Exact unidirectional bandwidth formula used by `win11_collector.py` (`_pcie_bandwidth_gb_s`):**
$$\text{GB/s (unidirectional)} = \frac{\text{GT/s per lane} \times \text{Width} \times \text{Encoding Efficiency}}{8}$$

| Link | Speed / Lane | Encoding | Unidirectional | Bidirectional | Where you see it |
|---|---|---|---|---|---|
| **`PCIe Gen1 x8`** | 2.5 GT/s | `8b/10b` (80%) | **2.00 GB/s** | 4.00 GB/s | **RTX 4060 Ti idle (`P8`)** power-saving link |
| **`PCIe Gen3 x16`** | 8.0 GT/s | `128b/130b` (98.5%) | **15.75 GB/s** | 31.51 GB/s | Older GPUs (e.g., GTX 1060 / RTX 2060) |
| **`PCIe Gen4 x8`** | 16.0 GT/s | `128b/130b` (98.5%) | **15.75 GB/s** | 31.51 GB/s | **RTX 4060 Ti under load (`P0`)** |
| **`PCIe Gen4 x16`** | 16.0 GT/s | `128b/130b` (98.5%) | **31.51 GB/s** | 63.02 GB/s | Full-width Gen4 GPUs |
| **`PCIe Gen5 x4`** | 32.0 GT/s | `128b/130b` (98.5%) | **15.75 GB/s** | 31.51 GB/s | Gen5 NVMe SSDs |

**Interactive buttons to try:**
- **`Send MWr64 DMA`**: Wraps a 256-byte DMA payload, increments `SEQ#`, decrements flow credits, and triggers `ACK DLLP ✓`.
- **`Send GPU Draw`**: Sends a `MWr32` command-list packet to the GPU BAR.
- **`Fire MSI-X`**: Demonstrates a **4-byte `MSI-X` write** targeting `0xFEE0_0000` (highlighted in amber across the active lanes!).
- **`Cycle x8/x16/x4`**: Compares your live GPU's negotiated width with `Gen4 x8`, `Gen4 x16`, and `Gen5 x4` directly on the lane array (`L00–L15`).

---

### 4. DMA & MSI-X — Zero-Copy Ring Buffers & Interrupt Anatomy

High-speed NVMe SSDs and 2.5GbE/10GbE NICs do **not** ask the CPU to copy every byte or watch a physical interrupt wire. Instead, the OS driver and the device share circular **ring buffers in system RAM** and communicate using **Memory-Mapped I/O (MMIO) Doorbells** and **MSI-X** packets.

**The 5-step lifecycle shown in the lab:**
1. **CPU writes to `SQ` + rings Doorbell:** The CPU places a lightweight command descriptor in the **Submission Queue (`SQ`)** in RAM, bumps the `Tail (T)` index, and writes that index to the device's **MMIO Doorbell** register.
2. **Device fetches descriptor:** The NVMe/NIC **DMA Engine** pulls the command from `SQ` over PCIe (`MRd TLP → CplD`) and advances `Head (H)`.
3. **Zero-copy DMA transfer:** The device streams the actual data (e.g., 64 KB file chunk or network frame) **straight into pinned RAM pages** (`MWr64 TLP`). **The CPU stays completely free** to run other apps.
4. **Completion Queue + `MSI-X`:** The device writes a status entry into the **Completion Queue (`CQ`)**, then fires **MSI-X**—which is **not a physical interrupt pin**, but a tiny 4-byte PCIe `MWr` memory write directly to the CPU's **Local APIC address (`0xFEE0_0000`)**.
5. **Windows Kernel `ISR → DPC`:** The Local APIC interrupts a CPU core; the driver's tiny **ISR** (Interrupt Service Routine, top-half) acknowledges the interrupt in microseconds, queues a **DPC** (Deferred Procedure Call, bottom-half) to process the buffer, and wakes your waiting application.

**Interactive buttons to try:**
- **`Step Stage`**: Walk through Steps 1 → 5 manually at your own pace while watching `Head (H)` / `Tail (T)` pointers advance.
- **`Auto: ON/OFF`**: Toggle continuous step cycling.
- **`Reset Ring`**: Resets pointers back to Step 1.

### 5. GPU Internals — Command Processor, SMs, L2, GDDR6 & Media Engines

Models the internal silicon layout of a modern GPU (tailored for **NVIDIA Ada Lovelace / RTX 4060 Ti** and compatible with AMD/Intel/Simulation mode):

- **Host / Command Processor → GigaThread Scheduler:** Parses DirectX 12 / Vulkan / CUDA pushbuffers over the PCIe BAR and dispatches parallel warps across open SMs.
- **SM Array (`CUDA` / `Tensor` / `RT Cores`):** Highlights active shader blocks live based on GPU utilization (`FP32/INT` CUDA, `FP16/FP8` Tensor for DLSS/AI, `BVH Ray` RT Cores).
- **Unified GPU L2 Cache:** 32 MB on Ada Lovelace — dramatically reduces off-chip GDDR6 bandwidth pressure.
- **GDDR6 Memory Controller & VRAM:** Displays live `MemCtrl %`, VRAM pressure warning (`≥85%` amber, `≥94%` red risk of spilling to DDR5 over PCIe), and fan speed (including Zero-RPM `0%`).
- **Fixed-function Media & Display Engines:** **`NVENC`**, **`NVDEC`**, and **Display Engine** run separately from shaders so recording/streaming/4K decode barely touch gaming FPS.

**Interactive buttons to try:** **`Stress SMs`**, **`Encode Video`**, and **`Sim 92% VRAM`**.

---

## Guided Walkthrough & 60s Record / Replay

- **`Walkthrough` (`Trace One Event`):** Pick **`Load Game Texture`**, **`Receive Net Packet`**, or **`Mouse Click IRQ`** and step **`Prev` / `Next`** to automatically jump across **`Diagram` → `Motherboard` → `Deep Dive`** with step-by-step narration.
- **`● Record` (60s Capture + Export):** Captures up to 60 1-second snapshots in either **Live PC** or **Simulation** mode. Once stopped, scrub the timeline slider to inspect correlated CPU/RAM/GPU/Disk/Network bursts and export **`Export JSON`** or **`Export CSV`**.

---

## Motherboard Layout Mode Quick Reference

In **`Layout: Motherboard`**, you can see **why** slot choice matters on a real ATX board:
- **Auto-detected Windows 11 specs:** At startup (one-shot CIM query, zero ongoing overhead), the collector reads your real **motherboard model**, **CPU name**, **RAM sticks/slots/MT/s/channel mode (`Single-Channel` vs. `Dual-Channel`)**, and **NVMe/SSD drive names** and updates the schematic labels automatically.
- **Dual-Channel DDR5:** Installing sticks in **`A2 ★` + `B2 ★`** enables full **128-bit interleaved bandwidth** across `CH-A` and `CH-B` (daisy-chained under `CH-A`).
- **CPU-Direct slots (`M.2_1` & `PCIe Slot 1`):** Wired straight into the CPU's **PCIe Root Complex** for minimum latency. The 16 lane pins inside `PCIe Slot 1` dynamically light up to match your live GPU's negotiated width (e.g., **8/16 pins lit** on an RTX 4060 Ti).
- **Chipset-routed slots (`M.2_2`, `PCIe x4`, `SATA 1–4`, `2.5GbE NIC`, `USB 3.2 / Audio`):** Multiplexed by the **PCH Chipset** and share the upstream **`DMI 4.0 x8`** link to the CPU and RAM.
- **Bus Filters:** Click **`All`**, **`DDR5 Dual-Ch`**, **`CPU PCIe`**, **`DMI ↔ PCH`**, **`DMA Path`**, or **`IRQ Lines`** to isolate a single bus family.

---

## Live Windows 11 Telemetry (RTX 4060 Ti & All GPUs)

| Component | Real Live Data Collected | Notes |
|---|---|---|
| **OS Scheduler** | Top 6 active Windows processes (`pid`, `name`, `cpu_pct`, `mem_mb`, `threads`, `io_read_kb_s`, `io_write_kb_s`). | Click any process pill to inspect it in the right panel. |
| **CPU** | Overall & per-core %, GHz clock, `interrupts/s`, `ctx_switches/s`, `syscalls/s`. | Auto-adapts grid up to 12 tiles/clusters for high-thread CPUs. |
| **RAM** | Used / total GB, utilization %, plus startup slot/MT/s/channel-mode detection. | Drives Dual-Channel DIMM intensity in Motherboard mode. |
| **Disk / NVMe** | Total & per-drive Read/Write MB/s and IOPS. | Use the dropdown inside the NVMe card to pin a single drive. |
| **Network (NIC)** | Total & per-interface RX/TX KB/s (or MB/s) and packets/s. | Use the dropdown inside the NIC card to pin Wi-Fi vs. Ethernet. |
| **GPU — NVIDIA** | Priority 1: **`pynvml` (`nvidia-ml-py`)** direct C-API (<1 ms, zero subprocess). Priority 2: **`nvidia-smi`** (rich → basic 5-field fallback, multi-GPU aware). | Core %, MemCtrl %, VRAM (warning ≥85% / critical ≥94%), °C, W / limit, clocks, **NVENC/NVDEC**, throttle flags, fan % (Zero-RPM `0%`), P-state (`P0`/`P8`), and live **`PCIe Gen/Width` + `pcie_max_gb_s`**. |
| **GPU — AMD / Intel** | Persistent Windows **`typeperf.exe`** stream (PowerShell fallback). | 3D engine %, Video Decode %, Video Encode %, Dedicated VRAM GB. |

> **Honest note on OS-private metrics:** L1/L2/L3 cache hit rates and raw physical PCIe packets are not exposed to standard Windows user-mode APIs. In Live mode, cache hit rate displays **`OS N/A`**, and animated bus packets reflect real measured throughput and activity.

### Collector Optimizations
- **SSE streaming (`/api/stream`)** with `/api/metrics` fallback and automatic **`Reconnecting…`** badge.
- **Idle throttling:** Background GPU/process loops slow down after 15 s with no open browser tab.
- **Low-overhead frontend:** Cached DOM refs and bus anchor rects (recomputed only on resize), dirty-checked DOM updates preserving hover tooltips, translucent outer halos instead of `shadowBlur`, and automatic pause when the browser tab is hidden.
- **Offline fallback:** Loads `offline.css` automatically via `onerror` if the Tailwind script cannot be reached offline.

---

### Optional Sensors, PresentMon ETW & Admin Access

You do **not** need Administrator privileges for normal live telemetry (including all RTX 4060 Ti `pynvml` / `nvidia-smi` sensors). Three optional extras are supported:

1. **LibreHardwareMonitor / HWiNFO64 Sensor Bridge (no Python elevation):**
   - **LibreHardwareMonitor:** Run LHM with *Options → Remote Web Server* enabled (default `http://127.0.0.1:8085/data.json`). `win11_collector.py` auto-probes it every 15 s when idle and switches to 2 s live polling as soon as it responds, exposing real **CPU Package °C & W**, **VRM/MOS °C**, **Motherboard °C**, **Fan RPMs**, **NVMe/SSD °C**, and **RAM DIMM °C**. Polling is strictly restricted to loopback addresses (`127.0.0.1`, `localhost`, `::1`).
   - **HWiNFO64 CSV Log:** Start logging in HWiNFO64 Sensors and launch with `--hwinfo-csv "C:\Logs\hwinfo.csv"`. Only the header and latest row are read (zero extra dependencies).
2. **PresentMon ETW & Kernel DPC/ISR Overhead:**
   - **Windows DPC/ISR % (`typeperf`):** Automatically streamed in the background on Windows 11 (`\Processor(_Total)\% DPC Time` and `% Interrupt Time`) and shown on the CPU card, Motherboard readout, and Inspector.
   - **PresentMon FPS & Frame Times (`--presentmon`):** Opt-in only (run collector as **Administrator** when enabled). Auto-detects `PresentMon.exe` on `PATH` or next to `win11_collector.py` (or pass `--presentmon-path`). Streams real **FPS**, **frame time (ms)**, and **1% low FPS** into the GPU card, Inspector, and GPU Internals lab.
3. **Privilege & `AccessDenied` Indicator:**
   - Header displays a **`Standard`** or **`Admin`** badge in Live mode. Hover it (or click the **OS Scheduler** block) to see how many Windows processes restricted Disk I/O counters or were skipped due to `AccessDenied`.

---

## Privacy, Security & API

The collector binds strictly to **`127.0.0.1`** (localhost only) so nothing on your LAN/Wi-Fi can read your running processes or hardware stats. All endpoints are read-only with a strict basename allowlist:

| Route | Purpose |
|---|---|
| `/` or `/pc_architecture_live.html` | Serves the visualizer UI |
| `/offline.css` | Offline fallback stylesheet (allowlisted) |
| `/api/stream` | Server-Sent Events live telemetry push (`Connection: close`) |
| `/api/metrics` | Latest telemetry snapshot JSON (includes `specs`, `access`, `sensors`, `etw`; cached 0.35 s) |
| `/api/health` | Health check (`ok`, `is_admin`, `sensors_available`, `sensors_source`, `presentmon_status`) |

---

## Repository Structure

```text
pc-architecture-live/
├── pc_architecture_live.html   # Single-file UI: Diagram, Motherboard, 5 Deep Dive labs, Walkthrough & Replay
├── win11_collector.py          # Localhost telemetry server (pynvml / nvidia-smi / typeperf / psutil / specs)
├── offline.css                 # Minimal fallback stylesheet for offline Windows 11 use
├── start_visualizer.bat        # One-click Windows 11 launcher
├── requirements.txt            # psutil + optional nvidia-ml-py note
├── scripts/
│   └── verify.py               # Single-command verifier (py_compile, pytest, DOM IDs, SVG XML, node --check)
├── tests/
│   └── test_collector.py       # Pytest suite (RTX 4060 Ti, PCIe math, specs, multi-GPU, typeperf, SSE)
└── .github/workflows/ci.yml    # CI on main & dev running scripts/verify.py
```

---

## Testing & CI

```bash
python scripts/verify.py
```

GitHub Actions (`.github/workflows/ci.yml`) runs `scripts/verify.py` (Python syntax checks, `pytest`, inline SVG XML check, JS DOM-ID integrity, and `node --check`) on every push to `main` or `dev` and on every pull request.

## Troubleshooting

- **GPU shows `win-counters` or `No sensor` on NVIDIA:** Install `python -m pip install --user nvidia-ml-py` (or check that `nvidia-smi.exe` exists in `C:\Windows\System32`). Restart `win11_collector.py` and confirm the banner prints `GPU backend: pynvml (direct C-API)`.
- **No `PCIe Gen4` shown when idle:** Modern NVIDIA cards (including the **RTX 4060 Ti**) drop to **`PCIe Gen1 x8`** in `P8` idle mode to save power. Open a game or GPU workload and watch it jump to **`PCIe Gen4 x8 (15.75 GB/s uni)`** live.
- **Browser tab stopped updating:** Check that `win11_collector.py` is still running; the top badge switches to **`Reconnecting…`** automatically if the server stops and resumes as soon as it restarts.
