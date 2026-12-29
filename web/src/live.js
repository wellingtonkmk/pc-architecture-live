// Localhost-only telemetry bridge.
// Strictly talks to the visitor's own machine (127.0.0.1:8765) — zero telemetry is sent to Cloudflare.
import { dom } from './dom.js';
import { state, sig, pushHist, glowNode, heatRam, getSelectedDisk, getSelectedNic } from './state.js';
import { theme } from './theme.js';
import { fmtBytesRate, fmtBigRate } from './helpers.js';
import { markGeometryDirty, drawBuses } from './views/diagram.js';
import { spawnPacket, sendChain, launchWorkload } from './engine.js';
import { renderInspector, pushLog } from './ui/inspector.js';
import { renderUI } from './ui/render.js';
import { updateConnectModalContent } from './ui/connect.js';

const DEFAULT_AGENT_ORIGIN = 'http://127.0.0.1:8765';
let agentBase = DEFAULT_AGENT_ORIGIN;
let eventSrc = null;
let fallbackTimer = null;
let lastLiveCpuLogTs = 0;

function resolveAgentBase() {
  if (['http:', 'https:'].includes(location.protocol) && ['127.0.0.1', 'localhost'].includes(location.hostname)) {
    return ''; // same-origin when opened directly from the local agent
  }
  return DEFAULT_AGENT_ORIGIN;
}

export function getAgentDirectUrl() {
  return `${DEFAULT_AGENT_ORIGIN}/`;
}

function osLabelForPlatform(plat) {
  if (plat === 'darwin') return 'macOS';
  if (plat === 'linux') return 'Linux';
  return 'Windows 11';
}

export function setConnBadge(mode) {
  state.connState = mode;
  if (mode === 'live') {
    dom.sourceDot.classList.remove('hidden');
    dom.sourceDot.style.background = theme.dma;
    const osTag = osLabelForPlatform(state.liveData && state.liveData.platform);
    dom.sourceText.textContent = `Live: ${osTag}`;
    dom.sourceBadge.style.borderColor = theme.dma;
    dom.sourceBadge.style.color = theme.fg;
  } else if (mode === 'reconnecting') {
    dom.sourceDot.classList.remove('hidden');
    dom.sourceDot.style.background = theme.irq;
    dom.sourceText.textContent = 'Reconnecting…';
    dom.sourceBadge.style.borderColor = theme.irq;
    dom.sourceBadge.style.color = theme.irq;
  } else {
    dom.sourceDot.classList.add('hidden');
    dom.sourceText.textContent = 'Interactive Simulation';
    dom.sourceBadge.style.borderColor = theme.border;
    dom.sourceBadge.style.color = theme.muted;
  }
}

export function setSourceMode(isLive) {
  state.liveMode = !!isLive;
  state.queue = []; state.jobs = []; state.packets = [];
  sig.queue = ''; sig.active = ''; sig.gpuMeta = ''; sig.cpuMeta = '';
  if (state.liveMode) {
    dom.btnSource.textContent = 'Source: Live PC';
    dom.btnSource.style.borderColor = theme.dma;
    dom.btnSource.style.color = theme.dma;
    dom.schedDesc.textContent = 'Real top local processes feeding CPU cores. Click a pill to inspect RAM, threads & disk I/O.';
    dom.btnAuto.disabled = true; dom.btnAuto.style.opacity = '0.45';
    setConnBadge('live');
    const osTag = osLabelForPlatform(state.liveData && state.liveData.platform);
    pushLog('dma', 'Collector', `Connected to local ${osTag} agent (127.0.0.1)`);
  } else {
    dom.btnSource.textContent = 'Source: Sim';
    dom.btnSource.style.borderColor = theme.border;
    dom.btnSource.style.color = theme.muted;
    dom.schedDesc.textContent = 'Decides which app thread or system call runs next on an open CPU core.';
    dom.btnAuto.disabled = false; dom.btnAuto.style.opacity = '1';
    setConnBadge('sim');
    if (state.selectedNode === 'process') state.selectedNode = 'scheduler';
    launchWorkload('game');
  }
  markGeometryDirty();
  renderInspector();
  renderUI();
  drawBuses();
}

