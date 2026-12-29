import { dom, deepCtx } from '../dom.js';
import { PCIE_SPECS, RING_STEPS } from '../config.js';
import { state } from '../state.js';
import { theme } from '../theme.js';
import { pushLog } from '../ui/inspector.js';

export function renderDeepActions() {
  const t = state.deepTab;
  const btnCls = 'px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)] hover:border-[var(--primary)] text-[var(--foreground)] cursor-pointer text-xs';
  if (t === 'cpu') {
    dom.deepActions.innerHTML =
      `<button type="button" data-deep-act="branch_miss" class="${btnCls}">Inject Branch Miss</button>` +
      `<button type="button" data-deep-act="l3_miss" class="${btnCls}">Force L3 Miss</button>`;
  } else if (t === 'ddr5') {
    dom.deepActions.innerHTML =
      `<button type="button" data-deep-act="ddr_hit" class="${btnCls}">Row HIT (~14ns)</button>` +
      `<button type="button" data-deep-act="ddr_miss" class="${btnCls}">Row MISS (~46ns)</button>` +
      `<button type="button" data-deep-act="ddr_dual" class="${btnCls}">Dual-Ch Burst</button>`;
  } else if (t === 'pcie') {
    dom.deepActions.innerHTML =
      `<button type="button" data-deep-act="tlp_dma" class="${btnCls}">Send MWr64 DMA</button>` +
      `<button type="button" data-deep-act="tlp_gpu" class="${btnCls}">Send GPU Draw</button>` +
      `<button type="button" data-deep-act="tlp_msix" class="${btnCls}">Fire MSI-X</button>` +
      `<button type="button" data-deep-act="pcie_cycle" class="${btnCls}">Cycle x8/x16/x4</button>`;
  } else if (t === 'ring') {
    dom.deepActions.innerHTML =
      `<button type="button" data-deep-act="ring_step" class="${btnCls}">Step Stage</button>` +
      `<button type="button" data-deep-act="ring_auto" class="${btnCls}">Auto: ${state.deep.ringAuto ? 'ON' : 'OFF'}</button>` +
      `<button type="button" data-deep-act="ring_reset" class="${btnCls}">Reset Ring</button>`;
  } else {
    dom.deepActions.innerHTML =
      `<button type="button" data-deep-act="gpu_stress" class="${btnCls}">Stress SMs</button>` +
      `<button type="button" data-deep-act="gpu_encode" class="${btnCls}">Encode Video</button>` +
      `<button type="button" data-deep-act="gpu_vram" class="${btnCls}">${state.deep.gpuVramSimPct != null ? 'Reset VRAM' : 'Sim 92% VRAM'}</button>`;
  }
}

export function runDeepAction(act) {
  const dp = state.deep;
  if (act === 'branch_miss') {
    dp.branchFlush = 1.6;
    pushLog('irq', 'CORE BTB', 'Branch mispredict! Flushing speculative μOps (~18 cycle penalty)');
  } else if (act === 'l3_miss') {
    dp.l3MissPhase = 0.01;
    pushLog('mem', 'L1→L2→L3→DDR5', 'L3 miss! Fetching 64-byte cache line from DDR5 (~75 ns)');
  } else if (act === 'ddr_hit') {
    dp.ddrMode = 'hit'; dp.ddrWaveT = 0; dp.ddrActiveBg = (dp.ddrActiveBg + 1) % 4;
    pushLog('mem', 'DDR5', 'Row Buffer HIT: RD → tCL → BL16 burst (~14 ns)');
  } else if (act === 'ddr_miss') {
    dp.ddrMode = 'miss'; dp.ddrWaveT = 0; dp.ddrActiveBg = (dp.ddrActiveBg + 1) % 4;
    pushLog('irq', 'DDR5', 'Row Buffer MISS: PRE → tRP → ACT → tRCD → RD → tCL (~46 ns)');
  } else if (act === 'ddr_dual') {
    dp.ddrMode = 'dual'; dp.ddrWaveT = 0;
    pushLog('dma', 'DDR5 128b', 'Interleaved Dual-Channel burst across all 4 × 32-bit sub-channels');
  } else if (act === 'tlp_dma') {
    dp.pcieTlpType = 'MWr64'; dp.pcieTlpLabel = 'DMA Payload (256B)'; dp.pcieSeq = (dp.pcieSeq + 1) % 4096;
    dp.pciePulseT = 0; dp.pcieAckFlash = 1.0; dp.pcieCredits = Math.max(2, dp.pcieCredits - 1);
    pushLog('dma', 'PCIe TLP', `Sent MWr64 Seq#${dp.pcieSeq} → DLLP LCRC → PHY striped`);
  } else if (act === 'tlp_gpu') {
    dp.pcieTlpType = 'MWr32'; dp.pcieTlpLabel = 'GPU Cmd List (128B)'; dp.pcieSeq = (dp.pcieSeq + 1) % 4096;
    dp.pciePulseT = 0; dp.pcieAckFlash = 1.0;
    pushLog('draw', 'PCIe TLP', `Sent GPU Draw TLP Seq#${dp.pcieSeq} to VRAM BAR`);
  } else if (act === 'tlp_msix') {
    dp.pcieTlpType = 'MSI-X'; dp.pcieTlpLabel = '4B → APIC 0xFEE00000'; dp.pcieSeq = (dp.pcieSeq + 1) % 4096;
    dp.pciePulseT = 0; dp.pcieAckFlash = 1.0;
    pushLog('irq', 'PCIe MSI-X', 'Interrupt sent as 4-byte MWr TLP to Local APIC!');
  } else if (act === 'pcie_cycle') {
    const order = [null, '4x8', '4x16', '5x4'];
    const idx = order.indexOf(dp.pcieOverride);
    dp.pcieOverride = order[(idx + 1) % order.length];
  } else if (act === 'ring_step') {
    advanceRingStep();
  } else if (act === 'ring_auto') {
    dp.ringAuto = !dp.ringAuto;
    renderDeepActions();
  } else if (act === 'ring_reset') {
    dp.ringStep = 0; dp.ringSqHead = 0; dp.ringSqTail = 1; dp.ringCqHead = 0; dp.ringCqTail = 0;
  } else if (act === 'gpu_stress') {
    dp.gpuStress = 2.4;
    pushLog('draw', 'GPU SMs', 'Dispatched dense CUDA/Tensor/RT warps across SM array');
  } else if (act === 'gpu_encode') {
    dp.gpuMediaPulse = 2.6;
    pushLog('irq', 'NVENC/NVDEC', 'Active hardware video encode/decode (shaders stay free!)');
  } else if (act === 'gpu_vram') {
    dp.gpuVramSimPct = dp.gpuVramSimPct != null ? null : 92;
    renderDeepActions();
    if (dp.gpuVramSimPct) pushLog('irq', 'VRAM', 'Simulating 92% VRAM pressure (risk of PCIe spill!)');
  }
  drawDeepDive();
}

