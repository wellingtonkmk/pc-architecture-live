import { state, timers, glowNode, heatRam, setTimeoutOrTick } from './state.js';
import { pushHist } from './state.js';
import { pushLog } from './ui/inspector.js';

export function findFreeCore(highPriority = false) {
  return state.cores.find(c => c.stage === 'IDLE') || (highPriority ? state.cores[0] : null);
}

export function spawnPacket({ edgeId, dir = 1, kind = 'job', label = '', speed = 1.2, onArrive }) {
  if (state.packets.length > 38) state.packets.shift();
  state.edgePulse[edgeId] = 0.9;
  state.packets.push({ id: state.nextPacketId++, edgeId, dir, t: 0, kind, label, speed, onArrive });
}

export function sendChain(hops, opts) {
  if (!hops.length) { if (opts.onArrive) opts.onArrive(); return; }
  const [head, ...rest] = hops;
  spawnPacket({
    edgeId: head.edgeId, dir: head.dir, kind: opts.kind,
    label: rest.length === 0 ? opts.label : (opts.midLabel || opts.label),
    speed: opts.speed || 1.35,
    onArrive: () => rest.length === 0 ? (opts.onArrive && opts.onArrive()) : sendChain(rest, opts),
  });
}

export function updateJobProgress(job, stepText) { job.stepText = stepText; }
export function finishJob(job) {
  state.completedCount++;
  state.jobs = state.jobs.filter(j => j.id !== job.id);
  if (job.coreId !== null && state.cores[job.coreId]?.jobId === job.id) {
    Object.assign(state.cores[job.coreId], { stage: 'IDLE', jobId: null, label: '', timer: 0 });
  }
}

export function launchWorkload(type) {
  const id = state.nextJobId++;
  if (type === 'game' || type === 'load' || type === 'save' || type === 'compute') {
    const names = { game: `Game Frame #${id}`, load: `Read File #${id}`, save: `Save File #${id}`, compute: `Compile #${id}` };
    const kinds = { game: 'draw', load: 'dma', save: 'mem', compute: 'job' };
    const job = { id, type, name: names[type], kind: kinds[type], coreId: null, stepText: 'Queued' };
    state.jobs.push(job);
    state.queue.push(job);
    glowNode('scheduler', job.kind, 0.55);
    pushLog('job', 'OS', `${job.name} added to run queue`);
    return;
  }
  if (type === 'network') {
    const job = { id, type, name: `Net Packet #${id}`, kind: 'irq', coreId: null, stepText: 'NIC RX' };
    state.jobs.push(job);
    state.nicPkts++;
    state.deviceStates.nic = 'RX DMA';
    state.deviceTimers.nic = 1.1;
    glowNode('nic', 'mem', 0.75);
    pushLog('mem', 'NIC', `Packet #${id} arrived at network card`);
    sendChain([{ edgeId: 'bridge_nic', dir: -1 }, { edgeId: 'ram_bridge', dir: -1 }], {
      kind: 'dma', label: 'DMA RX', speed: 1.5,
      onArrive: () => {
        state.ramWrites++;
        heatRam('dma', 'dma', 2);
        glowNode('ram', 'dma', 0.65);
        updateJobProgress(job, 'IRQ → CPU');
        sendChain([{ edgeId: 'bridge_nic', dir: -1 }, { edgeId: 'cpu_bridge', dir: -1 }], {
          kind: 'irq', label: 'RX IRQ', speed: 1.85,
          onArrive: () => {
            state.irqCount++;
            const core = findFreeCore(true);
            job.coreId = core.id;
            Object.assign(core, { stage: 'EXEC', jobId: job.id, label: `NET #${id}`, kind: 'irq', timer: 0.8 });
            pushLog('irq', `NIC → C${core.id}`, `IRQ woke Core ${core.id} for packet #${id}`);
            sendChain([{ edgeId: 'cpu_ram', dir: 1 }, { edgeId: 'cpu_ram', dir: -1 }], {
              kind: 'mem', label: 'TCP', speed: 1.9,
              onArrive: () => { state.ramReads++; heatRam('app', 'mem', 1); finishJob(job); }
            });
          }
        });
      }
    });
    return;
  }
  if (type === 'input') {
    const job = { id, type, name: `Key/Mouse #${id}`, kind: 'irq', coreId: null, stepText: 'HID IRQ' };
    state.jobs.push(job);
    state.usbEvents++;
    state.deviceStates.usb = 'IRQ!';
    state.deviceTimers.usb = 0.75;
    glowNode('usb', 'irq', 0.75);
    pushLog('irq', 'USB', `Input event #${id} raised priority IRQ`);
    sendChain([{ edgeId: 'bridge_usb', dir: -1 }, { edgeId: 'cpu_bridge', dir: -1 }], {
      kind: 'irq', label: 'IRQ!', speed: 2.1,
      onArrive: () => {
        state.irqCount++;
        const core = findFreeCore(true);
        job.coreId = core.id;
        Object.assign(core, { stage: 'EXEC', jobId: job.id, label: `HID #${id}`, kind: 'irq', timer: 0.55 });
        sendChain([{ edgeId: 'cpu_bridge', dir: 1 }, { edgeId: 'bridge_gpu', dir: 1 }], {
          kind: 'draw', label: 'UI', speed: 1.9,
          onArrive: () => {
            state.displayPulse = 1.0;
            state.gpuLoad = Math.min(100, state.gpuLoad + 14);
            glowNode('gpu', 'draw', 0.55);
            finishJob(job);
          }
        });
      }
    });
  }
}

