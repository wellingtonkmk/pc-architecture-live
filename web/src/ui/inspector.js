import { dom, nodeEls, moboNodeEls } from '../dom.js';
import { INSPECTOR_INFO } from '../config.js';
import { state } from '../state.js';
import { esc, fmtBytesRate, fmtBigRate, badgeForKind, tagForKind, fmtTime } from '../helpers.js';

export function pushLog(kind, path, msg) {
  state.log.unshift({ ts: fmtTime(state.simTime), kind, path, msg });
  if (state.log.length > 36) state.log.pop();
  renderLog();
}

export function renderInspector() {
  let title, badge, badgeClass, summary, bullets, m1Label = 'Bus Link', m1, m2Label = 'Typical Latency', m2;

  if (state.liveMode && state.liveData && state.selectedNode === 'process' && state.selectedPid != null) {
    const p = (state.liveData.processes || []).find(x => x.pid === state.selectedPid);
    if (p) {
      title = p.name;
      badge = `PID ${p.pid}`;
      badgeClass = 'bus-badge-job';
      summary = `Live Windows process currently scheduled onto your CPU cores.`;
      bullets = [
        `CPU share: ${p.cpu_pct.toFixed(1)}% across ${state.liveData.cpu.core_count} logical cores`,
        `Working set RAM: ${p.mem_mb} MB`,
        `Threads: ${p.threads || '—'}`,
        `Disk I/O: R ${fmtBytesRate(p.io_read_kb_s || 0)} · W ${fmtBytesRate(p.io_write_kb_s || 0)}`,
      ];
      m1Label = 'Process ID'; m1 = String(p.pid);
      m2Label = 'CPU Share'; m2 = `${p.cpu_pct.toFixed(1)}%`;
    } else {
      state.selectedNode = 'scheduler';
    }
  }

  if (!title) {
    const info = INSPECTOR_INFO[state.selectedNode] || INSPECTOR_INFO.scheduler;
    title = info.title; badge = info.badge; badgeClass = info.badgeClass;
    summary = info.summary; bullets = info.bullets; m1 = info.m1; m2 = info.m2;

    if (state.liveMode && state.liveData) {
      const ld = state.liveData;
      const sn = ld.sensors && ld.sensors.available ? ld.sensors : null;
      const etw = ld.etw || null;
      const acc = ld.access || null;

      if (state.selectedNode === 'gpu' && ld.gpu && ld.gpu.available) {
        const g = ld.gpu;
        title = g.name || title;
        bullets = [];
        if (etw && etw.fps != null) bullets.push(`PresentMon ETW: ${etw.fps.toFixed(1)} FPS (${etw.frame_time_ms.toFixed(2)} ms · 1% low ${etw.low_1pct_fps != null ? etw.low_1pct_fps.toFixed(1) : '—'})${etw.process ? ` — ${etw.process}` : ''}`);
        else if (etw && etw.presentmon_status === 'requires_admin') bullets.push('PresentMon ETW requested — re-run collector as Administrator to capture FPS/frame times');
        if (g.mem_ctrl_pct != null) bullets.push(`VRAM Memory Controller: ${Math.round(g.mem_ctrl_pct)}% busy`);
        if (g.clock_gpu_mhz != null) bullets.push(`Clocks: Core ${g.clock_gpu_mhz} MHz${g.clock_mem_mhz != null ? ` · Mem ${g.clock_mem_mhz} MHz` : ''}`);
        if (g.power_w != null) bullets.push(`Power: ${g.power_w.toFixed(1)} W${g.power_limit_w != null ? ` / ${Math.round(g.power_limit_w)} W` : ''}${g.pstate ? ` (${g.pstate})` : ''}`);
        if (g.fan_pct != null) bullets.push(`Fan: ${Math.round(g.fan_pct)}%${g.fan_pct === 0 ? ' (idle stop)' : ''}`);
        if (g.video_encode_pct != null || g.video_decode_pct != null) bullets.push(`Media engines: Enc ${Math.round(g.video_encode_pct || 0)}% · Dec ${Math.round(g.video_decode_pct || 0)}%`);
        if (g.clock_video_mhz != null) bullets.push(`Video clock: ${g.clock_video_mhz} MHz`);
        if (g.throttles && g.throttles.length) bullets.push(`Active throttle: ${g.throttles.join(', ')}`);
        if (g.gpus_count > 1) bullets.push(`Detected ${g.gpus_count} GPUs — showing primary active adapter`);
        if (!bullets.length) bullets = info.bullets;
        m1Label = 'Negotiated Link'; m1 = g.pcie_label || g.source;
        m2Label = etw && etw.fps != null ? 'Live FPS / Temp' : 'Thermal / Load';
        m2 = etw && etw.fps != null
          ? `${Math.round(etw.fps)} FPS${g.temp_c != null ? ` · ${Math.round(g.temp_c)}°C` : ''}`
          : (g.temp_c != null ? `${Math.round(g.temp_c)}°C live` : `${Math.round(g.util_pct)}% load`);
      } else if (state.selectedNode === 'scheduler') {
        const extra = [];
        if (acc) {
          extra.push(`Privilege: ${acc.is_admin ? 'Administrator (elevated)' : 'Standard user'}`);
          if (acc.proc_total) extra.push(`Visible processes: ${acc.proc_total} (${acc.io_access_denied || 0} I/O restricted${acc.proc_access_denied ? `, ${acc.proc_access_denied} skipped` : ''})`);
        }
        if (etw && (etw.dpc_pct != null || etw.isr_pct != null)) {
          extra.push(`Kernel interrupt overhead: DPC ${etw.dpc_pct != null ? etw.dpc_pct.toFixed(2) : '—'}% · ISR ${etw.isr_pct != null ? etw.isr_pct.toFixed(2) : '—'}%`);
        }
        if (extra.length) bullets = extra.concat(bullets.slice(0, 2));
      } else if (state.selectedNode === 'cpu' && (sn || (etw && (etw.dpc_pct != null || etw.isr_pct != null)))) {
        const extra = [];
        if (sn && sn.cpu_temp_c != null) extra.push(`CPU Package Temp (${sn.source}): ${sn.cpu_temp_c.toFixed(1)}°C`);
        if (sn && sn.cpu_power_w != null) extra.push(`CPU Package Power (${sn.source}): ${sn.cpu_power_w.toFixed(1)} W`);
        if (etw && (etw.dpc_pct != null || etw.isr_pct != null)) extra.push(`DPC ${etw.dpc_pct != null ? etw.dpc_pct.toFixed(2) : '—'}% · ISR ${etw.isr_pct != null ? etw.isr_pct.toFixed(2) : '—'}%`);
        if (extra.length) bullets = extra.concat(bullets.slice(0, 2));
      } else if (state.selectedNode === 'vrm' && sn) {
        const extra = [];
        if (sn.vrm_temp_c != null) extra.push(`VRM / MOS Temp: ${sn.vrm_temp_c.toFixed(1)}°C`);
        if (sn.motherboard_temp_c != null) extra.push(`Motherboard Temp: ${sn.motherboard_temp_c.toFixed(1)}°C`);
        if (sn.fan_rpms && sn.fan_rpms.length) extra.push(`Fans: ${sn.fan_rpms.map(f => `${f.name} ${f.rpm} RPM`).join(' · ')}`);
        if (extra.length) { bullets = extra.concat(bullets.slice(0, 2)); badge = sn.source.toUpperCase(); }
      } else if ((state.selectedNode === 'nvme1' || state.selectedNode === 'nvme') && sn && sn.ssd_temps && sn.ssd_temps.length) {
        bullets = [`Drive temps (${sn.source}): ${sn.ssd_temps.map(d => `${d.name} ${d.temp_c}°C`).join(' · ')}`].concat(bullets.slice(0, 3));
      }
    }
  }

  dom.inspTitle.textContent = title;
  dom.inspBadge.textContent = badge;
  dom.inspBadge.className = `text-xs font-mono px-1.5 py-0.5 rounded shrink-0 ${badgeClass}`;
  dom.inspSummary.textContent = summary;
  dom.inspBullets.innerHTML = bullets.map(b => `<li>${esc(b)}</li>`).join('');
  dom.inspM1Label.textContent = m1Label;
  dom.inspM1.textContent = m1;
  dom.inspM2Label.textContent = m2Label;
  dom.inspM2.textContent = m2;

  nodeEls.forEach(el => el.classList.toggle('is-selected', el.getAttribute('data-node') === state.selectedNode));
  moboNodeEls.forEach(el => el.classList.toggle('is-selected', el.getAttribute('data-mobo-node') === state.selectedNode));
}

export function renderLog() {
  if (!state.log.length) {
    dom.traceLog.innerHTML = `<div class="text-[var(--muted-foreground)]">Trace cleared. Trigger any job to watch the path.</div>`;
    return;
  }
  dom.traceLog.innerHTML = state.log.map(e => `
    <div class="flex items-start gap-2 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1.5">
      <span class="shrink-0 font-mono px-1 py-0.5 rounded ${badgeForKind(e.kind)}">${tagForKind(e.kind)}</span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-2 text-[var(--muted-foreground)] font-mono">
          <span class="truncate">${esc(e.path)}</span>
          <span class="shrink-0">${esc(e.ts)}</span>
        </div>
        <div class="text-[var(--foreground)] mt-0.5 break-words">${esc(e.msg)}</div>
      </div>
    </div>
  `).join('');
}
