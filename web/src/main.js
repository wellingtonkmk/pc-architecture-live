import { dom, nodeEls, moboNodeEls, moboFilterBtns, deepTabBtns, initStaticCells } from './dom.js';
import { WALKTHROUGHS } from './config.js';
import { state } from './state.js';
import { readTheme } from './theme.js';
import { markGeometryDirty, recomputeGeometry, drawBuses, drawDisplay } from './views/diagram.js';
import { drawMobo } from './views/mobo.js';
import { renderDeepActions, runDeepAction, stepDeep, drawDeepDive } from './views/deep.js';
import { renderInspector, renderLog } from './ui/inspector.js';
import { setLayoutMode, applyWalkthroughStep } from './ui/walkthrough.js';
import { makeRecordFrame, updateReplayBar, exportRecording } from './ui/replay.js';
import { renderUI } from './ui/render.js';
import { renderDevicePanel, openConnectModal, closeConnectModal, updateConnectModalContent } from './ui/connect.js';
import { detectBrowserDevice, measureRefreshHz } from './deviceInfo.js';
import { launchWorkload, stepSim } from './engine.js';
import { drawAllSparks } from './sparks.js';
import { initLiveBridge, setSourceMode } from './live.js';

// Build static RAM & Shader grids once
initStaticCells(state.ramCells, state.shaderCells);

// ===== Event Wiring =====
dom.btnPlay.addEventListener('click', () => {
  state.playing = !state.playing;
  dom.playIcon.textContent = state.playing ? '❚❚' : '▶';
  dom.playLabel.textContent = state.playing ? 'Pause' : 'Play';
  dom.btnStep.disabled = state.playing;
});
dom.btnStep.disabled = state.playing;
dom.btnStep.addEventListener('click', () => {
  if (!state.playing) {
    stepSim(0.18);
    if (state.layoutMode === 'deep') { stepDeep(0.25); drawDeepDive(); }
    else if (state.layoutMode === 'mobo') drawMobo();
    else { renderUI(); drawBuses(); drawDisplay(); drawAllSparks(); }
  }
});
dom.speedSlider.addEventListener('input', () => {
  state.speed = parseFloat(dom.speedSlider.value);
  dom.speedVal.textContent = `${state.speed.toFixed(1)}x`;
});
dom.btnAuto.addEventListener('click', () => {
  state.autoTraffic = !state.autoTraffic;
  dom.btnAuto.textContent = `Auto: ${state.autoTraffic ? 'ON' : 'OFF'}`;
  dom.btnAuto.style.borderColor = state.autoTraffic ? 'var(--primary)' : 'var(--border)';
  dom.btnAuto.style.color = state.autoTraffic ? 'var(--primary)' : 'var(--muted-foreground)';
});
dom.btnLayout.addEventListener('click', () => {
  const next = state.layoutMode === 'diagram' ? 'mobo' : (state.layoutMode === 'mobo' ? 'deep' : 'diagram');
  setLayoutMode(next);
});
moboFilterBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    state.moboBusFilter = btn.getAttribute('data-bus-filter');
    moboFilterBtns.forEach(b => b.classList.toggle('is-active', b === btn));
    drawMobo();
  });
});
deepTabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    state.deepTab = btn.getAttribute('data-deep-tab');
    deepTabBtns.forEach(b => b.classList.toggle('is-active', b === btn));
    renderDeepActions();
    drawDeepDive();
  });
});

// Walkthrough ("Trace One Event") controls
const wtBtns = Array.from(document.querySelectorAll('[data-wt]'));
dom.btnWalkthrough.addEventListener('click', () => {
  state.wt.active = !state.wt.active;
  dom.walkthroughBar.classList.toggle('hidden', !state.wt.active);
  if (state.wt.active) applyWalkthroughStep();
});
wtBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    state.wt.scenario = btn.getAttribute('data-wt');
    state.wt.step = 0;
    wtBtns.forEach(b => b.classList.toggle('is-active', b === btn));
    applyWalkthroughStep();
  });
});
dom.wtPrev.addEventListener('click', () => { state.wt.step--; applyWalkthroughStep(); });
dom.wtNext.addEventListener('click', () => {
  const len = (WALKTHROUGHS[state.wt.scenario] || []).length;
  state.wt.step = state.wt.step >= len - 1 ? 0 : state.wt.step + 1;
  applyWalkthroughStep();
});
dom.wtClose.addEventListener('click', () => {
  state.wt.active = false;
  dom.walkthroughBar.classList.add('hidden');
});