export function dispatchFromScheduler(job, core) {
  Object.assign(core, { stage: 'FETCH', jobId: job.id, label: `${job.type.toUpperCase()} #${job.id}`, kind: job.kind, timer: 0.9 });
  job.coreId = core.id;
  updateJobProgress(job, `Dispatch → C${core.id}`);
  spawnPacket({
    edgeId: 'sched_cpu', dir: 1, kind: 'job', label: `PID ${job.id}`, speed: 1.65,
    onArrive: () => {
      glowNode('cpu', job.kind, 0.65);
      core.stage = 'DECODE';
      if (job.type === 'compute') {
        if (Math.random() < 0.62) {
          state.cacheHits++;
          glowNode('cache', 'mem', 0.55);
          core.stage = 'EXEC';
          pushLog('mem', `C${core.id} → L3`, `Cache HIT for ${job.name}`);
          setTimeoutOrTick(() => finishJob(job), 0.55);
        } else {
          state.cacheMisses++;
          glowNode('cache', 'irq', 0.55);
          pushLog('mem', `C${core.id} → RAM`, `L3 MISS — fetching ${job.name} from DDR5`);
          sendChain([{ edgeId: 'cpu_ram', dir: 1 }, { edgeId: 'cpu_ram', dir: -1 }], {
            kind: 'mem', label: 'MISS', speed: 1.45,
            onArrive: () => { state.ramReads++; heatRam('app', 'mem', 2); core.stage = 'EXEC'; setTimeoutOrTick(() => finishJob(job), 0.4); }
          });
        }
      } else if (job.type === 'game') {
        core.stage = 'EXEC';
        core.timer = 1.3;
        state.cacheHits++;
        state.ramReads++;
        heatRam('app', 'mem', 1);
        sendChain([{ edgeId: 'cpu_bridge', dir: 1 }, { edgeId: 'bridge_gpu', dir: 1 }], {
          kind: 'draw', label: 'DRAW', speed: 1.35,
          onArrive: () => {
            sendChain([{ edgeId: 'ram_bridge', dir: 1 }, { edgeId: 'bridge_gpu', dir: 1 }], {
              kind: 'dma', label: 'TEX', speed: 1.45,
              onArrive: () => {
                heatRam('tex', 'draw', 2);
                state.vramUsedPct = Math.min(92, Math.max(26, state.vramUsedPct + (Math.random() * 8 - 2)));
                state.gpuLoad = Math.min(100, state.gpuLoad + 42);
                state.gpuFlash = 1.0;
                state.framesRendered++;
                state.displayPulse = 1.0;
                state.lastFrameTag = `F${state.framesRendered}`;
                pushLog('draw', 'GPU', `Rendered frame #${state.framesRendered}`);
                sendChain([{ edgeId: 'bridge_gpu', dir: -1 }, { edgeId: 'cpu_bridge', dir: -1 }], {
                  kind: 'irq', label: 'VSYNC', speed: 1.75,
                  onArrive: () => { state.irqCount++; finishJob(job); }
                });
              }
            });
          }
        });
      } else if (job.type === 'load') {
        core.stage = 'WAIT';
        core.timer = 1.5;
        sendChain([{ edgeId: 'cpu_bridge', dir: 1 }, { edgeId: 'bridge_nvme', dir: 1 }], {
          kind: 'job', label: 'READ', speed: 1.5,
          onArrive: () => {
            state.nvmeOps++;
            state.deviceStates.nvme = 'DMA RD';
            state.deviceTimers.nvme = 1.2;
            glowNode('nvme', 'dma', 0.75);
            sendChain([{ edgeId: 'bridge_nvme', dir: -1 }, { edgeId: 'ram_bridge', dir: -1 }], {
              kind: 'dma', label: '64KB', speed: 1.25,
              onArrive: () => {
                state.ramWrites += 2;
                heatRam('dma', 'dma', 3);
                pushLog('dma', 'NVMe → RAM', `DMA copied 64KB straight to RAM`);
                sendChain([{ edgeId: 'bridge_nvme', dir: -1 }, { edgeId: 'cpu_bridge', dir: -1 }], {
                  kind: 'irq', label: 'DONE', speed: 1.85,
                  onArrive: () => { state.irqCount++; core.stage = 'EXEC'; setTimeoutOrTick(() => finishJob(job), 0.35); }
                });
              }
            });
          }
        });
      } else if (job.type === 'save') {
        core.stage = 'EXEC';
        spawnPacket({
          edgeId: 'cpu_ram', dir: 1, kind: 'mem', label: 'DIRTY', speed: 1.6,
          onArrive: () => {
            state.ramWrites++;
            heatRam('app', 'mem', 2);
            sendChain([{ edgeId: 'cpu_bridge', dir: 1 }, { edgeId: 'bridge_nvme', dir: 1 }], {
              kind: 'job', label: 'WRITE', speed: 1.5,
              onArrive: () => {
                state.nvmeOps++;
                state.deviceStates.nvme = 'DMA WR';
                state.deviceTimers.nvme = 1.1;
                sendChain([{ edgeId: 'ram_bridge', dir: 1 }, { edgeId: 'bridge_nvme', dir: 1 }], {
                  kind: 'dma', label: '32KB', speed: 1.3,
                  onArrive: () => {
                    pushLog('dma', 'RAM → NVMe', `Flushed 32KB via DMA (${job.name})`);
                    sendChain([{ edgeId: 'bridge_nvme', dir: -1 }, { edgeId: 'cpu_bridge', dir: -1 }], {
                      kind: 'irq', label: 'ACK', speed: 1.9,
                      onArrive: () => { state.irqCount++; finishJob(job); }
                    });
                  }
                });
              }
            });
          }
        });
      }
    }
  });
}

