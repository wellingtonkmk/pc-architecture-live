import { dom, moboCtx, moboCoreDieEls, moboLaneEls } from '../dom.js';
import { MOBO_TRACES, MOBO_TRACE_MAP } from '../config.js';
import { state } from '../state.js';
import { theme } from '../theme.js';
import { colorForKind, tagForKind, fmtBytesRate, pointAlong } from '../helpers.js';

export function moboTracesForEdge(edgeId, pktId) {
  if (edgeId === 'cpu_ram')     return [pktId % 2 === 0 ? 'ddr_a' : 'ddr_b'];
  if (edgeId === 'bridge_gpu')  return ['gpu_pcie'];
  if (edgeId === 'bridge_nvme') return [pktId % 3 === 0 ? 'm2_2' : 'm2_1'];
  if (edgeId === 'bridge_nic')  return ['nic'];
  if (edgeId === 'bridge_usb')  return ['usb'];
  if (edgeId === 'ram_bridge')  return ['dmi', pktId % 2 === 0 ? 'ddr_a' : 'ddr_b'];
  if (edgeId === 'cpu_bridge')  return ['dmi'];
  return ['ddr_a'];
}

export function traceMatchesFilter(trace) {
  return state.moboBusFilter === 'all' || trace.groups.includes(state.moboBusFilter);
}

export function updateMoboSvgState() {
  const live = state.liveMode && state.liveData;
  const d = live ? state.liveData : null;
  const cpuPct = d ? Math.round(d.cpu.overall_pct) : Math.round(state.cores.reduce((s, c) => s + (c.stage !== 'IDLE' ? 100 : c.busyHist * 40), 0) / state.cores.length);
  const ramPct = d ? Math.round(d.ram.used_pct) : state.ramUsedPct;
  const gpuPct = d ? (d.gpu && d.gpu.available ? Math.round(d.gpu.util_pct) : 0) : Math.round(state.gpuLoad);
  const activeLanes = (d && d.gpu && d.gpu.pcie_width) ? Math.min(16, Math.max(1, d.gpu.pcie_width)) : 16;
  const pcieText = (d && d.gpu && d.gpu.pcie_label) ? d.gpu.pcie_label : 'PCIe x16';

  const sn = d && d.sensors && d.sensors.available ? d.sensors : null;
  const etw = d && d.etw ? d.etw : null;
  const sp = d && d.specs && d.specs.available ? d.specs : null;
  dom.moboBoardLabel.textContent = sp && sp.board_name ? sp.board_name.slice(0, 34).toUpperCase() : 'ATX PCB · BUS-LEVEL SCHEMATIC';
  dom.moboVrmLabel.textContent = sn && sn.vrm_temp_c != null ? `VRM ${Math.round(sn.vrm_temp_c)}°C` : 'VRM';
  const ddrModeTxt = sp && sp.ram_channel_mode ? sp.ram_channel_mode.toUpperCase() : 'DUAL-CHANNEL DDR5';
  const ddrSpdTxt = sp && sp.ram_speed_mts ? ` · ${sp.ram_speed_mts} MT/s` : ' (128-bit)';
  dom.moboDdrLabel.textContent = `${ddrModeTxt}${ddrSpdTxt}`;

  dom.moboCpuPct.textContent = sn && sn.cpu_temp_c != null ? `${cpuPct}% · ${Math.round(sn.cpu_temp_c)}°C` : `${cpuPct}%`;
  dom.moboRamPct.textContent = `${ramPct}%`;
  dom.moboGpuVal.textContent = d && d.gpu && !d.gpu.available ? 'N/A' : `${gpuPct}%`;
  dom.moboGpuName.textContent = (d && d.gpu && d.gpu.name ? d.gpu.name.slice(0, 28) : 'PCIe SLOT 1 · GRAPHICS CARD');
  dom.moboGpuSub.textContent = `${activeLanes}/16 lanes active`;
  const bwTxt = d && d.gpu && d.gpu.pcie_max_gb_s ? ` (${d.gpu.pcie_max_gb_s} GB/s)` : '';
  const extraRead = [];
  if (sn && sn.cpu_power_w != null) extraRead.push(`${Math.round(sn.cpu_power_w)}W`);
  if (etw && etw.dpc_pct != null) extraRead.push(`DPC ${etw.dpc_pct.toFixed(1)}%`);
  if (etw && etw.fps != null) extraRead.push(`${Math.round(etw.fps)} FPS`);
  dom.moboLaneReadout.textContent = `GPU: ${pcieText}${bwTxt} · ${sp && sp.ram_channel_mode ? sp.ram_channel_mode : 'Dual-Ch'} (${ramPct}%)${extraRead.length ? ` · ${extraRead.join(' · ')}` : ''}`;
  const ssdTempTxt = sn && sn.ssd_temp_c != null ? ` · ${Math.round(sn.ssd_temp_c)}°C` : '';
  dom.moboNvme1Val.textContent = d ? `R ${d.disk.read_mb_s.toFixed(1)}M${ssdTempTxt}` : (state.deviceStates.nvme !== 'IDLE' ? state.deviceStates.nvme : (sp && sp.disks && sp.disks[0] ? sp.disks[0].name.slice(0, 14) : 'CPU PCIe x4'));
  dom.moboNicVal.textContent = d ? fmtBytesRate(d.net.rx_kb_s + d.net.tx_kb_s) : (state.deviceStates.nic !== 'IDLE' ? state.deviceStates.nic : '2.5GbE');

  // Light up CPU die cores inside LGA socket
  const corePcts = d ? (d.cpu.per_core || [cpuPct]) : state.cores.map(c => c.stage !== 'IDLE' ? 85 : c.busyHist * 35);
  moboCoreDieEls.forEach((el, i) => {
    const pct = corePcts[i % corePcts.length] || 0;
    el.setAttribute('fill', pct >= 12 ? `color-mix(in srgb, ${pct >= 70 ? 'var(--warning)' : 'var(--primary)'} ${Math.round(18 + Math.min(100, pct) * 0.6)}%, var(--card))` : 'var(--card)');
  });

  // Dual-channel DIMM fill pulse
  const dimmFill = `color-mix(in srgb, var(--chart-2) ${Math.round(14 + ramPct * 0.45)}%, var(--card))`;
  dom.moboDimmA2.setAttribute('fill', dimmFill);
  dom.moboDimmB2.setAttribute('fill', dimmFill);

  // Physical PCIe slot lane pins (RTX 4060 Ti lights 8 of 16 pins!)
  moboLaneEls.forEach((el, i) => {
    const on = i < activeLanes;
    el.setAttribute('fill', on ? (gpuPct > 10 ? 'var(--chart-3)' : 'color-mix(in srgb, var(--chart-3) 55%, var(--card))') : 'var(--background)');
    el.setAttribute('stroke', on ? 'var(--chart-3)' : 'var(--border)');
    el.setAttribute('opacity', on ? '1' : '0.35');
  });
}