// Record & Replay controls
dom.btnRecord.addEventListener('click', () => {
  if (state.rec.recording) {
    state.rec.recording = false;
    state.rec.index = Math.max(0, state.rec.frames.length - 1);
  } else {
    state.rec.frames = [makeRecordFrame()];
    state.rec.index = 0;
    state.rec.recording = true;
    state.rec.replaying = false;
    state.rec.lastRecTs = performance.now();
  }
  updateReplayBar();
});
dom.replayScrubber.addEventListener('input', e => {
  const idx = Number(e.target.value);
  const f = state.rec.frames[idx];
  if (!f) return;
  state.rec.replaying = true;
  state.rec.index = idx;
  if (f.raw && state.liveMode) {
    state.liveData = f.raw;
  } else {
    state.ramUsedPct = f.ram_pct;
    state.gpuLoad = f.gpu_pct;
  }
  dom.kpiCpu.textContent = `${Math.round(f.cpu_pct)}%`;
  dom.kpiRam.textContent = `${Math.round(f.ram_pct)}%`;
  dom.kpiGpu.textContent = `${Math.round(f.gpu_pct)}%`;
  updateReplayBar();
  if (state.layoutMode === 'deep') drawDeepDive();
  else if (state.layoutMode === 'mobo') drawMobo();
  else renderUI();
});
dom.btnExportJson.addEventListener('click', () => exportRecording('json'));
dom.btnExportCsv.addEventListener('click', () => exportRecording('csv'));
dom.btnReplayClose.addEventListener('click', () => {
  state.rec.recording = false; state.rec.replaying = false; state.rec.frames = []; state.rec.index = 0;
  dom.btnRecord.textContent = '● Record';
  updateReplayBar();
});
dom.deepActions.addEventListener('click', e => {
  const btn = e.target.closest('[data-deep-act]');
  if (btn) runDeepAction(btn.getAttribute('data-deep-act'));
});
dom.deepCanvas.addEventListener('click', e => {
  const r = dom.deepCanvas.getBoundingClientRect();
  const lx = ((e.clientX - r.left) / r.width) * 960;
  const ly = ((e.clientY - r.top) / r.height) * 540;
  for (let i = state.deepHits.length - 1; i >= 0; i--) {
    const h = state.deepHits[i];
    if (lx >= h.x && lx <= h.x + h.w && ly >= h.y && ly <= h.y + h.h) {
      state.selectedNode = h.node;
      renderInspector();
      return;
    }
  }
});
dom.btnView.addEventListener('click', () => {
  state.busMode = !state.busMode;
  dom.btnView.textContent = `Mode: ${state.busMode ? 'Bus Level' : 'Guided'}`;
  dom.busHint.textContent = state.layoutMode === 'mobo'
    ? 'ATX Topology: Dual-Ch DDR5 · CPU PCIe · DMI ↔ PCH'
    : (state.busMode ? 'Protocols: DDR5 · PCIe Gen4/5 · DMA · IRQ' : 'Paths: DDR5 · PCIe x16 · DMA · IRQ');
  if (state.layoutMode === 'mobo') drawMobo(); else drawBuses();
});
dom.btnSource.addEventListener('click', () => setSourceMode(!state.liveMode));
dom.btnReset.addEventListener('click', () => {
  if (state.liveMode) {
    state.log = []; renderLog();
    state.hist.cpu.fill(0); state.hist.ram.fill(0); state.hist.gpu.fill(0);
    state.hist.disk.fill(0); state.hist.net.fill(0); state.hist.irq.fill(0);
    return;
  }
  state.queue = []; state.jobs = []; state.packets = [];
  state.completedCount = 0; state.cacheHits = 0; state.cacheMisses = 0;
  state.irqCount = 0; state.frameCount = 0; state.ramUsedPct = 38; state.gpuLoad = 0;
  state.cores.forEach(c => { c.stage = 'IDLE'; c.jobId = null; c.label = ''; c.timer = 0; c.busyHist = 0; });
  state.deviceStates = { nvme: 'IDLE', nic: 'IDLE', usb: 'READY' };
  state.deviceTimers = { nvme: 0, nic: 0, usb: 0 };
  state.log = []; renderLog();
  launchWorkload('game');
});
dom.btnClearLog.addEventListener('click', () => { state.log = []; renderLog(); });
dom.diskSelect.addEventListener('change', () => { state.selectedDisk = dom.diskSelect.value; renderUI(); });
dom.nicSelect.addEventListener('change', () => { state.selectedNic = dom.nicSelect.value; renderUI(); });