export function stepSim(dt) {
  state.simTime += dt;
  for (let i = timers.length - 1; i >= 0; i--) {
    timers[i].left -= dt;
    if (timers[i].left <= 0) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
  }
  if (!state.liveMode && state.autoTraffic) {
    state.autoTimer -= dt;
    if (state.autoTimer <= 0 && state.packets.length < 16 && state.jobs.length < 6) {
      const pool = ['game', 'load', 'network', 'compute', 'save', 'input'];
      launchWorkload(pool[Math.floor(Math.random() * pool.length)]);
      state.autoTimer = 1.7 + Math.random() * 1.4;
    }
  }
  if (!state.liveMode && state.queue.length > 0) {
    const freeCore = findFreeCore(false);
    if (freeCore) dispatchFromScheduler(state.queue.shift(), freeCore);
  }
  for (let i = state.packets.length - 1; i >= 0; i--) {
    const p = state.packets[i];
    state.edgePulse[p.edgeId] = Math.max(state.edgePulse[p.edgeId] || 0, 0.7);
    p.t += dt * p.speed;
    if (p.t >= 1) { state.packets.splice(i, 1); if (p.onArrive) p.onArrive(); }
  }
  for (const k of Object.keys(state.nodeGlow)) {
    state.nodeGlow[k].ttl -= dt;
    if (state.nodeGlow[k].ttl <= 0) delete state.nodeGlow[k];
  }
  for (const k of Object.keys(state.edgePulse)) {
    state.edgePulse[k] -= dt * 1.6;
    if (state.edgePulse[k] <= 0) delete state.edgePulse[k];
  }

  let activePages = 0;
  state.ramCells.forEach(c => {
    if (c.role !== 'free') activePages++;
    if (c.heat > 0) c.heat = Math.max(0, c.heat - dt * 1.25);
  });
  if (!state.liveMode) {
    state.cores.forEach(c => {
      if (c.stage !== 'IDLE') { c.busyHist = Math.min(1, c.busyHist + dt * 2.5); c.timer = Math.max(0, c.timer - dt); }
      else { c.busyHist = Math.max(0, c.busyHist - dt * 1.4); }
    });
    if (activePages > 19) {
      const idx = state.ramCells.findIndex(c => c.role === 'dma');
      if (idx >= 0) state.ramCells[idx].role = 'free';
    }
    state.ramUsedPct = Math.round((activePages / state.ramCells.length) * 100);
    state.gpuLoad = Math.max(0, state.gpuLoad - dt * 26);

    state.simHistTimer += dt;
    if (state.simHistTimer >= 0.7) {
      state.simHistTimer = 0;
      const busy = state.cores.reduce((s, c) => s + (c.stage !== 'IDLE' ? 100 : c.busyHist * 40), 0) / state.cores.length;
      pushHist('cpu', Math.min(100, busy));
      pushHist('ram', state.ramUsedPct);
      pushHist('gpu', state.gpuLoad);
      pushHist('disk', state.deviceStates.nvme !== 'IDLE' ? 6.5 : 0.3);
      pushHist('net', state.deviceStates.nic !== 'IDLE' ? 92 : 4);
      pushHist('irq', state.deviceStates.usb === 'IRQ!' ? 4200 : 1100);
    }
  }

  ['nvme', 'nic', 'usb'].forEach(dev => {
    if (state.deviceTimers[dev] > 0) {
      state.deviceTimers[dev] -= dt;
      if (state.deviceTimers[dev] <= 0 && !state.liveMode) state.deviceStates[dev] = dev === 'usb' ? 'READY' : 'IDLE';
    }
  });

  state.gpuFlash = Math.max(0, state.gpuFlash - dt * 1.8);
  state.displayPulse = Math.max(0, state.displayPulse - dt * 2.2);
  state.displayPhase += dt * (0.45 + (state.gpuLoad / 100) * 2.1);
  for (let i = 0; i < state.shaderCells.length; i++) {
    const thresh = state.liveMode ? (state.gpuLoad / 100) : (state.gpuFlash > 0.25 ? 0.65 : 0);
    if (thresh > 0.06 && Math.random() < dt * (6 + thresh * 16)) {
      state.shaderCells[i] = Math.min(1, 0.3 + thresh * 0.7 * Math.random() + 0.25);
    } else {
      state.shaderCells[i] = Math.max(0, state.shaderCells[i] - dt * 1.8);
    }
  }
}
