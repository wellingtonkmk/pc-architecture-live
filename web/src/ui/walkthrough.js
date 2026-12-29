import { dom, moboFilterBtns, deepTabBtns } from '../dom.js';
import { WALKTHROUGHS } from '../config.js';
import { state } from '../state.js';
import { markGeometryDirty, drawBuses } from '../views/diagram.js';
import { drawMobo } from '../views/mobo.js';
import { renderDeepActions, runDeepAction, drawDeepDive } from '../views/deep.js';
import { renderInspector } from './inspector.js';

export function setLayoutMode(mode) {
  state.layoutMode = (mode === 'mobo' || mode === 'deep') ? mode : 'diagram';
  const isMobo = state.layoutMode === 'mobo';
  const isDeep = state.layoutMode === 'deep';
  dom.stage.classList.toggle('hidden', isMobo || isDeep);
  dom.moboView.classList.toggle('hidden', !isMobo);
  dom.deepView.classList.toggle('hidden', !isDeep);
  dom.btnLayout.textContent = isDeep ? 'Layout: Deep Dive' : isMobo ? 'Layout: Motherboard' : 'Layout: Diagram';
  dom.busHint.textContent = isDeep
    ? 'Silicon & Protocol Labs: Pipeline · DDR5 · PCIe · MSI-X'
    : isMobo
      ? 'ATX Topology: Dual-Ch DDR5 · CPU PCIe · DMI ↔ PCH'
      : (state.busMode ? 'Protocols: DDR5 · PCIe Gen4/5 · DMA · IRQ' : 'Paths: DDR5 · PCIe x16 · DMA · IRQ');
  if (isDeep) {
    renderDeepActions();
    drawDeepDive();
  } else if (isMobo) {
    drawMobo();
  } else {
    markGeometryDirty();
    drawBuses();
  }
}

export function applyWalkthroughStep() {
  const steps = WALKTHROUGHS[state.wt.scenario] || WALKTHROUGHS.texture;
  state.wt.step = Math.max(0, Math.min(steps.length - 1, state.wt.step));
  const cur = steps[state.wt.step];
  dom.wtCounter.textContent = `${state.wt.step + 1} / ${steps.length}`;
  dom.wtText.textContent = cur.text;
  dom.wtPrev.disabled = state.wt.step === 0;
  dom.wtNext.textContent = state.wt.step === steps.length - 1 ? 'Restart' : 'Next';

  setLayoutMode(cur.layout);
  if (cur.layout === 'mobo' && cur.filter) {
    state.moboBusFilter = cur.filter;
    moboFilterBtns.forEach(b => b.classList.toggle('is-active', b.getAttribute('data-bus-filter') === cur.filter));
    drawMobo();
  }
  if (cur.layout === 'deep' && cur.tab) {
    state.deepTab = cur.tab;
    deepTabBtns.forEach(b => b.classList.toggle('is-active', b.getAttribute('data-deep-tab') === cur.tab));
    renderDeepActions();
  }
  if (typeof cur.ringStep === 'number') state.deep.ringStep = cur.ringStep;
  if (cur.deepAction) runDeepAction(cur.deepAction);
  if (cur.node) state.selectedNode = cur.node;
  renderInspector();
  if (cur.layout === 'deep') drawDeepDive();
}
