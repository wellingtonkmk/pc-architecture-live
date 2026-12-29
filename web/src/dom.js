// Cached DOM references and static SVG/Canvas handles.
export const $ = id => document.getElementById(id);
export const dom = {
  stage: $('board-stage'),
  busCanvas: $('bus-canvas'),
  moboView: $('mobo-view'),
  moboStage: $('mobo-stage'),
  moboCanvas: $('mobo-canvas'),
  moboLaneReadout: $('mobo-lane-readout'),
  moboBoardLabel: $('mobo-board-label'),
  moboDdrLabel: $('mobo-ddr-label'),
  moboVrmLabel: $('mobo-vrm-label'),
  adminBadge: $('admin-badge'),
  sensorBadge: $('sensor-badge'),
  cpuSensorStrip: $('cpu-sensor-strip'),
  btnWalkthrough: $('btn-walkthrough'),
  walkthroughBar: $('walkthrough-bar'),
  wtPrev: $('wt-prev'),
  wtNext: $('wt-next'),
  wtCounter: $('wt-counter'),
  wtText: $('wt-text'),
  wtClose: $('wt-close'),
  btnRecord: $('btn-record'),
  replayBar: $('replay-bar'),
  replayDot: $('replay-dot'),
  replayStatus: $('replay-status'),
  replayScrubber: $('replay-scrubber'),
  replayPos: $('replay-pos'),
  btnExportJson: $('btn-export-json'),
  btnExportCsv: $('btn-export-csv'),
  btnReplayClose: $('btn-replay-close'),
  deepView: $('deep-view'),
  deepCanvas: $('deep-canvas'),
  deepActions: $('deep-actions'),
  deepReadout: $('deep-readout'),
  moboCpuPct: $('mobo-cpu-pct'),
  moboCoreDies: $('mobo-core-dies'),
  moboDimmA2: $('mobo-dimm-a2'),
  moboDimmB2: $('mobo-dimm-b2'),
  moboRamPct: $('mobo-ram-pct'),
  moboNicVal: $('mobo-nic-val'),
  moboNvme1Val: $('mobo-nvme1-val'),
  moboGpuName: $('mobo-gpu-name'),
  moboGpuVal: $('mobo-gpu-val'),
  moboGpuSub: $('mobo-gpu-sub'),
  moboPcieLanes: $('mobo-pcie-lanes'),
  gpuCanvas: $('gpu-display'),
  sourceBadge: $('source-badge'),
  sourceDot: $('source-dot'),
  sourceText: $('source-text'),
  btnSource: $('btn-source'),
  btnConnect: $('btn-connect'),
  connectModal: $('connect-modal'),
  connectClose: $('connect-close'),
  connectRetry: $('connect-retry'),
  connectOpenLocal: $('connect-open-local'),
  connectStatus: $('connect-status'),
  connectOsBody: $('connect-os-body'),
  devicePanel: $('this-device-panel'),
  deviceSpecsGrid: $('device-specs-grid'),
  btnPlay: $('btn-play'),
  playIcon: $('play-icon'),
  playLabel: $('play-label'),
  btnStep: $('btn-step'),
  speedSlider: $('speed-slider'),
  speedVal: $('speed-val'),
  btnAuto: $('btn-auto'),
  btnLayout: $('btn-layout'),
  btnView: $('btn-view'),
  btnReset: $('btn-reset'),
  btnClearLog: $('btn-clear-log'),
  busHint: $('bus-hint'),
  schedDesc: $('scheduler-desc'),
  statQueue: $('stat-queue'),
  jobQueueList: $('job-queue-list'),
  statCompleted: $('stat-completed'),
  kpiCpu: $('kpi-cpu'),
  kpiRam: $('kpi-ram'),
  kpiGpu: $('kpi-gpu'),
  activeJobsStrip: $('active-jobs-strip'),
  cpuTitle: $('cpu-title'),
  cpuCores: $('cpu-cores'),
  statIpc: $('stat-ipc'),
  statIrqs: $('stat-irqs'),
  cacheHit: $('cache-hit'),
  cacheMiss: $('cache-miss'),
  cacheRate: $('cache-rate'),
  statRamGb: $('stat-ram-gb'),
  ramBar: $('ram-bar'),
  ramGrid: $('ram-grid'),
  statRamOps: $('stat-ram-ops'),
  busPcie16: $('bus-pcie16'),
  gpuTitle: $('gpu-title'),
  statFps: $('stat-fps'),
  statGpuLoad: $('stat-gpu-load'),
  shaderGrid: $('shader-grid'),
  vramLabel: $('vram-label'),
  statVram: $('stat-vram'),
  vramBar: $('vram-bar'),
  displayStatus: $('display-status'),
  gpuMetaStrip: $('gpu-meta-strip'),
  stateNvme: $('state-nvme'),
  statNvme: $('stat-nvme'),
  nvmeMetricLabel: $('nvme-metric-label'),
  diskSelect: $('disk-select'),
  stateNic: $('state-nic'),
  statNic: $('stat-nic'),
  nicMetricLabel: $('nic-metric-label'),
  nicSelect: $('nic-select'),
  stateUsb: $('state-usb'),
  statUsb: $('stat-usb'),
  usbMetricLabel: $('usb-metric-label'),
  inspTitle: $('insp-title'),
  inspBadge: $('insp-badge'),
  inspSummary: $('insp-summary'),
  inspBullets: $('insp-bullets'),
  inspM1Label: $('insp-m1-label'),
  inspM1: $('insp-m1'),
  inspM2Label: $('insp-m2-label'),
  inspM2: $('insp-m2'),
  traceLog: $('trace-log'),
  sparks: {
    cpu: $('spark-cpu'),
    ram: $('spark-ram'),
    gpu: $('spark-gpu'),
    disk: $('spark-disk'),
    net: $('spark-net'),
    irq: $('spark-irq'),
  },
};
export const nodeEls = Array.from(document.querySelectorAll('[data-node]'));
export const moboNodeEls = Array.from(document.querySelectorAll('[data-mobo-node]'));
export const moboFilterBtns = Array.from(document.querySelectorAll('[data-bus-filter]'));
export const deepTabBtns = Array.from(document.querySelectorAll('[data-deep-tab]'));
export const nodeMap = {};
nodeEls.forEach(el => { nodeMap[el.getAttribute('data-node')] = el; });
export const busCtx = dom.busCanvas.getContext('2d');
export const moboCtx = dom.moboCanvas.getContext('2d');
export const deepCtx = dom.deepCanvas.getContext('2d');
export const gpuCtx = dom.gpuCanvas.getContext('2d');