// Connect Local Agent Modal wiring
if (dom.btnConnect) dom.btnConnect.addEventListener('click', () => openConnectModal());
if (dom.connectClose) dom.connectClose.addEventListener('click', () => closeConnectModal());
if (dom.connectModal) {
  dom.connectModal.addEventListener('click', e => {
    if (e.target === dom.connectModal) closeConnectModal();
  });
}
if (dom.connectRetry) {
  dom.connectRetry.addEventListener('click', async () => {
    updateConnectModalContent('Checking http://127.0.0.1:8765/api/metrics …');
    const ok = await initLiveBridge();
    if (ok) closeConnectModal();
  });
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeConnectModal();
});

// Workload launcher
document.querySelectorAll('[data-workload]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (state.liveMode) setSourceMode(false);
    launchWorkload(btn.getAttribute('data-workload'));
    renderUI();
  });
});

// Clickable hardware cards (Diagram & Motherboard)
nodeEls.forEach(el => {
  el.addEventListener('click', e => {
    if (e.target.closest('select')) return;
    e.stopPropagation();
    const id = el.getAttribute('data-node');
    if (id) { state.selectedNode = id; renderInspector(); }
  });
});
moboNodeEls.forEach(el => {
  el.addEventListener('click', e => {
    e.stopPropagation();
    const id = el.getAttribute('data-mobo-node');
    if (id) { state.selectedNode = id; renderInspector(); }
  });
});

// Clickable live process pills (delegated)
dom.jobQueueList.addEventListener('click', e => {
  const pill = e.target.closest('[data-pid]');
  if (!pill || !state.liveMode) return;
  e.stopPropagation();
  state.selectedPid = Number(pill.getAttribute('data-pid'));
  state.selectedNode = 'process';
  renderInspector();
});

window.addEventListener('resize', () => {
  markGeometryDirty();
  if (state.layoutMode === 'deep') drawDeepDive();
  else if (state.layoutMode === 'mobo') drawMobo();
  else { recomputeGeometry(); drawBuses(); drawAllSparks(); }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { lastTs = performance.now(); markGeometryDirty(); }
});

// ===== Main Loop =====
let lastTs = performance.now();
let uiAcc = 0;
let sparkAcc = 0;
function frame(ts) {
  const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
  lastTs = ts;
  if (!document.hidden) {
    if (state.playing) {
      stepSim(dt * state.speed);
      if (state.layoutMode === 'deep') stepDeep(dt * state.speed);
      if (state.rec.recording && ts - state.rec.lastRecTs >= 1000) {
        state.rec.lastRecTs = ts;
        state.rec.frames.push(makeRecordFrame());
        if (state.rec.frames.length >= 60) {
          state.rec.recording = false;
          state.rec.index = state.rec.frames.length - 1;
        } else {
          state.rec.index = state.rec.frames.length - 1;
        }
        updateReplayBar();
      }
    }
    if (state.layoutMode === 'deep') {
      drawDeepDive();
    } else if (state.layoutMode === 'mobo') {
      drawMobo();
    } else {
      drawBuses();
      drawDisplay();
    }
    uiAcc += dt;
    if (uiAcc >= 0.12) {
      uiAcc = 0;
      if (!state.rec.replaying) renderUI();
    }
    sparkAcc += dt;
    if (sparkAcc >= 0.35 && state.layoutMode === 'diagram') { sparkAcc = 0; drawAllSparks(); }
  }
  requestAnimationFrame(frame);
}

// Register offline PWA Service Worker on HTTPS or localhost
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(location.hostname))) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Initial boot
readTheme();
renderInspector();
renderLog();
renderDeepActions();
launchWorkload('game');
recomputeGeometry();
renderUI();
drawAllSparks();
requestAnimationFrame(frame);

detectBrowserDevice().then(async info => {
  renderDevicePanel(info);
  const hz = await measureRefreshHz();
  if (hz) { info.hz = hz; renderDevicePanel(info); }
});

initLiveBridge();