export function advanceRingStep() {
  const dp = state.deep;
  dp.ringStep = (dp.ringStep + 1) % 5;
  if (dp.ringStep === 0) dp.ringSqTail = (dp.ringSqTail + 1) % 6;
  if (dp.ringStep === 1) dp.ringSqHead = (dp.ringSqHead + 1) % 6;
  if (dp.ringStep === 3) dp.ringCqTail = (dp.ringCqTail + 1) % 6;
  if (dp.ringStep === 4) dp.ringCqHead = (dp.ringCqHead + 1) % 6;
  pushLog(dp.ringStep === 2 ? 'dma' : dp.ringStep === 3 ? 'irq' : 'job', 'SQ/CQ', RING_STEPS[dp.ringStep]);
}

export function stepDeep(dt) {
  const dp = state.deep;
  if (dp.branchFlush > 0) dp.branchFlush = Math.max(0, dp.branchFlush - dt);
  if (dp.gpuStress > 0) dp.gpuStress = Math.max(0, dp.gpuStress - dt);
  if (dp.gpuMediaPulse > 0) dp.gpuMediaPulse = Math.max(0, dp.gpuMediaPulse - dt);
  if (dp.l3MissPhase >= 0) {
    dp.l3MissPhase += dt * 0.55;
    if (dp.l3MissPhase > 1.2) dp.l3MissPhase = -1;
  }
  dp.uopCount += dt * 18;
  dp.ddrWaveT = (dp.ddrWaveT + dt * 0.48) % 1;
  dp.pciePulseT = (dp.pciePulseT + dt * 0.65) % 1;
  if (dp.pcieAckFlash > 0) dp.pcieAckFlash = Math.max(0, dp.pcieAckFlash - dt * 1.1);
  if (dp.pcieCredits < 16 && Math.random() < dt * 1.8) dp.pcieCredits++;
  if (state.deepTab === 'ring' && dp.ringAuto) {
    dp.ringTimer += dt;
    if (dp.ringTimer >= 1.55) { dp.ringTimer = 0; advanceRingStep(); }
  }
}

function dBox(ctx, hits, x, y, w, h, label, sub, color, nodeKey, filled) {
  ctx.save();
  ctx.fillStyle = filled || theme.card;
  ctx.strokeStyle = color || theme.border;
  ctx.lineWidth = state.selectedNode === nodeKey ? 2.6 : 1.4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = theme.fg;
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + (sub ? h * 0.37 : h * 0.5));
  if (sub) {
    ctx.fillStyle = theme.muted;
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(sub, x + w / 2, y + h * 0.70);
  }
  ctx.restore();
  if (nodeKey) hits.push({ x, y, w, h, key: nodeKey });
}