// Build 16 physical PCIe lane bars on GPU slot (shows x8 active vs x16 live!)
export const moboLaneEls = [];
for (let i = 0; i < 16; i++) {
  const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  r.setAttribute('x', String(166 + i * 16));
  r.setAttribute('y', '452');
  r.setAttribute('width', '11');
  r.setAttribute('height', '16');
  r.setAttribute('rx', '2');
  r.setAttribute('fill', 'var(--card)');
  r.setAttribute('stroke', 'var(--border)');
  dom.moboPcieLanes.appendChild(r);
  moboLaneEls.push(r);
}
export const moboCoreDieEls = Array.from(dom.moboCoreDies.querySelectorAll('rect')).slice(0, 4);

export const coreEls = [];
export const ramEls = [];
export const shaderEls = [];

export function initStaticCells(ramCells, shaderCells) {
  if (ramEls.length || shaderEls.length) return;
  ramCells.forEach(cell => {
    const div = document.createElement('div');
    div.className = 'ram-cell h-5 rounded border border-[var(--border)] select-none';
    div.title = `RAM Page 0x${cell.idx.toString(16).padStart(2, '0').toUpperCase()} (${cell.role})`;
    dom.ramGrid.appendChild(div);
    ramEls.push(div);
  });
  shaderCells.forEach(() => {
    const div = document.createElement('div');
    div.className = 'shader-cell h-3.5 rounded-sm border border-[var(--border)] bg-[var(--background)]';
    dom.shaderGrid.appendChild(div);
    shaderEls.push(div);
  });
}