export function drawMobo() {
  if (state.layoutMode !== 'mobo') return;
  updateMoboSvgState();
  const rect = dom.moboStage.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (dom.moboCanvas.width !== w * dpr || dom.moboCanvas.height !== h * dpr) {
    dom.moboCanvas.width = w * dpr;
    dom.moboCanvas.height = h * dpr;
  }
  const sx = w / 1000;
  const sy = h / 660;
  moboCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  moboCtx.clearRect(0, 0, w, h);

  // Highlight active/filtered copper bus traces
  MOBO_TRACES.forEach(tr => {
    const match = traceMatchesFilter(tr);
    const isFiltered = state.moboBusFilter !== 'all';
    const c = colorForKind(tr.kind);
    const activeGlow = tr.id === 'gpu_pcie' && state.gpuLoad > 8 || (tr.id === 'ddr_a' || tr.id === 'ddr_b') && state.ramUsedPct > 0 && isFiltered;
    if (!match && !isFiltered) return;

    moboCtx.save();
    moboCtx.beginPath();
    moboCtx.moveTo(tr.pts[0].x * sx, tr.pts[0].y * sy);
    for (let i = 1; i < tr.pts.length; i++) moboCtx.lineTo(tr.pts[i].x * sx, tr.pts[i].y * sy);
    if (state.moboBusFilter === 'irq' && tr.groups.includes('irq')) moboCtx.setLineDash([6, 4]);
    moboCtx.lineWidth = (match && isFiltered) || activeGlow ? (tr.id === 'dmi' || tr.id === 'gpu_pcie' ? 4.5 : 3) : 1.5;
    moboCtx.strokeStyle = match ? c : theme.border;
    moboCtx.globalAlpha = match ? (isFiltered ? 0.92 : 0.42) : 0.12;
    moboCtx.stroke();
    moboCtx.restore();
  });

  // Subtle traveling pulses on active dual-channel DDR5 + DMI traces even between packet spawns
  const phase = (state.simTime * 0.9) % 1;
  if (traceMatchesFilter(MOBO_TRACE_MAP.ddr_a) && (state.moboBusFilter === 'ddr' || state.moboBusFilter === 'all')) {
    [MOBO_TRACE_MAP.ddr_a, MOBO_TRACE_MAP.ddr_b].forEach((tr, idx) => {
      const pt = pointAlong(tr.pts, (phase + idx * 0.5) % 1);
      moboCtx.fillStyle = theme.mem;
      moboCtx.globalAlpha = 0.72;
      moboCtx.beginPath();
      moboCtx.arc(pt.x * sx, pt.y * sy, 3.6, 0, Math.PI * 2);
      moboCtx.fill();
    });
    moboCtx.globalAlpha = 1;
  }

  // Draw moving packets from the shared simulation / live telemetry engine along exact PCB traces!
  state.packets.forEach(p => {
    const traceIds = moboTracesForEdge(p.edgeId, p.id);
    traceIds.forEach(tid => {
      const tr = MOBO_TRACE_MAP[tid];
      if (!tr || !traceMatchesFilter(tr)) return;
      const frac = p.dir === 1 ? p.t : 1 - p.t;
      const pos = pointAlong(tr.pts, frac);
      const c = colorForKind(p.kind);
      const px = pos.x * sx, py = pos.y * sy;
      const txt = p.label || tagForKind(p.kind);

      moboCtx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      const pw = Math.max(22, moboCtx.measureText(txt).width + 8);
      const ph = 16;

      moboCtx.globalAlpha = 0.25;
      moboCtx.fillStyle = c;
      moboCtx.beginPath();
      moboCtx.roundRect(px - pw / 2 - 2, py - ph / 2 - 2, pw + 4, ph + 4, 10);
      moboCtx.fill();

      moboCtx.globalAlpha = 1;
      moboCtx.beginPath();
      moboCtx.roundRect(px - pw / 2, py - ph / 2, pw, ph, 8);
      moboCtx.fill();
      moboCtx.fillStyle = theme.isLight ? '#ffffff' : '#0f172a';
      moboCtx.textAlign = 'center';
      moboCtx.textBaseline = 'middle';
      moboCtx.fillText(txt, px, py + 0.5);
    });
  });
}