function dArrow(ctx, x1, y1, x2, y2, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 7 * Math.cos(ang - 0.5), y2 - 7 * Math.sin(ang - 0.5));
  ctx.lineTo(x2 - 7 * Math.cos(ang + 0.5), y2 - 7 * Math.sin(ang + 0.5));
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawDeepCpu(ctx, hits) {
  const dp = state.deep;
  const flushing = dp.branchFlush > 0;
  const cpuPct = state.liveMode && state.liveData ? Math.round(state.liveData.cpu.overall_pct) : Math.round(state.cores.reduce((s, c) => s + (c.stage !== 'IDLE' ? 100 : c.busyHist * 40), 0) / state.cores.length);
  ctx.fillStyle = theme.muted;
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('OUT-OF-ORDER SUPERSCALAR CORE PIPELINE', 24, 30);
  ctx.textAlign = 'right';
  ctx.fillStyle = flushing ? theme.err : theme.job;
  ctx.fillText(flushing ? 'BRANCH MISPREDICT — FLUSHING SPECULATIVE μOps!' : `Core Activity: ${cpuPct}%`, 936, 30);

  const feC = flushing ? theme.err : theme.job;
  const oooC = flushing ? theme.irq : theme.mem;
  const fillAlert = flushing ? (theme.isLight ? '#fee2e2' : '#3b1519') : theme.card;

  // Row 1: Front-End
  dBox(ctx, hits, 28,  54, 198, 72, 'I-Cache (32 KB)', 'Fetch 16–32B/cyc', feC, 'deep_icache', fillAlert);
  dBox(ctx, hits, 260, 54, 198, 72, 'Branch Predictor', 'TAGE / BTB (98%+)', flushing ? theme.err : theme.irq, 'deep_btb', fillAlert);
  dBox(ctx, hits, 492, 54, 198, 72, 'x86 Decode', '4–6 wide CISC→μOp', feC, 'deep_decode', fillAlert);
  dBox(ctx, hits, 724, 54, 208, 72, 'μOp Cache (DSB)', 'Hot loops (~4K μOp)', theme.mem, 'deep_uop', theme.card);
  dArrow(ctx, 226, 90, 260, 90, feC); dArrow(ctx, 458, 90, 492, 90, feC); dArrow(ctx, 690, 90, 724, 90, feC);

  // Connector FE -> OoO
  ctx.strokeStyle = oooC; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(828, 126); ctx.lineTo(828, 148); ctx.lineTo(170, 148); ctx.lineTo(170, 168); ctx.stroke();
  dArrow(ctx, 170, 152, 170, 168, oooC);

  // Row 2: OoO Engine
  dBox(ctx, hits, 28,  168, 284, 72, 'Rename / RAT', '16 arch → 200+ phys regs', oooC, 'deep_rat', fillAlert);
  dBox(ctx, hits, 344, 168, 284, 72, 'Reorder Buffer (ROB)', '256–512 in-flight μOps', oooC, 'deep_rob', fillAlert);
  dBox(ctx, hits, 660, 168, 272, 72, 'Scheduler / RS', 'Wake & issue ready μOps', oooC, 'deep_rs', fillAlert);
  dArrow(ctx, 312, 204, 344, 204, oooC); dArrow(ctx, 628, 204, 660, 204, oooC);

  // Row 3: Execution Ports
  const ports = [['ALU 0','Int/Shift'],['ALU 1','Int/Bit'],['AVX / FPU','256b SIMD'],['AGU-Load','Mem Addr'],['AGU-Store','Store Buf'],['Branch','Verify BTB']];
  ports.forEach(([nm, sb], i) => {
    const px = 28 + i * 152;
    const lit = !flushing && ((Math.floor(dp.uopCount) + i) % 3 === 0);
    dArrow(ctx, 796, 240, px + 70, 276, lit ? theme.draw : theme.border);
    dBox(ctx, hits, px, 276, 140, 62, nm, sb, lit ? theme.draw : theme.border, 'deep_port', lit ? (theme.isLight ? '#dcfce7' : '#0f2e22') : theme.card);
  });

  // Moving μOp dot along Front-End -> OoO
  if (!flushing) {
    const u = (dp.uopCount * 0.08) % 1;
    const mx = 28 + u * 900;
    ctx.fillStyle = theme.job;
    ctx.beginPath(); ctx.arc(mx, 90, 5, 0, Math.PI * 2); ctx.fill();
    const ox = 28 + ((u + 0.35) % 1) * 900;
    ctx.fillStyle = theme.mem;
    ctx.beginPath(); ctx.arc(ox, 204, 5, 0, Math.PI * 2); ctx.fill();
  }

  // Row 4: Memory Hierarchy Latency Ladder (Log-Scaled Bars)
  ctx.fillStyle = theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'left';
  ctx.fillText('MEMORY HIERARCHY LATENCY LADDER (LOG SCALE)', 28, 376);
  const ladder = [
    ['L1D · 48 KB', '~1 ns',  0.10, theme.dma,  0.0],
    ['L2 · 1-2 MB', '~4 ns',  0.22, theme.mem,  0.24],
    ['L3 · 32 MB',  '~14 ns', 0.36, theme.job,  0.48],
    ['DDR5 RAM',    '~75 ns', 0.62, theme.irq,  0.74],
    ['NVMe SSD',    '~60 µs', 0.96, theme.err,  1.2],
  ];
  ladder.forEach(([nm, lat, frac, col, mp], i) => {
    const ly = 394 + i * 27;
    ctx.fillStyle = theme.fg; ctx.textAlign = 'left'; ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(nm, 28, ly + 13);
    const bx = 152, bw = 690;
    ctx.fillStyle = theme.card; ctx.strokeStyle = theme.border; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(bx, ly, bw, 18, 4); ctx.fill(); ctx.stroke();
    const activeMiss = dp.l3MissPhase >= mp && dp.l3MissPhase < mp + 0.3;
    ctx.fillStyle = col; ctx.globalAlpha = activeMiss ? 1 : 0.72;
    ctx.beginPath(); ctx.roundRect(bx, ly, bw * frac, 18, 4); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = activeMiss ? col : theme.muted; ctx.textAlign = 'right';
    ctx.fillText(activeMiss ? `${lat} ◀ MISS!` : lat, 932, ly + 13);
  });
  dom.deepReadout.textContent = flushing ? 'Pipeline flushed — recovering BTB' : 'Click any block above to inspect silicon role';
}

