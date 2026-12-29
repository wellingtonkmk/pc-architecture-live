import { theme } from './theme.js';

export const colorForKind = k => k === 'mem' ? theme.mem : k === 'draw' ? theme.draw : k === 'dma' ? theme.dma : k === 'irq' ? theme.irq : theme.job;
export const badgeForKind = k => k === 'mem' ? 'bus-badge-mem' : k === 'draw' ? 'bus-badge-draw' : k === 'dma' ? 'bus-badge-dma' : k === 'irq' ? 'bus-badge-irq' : 'bus-badge-job';
export const tagForKind = k => k === 'mem' ? 'MEM' : k === 'draw' ? 'GPU' : k === 'dma' ? 'DMA' : k === 'irq' ? 'IRQ' : 'JOB';
export const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const fmtBytesRate = kb => kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB/s` : `${Math.round(kb)} KB/s`;
export const fmtBigRate = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M/s` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k/s` : `${n}/s`;
export const fmtTime = t => `${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t) % 60).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;

export function pointAlong(pts, frac) {
  let total = 0;
  const lens = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    lens.push(d);
    total += d;
  }
  let target = Math.max(0, Math.min(1, frac)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const u = lens[i] === 0 ? 0 : target / lens[i];
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * u, y: pts[i].y + (pts[i + 1].y - pts[i].y) * u };
    }
    target -= lens[i];
  }
  return pts[0];
}
