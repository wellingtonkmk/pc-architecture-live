import { dom, coreEls, ramEls, shaderEls, nodeEls } from '../dom.js';
import { EDGES } from '../config.js';
import { state, sig, getSelectedDisk, getSelectedNic } from '../state.js';
import { theme } from '../theme.js';
import { colorForKind, badgeForKind, esc, fmtBytesRate, fmtBigRate } from '../helpers.js';
import { markGeometryDirty } from '../views/diagram.js';

export function renderCoreGrid(coresData) {
  if (dom.cpuCores.childElementCount !== coresData.length) {
    dom.cpuCores.innerHTML = '';
    dom.cpuCores.className = `grid ${coresData.length <= 8 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3 sm:grid-cols-6'} gap-2`;
    coreEls.length = 0;
    coresData.forEach(c => {
      const div = document.createElement('div');
      div.className = 'rounded-md border border-[var(--border)] bg-[var(--card)] p-2 flex flex-col gap-1 min-w-0';
      div.innerHTML = `
        <div class="flex items-center justify-between text-xs">
          <span class="font-mono font-semibold">${esc(c.name)}</span>
          <span data-role="stage" class="font-mono text-[var(--muted-foreground)]">IDLE</span>
        </div>
        <div data-role="job" class="text-xs truncate text-[var(--muted-foreground)]">—</div>
        <div class="w-full h-1 rounded-full bg-[var(--background)] overflow-hidden">
          <div data-role="bar" class="h-full" style="width: 0%; background: var(--primary);"></div>
        </div>
      `;
      dom.cpuCores.appendChild(div);
      coreEls.push({ root: div, stage: div.querySelector('[data-role="stage"]'), job: div.querySelector('[data-role="job"]'), bar: div.querySelector('[data-role="bar"]') });
    });
    markGeometryDirty();
  }
  coresData.forEach((c, i) => {
    const ui = coreEls[i];
    ui.stage.textContent = c.stage;
    ui.stage.style.color = c.active ? colorForKind(c.kind) : theme.muted;
    ui.job.textContent = c.label;
    ui.job.style.color = c.active ? theme.fg : theme.muted;
    ui.bar.style.background = colorForKind(c.kind);
    ui.bar.style.width = `${c.pct}%`;
    ui.root.style.borderColor = c.active ? colorForKind(c.kind) : theme.border;
  });
}

export function syncSelectOptions(selectEl, items, sigKey, allLabel, currentVal) {
  const names = items.map(x => x.name);
  const nextSig = names.join('|');
  if (sig[sigKey] !== nextSig) {
    sig[sigKey] = nextSig;
    const show = names.length > 1;
    selectEl.classList.toggle('hidden', !show);
    if (show) {
      selectEl.innerHTML = `<option value="__all__">${allLabel}</option>` + names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
      if ([...selectEl.options].some(o => o.value === currentVal)) selectEl.value = currentVal;
      else selectEl.value = '__all__';
      markGeometryDirty();
    }
  }
}

