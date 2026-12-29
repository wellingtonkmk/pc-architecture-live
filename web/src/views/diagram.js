import { dom, nodeMap, busCtx, gpuCtx } from '../dom.js';
import { EDGES } from '../config.js';
import { state } from '../state.js';
import { theme } from '../theme.js';
import { colorForKind, tagForKind, pointAlong } from '../helpers.js';

let cachedPaths = {};
let cachedStageW = 1;
let cachedStageH = 1;
export let geometryDirty = true;
export function markGeometryDirty() { geometryDirty = true; }

function relRect(el, sr) {
  const r = el.getBoundingClientRect();
  return {
    cx: r.left - sr.left + r.width / 2,
    cy: r.top - sr.top + r.height / 2,
    left: r.left - sr.left,
    right: r.right - sr.left,
    top: r.top - sr.top,
    bottom: r.bottom - sr.top,
  };
}

export function recomputeGeometry() {
  const sr = dom.stage.getBoundingClientRect();
  cachedStageW = Math.max(1, Math.floor(sr.width));
  cachedStageH = Math.max(1, Math.floor(sr.height));
  const wide = window.innerWidth >= 960;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  if (dom.busCanvas.width !== cachedStageW * dpr || dom.busCanvas.height !== cachedStageH * dpr) {
    dom.busCanvas.width = cachedStageW * dpr;
    dom.busCanvas.height = cachedStageH * dpr;
  }

  const rects = {};
  Object.entries(nodeMap).forEach(([id, el]) => { rects[id] = relRect(el, sr); });

  const next = {};
  EDGES.forEach(edge => {
    const a = rects[edge.from];
    const b = rects[edge.to];
    if (!a || !b) return;
    if (edge.id === 'sched_cpu') {
      next[edge.id] = [{ x: a.cx, y: a.bottom }, { x: b.cx, y: b.top }];
    } else if (edge.id === 'cpu_ram') {
      next[edge.id] = wide ? [{ x: a.right, y: a.cy }, { x: b.left, y: b.cy }] : [{ x: a.cx, y: a.bottom }, { x: b.cx, y: b.top }];
    } else if (edge.id === 'cpu_bridge') {
      // Phase 3: On mobile, route cleanly along left gutter so trace never crosses behind RAM card
      next[edge.id] = wide
        ? [{ x: a.cx, y: a.bottom }, { x: a.cx, y: b.top }]
        : [{ x: a.left, y: a.cy }, { x: 4, y: a.cy }, { x: 4, y: b.cy }, { x: b.left, y: b.cy }];
    } else if (edge.id === 'ram_bridge') {
      next[edge.id] = [{ x: a.cx, y: a.bottom }, { x: a.cx, y: b.top }];
    } else if (edge.id === 'bridge_gpu') {
      next[edge.id] = [{ x: wide ? b.cx : a.cx, y: a.bottom }, { x: b.cx, y: b.top }];
    } else {
      next[edge.id] = wide
        ? [{ x: b.cx, y: a.bottom }, { x: b.cx, y: b.top }]
        : [{ x: a.right, y: a.cy }, { x: cachedStageW - 4, y: a.cy }, { x: cachedStageW - 4, y: b.cy }, { x: b.right, y: b.cy }];
    }
  });
  cachedPaths = next;
  geometryDirty = false;
}