function drawDeepDdr5(ctx, hits) {
  const dp = state.deep;
  const ramPct = state.liveMode && state.liveData ? Math.round(state.liveData.ram.used_pct) : state.ramUsedPct;
  ctx.fillStyle = theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'left';
  ctx.fillText('DDR5 DUAL-CHANNEL INTERNALS (4 × 32-bit SUB-CHANNELS = 128-bit)', 24, 30);
  ctx.textAlign = 'right'; ctx.fillStyle = theme.mem;
  ctx.fillText(`RAM Used: ${ramPct}% · Mode: ${dp.ddrMode.toUpperCase()}`, 936, 30);

  // 4 Sub-Channels with 4 Bank Groups each
  const subs = [
    { title: 'CH-A · Sub-Ch A0 (32b)', x: 28,  active: true },
    { title: 'CH-A · Sub-Ch A1 (32b)', x: 258, active: dp.ddrMode === 'dual' || dp.ddrMode === 'hit' },
    { title: 'CH-B · Sub-Ch B0 (32b)', x: 504, active: dp.ddrMode === 'dual' },
    { title: 'CH-B · Sub-Ch B1 (32b)', x: 734, active: dp.ddrMode === 'dual' },
  ];
  subs.forEach((sc, si) => {
    ctx.fillStyle = theme.card; ctx.strokeStyle = sc.active ? theme.mem : theme.border; ctx.lineWidth = sc.active ? 2 : 1.2;
    ctx.beginPath(); ctx.roundRect(sc.x, 48, 202, 134, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = sc.active ? theme.mem : theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'center';
    ctx.fillText(sc.title, sc.x + 101, 69);
    for (let b = 0; b < 4; b++) {
      const bx = sc.x + 12 + (b % 2) * 92;
      const by = 82 + Math.floor(b / 2) * 44;
      const isHitBank = sc.active && (dp.ddrMode === 'dual' ? (b === Math.floor(dp.ddrWaveT * 4) % 4) : (b === dp.ddrActiveBg));
      const col = isHitBank ? (dp.ddrMode === 'miss' ? theme.irq : theme.dma) : theme.border;
      const lbl = isHitBank ? (dp.ddrMode === 'miss' ? 'MISS' : 'OPEN') : `BG${b}`;
      dBox(ctx, hits, bx, by, 84, 36, lbl, '', col, 'deep_ddr5', isHitBank ? (theme.isLight ? '#dbeafe' : '#11253f') : theme.bg);
    }
    hits.push({ x: sc.x, y: 48, w: 202, h: 134, key: 'deep_ddr5' });
  });

  // Timing Waveform Diagram
  ctx.fillStyle = theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'left';
  ctx.fillText(dp.ddrMode === 'miss' ? 'ROW BUFFER MISS WAVEFORM (~46 ns total)' : 'ROW BUFFER HIT / BURST WAVEFORM (~14 ns CAS→DATA)', 28, 214);

  ctx.fillStyle = theme.card; ctx.strokeStyle = theme.border; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(28, 226, 904, 162, 8); ctx.fill(); ctx.stroke();

  // CLK row
  ctx.fillStyle = theme.muted; ctx.fillText('CLK', 42, 260);
  ctx.strokeStyle = theme.job; ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let x = 92; x < 888; x += 28) {
    ctx.moveTo(x, 266); ctx.lineTo(x, 246); ctx.lineTo(x + 14, 246); ctx.lineTo(x + 14, 266); ctx.lineTo(x + 28, 266);
  }
  ctx.stroke();

  // CMD sequence boxes
  ctx.fillStyle = theme.muted; ctx.fillText('CMD', 42, 308);
  const cmds = dp.ddrMode === 'miss'
    ? [['PRE', 92, 92, theme.err], ['tRP', 188, 92, theme.border], ['ACT', 284, 92, theme.irq], ['tRCD', 380, 108, theme.border], ['RD', 492, 74, theme.job], ['tCL', 570, 118, theme.border], ['BURST', 692, 204, theme.dma]]
    : [['RD', 92, 92, theme.job], ['tCL (CAS Latency)', 190, 232, theme.border], ['BL16 BURST (64B)', 428, 270, theme.dma], ['RD #2', 704, 88, theme.job], ['BL16', 798, 98, theme.dma]];
  cmds.forEach(([txt, cx, cw, col]) => {
    ctx.fillStyle = col === theme.border ? theme.bg : col;
    ctx.strokeStyle = col;
    ctx.globalAlpha = col === theme.border ? 0.9 : 0.85;
    ctx.beginPath(); ctx.roundRect(cx, 286, cw, 34, 5); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = col === theme.border ? theme.muted : (theme.isLight ? '#ffffff' : '#0f172a');
    ctx.textAlign = 'center'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(txt, cx + cw / 2, 307);
  });

  // DQ Data Burst
  ctx.fillStyle = theme.muted; ctx.textAlign = 'left'; ctx.fillText('DQ', 42, 358);
  const burstStart = dp.ddrMode === 'miss' ? 692 : 428;
  const burstLen = dp.ddrMode === 'miss' ? 204 : 270;
  for (let i = 0; i < 16; i++) {
    const bx = burstStart + (i * burstLen) / 16;
    ctx.fillStyle = i % 2 === 0 ? theme.mem : theme.dma;
    ctx.beginPath(); ctx.roundRect(bx + 1, 340, (burstLen / 16) - 2, 28, 3); ctx.fill();
  }

  // Playhead
  const px = 92 + dp.ddrWaveT * 804;
  ctx.strokeStyle = theme.irq; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px, 234); ctx.lineTo(px, 380); ctx.stroke();

  // Bottom Comparison Cards
  dBox(ctx, hits, 28,  412, 288, 92, 'Row Buffer HIT', 'Skip PRE & ACT → ~14 ns · fast!', theme.dma, 'deep_ddr5');
  dBox(ctx, hits, 336, 412, 288, 92, 'Row Buffer MISS', 'PRE + tRP + ACT + tRCD → ~46 ns', theme.irq, 'deep_ddr5');
  dBox(ctx, hits, 644, 412, 288, 92, '64B Cache Line', 'BL16 × 32-bit sub-ch = 64 bytes', theme.mem, 'deep_ddr5');
  dom.deepReadout.textContent = 'DDR5 BL16 burst delivers an entire 64B CPU cache line per sub-channel';
}