export function applyLiveTelemetry(d) {
  state.liveData = d;
  if (!state.liveMode || document.hidden || !state.playing) return;
  if (state.connState !== 'live') setConnBadge('live');

  const dk = getSelectedDisk(d);
  const nt = getSelectedNic(d);
  const gpuPct = d.gpu && d.gpu.available ? (d.gpu.util_pct || 0) : 0;

  pushHist('cpu', d.cpu.overall_pct || 0);
  pushHist('ram', d.ram.used_pct || 0);
  pushHist('gpu', gpuPct);
  pushHist('disk', dk.read_mb_s + dk.write_mb_s);
  pushHist('net', nt.rx_kb_s + nt.tx_kb_s);
  pushHist('irq', d.cpu.irq_per_s || 0);

  state.gpuLoad = gpuPct;
  state.lastFrameTag = d.gpu && d.gpu.available ? `${Math.round(gpuPct)}%` : 'LIVE';

  if (d.cpu.overall_pct > 4) {
    const topApp = (d.processes && d.processes[0]) ? d.processes[0].name.replace(/\.exe$/i, '').slice(0, 8) : 'APP';
    spawnPacket({ edgeId: 'sched_cpu', dir: 1, kind: 'job', label: topApp, speed: 1.45 });
    glowNode('scheduler', 'job', 0.45);
    glowNode('cpu', d.cpu.overall_pct > 65 ? 'irq' : 'job', 0.45);
    if (d.cpu.overall_pct > 15) {
      spawnPacket({ edgeId: 'cpu_ram', dir: Math.random() < 0.5 ? 1 : -1, kind: 'mem', label: 'MEM', speed: 1.6 });
      heatRam('app', 'mem', 1);
    }
  }
  if (dk.read_mb_s > 0.25) {
    glowNode('nvme', 'dma', 0.65); heatRam('dma', 'dma', 2);
    sendChain([{ edgeId: 'bridge_nvme', dir: -1 }, { edgeId: 'ram_bridge', dir: -1 }], { kind: 'dma', label: `${dk.read_mb_s.toFixed(dk.read_mb_s >= 10 ? 0 : 1)}M`, speed: 1.5 });
    if (dk.read_mb_s >= 5) pushLog('dma', 'NVMe → RAM', `Disk read burst: ${dk.read_mb_s.toFixed(1)} MB/s (${Math.round(dk.iops)} IOPS)`);
  } else if (dk.write_mb_s > 0.25) {
    glowNode('nvme', 'dma', 0.65);
    sendChain([{ edgeId: 'ram_bridge', dir: 1 }, { edgeId: 'bridge_nvme', dir: 1 }], { kind: 'dma', label: `${dk.write_mb_s.toFixed(dk.write_mb_s >= 10 ? 0 : 1)}M`, speed: 1.5 });
    if (dk.write_mb_s >= 5) pushLog('dma', 'RAM → NVMe', `Disk write burst: ${dk.write_mb_s.toFixed(1)} MB/s (${Math.round(dk.iops)} IOPS)`);
  }
  if (nt.rx_kb_s > 4 || nt.tx_kb_s > 4) {
    glowNode('nic', 'mem', 0.55);
    sendChain(nt.rx_kb_s >= nt.tx_kb_s ? [{ edgeId: 'bridge_nic', dir: -1 }, { edgeId: 'ram_bridge', dir: -1 }] : [{ edgeId: 'ram_bridge', dir: 1 }, { edgeId: 'bridge_nic', dir: 1 }], { kind: 'mem', label: nt.rx_kb_s >= nt.tx_kb_s ? 'RX' : 'TX', speed: 1.65 });
    if (nt.rx_kb_s > 512 || nt.tx_kb_s > 512) pushLog('mem', 'NIC ↔ RAM', `Network spike: ↓ ${fmtBytesRate(nt.rx_kb_s)} / ↑ ${fmtBytesRate(nt.tx_kb_s)}`);
  }
  if (d.cpu.irq_per_s > 2500) {
    glowNode('usb', 'irq', 0.45);
    sendChain([{ edgeId: 'bridge_usb', dir: -1 }, { edgeId: 'cpu_bridge', dir: -1 }], { kind: 'irq', label: 'IRQ', speed: 2.0 });
  }
  if (gpuPct > 5) {
    glowNode('gpu', 'draw', 0.6); state.displayPulse = Math.min(1, 0.25 + gpuPct / 100);
    sendChain([{ edgeId: 'cpu_bridge', dir: 1 }, { edgeId: 'bridge_gpu', dir: 1 }], { kind: 'draw', label: `${Math.round(gpuPct)}%`, speed: 1.45 });
  }
  if (d.gpu && d.gpu.mem_ctrl_pct != null && d.gpu.mem_ctrl_pct > 8) {
    sendChain([{ edgeId: 'ram_bridge', dir: 1 }, { edgeId: 'bridge_gpu', dir: 1 }], { kind: 'dma', label: `MC ${Math.round(d.gpu.mem_ctrl_pct)}%`, speed: 1.55 });
  }
  if (['gpu', 'process', 'scheduler', 'cpu', 'vrm', 'nvme1', 'nvme'].includes(state.selectedNode)) renderInspector();

  const now = performance.now();
  if (now - lastLiveCpuLogTs > 5000 && d.processes && d.processes.length) {
    lastLiveCpuLogTs = now;
    const top = d.processes[0];
    pushLog('job', 'OS', `Top job: ${top.name} (${top.cpu_pct.toFixed(1)}% CPU, ${top.mem_mb} MB) · IRQ ${fmtBigRate(d.cpu.irq_per_s)}`);
  }
}