export function drawBuses() {
  if (geometryDirty) recomputeGeometry();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  busCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  busCtx.clearRect(0, 0, cachedStageW, cachedStageH);

  const wide = window.innerWidth >= 960;
  EDGES.forEach(edge => {
    const pts = cachedPaths[edge.id];
    if (!pts) return;
    const pulse = state.edgePulse[edge.id] || 0;
    const isSelected = edge.from === state.selectedNode || edge.to === state.selectedNode ||
      (state.selectedNode === 'cache' && (edge.id === 'cpu_ram' || edge.id === 'sched_cpu'));
    const c = colorForKind(edge.kind);

    busCtx.save();
    busCtx.beginPath();
    busCtx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) busCtx.lineTo(pts[i].x, pts[i].y);
    if (edge.dashed) busCtx.setLineDash([4, 4]);
    busCtx.lineWidth = pulse > 0.1 || isSelected ? 2.4 : 1.6;
    busCtx.strokeStyle = isSelected || pulse > 0.1 ? c : theme.border;
    busCtx.globalAlpha = isSelected ? 0.9 : (pulse > 0.1 ? 0.45 + pulse * 0.45 : 0.7);
    busCtx.stroke();
    busCtx.restore();

    if (wide) {
      const mid = pointAlong(pts, 0.5);
      const label = state.busMode ? edge.labelBus : edge.labelGuided;
      busCtx.save();
      busCtx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = busCtx.measureText(label).width;
      busCtx.fillStyle = theme.card;
      busCtx.strokeStyle = isSelected ? c : theme.border;
      busCtx.lineWidth = 1;
      busCtx.beginPath();
      busCtx.roundRect(mid.x - tw / 2 - 5, mid.y - 9, tw + 10, 18, 4);
      busCtx.fill();
      busCtx.stroke();
      busCtx.fillStyle = isSelected ? c : theme.muted;
      busCtx.textAlign = 'center';
      busCtx.textBaseline = 'middle';
      busCtx.fillText(label, mid.x, mid.y);
      busCtx.restore();
    }
  });

  state.packets.forEach(p => {
    const pts = cachedPaths[p.edgeId];
    if (!pts) return;
    const frac = p.dir === 1 ? p.t : 1 - p.t;
    const pos = pointAlong(pts, frac);
    const trail = pointAlong(pts, Math.max(0, Math.min(1, p.dir === 1 ? p.t - 0.14 : 1 - p.t + 0.14)));
    const c = colorForKind(p.kind);

    busCtx.beginPath();
    busCtx.moveTo(trail.x, trail.y);
    busCtx.lineTo(pos.x, pos.y);
    busCtx.strokeStyle = c;
    busCtx.lineWidth = 3;
    busCtx.lineCap = 'round';
    busCtx.globalAlpha = 0.48;
    busCtx.stroke();

    const txt = p.label || tagForKind(p.kind);
    busCtx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const pw = Math.max(24, busCtx.measureText(txt).width + 10);
    const ph = 18;

    // Fast translucent outer halo (replaces expensive shadowBlur)
    busCtx.globalAlpha = 0.24;
    busCtx.fillStyle = c;
    busCtx.beginPath();
    busCtx.roundRect(pos.x - pw / 2 - 2.5, pos.y - ph / 2 - 2.5, pw + 5, ph + 5, 11);
    busCtx.fill();

    busCtx.globalAlpha = 1;
    busCtx.beginPath();
    busCtx.roundRect(pos.x - pw / 2, pos.y - ph / 2, pw, ph, 9);
    busCtx.fill();
    busCtx.fillStyle = theme.isLight ? '#ffffff' : '#0f172a';
    busCtx.textAlign = 'center';
    busCtx.textBaseline = 'middle';
    busCtx.fillText(txt, pos.x, pos.y + 0.5);
  });
}

export function drawDisplay() {
  const rect = dom.gpuCanvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  if (dom.gpuCanvas.width !== w * dpr || dom.gpuCanvas.height !== h * dpr) {
    dom.gpuCanvas.width = w * dpr;
    dom.gpuCanvas.height = h * dpr;
  }
  gpuCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  gpuCtx.fillStyle = theme.bg;
  gpuCtx.fillRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2 + 2, sz = Math.min(w, h) * 0.28;
  const a = state.displayPhase, b = a * 0.65;
  const verts = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]].map(([x,y,z]) => {
    const x1 = x * Math.cos(a) - z * Math.sin(a), z1 = x * Math.sin(a) + z * Math.cos(a);
    const y2 = y * Math.cos(b) - z1 * Math.sin(b), z2 = y * Math.sin(b) + z1 * Math.cos(b);
    const s = 2.6 / (3.4 + z2);
    return { x: cx + x1 * sz * s * 1.4, y: cy + y2 * sz * s * 1.4 };
  });
  gpuCtx.strokeStyle = theme.draw;
  gpuCtx.lineWidth = state.displayPulse > 0.2 ? 2 : 1.4;
  gpuCtx.globalAlpha = 0.55 + state.displayPulse * 0.45;
  gpuCtx.beginPath();
  [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]].forEach(([i,j]) => {
    gpuCtx.moveTo(verts[i].x, verts[i].y);
    gpuCtx.lineTo(verts[j].x, verts[j].y);
  });
  gpuCtx.stroke();
  gpuCtx.globalAlpha = 1;
  gpuCtx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
  gpuCtx.fillStyle = theme.muted;
  gpuCtx.fillText(state.lastFrameTag, 6, 14);
}
