// Static hardware metadata, bus topology, PCIe specs, and walkthrough scripts.
export const HIST_LEN = 60;
export const RAM_KINDS = [...new Array(5).fill('kernel'), ...new Array(4).fill('app'), ...new Array(3).fill('tex'), ...new Array(12).fill('free')];

export const INSPECTOR_INFO = {
  scheduler: {
    title: 'OS Scheduler & Job Queue', badge: 'OS', badgeClass: 'bus-badge-job',
    summary: 'Your operating system manages every running program, placing ready threads in a run queue and dispatching them across CPU cores in tiny time slices.',
    bullets: [
      'Apps create jobs when you open programs, scroll, or compile code.',
      'System calls (syscalls) ask the kernel to read files or send packets.',
      'Hardware interrupts (IRQs) preempt normal work so input feels instant.'
    ],
    m1: 'Dispatch → Cores', m2: '1–10 µs'
  },
  cpu: {
    title: 'CPU Processor (4 Cores)', badge: 'CPU', badgeClass: 'bus-badge-job',
    summary: 'Each core runs an endless Fetch → Decode → Execute loop and hands off heavy graphics or I/O transfers to specialized chips.',
    bullets: [
      'Fetch grabs the next instruction from L1 cache (or RAM on a miss).',
      'Decode figures out what math, memory read, or device command is needed.',
      'Execute computes results, sends GPU draw calls, or tells NVMe to DMA.'
    ],
    m1: 'DDR5 + PCIe Root', m2: '0.3–1 ns / cycle'
  },
  cache: {
    title: 'L1 / L2 / L3 Cache Hierarchy', badge: 'CACHE', badgeClass: 'bus-badge-mem',
    summary: 'Ultra-fast SRAM on the CPU die that keeps recently used instructions and data close so cores rarely wait on slower main RAM.',
    bullets: [
      'L1/L2 are private per core; L3 is shared across all cores.',
      'Cache HIT returns immediately inside the CPU package.',
      'Cache MISS fetches a 64-byte line from RAM over DDR5.'
    ],
    m1: 'On-die fabric', m2: '1–15 ns (hit)'
  },
  ram: {
    title: 'System Memory (DDR5 RAM)', badge: 'RAM', badgeClass: 'bus-badge-mem',
    summary: 'Volatile workspace holding active apps, kernel structures, DMA buffers, and textures waiting to upload to the GPU.',
    bullets: [
      'CPU reads/writes over dedicated DDR5 memory channels.',
      'DMA buffers let NVMe SSD and NIC stream blocks straight into RAM.',
      'Contents clear on power-off unless flushed back to storage.'
    ],
    m1: 'DDR5 Memory Bus', m2: '60–100 ns'
  },
  bridge: {
    title: 'PCIe Root Complex & Switch', badge: 'BUS', badgeClass: 'bus-badge-job',
    summary: 'High-speed point-to-point fabric connecting CPU and RAM to GPU and I/O expansion cards.',
    bullets: [
      'GPUs negotiate dedicated PCIe links (e.g., x16 or Gen4 x8 on RTX 4060 Ti).',
      'NVMe SSDs usually run on PCIe x4; NIC and USB share chipset lanes.',
      'Direct Memory Access (DMA) moves data directly between cards and RAM.'
    ],
    m1: 'PCIe Gen4/Gen5', m2: '0.5–2 µs hop'
  },
  gpu: {
    title: 'Graphics Card (GPU)', badge: 'GPU', badgeClass: 'bus-badge-draw',
    summary: 'Massively parallel chip for 3D rendering, video decode/encode, and compute workloads, backed by its own high-bandwidth VRAM.',
    bullets: [
      'CPU submits draw-call command lists over PCIe.',
      'Textures copy from RAM into VRAM before shaders execute.',
      'Completed frames flip to your display at VSync.'
    ],
    m1: 'PCIe + VRAM', m2: '4–16 ms / frame'
  },
  nvme: {
    title: 'NVMe SSD Storage', badge: 'NVMe', badgeClass: 'bus-badge-dma',
    summary: 'Non-volatile flash storage on PCIe x4 lanes. Stores OS, apps, and files permanently across reboots.',
    bullets: [
      'CPU sends a tiny read/write command descriptor.',
      'SSD uses DMA to transfer whole 4–64 KB pages straight to/from RAM.',
      'Fires an IRQ when complete so the CPU knows data is ready.'
    ],
    m1: 'PCIe x4 (DMA)', m2: '30–120 µs'
  },
  nic: {
    title: 'Network Interface Card (NIC)', badge: 'NIC', badgeClass: 'bus-badge-mem',
    summary: 'Handles Ethernet/Wi-Fi frames so the CPU never has to poll individual bits on the wire.',
    bullets: [
      'Incoming packets land in the NIC ring buffer first.',
      'NIC DMAs packets into RAM, then raises an RX IRQ.',
      'A CPU core wakes up to parse TCP/HTTP for your app.'
    ],
    m1: 'PCIe x1 (DMA)', m2: '5–50 µs'
  },
  usb: {
    title: 'USB, Keyboard, Mouse & Audio', badge: 'USB', badgeClass: 'bus-badge-irq',
    summary: 'Handles low-latency human input and peripheral events.',
    bullets: [
      'Key presses and mouse moves generate small HID events.',
      'Raises a priority IRQ so the CPU responds within milliseconds.',
      'Forwards UI/cursor updates to the GPU.'
    ],
    m1: 'Chipset / IRQ Line', m2: '100 µs–1 ms'
  },
  ram_a: {
    title: 'RAM Channel A (DIMM A1 / A2)', badge: 'CH-A', badgeClass: 'bus-badge-mem',
    summary: 'First independent 64-bit DDR5 memory channel wired directly into the CPU Integrated Memory Controller (IMC).',
    bullets: [
      'Slot A2 (★) is populated first for clean signal integrity in daisy-chain boards.',
      'Operates in parallel with Channel B to double total memory bandwidth.',
      'Each DDR5 DIMM carries two 32-bit sub-channels (total 64-bit data width per channel).'
    ],
    m1: '64-bit DDR5 Ch-A', m2: '~45 GB/s peak'
  },
  ram_b: {
    title: 'RAM Channel B (DIMM B1 / B2)', badge: 'CH-B', badgeClass: 'bus-badge-mem',
    summary: 'Second independent 64-bit DDR5 channel wired via matched-length traces underneath Channel A into the CPU IMC.',
    bullets: [
      'Populating A2 + B2 enables true 128-bit Dual-Channel interleaved transfers.',
      'Sequential cache-line requests alternate across A & B for lower effective wait.',
      'Single-channel (only A2 installed) cuts peak memory bandwidth roughly in half.'
    ],
    m1: '64-bit DDR5 Ch-B', m2: '~90 GB/s combined'
  },
  nvme1: {
    title: 'M.2_1 NVMe (CPU-Direct)', badge: 'M.2_1', badgeClass: 'bus-badge-dma',
    summary: 'Primary NVMe SSD wired directly to the CPU PCIe Root Complex — bypasses the chipset completely for minimum latency.',
    bullets: [
      'Uses 4 dedicated CPU PCIe lanes (PCIe 4.0 x4 ≈ 7.8 GB/s, 5.0 x4 ≈ 15.7 GB/s).',
      'Ideal slot for your Windows 11 OS boot drive and latency-sensitive games.',
      'DMA writes pages into dual-channel RAM without making the CPU copy bytes.'
    ],
    m1: 'CPU PCIe x4 Direct', m2: '30–80 µs'
  },
  nvme2: {
    title: 'M.2_2 NVMe (Chipset / PCH)', badge: 'M.2_2', badgeClass: 'bus-badge-dma',
    summary: 'Secondary NVMe SSD routed through the PCH Chipset, sharing the DMI link upstream to the CPU and RAM.',
    bullets: [
      'Great for game libraries, backups, and bulk storage.',
      'Shares DMI bandwidth with SATA drives, NIC, USB, and secondary PCIe cards.',
      'Still uses DMA — packets traverse PCH → DMI → CPU IMC → RAM.'
    ],
    m1: 'PCH PCIe x4 (via DMI)', m2: '40–120 µs'
  },
  pch: {
    title: 'PCH (Platform Controller Hub)', badge: 'CHIPSET', badgeClass: 'bus-badge-job',
    summary: 'The motherboard chipset hub that fans out slower/secondary I/O buses and funnels them up to the CPU over one high-speed DMI link.',
    bullets: [
      'Manages secondary M.2_2, PCIe x4/x1 slots, SATA ports, 2.5GbE LAN, USB, and HD Audio.',
      'Aggregates device DMA traffic and forwards hardware IRQs up DMI to CPU cores.',
      'Keeps the CPU pin count manageable while allowing rich expansion.'
    ],
    m1: 'DMI 4.0 x8 (~16 GB/s)', m2: '0.5–2 µs hop'
  },
  sata: {
    title: 'SATA 6 Gbps Ports (1–4)', badge: 'SATA', badgeClass: 'bus-badge-dma',
    summary: 'Legacy serial storage interface attached to the PCH for 2.5" SSDs and spinning hard drives.',
    bullets: [
      'Max real-world throughput is ~550 MB/s per port (vs. 7,000+ MB/s on Gen4 NVMe).',
      'Connected through the chipset AHCI controller and DMI link.',
      'Higher command latency than NVMe due to single-queue AHCI heritage.'
    ],
    m1: 'SATA III (6 Gbps)', m2: '0.1–10 ms'
  },
  pcie_slot: {
    title: 'Secondary PCIe x4 Slot (PCH)', badge: 'EXP', badgeClass: 'bus-badge-job',
    summary: 'Chipset-routed expansion slot for capture cards, sound cards, extra USB/Thunderbolt cards, or 10GbE NICs.',
    bullets: [
      'Does NOT steal lanes from the primary GPU slot.',
      'Shares upstream DMI bandwidth with other chipset peripherals.',
      'Ideal for add-in I/O cards that do not need direct CPU lanes.'
    ],
    m1: 'PCH PCIe x4', m2: '1–5 µs hop'
  },
  vrm: {
    title: 'VRM & Power Delivery', badge: 'PWR', badgeClass: 'bus-badge-irq',
    summary: 'Voltage Regulator Module converts +12V from the EPS/24-pin ATX cables into clean ~0.8–1.35V high-current power for CPU cores.',
    bullets: [
      'EPS 8-pin supplies dedicated 12V current to the CPU VRM phases.',
      '24-pin ATX powers chipset, RAM rails, fans, and motherboard standby.',
      'Aluminum heatsinks keep MOSFETs cool under heavy sustained CPU boost.'
    ],
    m1: '12V → Vcore phases', m2: 'kHz switching'
  },
  deep_icache: { title: 'L1 Instruction Cache (32 KB)', badge: 'FE', badgeClass: 'bus-badge-job', summary: 'Feeds raw x86-64 machine instruction bytes every clock cycle so the front-end never stalls.', bullets: ['Typically 32 KB, 8-way set associative per core.', 'Delivers 16–32 bytes/cycle to pre-decode & decoders.', 'Filled from L2 on miss.'], m1: '32 KB / core', m2: '~1 ns' },
  deep_btb: { title: 'Branch Predictor (TAGE / BTB)', badge: 'PRED', badgeClass: 'bus-badge-irq', summary: 'Guesses whether if/else jumps are taken before instructions even execute, keeping the deep pipeline full.', bullets: ['Modern predictors exceed 97–99% accuracy.', 'A mispredict flushes speculative μOps (~15–20 cycle penalty).', 'Uses Branch Target Buffer (BTB) + global history tables.'], m1: 'Speculative', m2: '15–20 cyc miss' },
  deep_decode: { title: 'x86-64 Decode (4–6 wide)', badge: 'DEC', badgeClass: 'bus-badge-job', summary: 'Splits complex variable-length x86 instructions (1–15 bytes) into simple RISC-like micro-operations (μOps).', bullets: ['Modern desktop cores decode 4–6 instructions per cycle.', 'Complex instructions route through a microcode ROM.', 'Outputs feed either Rename directly or the μOp Cache.'], m1: 'CISC → μOps', m2: '1–2 cycles' },
  deep_uop: { title: 'μOp Cache (DSB)', badge: 'DSB', badgeClass: 'bus-badge-mem', summary: 'Stores already-decoded micro-ops for hot loops so the power-hungry x86 decoders can nap.', bullets: ['Holds ~2K–4K decoded μOps per core.', 'Boosts throughput to 6–8 μOps/cycle on loop-heavy code.', 'Major win for IPC and power efficiency.'], m1: 'Decoded SRAM', m2: '0–1 cyc hit' },
  deep_rat: { title: 'Register Rename / RAT', badge: 'OoO', badgeClass: 'bus-badge-job', summary: 'Maps 16 architectural x86 registers onto ~200+ physical registers to eliminate false write-after-read hazards.', bullets: ['Lets independent instructions run simultaneously out of order.', 'Allocates slots in the Reorder Buffer (ROB).', 'Checkpoints state for instant branch mispredict rollback.'], m1: '16 → 200+ regs', m2: '1 cycle' },
  deep_rob: { title: 'Reorder Buffer (ROB)', badge: 'ROB', badgeClass: 'bus-badge-job', summary: 'Tracks every in-flight speculative μOp (256–512 entries) and retires them strictly in original program order.', bullets: ['Guarantees exceptions and memory state stay exact.', 'Discards wrong-path μOps instantly on branch flush.', 'Hidden heart of modern Out-of-Order execution.'], m1: '256–512 entries', m2: 'In-order retire' },
  deep_rs: { title: 'Scheduler / Reservation Station', badge: 'RS', badgeClass: 'bus-badge-job', summary: 'Holds μOps waiting for input operands and dispatches them to whichever execution port is free.', bullets: ['Wakes dependent μOps the instant producer results broadcast.', 'Issues up to 6–10 μOps per cycle across ALU/FPU/AGU ports.', 'Hides cache miss latency by running ready work ahead.'], m1: 'Out-of-Order', m2: 'Dynamic issue' },
  deep_port: { title: 'Execution Ports (ALU / AVX / AGU)', badge: 'EXEC', badgeClass: 'bus-badge-draw', summary: 'Parallel functional units performing integer math, SIMD vectors, address calculation, and branch checks.', bullets: ['ALU0/1/2 handle integer adds, shifts, and bitwise logic.', 'AVX/FPU runs 256/512-bit floating-point SIMD math.', 'AGU-Ld/AGU-St compute memory addresses for L1D cache.'], m1: '6–10 ports', m2: '1–4 cycles' },
  deep_ddr5: { title: 'DDR5 Dual-Channel Sub-Channels', badge: 'DDR5', badgeClass: 'bus-badge-mem', summary: 'Each DDR5 DIMM splits its 64-bit bus into two independent 32-bit sub-channels — giving 4× 32-bit pipes in dual channel.', bullets: ['Doubles bank groups (8 vs 4) and burst length (BL16 vs BL8).', 'On-DIMM PMIC regulates power right on the memory stick.', 'Row Buffer HIT skips Precharge & Activate (~14 ns vs ~46 ns).'], m1: '4 × 32-bit = 128b', m2: '~14 / ~46 ns' },
  deep_tlp: { title: 'PCIe Transaction Layer (TLP)', badge: 'TLP', badgeClass: 'bus-badge-draw', summary: 'Builds structured memory read/write packets (MRd32, MWr64, CplD, MSI-X) routed by address or Requester ID.', bullets: ['Header carries address, byte count, tag, and routing type.', 'Max Payload Size (MPS) is usually 256 B on consumer PCs.', 'Optional ECRC protects the packet end-to-end across switches.'], m1: 'Layer 3 (Packet)', m2: 'Up to 4096 B' },
  deep_dllp: { title: 'PCIe Data Link Layer (DLLP)', badge: 'DLLP', badgeClass: 'bus-badge-mem', summary: 'Guarantees reliable point-to-point delivery with sequence numbers, 32-bit LCRC checksums, and credit flow control.', bullets: ['Receiver sends ACK/NAK DLLPs — corrupted TLPs auto-retry.', 'Receiver advertises buffer credits so senders never overflow.', 'Handles link power-state transitions (L0 / L0s / L1).'], m1: 'Layer 2 (Link)', m2: 'ACK / Retry' },
  deep_phy: { title: 'PCIe Physical Layer (PHY)', badge: 'PHY', badgeClass: 'bus-badge-dma', summary: 'Encodes bytes with 128b/130b line coding, scrambles bits for EMI, and stripes packets evenly across all active lanes.', bullets: ['Gen4 runs 16 GT/s per lane (~1.97 GB/s unidirectional / lane).', 'RTX 4060 Ti uses 8 lanes: Gen4 x8 = 15.75 GB/s uni (31.5 bi).', 'Idle P8 drops link speed to Gen1 x8 (~2.0 GB/s) to save power.'], m1: '128b/130b SerDes', m2: 'Sub-ns / UI' },
  deep_ring: { title: 'NVMe / NIC Ring Buffers & MSI-X', badge: 'DMA', badgeClass: 'bus-badge-dma', summary: 'Shared circular queues in RAM let CPU and hardware exchange thousands of jobs per second without polling or stalling.', bullets: ['CPU writes descriptors to Submission Queue (SQ) & rings Doorbell.', 'Device DMAs payload straight into RAM (zero CPU copy!).', 'MSI-X is literally a tiny PCIe MWr TLP to Local APIC 0xFEE0_0000.'], m1: 'SQ / CQ + APIC', m2: '5–80 µs' },
  deep_gpu_fe: { title: 'GPU Host & GigaThread Engine', badge: 'SCHED', badgeClass: 'bus-badge-draw', summary: 'Receives draw/compute command buffers over PCIe BAR and slices them into thousands of parallel warps/thread blocks across SMs.', bullets: ['Command Processor parses DirectX 12 / Vulkan / CUDA pushbuffers.', 'GigaThread Engine dispatches thread blocks to open SMs instantly.', 'Hides memory latency by swapping between dozens of active warps.'], m1: 'PCIe BAR → SMs', m2: 'Hardware sched' },
  deep_gpu_sm: { title: 'Streaming Multiprocessors (CUDA / Tensor / RT)', badge: 'SM', badgeClass: 'bus-badge-draw', summary: 'Massive array of parallel math units running shaders, ray-triangle intersections, and AI matrix ops simultaneously.', bullets: ['CUDA cores execute FP32 / INT32 shading and compute warps.', 'Tensor Cores accelerate DLSS / matrix multiply (FP16 / FP8 / INT8).', 'RT Cores accelerate Bounding Volume Hierarchy (BVH) ray tracing.'], m1: 'Ada / RTX array', m2: '4,352 CUDA (4060 Ti)' },
  deep_gpu_l2: { title: 'Unified GPU L2 Cache', badge: 'L2', badgeClass: 'bus-badge-mem', summary: 'Large on-die SRAM shared by all SMs to keep textures, framebuffers, and rays off the slower GDDR6 memory bus.', bullets: ['Ada Lovelace (RTX 4060 Ti) boosted L2 massively to 32 MB.', 'Dramatically reduces effective memory bandwidth pressure on 128-bit GDDR6.', 'Feeds SMs, ROPs, and texture units with far lower energy per byte.'], m1: 'On-die crossbar', m2: '32 MB (4060 Ti)' },
  deep_gpu_mc: { title: 'GDDR6 Memory Controllers & VRAM', badge: 'VRAM', badgeClass: 'bus-badge-mem', summary: 'Dedicated high-bandwidth memory controllers feeding textures, geometry, framebuffers, and AI weights.', bullets: ['MemCtrl % tracks active bus cycles — high % means memory-bound.', 'Watch 8 GB VRAM pressure: ≥85% amber, ≥94% red (spills to system RAM!).', 'Spilling over PCIe to DDR5 drops frame rates sharply.'], m1: '128-bit GDDR6', m2: '~288 GB/s (4060 Ti)' },
  deep_gpu_media: { title: 'Display Engine, NVENC & NVDEC', badge: 'MEDIA', badgeClass: 'bus-badge-irq', summary: 'Fixed-function silicon blocks separate from shaders so streaming, recording, and video playback barely touch gaming FPS.', bullets: ['NVENC encodes H.264 / HEVC / AV1 streams in dedicated hardware.', 'NVDEC decodes 4K/8K video without waking CUDA cores.', 'Display Engine scans out completed frames over HDMI / DisplayPort.'], m1: 'Fixed-function', m2: 'Zero shader load' }
};