export async function pollOnce(timeoutMs = 1500) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${agentBase}/api/metrics`, {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data || !data.cpu) return false;
    applyLiveTelemetry(data);
    return true;
  } catch {
    return false;
  } finally {
    if (tid) clearTimeout(tid);
  }
}

function stopStream() {
  if (eventSrc) { try { eventSrc.close(); } catch {} eventSrc = null; }
  if (fallbackTimer) { clearInterval(fallbackTimer); fallbackTimer = null; }
}

function startStream() {
  stopStream();
  if (typeof EventSource !== 'undefined') {
    try {
      eventSrc = new EventSource(`${agentBase}/api/stream`);
      eventSrc.onmessage = evt => {
        try { applyLiveTelemetry(JSON.parse(evt.data)); } catch {}
      };
      eventSrc.onerror = () => {
        if (state.liveMode) setConnBadge('reconnecting');
      };
      return;
    } catch {}
  }
  fallbackTimer = setInterval(() => {
    if (state.liveMode && state.playing && !document.hidden) pollOnce(1800);
  }, 850);
}

export async function initLiveBridge() {
  agentBase = resolveAgentBase();
  if (location.protocol === 'file:') {
    updateConnectModalContent('Opened as local file — run the agent or open http://127.0.0.1:8765/.');
    return false;
  }
  const ok = await pollOnce(agentBase === '' ? 1800 : 900);
  if (!ok) {
    const msg = agentBase === ''
      ? 'Local agent not responding yet. Click Retry after starting it.'
      : 'No local agent detected on 127.0.0.1:8765 (or browser blocked HTTPS→localhost). Running Simulation + browser specs.';
    updateConnectModalContent(msg);
    if (dom.btnConnect) dom.btnConnect.classList.remove('hidden');
    return false;
  }
  dom.btnSource.classList.remove('hidden');
  if (dom.btnConnect) dom.btnConnect.classList.add('hidden');
  updateConnectModalContent('Connected to local PC agent at 127.0.0.1:8765 (no telemetry leaves your PC).');
  setSourceMode(true);
  startStream();
  return true;
}