export function renderUI() {
  nodeEls.forEach(el => {
    const g = state.nodeGlow[el.getAttribute('data-node')];
    el.classList.remove('is-active-job', 'is-active-mem', 'is-active-draw', 'is-active-dma', 'is-active-irq');
    if (g) el.classList.add(`is-active-${g.kind}`);
  });

  if (state.liveMode && state.liveData) {
    const d = state.liveData;
    const procs = d.processes || [];
    dom.statQueue.textContent = `${procs.length} top apps`;

    const qSig = procs.map(p => `${p.pid}:${p.cpu_pct}:${p.io_read_kb_s}:${p.io_write_kb_s}:${state.selectedPid === p.pid}`).join('|');
    if (sig.queue !== qSig) {
      sig.queue = qSig;
      dom.jobQueueList.innerHTML = !procs.length
        ? `<span class="text-xs text-[var(--muted-foreground)] italic">Sampling Windows processes…</span>`
        : procs.slice(0, 6).map(p => {
            const hot = p.cpu_pct >= 5;
            const picked = state.selectedNode === 'process' && state.selectedPid === p.pid;
            const ioNote = (p.io_read_kb_s + p.io_write_kb_s) >= 256 ? ` · IO ${fmtBytesRate(p.io_read_kb_s + p.io_write_kb_s)}` : '';
            return `<button type="button" data-pid="${p.pid}" class="proc-pill text-xs font-mono px-2 py-0.5 rounded border border-[var(--border)] ${hot ? 'bus-badge-job' : 'bg-[var(--card)] text-[var(--foreground)]'} ${picked ? 'is-picked' : ''}" title="PID ${p.pid} · ${p.mem_mb} MB RAM${esc(ioNote)}">${esc(p.name)} ${p.cpu_pct.toFixed(1)}%</button>`;
          }).join('');
      markGeometryDirty();
    }

    dom.statCompleted.textContent = d.hostname || 'Windows 11';
    dom.kpiCpu.textContent = `${Math.round(d.cpu.overall_pct)}%`;
    dom.kpiRam.textContent = `${Math.round(d.ram.used_pct)}%`;
    dom.kpiGpu.textContent = d.gpu && d.gpu.available ? `${Math.round(d.gpu.util_pct)}%` : 'N/A';

    const aSig = `${d.cpu.ctx_per_s}|${d.cpu.syscalls_per_s}`;
    if (sig.active !== aSig) {
      sig.active = aSig;
      dom.activeJobsStrip.innerHTML = `
        <div class="flex items-center justify-between gap-2 rounded bg-[var(--card)] border border-[var(--border)] px-2 py-1">
          <span class="text-[var(--muted-foreground)]">Context switches</span>
          <span class="font-mono">${fmtBigRate(d.cpu.ctx_per_s)}</span>
        </div>
        <div class="flex items-center justify-between gap-2 rounded bg-[var(--card)] border border-[var(--border)] px-2 py-1">
          <span class="text-[var(--muted-foreground)]">Syscalls</span>
          <span class="font-mono">${fmtBigRate(d.cpu.syscalls_per_s)}</span>
        </div>
      `;
    }

    const perCore = d.cpu.per_core || [];
    dom.cpuTitle.textContent = `Processor (${d.cpu.core_count} Logical Cores)`;
    let coreItems = [];
    if (perCore.length <= 12) {
      coreItems = perCore.map((pct, i) => ({ name: `C${i}`, pct: Math.round(pct), active: pct >= 8, stage: pct >= 60 ? 'BUSY' : pct >= 12 ? 'EXEC' : 'IDLE', kind: pct >= 70 ? 'irq' : 'job', label: `${pct.toFixed(0)}% load` }));
    } else {
      const gs = Math.ceil(perCore.length / 12);
      for (let i = 0; i < perCore.length; i += gs) {
        const slice = perCore.slice(i, i + gs);
        const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
        coreItems.push({ name: `C${i}-${Math.min(perCore.length - 1, i + gs - 1)}`, pct: Math.round(avg), active: avg >= 8, stage: avg >= 60 ? 'BUSY' : avg >= 12 ? 'EXEC' : 'IDLE', kind: avg >= 70 ? 'irq' : 'job', label: `${avg.toFixed(0)}% avg` });
      }
    }
    renderCoreGrid(coreItems);
    dom.statIpc.textContent = d.cpu.freq_ghz ? `${d.cpu.freq_ghz.toFixed(2)} GHz` : `${Math.round(d.cpu.overall_pct)}%`;
    dom.statIrqs.textContent = `${fmtBigRate(d.cpu.irq_per_s)} IRQ`;

    dom.cacheHit.textContent = 'Hardware';
    dom.cacheMiss.textContent = 'private';
    dom.cacheRate.textContent = 'OS N/A';

    // Elevation & hardware sensor badges + CPU sensor/DPC strip
    const acc = d.access || null;
    if (acc) {
      dom.adminBadge.classList.remove('hidden');
      dom.adminBadge.textContent = acc.is_admin ? 'Admin' : 'Standard';
      dom.adminBadge.style.borderColor = acc.is_admin ? theme.dma : theme.border;
      dom.adminBadge.style.color = acc.is_admin ? theme.dma : theme.muted;
      dom.adminBadge.title = acc.is_admin
        ? 'Elevated Administrator session (full process Disk I/O & PresentMon ETW enabled)'
        : `Standard user${acc.io_access_denied ? ` — ${acc.io_access_denied} processes restrict Disk I/O counters` : ''}`;
    } else {
      dom.adminBadge.classList.add('hidden');
    }

    const sn = d.sensors && d.sensors.available ? d.sensors : null;
    const etw = d.etw || null;
    if (sn) {
      const sBits = [sn.source === 'hwinfo-csv' ? 'HWiNFO' : 'LHM'];
      if (sn.cpu_temp_c != null) sBits.push(`${Math.round(sn.cpu_temp_c)}°C`);
      if (sn.cpu_power_w != null) sBits.push(`${Math.round(sn.cpu_power_w)}W`);
      dom.sensorBadge.classList.remove('hidden');
      dom.sensorBadge.textContent = sBits.join(' · ');
      dom.sensorBadge.title = 'Live hardware sensors from LibreHardwareMonitor / HWiNFO64';
    } else {
      dom.sensorBadge.classList.add('hidden');
    }

    const cpuBits = [];
    if (sn && sn.cpu_temp_c != null) cpuBits.push(`<span>CPU ${sn.cpu_temp_c.toFixed(1)}°C</span>`);
    if (sn && sn.cpu_power_w != null) cpuBits.push(`<span>${sn.cpu_power_w.toFixed(1)}W</span>`);
    if (sn && sn.vrm_temp_c != null) cpuBits.push(`<span>VRM ${Math.round(sn.vrm_temp_c)}°C</span>`);
    if (sn && sn.fan_rpms && sn.fan_rpms.length) cpuBits.push(`<span>Fan ${sn.fan_rpms[0].rpm} RPM</span>`);
    if (etw && etw.dpc_pct != null) cpuBits.push(`<span>DPC ${etw.dpc_pct.toFixed(2)}%</span>`);
    if (etw && etw.isr_pct != null) cpuBits.push(`<span>ISR ${etw.isr_pct.toFixed(2)}%</span>`);
    if (cpuBits.length) {
      dom.cpuSensorStrip.classList.remove('hidden');
      const cSig = cpuBits.join('');
      if (sig.cpuMeta !== cSig) { sig.cpuMeta = cSig; dom.cpuSensorStrip.innerHTML = cSig; }
    } else {
      dom.cpuSensorStrip.classList.add('hidden');
    }

    dom.statRamGb.textContent = `${d.ram.used_gb.toFixed(1)} / ${d.ram.total_gb.toFixed(0)} GB`;
    dom.ramBar.style.width = `${Math.round(d.ram.used_pct)}%`;
    dom.statRamOps.textContent = `${Math.round(d.ram.used_pct)}% used`;
    const filled = Math.round((d.ram.used_pct / 100) * state.ramCells.length);
    state.ramCells.forEach((cell, i) => {
      const el = ramEls[i];
      if (cell.heat > 0.08) {
        const c = colorForKind(cell.heatKind);
        el.style.background = `color-mix(in srgb, ${c} ${Math.round(28 + cell.heat * 55)}%, transparent)`;
        el.style.borderColor = c;
      } else if (i < filled) {
        el.style.background = i < 4 ? 'color-mix(in srgb, var(--primary) 22%, transparent)' : 'color-mix(in srgb, var(--chart-2) 22%, transparent)';
        el.style.borderColor = 'var(--border)';
      } else {
        el.style.background = 'var(--card)';
        el.style.borderColor = 'var(--border)';
      }
    });

    const g = d.gpu || {};
    const gLoad = g.available ? Math.round(g.util_pct) : 0;
    dom.gpuTitle.textContent = g.name || 'Graphics Card (PCIe)';
    dom.statGpuLoad.textContent = g.available ? `${gLoad}%` : 'N/A';
    const pill = [];
    if (etw && etw.fps != null) pill.push(`${Math.round(etw.fps)} FPS`);
    if (g.temp_c != null) pill.push(`${Math.round(g.temp_c)}°C`);
    if (g.power_w != null) pill.push(`${Math.round(g.power_w)}W`);
    dom.statFps.textContent = pill.length ? pill.join(' · ') : (g.available ? g.source : 'No sensor');

    const gpuEdge = EDGES.find(e => e.id === 'bridge_gpu');
    if (g.pcie_label) {
      dom.busPcie16.textContent = `${g.pcie_label} → GPU`;
      if (gpuEdge) gpuEdge.labelBus = g.pcie_label;
    } else {
      dom.busPcie16.textContent = 'PCIe → GPU';
    }

    const bits = [];
    if (g.pcie_label) bits.push(`<span>${esc(g.pcie_label)}</span>`);
    if (etw && etw.fps != null) bits.push(`<span>${etw.frame_time_ms.toFixed(1)}ms${etw.low_1pct_fps != null ? ` · 1% ${Math.round(etw.low_1pct_fps)}` : ''}</span>`);
    else if (etw && etw.presentmon_status === 'requires_admin') bits.push(`<span class="px-1 rounded bus-badge-irq">PM: Admin</span>`);
    if (g.mem_ctrl_pct != null) bits.push(`<span>MC ${Math.round(g.mem_ctrl_pct)}%</span>`);
    if (g.clock_gpu_mhz != null) bits.push(`<span>${g.clock_gpu_mhz}MHz${g.pstate ? `·${esc(g.pstate)}` : ''}</span>`);
    if (g.fan_pct != null) bits.push(`<span>Fan ${Math.round(g.fan_pct)}%</span>`);
    if (g.video_encode_pct != null && g.video_encode_pct > 0) bits.push(`<span>Enc ${Math.round(g.video_encode_pct)}%</span>`);
    if (g.video_decode_pct != null && g.video_decode_pct > 0) bits.push(`<span>Dec ${Math.round(g.video_decode_pct)}%</span>`);
    if (g.throttles && g.throttles.length) bits.push(`<span class="px-1 rounded bus-badge-err">${esc(g.throttles[0])}</span>`);
    const mSig = bits.join('');
    if (sig.gpuMeta !== mSig) {
      sig.gpuMeta = mSig;
      dom.gpuMetaStrip.innerHTML = mSig || '<span>Receives draw calls from CPU + textures from RAM</span>';
    }

    if (g.vram_used_gb != null && g.vram_total_gb) {
      const vPct = Math.round((g.vram_used_gb / g.vram_total_gb) * 100);
      dom.statVram.textContent = `${g.vram_used_gb.toFixed(1)} / ${g.vram_total_gb.toFixed(1)} GB`;
      dom.vramBar.style.width = `${Math.min(100, vPct)}%`;
      dom.vramBar.style.background = vPct >= 94 ? theme.err : vPct >= 85 ? theme.irq : theme.draw;
      dom.vramLabel.textContent = vPct >= 85 ? `VRAM (${vPct}%!)` : 'VRAM';
      dom.vramLabel.style.color = vPct >= 94 ? theme.err : vPct >= 85 ? theme.irq : theme.muted;
    } else if (g.vram_used_gb != null) {
      dom.statVram.textContent = `${g.vram_used_gb.toFixed(1)} GB used`;
      dom.vramBar.style.width = `${Math.min(100, Math.round(g.vram_used_gb * 12))}%`;
      dom.vramBar.style.background = theme.draw;
      dom.vramLabel.textContent = 'VRAM';
      dom.vramLabel.style.color = theme.muted;
    } else {
      dom.statVram.textContent = 'OS N/A';
      dom.vramBar.style.width = '0%';
      dom.vramLabel.textContent = 'VRAM';
      dom.vramLabel.style.color = theme.muted;
    }
    dom.displayStatus.textContent = g.available && gLoad > 20 ? 'ACTIVE' : 'LIVE';
    dom.displayStatus.style.color = g.available && gLoad > 20 ? theme.draw : theme.muted;
    state.shaderCells.forEach((v, i) => {
      shaderEls[i].style.background = v > 0.08 ? `color-mix(in srgb, var(--chart-3) ${Math.round(25 + v * 70)}%, transparent)` : 'var(--background)';
    });

    // Per-disk & Per-NIC selectors + readouts
    syncSelectOptions(dom.diskSelect, d.disk.devices || [], 'diskOpts', 'All Drives', state.selectedDisk);
    syncSelectOptions(dom.nicSelect, d.net.interfaces || [], 'nicOpts', 'All Interfaces', state.selectedNic);
    const dk = getSelectedDisk(d);
    const nt = getSelectedNic(d);
    const ssdT = sn && sn.ssd_temp_c != null ? ` · ${Math.round(sn.ssd_temp_c)}°C` : '';
    dom.nvmeMetricLabel.textContent = `R ${dk.read_mb_s.toFixed(1)} / W ${dk.write_mb_s.toFixed(1)}${ssdT}`;
    dom.statNvme.textContent = `${Math.round(dk.iops)} IOPS`;
    dom.stateNvme.textContent = (dk.read_mb_s + dk.write_mb_s) > 0.5 ? 'DMA' : 'IDLE';
    dom.nicMetricLabel.textContent = `↓ ${fmtBytesRate(nt.rx_kb_s)} ↑ ${fmtBytesRate(nt.tx_kb_s)}`;
    dom.statNic.textContent = `${Math.round(nt.pps)} pkt/s`;
    dom.stateNic.textContent = nt.pps > 5 ? 'RX/TX' : 'IDLE';
    dom.usbMetricLabel.textContent = 'Interrupts';
    dom.statUsb.textContent = fmtBigRate(d.cpu.irq_per_s);
    dom.stateUsb.textContent = d.cpu.irq_per_s > 2000 ? 'BUSY' : 'READY';
    return;
  }

  // ===== Simulation Mode UI =====
  dom.adminBadge.classList.add('hidden');
  dom.sensorBadge.classList.add('hidden');
  dom.cpuSensorStrip.classList.add('hidden');
  sig.cpuMeta = '';
  dom.diskSelect.classList.add('hidden');
  dom.nicSelect.classList.add('hidden');
  sig.diskOpts = ''; sig.nicOpts = '';
  dom.cpuTitle.textContent = 'Processor (4 Cores)';
  dom.gpuTitle.textContent = 'Graphics Card (PCIe x16)';
  dom.busPcie16.textContent = 'PCIe x16 → GPU';
  const simGpuEdge = EDGES.find(e => e.id === 'bridge_gpu');
  if (simGpuEdge) simGpuEdge.labelBus = 'PCIe x16';
  if (sig.gpuMeta !== '__sim__') {
    sig.gpuMeta = '__sim__';
    dom.gpuMetaStrip.innerHTML = '<span>Receives draw calls from CPU + textures from RAM</span>';
  }
  dom.vramLabel.textContent = 'VRAM';
  dom.vramLabel.style.color = theme.muted;
  dom.vramBar.style.background = theme.draw;
  dom.nvmeMetricLabel.textContent = 'I/O ops';
  dom.nicMetricLabel.textContent = 'Packets';
  dom.usbMetricLabel.textContent = 'Events';

  dom.statQueue.textContent = `${state.queue.length} queued`;
  const qSig = state.queue.map(j => j.id).join(',');
  if (sig.queue !== qSig) {
    sig.queue = qSig;
    dom.jobQueueList.innerHTML = !state.queue.length
      ? `<span class="text-xs text-[var(--muted-foreground)] italic">All runnable jobs dispatched to cores.</span>`
      : state.queue.slice(0, 6).map(j => `<span class="text-xs font-mono px-2 py-0.5 rounded border border-[var(--border)] ${badgeForKind(j.kind)}">${esc(j.name)}</span>`).join('');
    markGeometryDirty();
  }

  dom.statCompleted.textContent = `${state.completedCount} done`;
  const aSig = state.jobs.slice(0, 3).map(j => `${j.id}:${j.stepText}`).join('|');
  if (sig.active !== aSig) {
    sig.active = aSig;
    dom.activeJobsStrip.innerHTML = !state.jobs.length
      ? `<div class="text-[var(--muted-foreground)]">No multi-stage jobs in flight.</div>`
      : state.jobs.slice(0, 3).map(j => `<div class="flex items-center justify-between gap-2 rounded bg-[var(--card)] border border-[var(--border)] px-2 py-1"><span class="font-medium truncate">${esc(j.name)}</span><span class="font-mono text-[var(--muted-foreground)] shrink-0">${esc(j.stepText)}</span></div>`).join('');
  }

  let busySum = 0;
  renderCoreGrid(state.cores.map(c => {
    const active = c.stage !== 'IDLE';
    busySum += active ? 100 : (c.busyHist * 40);
    return { name: `C${c.id}`, pct: active ? Math.min(100, Math.max(25, Math.round(c.timer * 75))) : 0, active, stage: c.stage, kind: c.kind, label: active ? c.label : '—' };
  }));
  const cpuPct = Math.min(100, Math.round(busySum / state.cores.length));
  dom.kpiCpu.textContent = `${cpuPct}%`;
  dom.statIpc.textContent = `IPC ${(0.3 + (cpuPct / 100) * 3.1).toFixed(1)}`;
  dom.statIrqs.textContent = `${state.irqCount} IRQs`;

  const totC = state.cacheHits + state.cacheMisses;
  dom.cacheHit.textContent = `${state.cacheHits} hit`;
  dom.cacheMiss.textContent = `${state.cacheMisses} miss`;
  dom.cacheRate.textContent = totC > 0 ? `${Math.round((state.cacheHits / totC) * 100)}%` : '—';

  dom.kpiRam.textContent = `${state.ramUsedPct}%`;
  dom.statRamGb.textContent = `${((state.ramUsedPct / 100) * 16).toFixed(1)} / 16 GB`;
  dom.ramBar.style.width = `${state.ramUsedPct}%`;
  dom.statRamOps.textContent = `${state.ramReads} R / ${state.ramWrites} W`;
  state.ramCells.forEach((cell, i) => {
    const el = ramEls[i];
    if (cell.heat > 0.05) {
      const c = colorForKind(cell.heatKind);
      el.style.background = `color-mix(in srgb, ${c} ${Math.round(28 + cell.heat * 55)}%, transparent)`;
      el.style.borderColor = c;
    } else {
      const bg = { kernel: 'var(--primary) 16%', app: 'var(--chart-2) 16%', tex: 'var(--chart-3) 18%', dma: 'var(--success) 18%' }[cell.role];
      el.style.background = bg ? `color-mix(in srgb, ${bg}, transparent)` : 'var(--card)';
      el.style.borderColor = 'var(--border)';
    }
  });

  const gpuRound = Math.round(state.gpuLoad);
  dom.kpiGpu.textContent = `${gpuRound}%`;
  dom.statGpuLoad.textContent = `${gpuRound}%`;
  dom.statFps.textContent = `${state.framesRendered} frames`;
  dom.statVram.textContent = `${((state.vramUsedPct / 100) * 8).toFixed(1)} / 8 GB`;
  dom.vramBar.style.width = `${Math.round(state.vramUsedPct)}%`;
  dom.displayStatus.textContent = state.displayPulse > 0.25 ? 'FLIP!' : 'VSYNC';
  dom.displayStatus.style.color = state.displayPulse > 0.25 ? theme.draw : theme.muted;
  state.shaderCells.forEach((v, i) => {
    shaderEls[i].style.background = v > 0.08 ? `color-mix(in srgb, var(--chart-3) ${Math.round(25 + v * 70)}%, transparent)` : 'var(--background)';
  });

  dom.stateNvme.textContent = state.deviceStates.nvme;
  dom.stateNic.textContent = state.deviceStates.nic;
  dom.stateUsb.textContent = state.deviceStates.usb;
  dom.statNvme.textContent = `${state.nvmeOps} ops`;
  dom.statNic.textContent = `${state.nicPkts} pkt`;
  dom.statUsb.textContent = `${state.usbEvents} evt`;
}