export const EDGES = [
  { id: 'sched_cpu',  from: 'scheduler', to: 'cpu',    kind: 'job',  labelGuided: 'Dispatch',   labelBus: 'Run Queue' },
  { id: 'cpu_ram',    from: 'cpu',       to: 'ram',    kind: 'mem',  labelGuided: 'Read/Write', labelBus: 'DDR5 Bus' },
  { id: 'cpu_bridge', from: 'cpu',       to: 'bridge', kind: 'job',  labelGuided: 'Commands',   labelBus: 'PCIe Root' },
  { id: 'ram_bridge', from: 'ram',       to: 'bridge', kind: 'dma',  labelGuided: 'DMA',        labelBus: 'DMA Path', dashed: true },
  { id: 'bridge_gpu', from: 'bridge',    to: 'gpu',    kind: 'draw', labelGuided: 'Draw + Tex', labelBus: 'PCIe x16' },
  { id: 'bridge_nvme',from: 'bridge',    to: 'nvme',   kind: 'dma',  labelGuided: 'NVMe DMA',   labelBus: 'PCIe x4' },
  { id: 'bridge_nic', from: 'bridge',    to: 'nic',    kind: 'mem',  labelGuided: 'Net I/O',    labelBus: 'PCIe x1' },
  { id: 'bridge_usb', from: 'bridge',    to: 'usb',    kind: 'irq',  labelGuided: 'IRQ / HID',  labelBus: 'IRQ Line', dashed: true },
];