function drawDeepPcie(ctx, hits) {
  const dp = state.deep;
  const liveGpu = state.liveMode && state.liveData && state.liveData.gpu && state.liveData.gpu.available ? state.liveData.gpu : null;
  let gen = 4, width = 8, lbl = 'PCIe Gen4 x8 (RTX 4060 Ti)';
  if (dp.pcieOverride) {
    const s = PCIE_SPECS[dp.pcieOverride]; gen = s.gen; width = s.width; lbl = s.label;
  } else if (liveGpu && liveGpu.pcie_gen && liveGpu.pcie_width) {
    gen = liveGpu.pcie_gen; width = liveGpu.pcie_width; lbl = `${liveGpu.pcie_label} (LIVE)`;
  }
  const gt = { 1: 2.5, 2: 5, 3: 8, 4: 16, 5: 32, 6: 64 }[gen] || 16;
  const eff = gen <= 2 ? 0.8 : 128 / 130;
  const uni = (gt * width * eff) / 8;

  ctx.fillStyle = theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'left';
  ctx.fillText(`PCIe PROTOCOL STACK · ${lbl}`, 24, 30);
  ctx.textAlign = 'right'; ctx.fillStyle = theme.draw;
  ctx.fillText(`${uni.toFixed(2)} GB/s uni · ${(uni * 2).toFixed(2)} GB/s bi`, 936, 30);

  // Layer 3: TLP
  dBox(ctx, hits, 28, 56, 904, 102, '', '', theme.draw, 'deep_tlp');
  ctx.fillStyle = theme.draw; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('LAYER 3 · TRANSACTION LAYER PACKET (TLP)', 44, 78);
  dBox(ctx, hits, 44,  92, 186, 50, `HDR: ${dp.pcieTlpType}`, '12–16 B Routing', theme.job, 'deep_tlp');
  dBox(ctx, hits, 240, 92, 514, 50, dp.pcieTlpLabel, 'Max Payload Size (MPS) 256 B consumer', theme.draw, 'deep_tlp', theme.isLight ? '#dcfce7' : '#0f2e22');
  dBox(ctx, hits, 764, 92, 152, 50, 'ECRC (4 B)', 'End-to-End CRC', theme.mem, 'deep_tlp');

  dArrow(ctx, 480, 158, 480, 188, theme.mem);

  // Layer 2: DLLP
  dBox(ctx, hits, 28, 188, 904, 94, '', '', theme.mem, 'deep_dllp');
  ctx.fillStyle = theme.mem; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`LAYER 2 · DATA LINK LAYER (DLLP) · Flow Credits: ${dp.pcieCredits}/16`, 44, 210);
  dBox(ctx, hits, 44,  222, 118, 46, `SEQ #${dp.pcieSeq}`, '2 B Order', theme.mem, 'deep_dllp');
  dBox(ctx, hits, 170, 222, 412, 46, 'Wrapped TLP Frame', 'Guaranteed delivery buffer', theme.draw, 'deep_dllp');
  dBox(ctx, hits, 590, 222, 128, 46, 'LCRC (4 B)', 'Link CRC', theme.mem, 'deep_dllp');
  dBox(ctx, hits, 728, 222, 188, 46, dp.pcieAckFlash > 0.2 ? 'ACK DLLP ✓' : 'ACK / NAK', 'Auto-retry on err', dp.pcieAckFlash > 0.2 ? theme.dma : theme.border, 'deep_dllp');

  dArrow(ctx, 480, 282, 480, 312, theme.dma);

  // Layer 1: PHY & Live Lane Striping
  dBox(ctx, hits, 28, 312, 904, 198, '', '', theme.dma, 'deep_phy');
  ctx.fillStyle = theme.dma; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`LAYER 1 · PHYSICAL LAYER (${gen <= 2 ? '8b/10b' : '128b/130b'} · ${gt} GT/s/lane · ${width} Active Lanes)`, 44, 334);

  const maxVis = 16;
  for (let i = 0; i < maxVis; i++) {
    const col = i < 8 ? 0 : 1;
    const row = i % 8;
    const lx = col === 0 ? 44 : 494;
    const ly = 350 + row * 18;
    const active = i < width;
    ctx.fillStyle = active ? theme.fg : theme.muted; ctx.textAlign = 'left'; ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`L${String(i).padStart(2,'0')}`, lx, ly + 11);
    ctx.strokeStyle = active ? theme.dma : theme.border;
    ctx.lineWidth = active ? 2 : 1;
    ctx.globalAlpha = active ? 0.75 : 0.28;
    ctx.beginPath(); ctx.moveTo(lx + 34, ly + 7); ctx.lineTo(lx + 422, ly + 7); ctx.stroke();
    if (active) {
      const sx = lx + 34 + (((dp.pciePulseT + i * 0.09) % 1) * 372);
      ctx.globalAlpha = 1;
      ctx.fillStyle = dp.pcieTlpType === 'MSI-X' ? theme.irq : theme.dma;
      ctx.beginPath(); ctx.roundRect(sx, ly, 24, 15, 3); ctx.fill();
      ctx.fillStyle = theme.isLight ? '#ffffff' : '#0f172a'; ctx.font = '600 11px ui-monospace, monospace'; ctx.textAlign = 'center';
      ctx.fillText(`B${i}`, sx + 12, ly + 11.5);
    }
    ctx.globalAlpha = 1;
  }
  dom.deepReadout.textContent = `${lbl} · ${gen <= 2 ? '80%' : '98.5%'} encoding efficiency`;
}

