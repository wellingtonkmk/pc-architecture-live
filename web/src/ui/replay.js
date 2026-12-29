import { dom } from '../dom.js';
import { state } from '../state.js';
import { theme } from '../theme.js';

export function makeRecordFrame() {
  if (state.liveMode && state.liveData) {
    const d = state.liveData;
    const sn = d.sensors && d.sensors.available ? d.sensors : null;
    const etw = d.etw || null;
    return {
      ts: new Date().toISOString(),
      cpu_pct: d.cpu.overall_pct,
      cpu_temp_c: sn && sn.cpu_temp_c != null ? sn.cpu_temp_c : '',
      cpu_power_w: sn && sn.cpu_power_w != null ? sn.cpu_power_w : '',
      vrm_temp_c: sn && sn.vrm_temp_c != null ? sn.vrm_temp_c : '',
      ram_pct: d.ram.used_pct,
      gpu_pct: d.gpu && d.gpu.available ? d.gpu.util_pct : 0,
      gpu_pcie: d.gpu ? (d.gpu.pcie_label || '') : '',
      gpu_w: d.gpu && d.gpu.power_w != null ? d.gpu.power_w : '',
      fps: etw && etw.fps != null ? etw.fps : '',
      dpc_pct: etw && etw.dpc_pct != null ? etw.dpc_pct : '',
      isr_pct: etw && etw.isr_pct != null ? etw.isr_pct : '',
      disk_r_mb_s: d.disk.read_mb_s,
      disk_w_mb_s: d.disk.write_mb_s,
      ssd_temp_c: sn && sn.ssd_temp_c != null ? sn.ssd_temp_c : '',
      net_rx_kb_s: d.net.rx_kb_s,
      net_tx_kb_s: d.net.tx_kb_s,
      irq_per_s: d.cpu.irq_per_s,
      raw: d,
    };
  }
  const cpuPct = Math.round(state.cores.reduce((s, c) => s + (c.stage !== 'IDLE' ? 100 : c.busyHist * 40), 0) / state.cores.length);
  return {
    ts: new Date().toISOString(),
    cpu_pct: cpuPct,
    cpu_temp_c: '',
    cpu_power_w: '',
    vrm_temp_c: '',
    ram_pct: state.ramUsedPct,
    gpu_pct: Math.round(state.gpuLoad),
    gpu_pcie: 'PCIe x16 (Sim)',
    gpu_w: '',
    fps: '',
    dpc_pct: '',
    isr_pct: '',
    disk_r_mb_s: state.deviceStates.nvme === 'DMA RD' ? 64 : 0,
    disk_w_mb_s: state.deviceStates.nvme === 'DMA WR' ? 32 : 0,
    ssd_temp_c: '',
    net_rx_kb_s: state.deviceStates.nic !== 'IDLE' ? 120 : 0,
    net_tx_kb_s: 0,
    irq_per_s: state.irqCount,
    raw: null,
  };
}

export function updateReplayBar() {
  const r = state.rec;
  const show = r.recording || r.frames.length > 0;
  dom.replayBar.classList.toggle('hidden', !show);
  if (!show) return;
  dom.btnRecord.textContent = r.recording ? '■ Stop' : '● Record';
  dom.replayDot.style.background = r.recording ? theme.err : theme.job;
  dom.replayStatus.textContent = r.recording ? `Recording (${r.frames.length}s / 60s)` : (r.replaying ? 'Replaying capture' : `Captured ${r.frames.length} samples`);
  dom.replayScrubber.max = String(Math.max(0, r.frames.length - 1));
  dom.replayScrubber.disabled = r.recording || r.frames.length < 2;
  dom.replayScrubber.value = String(Math.min(r.index, Math.max(0, r.frames.length - 1)));
  dom.replayPos.textContent = r.frames.length ? `${r.index + 1} / ${r.frames.length}` : '0 / 0';
}

export function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRecording(fmt) {
  if (!state.rec.frames.length) return;
  if (fmt === 'json') {
    const clean = state.rec.frames.map(({ raw, ...rest }) => rest);
    downloadFile('pc-architecture-capture.json', JSON.stringify(clean, null, 2), 'application/json');
  } else {
    const cols = ['ts','cpu_pct','cpu_temp_c','cpu_power_w','vrm_temp_c','ram_pct','gpu_pct','gpu_pcie','gpu_w','fps','dpc_pct','isr_pct','disk_r_mb_s','disk_w_mb_s','ssd_temp_c','net_rx_kb_s','net_tx_kb_s','irq_per_s'];
    const lines = [cols.join(',')].concat(state.rec.frames.map(f => cols.map(k => JSON.stringify(f[k] ?? '')).join(',')));
    downloadFile('pc-architecture-capture.csv', lines.join('\n'), 'text/csv');
  }
}