export const MOBO_TRACES = [
  { id: 'ddr_a',    groups: ['ddr'],                  kind: 'mem',  pts: [{x:420,y:149},{x:538,y:149}], label: 'CH-A 64b' },
  { id: 'ddr_b',    groups: ['ddr'],                  kind: 'mem',  pts: [{x:420,y:239},{x:487,y:239},{x:507,y:318},{x:717,y:318},{x:717,y:302}], label: 'CH-B 64b' },
  { id: 'm2_1',     groups: ['cpu_pcie', 'dma'],      kind: 'dma',  pts: [{x:312,y:288},{x:312,y:330}], label: 'M.2_1 x4' },
  { id: 'gpu_pcie', groups: ['cpu_pcie', 'dma'],      kind: 'draw', pts: [{x:236,y:288},{x:236,y:408}], label: 'PCIe GPU' },
  { id: 'dmi',      groups: ['dmi', 'dma', 'irq'],    kind: 'job',  pts: [{x:420,y:270},{x:606,y:270},{x:626,y:426},{x:686,y:426}], label: 'DMI 4.0 x8' },
  { id: 'm2_2',     groups: ['dmi', 'dma'],           kind: 'dma',  pts: [{x:686,y:492},{x:656,y:492},{x:656,y:557},{x:632,y:557}], label: 'M.2_2 x4' },
  { id: 'pcie_x4',  groups: ['dmi', 'dma'],           kind: 'job',  pts: [{x:686,y:504},{x:664,y:504},{x:664,y:598},{x:256,y:598},{x:256,y:580}], label: 'PCIe x4' },
  { id: 'sata',     groups: ['dmi', 'dma'],           kind: 'dma',  pts: [{x:854,y:458},{x:888,y:458}], label: 'SATA' },
  { id: 'usb',      groups: ['dmi', 'irq'],           kind: 'irq',  pts: [{x:772,y:522},{x:772,y:560}], label: 'USB/IRQ' },
  { id: 'nic',      groups: ['dmi', 'dma', 'irq'],    kind: 'mem',  pts: [{x:686,y:480},{x:610,y:480},{x:598,y:504},{x:158,y:504},{x:138,y:484},{x:138,y:348}], label: '2.5G NIC' },
  { id: 'nic_io',   groups: ['dmi'],                  kind: 'mem',  pts: [{x:118,y:320},{x:108,y:320},{x:108,y:214}], label: '' },
];
export const MOBO_TRACE_MAP = Object.fromEntries(MOBO_TRACES.map(t => [t.id, t]));