function drawDeepRing(ctx, hits) {
  const dp = state.deep;
  const s = dp.ringStep;
  ctx.fillStyle = theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'left';
  ctx.fillText('NVMe / NIC ZERO-COPY DMA RING BUFFER & MSI-X INTERRUPT', 24, 30);
  ctx.textAlign = 'right'; ctx.fillStyle = theme.job;
  ctx.fillText(`Step ${s + 1} / 5`, 936, 30);

  // Top banner with active step explanation
  ctx.fillStyle = theme.card; ctx.strokeStyle = theme.primary || theme.job; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(28, 46, 904, 34, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = theme.fg; ctx.textAlign = 'center'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(RING_STEPS[s], 480, 67);

  // CPU Box + Local APIC
  dBox(ctx, hits, 28,  104, 232, 118, 'CPU Core', s === 0 ? 'Writing SQ + Doorbell' : s === 4 ? 'ISR → DPC → Wake App!' : 'FREE for other apps', s === 0 || s === 4 ? theme.job : theme.border, 'deep_ring');
  dBox(ctx, hits, 28,  256, 232, 76,  'Local APIC', 'MMIO 0xFEE0_0000', s === 3 ? theme.irq : theme.border, 'deep_ring', s === 3 ? (theme.isLight ? '#fef3c7' : '#3d2a0d') : theme.card);

  // RAM SQ / CQ / DMA Data Buffer
  dBox(ctx, hits, 316, 104, 616, 228, '', '', theme.mem, 'deep_ring');
  ctx.fillStyle = theme.mem; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('SYSTEM RAM (SHARED DMA MEMORY)', 334, 126);

  const drawRingSlots = (label, ox, oy, head, tail, color) => {
    ctx.fillStyle = theme.fg; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${label}  (H:${head} T:${tail})`, ox, oy - 8);
    for (let i = 0; i < 6; i++) {
      const sx = ox + i * 44;
      const active = i === tail || i === head;
      ctx.fillStyle = active ? color : theme.bg;
      ctx.strokeStyle = i === tail ? theme.job : i === head ? theme.dma : theme.border;
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath(); ctx.roundRect(sx, oy, 38, 36, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = active ? (theme.isLight ? '#ffffff' : '#0f172a') : theme.muted;
      ctx.textAlign = 'center'; ctx.fillText(String(i), sx + 19, oy + 22);
    }
  };
  drawRingSlots('Submission Queue (SQ)', 336, 158, dp.ringSqHead, dp.ringSqTail, s === 0 || s === 1 ? theme.job : theme.mem);
  drawRingSlots('Completion Queue (CQ)', 636, 158, dp.ringCqHead, dp.ringCqTail, s >= 3 ? theme.irq : theme.mem);

  // DMA Payload Buffer in RAM
  dBox(ctx, hits, 336, 226, 566, 86, s === 2 ? 'DMA PAYLOAD LANDING HERE (ZERO CPU COPY!)' : 'RAM Data Buffer (64 KB Pages)', 'Pinned physical pages mapped by OS driver', s === 2 ? theme.dma : theme.border, 'deep_ring', s === 2 ? (theme.isLight ? '#dcfce7' : '#0f2e22') : theme.bg);

  // Bottom: NVMe / NIC Device
  dBox(ctx, hits, 28, 380, 904, 128, '', '', theme.dma, 'deep_ring');
  ctx.fillStyle = theme.dma; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('NVMe SSD / 2.5GbE NIC CONTROLLER (PCIe)', 44, 404);
  dBox(ctx, hits, 44,  422, 260, 68, 'MMIO Doorbell', s === 0 ? 'RING! New Tail' : 'Waiting for Tail', s === 0 ? theme.job : theme.border, 'deep_ring');
  dBox(ctx, hits, 344, 422, 272, 68, 'DMA Engine', s === 1 ? 'Fetching SQ Desc' : s === 2 ? 'Streaming MWr64 → RAM' : 'Idle', s === 1 || s === 2 ? theme.dma : theme.border, 'deep_ring');
  dBox(ctx, hits, 656, 422, 260, 68, 'MSI-X Vector Table', s === 3 ? 'Firing MWr → APIC!' : 'Target: 0xFEE0_0000', s === 3 ? theme.irq : theme.border, 'deep_ring');

  // Step-specific flow arrows
  if (s === 0) { dArrow(ctx, 260, 162, 316, 162, theme.job); dArrow(ctx, 144, 222, 144, 422, theme.job); }
  if (s === 1) { dArrow(ctx, 480, 422, 480, 198, theme.job); }
  if (s === 2) { dArrow(ctx, 480, 422, 480, 312, theme.dma); }
  if (s === 3) { dArrow(ctx, 786, 422, 786, 198, theme.irq); dArrow(ctx, 656, 456, 260, 294, theme.irq); }
  if (s === 4) { dArrow(ctx, 144, 256, 144, 222, theme.irq); }
  dom.deepReadout.textContent = 'MSI-X is a PCIe memory write — not a physical interrupt pin!';
}

function drawDeepGpu(ctx, hits) {
  const dp = state.deep;
  const g = (state.liveMode && state.liveData && state.liveData.gpu && state.liveData.gpu.available) ? state.liveData.gpu : null;
  const gName = g ? g.name : 'NVIDIA GeForce RTX 4060 Ti (Sim)';
  const loadPct = dp.gpuStress > 0 ? Math.min(99, Math.round(72 + Math.sin(state.simTime * 6) * 18)) : (g ? Math.round(g.util_pct) : Math.round(state.gpuLoad));
  const mcPct = dp.gpuStress > 0 ? 68 : (g && g.mem_ctrl_pct != null ? Math.round(g.mem_ctrl_pct) : Math.round(loadPct * 0.65));
  const vramPct = dp.gpuVramSimPct != null ? dp.gpuVramSimPct : (g && g.vram_used_gb != null && g.vram_total_gb ? Math.round((g.vram_used_gb / g.vram_total_gb) * 100) : Math.round(state.vramUsedPct));
  const encPct = dp.gpuMediaPulse > 0 ? 64 : (g && g.video_encode_pct != null ? Math.round(g.video_encode_pct) : 0);
  const decPct = dp.gpuMediaPulse > 0 ? 48 : (g && g.video_decode_pct != null ? Math.round(g.video_decode_pct) : 0);
  const pwrStr = g && g.power_w != null ? `${g.power_w.toFixed(1)}${g.power_limit_w ? `/${Math.round(g.power_limit_w)}` : ''}W` : `${Math.round(14 + loadPct * 1.35)}W`;
  const clkStr = g && g.clock_gpu_mhz != null ? `${g.clock_gpu_mhz} MHz` : `${Math.round(210 + loadPct * 23)} MHz`;
  const fanStr = g && g.fan_pct != null ? `${Math.round(g.fan_pct)}%${g.fan_pct === 0 ? ' (0-RPM)' : ''}` : (loadPct > 35 ? '42%' : '0% (0-RPM)');
  const pcieStr = g && g.pcie_label ? `${g.pcie_label}${g.pcie_max_gb_s ? ` · ${g.pcie_max_gb_s} GB/s` : ''}` : 'PCIe Gen4 x8 · 15.75 GB/s';

  ctx.fillStyle = theme.muted; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textAlign = 'left';
  ctx.fillText(`GPU SILICON INTERNALS · ${gName.slice(0, 34)}`, 24, 30);
  ctx.textAlign = 'right'; ctx.fillStyle = loadPct > 20 ? theme.draw : theme.muted;
  ctx.fillText(`${loadPct}% Core · ${clkStr} · ${pwrStr}${g && g.pstate ? ` · ${g.pstate}` : ''}`, 936, 30);

  // Host Command Processor + GigaThread Engine
  dBox(ctx, hits, 28,  52, 420, 74, 'Host / Command Processor', `BAR Pushbuffer · ${pcieStr}`, theme.draw, 'deep_gpu_fe');
  dBox(ctx, hits, 492, 52, 440, 74, 'GigaThread / Work Scheduler', `Dispatching warps · Active: ${loadPct}%`, loadPct > 10 ? theme.draw : theme.border, 'deep_gpu_fe', loadPct > 25 ? (theme.isLight ? '#dcfce7' : '#0f2e22') : theme.card);
  dArrow(ctx, 448, 89, 492, 89, theme.draw);

  // Streaming Multiprocessor Array (CUDA / Tensor / RT)
  dBox(ctx, hits, 28, 152, 904, 168, '', '', theme.draw, 'deep_gpu_sm');
  ctx.fillStyle = theme.draw; ctx.textAlign = 'left'; ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('STREAMING MULTIPROCESSOR (SM) ARRAY — PARALLEL SHADERS, AI & RAY TRACING', 44, 174);
  dArrow(ctx, 712, 126, 712, 152, theme.draw);

  const sms = [
    ['SM 0', 'CUDA'], ['SM 1', 'CUDA'], ['SM 2', 'CUDA'], ['SM 3', 'CUDA'],
    ['Tensor', 'AI/DLSS'], ['RT Core', 'BVH Ray'],
  ];
  sms.forEach(([nm, sb], i) => {
    const sx = 44 + i * 147;
    const lit = loadPct > 5 && ((Math.floor(state.simTime * 5) + i) % (loadPct > 65 ? 2 : 3) === 0 || loadPct > 80);
    dBox(ctx, hits, sx, 190, 136, 56, nm, sb, lit ? theme.draw : theme.border, 'deep_gpu_sm', lit ? (theme.isLight ? '#dcfce7' : '#0f2e22') : theme.bg);
    const lit2 = loadPct > 15 && ((Math.floor(state.simTime * 5) + i + 1) % (loadPct > 65 ? 2 : 3) === 0 || loadPct > 85);
    dBox(ctx, hits, sx, 254, 136, 52, `${nm}b`, i >= 4 ? (i === 4 ? 'FP16/FP8' : 'Tri Hit') : 'FP32/INT', lit2 ? theme.mem : theme.border, 'deep_gpu_sm', lit2 ? (theme.isLight ? '#e0f2fe' : '#0c233a') : theme.bg);
  });

  // Unified L2 Cache + GDDR6 Memory Controller
  dArrow(ctx, 280, 320, 280, 348, theme.mem);
  dArrow(ctx, 680, 320, 680, 348, theme.mem);
  dBox(ctx, hits, 28,  348, 434, 70, 'Unified GPU L2 Cache', '32 MB SRAM on Ada (slashes GDDR6 traffic)', theme.mem, 'deep_gpu_l2');
  const vramWarn = vramPct >= 94 ? theme.err : vramPct >= 85 ? theme.irq : theme.mem;
  dBox(ctx, hits, 492, 348, 440, 70, `GDDR6 Mem Ctrl (${mcPct}% busy)`, `VRAM ${vramPct}%${vramPct >= 85 ? ' ⚠ HIGH PRESSURE' : ''} · Fan ${fanStr}`, vramWarn, 'deep_gpu_mc', vramPct >= 94 ? (theme.isLight ? '#fee2e2' : '#3b1519') : vramPct >= 85 ? (theme.isLight ? '#fef3c7' : '#3d2a0d') : theme.card);
  dArrow(ctx, 462, 383, 492, 383, theme.mem);

  // Fixed-function Media & Display Engines
  const encCol = encPct > 0 ? theme.irq : theme.border;
  const decCol = decPct > 0 ? theme.mem : theme.border;
  dBox(ctx, hits, 28,  444, 286, 66, `NVENC (${encPct}%)`, 'H.264 / HEVC / AV1 Encode', encCol, 'deep_gpu_media', encPct > 0 ? (theme.isLight ? '#fef3c7' : '#3d2a0d') : theme.card);
  dBox(ctx, hits, 336, 444, 286, 66, `NVDEC (${decPct}%)`, 'Hardware 4K/8K Video Decode', decCol, 'deep_gpu_media', decPct > 0 ? (theme.isLight ? '#e0f2fe' : '#0c233a') : theme.card);
  const etwLive = (state.liveMode && state.liveData && state.liveData.etw) ? state.liveData.etw : null;
  const dispSub = etwLive && etwLive.fps != null
    ? `${Math.round(etwLive.fps)} FPS · ${etwLive.frame_time_ms.toFixed(1)}ms${g && g.temp_c != null ? ` · ${Math.round(g.temp_c)}°C` : ''}`
    : (g && g.temp_c != null ? `${Math.round(g.temp_c)}°C · HDMI / DP Out` : 'Scanout → Monitor VSync');
  dBox(ctx, hits, 644, 444, 288, 66, 'Display Engine', dispSub, loadPct > 20 ? theme.draw : theme.border, 'deep_gpu_media');
  dom.deepReadout.textContent = (g && g.throttles && g.throttles.length)
    ? `Throttle active: ${g.throttles.join(', ')}`
    : (etwLive && etwLive.fps != null ? `${Math.round(etwLive.fps)} FPS (1% ${etwLive.low_1pct_fps != null ? Math.round(etwLive.low_1pct_fps) : '—'}) · ${pcieStr}` : `VRAM ${vramPct}% · ${pcieStr}`);
}

export function drawDeepDive() {
  if (state.layoutMode !== 'deep') return;
  const rect = dom.deepCanvas.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (dom.deepCanvas.width !== w * dpr || dom.deepCanvas.height !== h * dpr) {
    dom.deepCanvas.width = w * dpr;
    dom.deepCanvas.height = h * dpr;
  }
  deepCtx.setTransform((w * dpr) / 960, 0, 0, (h * dpr) / 540, 0, 0);
  deepCtx.clearRect(0, 0, 960, 540);
  deepCtx.fillStyle = theme.bg;
  deepCtx.fillRect(0, 0, 960, 540);
  const hits = [];
  if (state.deepTab === 'cpu') drawDeepCpu(deepCtx, hits);
  else if (state.deepTab === 'ddr5') drawDeepDdr5(deepCtx, hits);
  else if (state.deepTab === 'pcie') drawDeepPcie(deepCtx, hits);
  else if (state.deepTab === 'ring') drawDeepRing(deepCtx, hits);
  else drawDeepGpu(deepCtx, hits);
  state.deepHits = hits;
}
