import { dom } from './dom.js';
import { state } from './state.js';
import { theme } from './theme.js';

export function drawSparkline(canvas, data, color, maxHint) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const maxVal = Math.max(maxHint || 1, ...data, 1);
  const step = w / Math.max(1, data.length - 1);

  ctx.beginPath();
  data.forEach((v, i) => {
    const x = i * step;
    const y = h - 2 - (Math.min(maxVal, v) / maxVal) * (h - 4);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
}

export function drawAllSparks() {
  drawSparkline(dom.sparks.cpu, state.hist.cpu, theme.job, 100);
  drawSparkline(dom.sparks.ram, state.hist.ram, theme.mem, 100);
  drawSparkline(dom.sparks.gpu, state.hist.gpu, theme.draw, 100);
  drawSparkline(dom.sparks.disk, state.hist.disk, theme.dma, 10);
  drawSparkline(dom.sparks.net, state.hist.net, theme.mem, 128);
  drawSparkline(dom.sparks.irq, state.hist.irq, theme.irq, 5000);
}