export const PCIE_SPECS = {
  '4x8':  { gen: 4, width: 8,  gt: 16, eff: 128/130, label: 'PCIe Gen4 x8 (RTX 4060 Ti)' },
  '4x16': { gen: 4, width: 16, gt: 16, eff: 128/130, label: 'PCIe Gen4 x16' },
  '5x4':  { gen: 5, width: 4,  gt: 32, eff: 128/130, label: 'PCIe Gen5 x4 (NVMe)' },
};
export const RING_STEPS = [
  '1. CPU writes Cmd Descriptor into SQ in RAM & rings MMIO Doorbell',
  '2. Device reads Cmd Descriptor from SQ over PCIe (MRd TLP → CplD)',
  '3. Device DMAs Payload straight into RAM Data Buffer (CPU stays free!)',
  '4. Device writes CQ Entry & sends MSI-X MWr TLP to APIC 0xFEE0_0000',
  '5. Kernel ISR (top-half) runs → schedules DPC → wakes Windows app',
];

export const WALKTHROUGHS = {
  texture: [
    { layout: 'diagram', node: 'nvme', text: '1/5 · Game requests a 4K texture: the OS schedules the app thread and the CPU submits a lightweight NVMe read descriptor — no byte copying on CPU.' },
    { layout: 'mobo', filter: 'cpu_pcie', node: 'nvme1', text: '2/5 · On the ATX board, M.2_1 sits directly on CPU PCIe x4 lanes — bypassing the PCH chipset for minimum latency.' },
    { layout: 'deep', tab: 'ring', node: 'deep_ring', ringStep: 2, text: '3/5 · Inside RAM, the NVMe DMA Engine streams 64 KB pages straight into pinned DMA buffers (MWr64 TLP) while CPU cores stay completely free.' },
    { layout: 'deep', tab: 'pcie', node: 'deep_phy', deepAction: 'tlp_gpu', text: '4/5 · PCIe wraps textures into TLP → DLLP → PHY and stripes bytes across your active lanes (e.g., 8 lanes on RTX 4060 Ti = 15.75 GB/s uni).' },
    { layout: 'deep', tab: 'gpu', node: 'deep_gpu_mc', deepAction: 'gpu_stress', text: '5/5 · GPU L2 cache & GDDR6 memory controllers feed CUDA/Tensor/RT SMs to shade the frame and scan it out over DisplayPort/HDMI.' },
  ],
  packet: [
    { layout: 'diagram', node: 'nic', text: '1/5 · An Ethernet/Wi-Fi packet lands inside the NIC ring buffer — the CPU never polls individual bits on the wire.' },
    { layout: 'mobo', filter: 'dmi', node: 'pch', text: '2/5 · The 2.5GbE NIC hangs off the PCH chipset, so traffic travels up the shared DMI 4.0 x8 link toward the CPU IMC.' },
    { layout: 'deep', tab: 'ring', node: 'deep_ring', ringStep: 3, text: '3/5 · After DMA places the packet in RAM, the NIC writes a Completion Queue entry and fires a 4-byte MSI-X write to Local APIC (0xFEE0_0000).' },
    { layout: 'deep', tab: 'ddr5', node: 'deep_ddr5', deepAction: 'ddr_dual', text: '4/5 · A woken CPU core reads the packet from Dual-Channel DDR5 (4×32-bit sub-channels delivering 64-byte cache lines).' },
    { layout: 'deep', tab: 'cpu', node: 'deep_rob', text: '5/5 · Inside the CPU core, decoded μOps parse TCP/HTTP headers out of order and deliver the payload to your browser.' },
  ],
  mouse: [
    { layout: 'diagram', node: 'usb', text: '1/5 · A mouse click creates a tiny HID event on the USB controller and raises a high-priority hardware interrupt (IRQ).' },
    { layout: 'mobo', filter: 'irq', node: 'usb', text: '2/5 · Rear I/O USB flows through the PCH Hub up DMI to the CPU socket so your click preempts background work immediately.' },
    { layout: 'deep', tab: 'cpu', node: 'deep_btb', deepAction: 'branch_miss', text: '3/5 · When an IRQ preempts or code jumps unexpectedly, the core flushes speculative pipeline state and runs the kernel ISR.' },
    { layout: 'deep', tab: 'pcie', node: 'deep_tlp', deepAction: 'tlp_gpu', text: '4/5 · The OS sends a tiny GPU command TLP over PCIe to update the cursor/button visual state.' },
    { layout: 'deep', tab: 'gpu', node: 'deep_gpu_media', text: '5/5 · The GPU Display Engine scans out the updated frame on the very next VSync (~4–16 ms end-to-end!).' },
  ],
};
