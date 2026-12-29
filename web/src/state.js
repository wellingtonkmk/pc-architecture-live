import { HIST_LEN, RAM_KINDS } from './config.js';

export const timers = [];

export const state = {
  playing: true,
  autoTraffic: true,
  busMode: false,
  layoutMode: 'diagram', // 'diagram' | 'mobo' | 'deep'
  moboBusFilter: 'all',  // 'all' | 'ddr' | 'cpu_pcie' | 'dmi' | 'dma' | 'irq'
  deepTab: 'cpu',        // 'cpu' | 'ddr5' | 'pcie' | 'ring'
  deepHits: [],          // clickable boxes populated by drawDeepDive()
  deep: {
    // Tab 1: CPU pipeline
    branchFlush: 0,
    l3MissPhase: -1,
    uopCount: 0,
    // Tab 2: DDR5 timing
    ddrMode: 'hit',      // 'hit' | 'miss' | 'dual'
    ddrWaveT: 0,
    ddrActiveBg: 0,
    // Tab 3: PCIe stack
    pcieOverride: null,  // null (auto/live) | '4x8' | '4x16' | '5x4'
    pcieTlpType: 'MWr64',
    pcieTlpLabel: 'DMA Payload (256B)',
    pcieSeq: 42,
    pcieCredits: 12,
    pcieAckFlash: 0,
    pciePulseT: 0,
    // Tab 4: DMA & MSI-X ring buffer
    ringStep: 0,
    ringSqTail: 1,
    ringSqHead: 0,
    ringCqTail: 0,
    ringCqHead: 0,
    ringTimer: 0,
    ringAuto: true,
    // Tab 5: GPU Internals
    gpuStress: 0,
    gpuMediaPulse: 0,
    gpuVramSimPct: null,
  },
  wt: {
    active: false,
    scenario: 'texture',
    step: 0,
  },
  rec: {
    recording: false,
    replaying: false,
    frames: [],   // up to 80 snapshots (~60s at 0.75s)
    index: 0,
    lastRecTs: 0,
  },
  liveMode: false,
  liveData: null,
  connState: 'sim', // 'sim' | 'live' | 'reconnecting'
  selectedDisk: '__all__',
  selectedNic: '__all__',
  selectedPid: null,
  speed: 1.0,
  selectedNode: 'scheduler',
  simTime: 0,
  autoTimer: 1.1,
  nextJobId: 101,
  nextPacketId: 1,
  completedCount: 0,
  irqCount: 0,
  cacheHits: 0,
  cacheMisses: 0,
  ramReads: 0,
  ramWrites: 0,
  framesRendered: 0,
  nvmeOps: 0,
  nicPkts: 0,
  usbEvents: 0,
  ramUsedPct: 38,
  vramUsedPct: 30,
  gpuLoad: 0,
  gpuFlash: 0,
  displayPulse: 0,
  displayPhase: 0,
  lastFrameTag: 'IDLE',
  nodeGlow: {},
  edgePulse: {},
  queue: [],
  jobs: [],
  packets: [],
  cores: [0, 1, 2, 3].map(id => ({ id, stage: 'IDLE', jobId: null, label: '', kind: 'job', timer: 0, busyHist: 0 })),
  ramCells: RAM_KINDS.map((role, i) => ({ idx: i, role, heat: 0, heatKind: 'mem' })),
  shaderCells: new Array(18).fill(0),
  deviceStates: { nvme: 'IDLE', nic: 'IDLE', usb: 'READY' },
  deviceTimers: { nvme: 0, nic: 0, usb: 0 },
  log: [],
  hist: {
    cpu: new Array(HIST_LEN).fill(0),
    ram: new Array(HIST_LEN).fill(38),
    gpu: new Array(HIST_LEN).fill(0),
    disk: new Array(HIST_LEN).fill(0),
    net: new Array(HIST_LEN).fill(0),
    irq: new Array(HIST_LEN).fill(0),
  },
  simHistTimer: 0,
};

// Dirty-check signatures (Phase 1: avoid 60fps innerHTML churn & tooltip resets)
export const sig = { queue: '', active: '', gpuMeta: '', cpuMeta: '', diskOpts: '', nicOpts: '' };

export function pushHist(key, val) {
  const arr = state.hist[key];
  arr.push(Math.max(0, val));
  if (arr.length > HIST_LEN) arr.shift();
}

export function glowNode(id, kind, ttl = 0.65) { state.nodeGlow[id] = { kind, ttl }; }

export function setTimeoutOrTick(fn, delaySec) { timers.push({ left: delaySec, fn }); }

export function heatRam(role, kind, count = 2) {
  let pool = state.ramCells.filter(c => c.role === role);
  if (!pool.length) pool = state.ramCells;
  for (let i = 0; i < count; i++) {
    const c = pool[Math.floor(Math.random() * pool.length)];
    c.heat = 1.0;
    c.heatKind = kind;
  }
  if ((kind === 'dma' || role === 'dma') && !state.liveMode) {
    const freeSlot = state.ramCells.find(c => c.role === 'free');
    if (freeSlot && Math.random() < 0.45) {
      freeSlot.role = role === 'tex' ? 'tex' : 'dma';
      freeSlot.heat = 1.0;
      freeSlot.heatKind = kind;
    }
  }
}

export function getSelectedDisk(d) {
  if (state.selectedDisk === '__all__') return d.disk;
  return (d.disk.devices || []).find(x => x.name === state.selectedDisk) || d.disk;
}

export function getSelectedNic(d) {
  if (state.selectedNic === '__all__') return d.net;
  return (d.net.interfaces || []).find(x => x.name === state.selectedNic) || d.net;
}
