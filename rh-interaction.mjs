import { clamp } from "./plot-model.mjs?v=20261205-insets";
import { counterfactualActive, counterfactualCorrection, rootQuartet, validRoot } from "./rh-counterfactual.mjs?v=20261205-insets";

export const HYPOTHETICAL_COLOR = "#d000b5";

export class RootExperiment {
  constructor(plot, model, { changed, pause }) {
    Object.assign(this, { plot, model, changed, pause });
    this.root = null; this.correction = null; this.y = 0; this.revision = 0;
    this.clearButton = document.getElementById("clear-root");
    this.status = document.getElementById("root-status");
    this.clearButton.addEventListener("click", () => this.clear());
    plot.interaction = this;
    try {
      this.worker = new Worker(new URL("./rh-worker.mjs?v=20261205-insets", import.meta.url), { type: "module" });
      this.worker.postMessage({ type: "init", axis: model.arrays.pi_x });
      this.worker.onmessage = ({ data }) => this.complete(data);
      this.worker.onerror = event => {
        event.preventDefault(); this.worker.terminate(); this.worker = null; this.busy = false;
        this.pending = this.root ? { id: this.revision, ...this.root } : null; this.dispatch();
      };
    } catch { this.worker = null; }
  }

  world(point) {
    const b = this.plot.bounds, r = this.plot.rect;
    return { beta: b.xmin + (point.x - r.x) / r.w * (b.xmax - b.xmin),
      gamma: b.ymax - (point.y - r.y) / r.h * (b.ymax - b.ymin) };
  }
  canPlace(point) {
    const { beta, gamma } = this.world(point);
    return validRoot(beta, gamma) && Math.abs(beta - .5) > 1e-9 && Math.abs(gamma) <= this.model.yhi;
  }
  pick(point) {
    if (!this.root) return null;
    let nearest = null, distance = 10;
    rootQuartet(this.root.beta, this.root.gamma).forEach((root, index) => {
      const value = Math.hypot(point.x - this.plot.px(root.re), point.y - this.plot.py(root.im));
      if (value < distance) { distance = value; nearest = index; }
    });
    return nearest;
  }
  cursor(point) { return this.pick(point) !== null ? "grab" : this.canPlace(point) ? "crosshair" : "grab"; }

  cancelClick() { clearTimeout(this.clickTimer); this.clickTimer = null; }
  click(point) {
    if (!this.canPlace(point)) return;
    const world = this.world(point);
    this.cancelClick();
    this.clickTimer = setTimeout(() => {
      this.clickTimer = null;
      this.lastPlacement = { previous: this.root, time: performance.now() };
      this.pause(); this.setRoot(world.beta, Math.abs(world.gamma));
    }, 180);
  }
  doubleClick() {
    this.cancelClick();
    if (this.lastPlacement && performance.now() - this.lastPlacement.time < 600) {
      const previous = this.lastPlacement.previous;
      if (previous) this.setRoot(previous.beta, previous.gamma); else this.clear();
    }
    this.lastPlacement = null;
  }
  dragStart() { this.cancelClick(); this.pause(); }
  drag(handle, point) {
    this.lastPlacement = null;
    const world = this.world(point);
    const beta = clamp(world.beta, .0001, .9999);
    const gamma = clamp(Math.abs(world.gamma), .0001, this.model.yhi);
    this.setRoot(handle % 2 ? 1 - beta : beta, gamma);
  }
  keyDown(event) {
    if ((event.key === "Delete" || event.key === "Backspace") && (this.root || this.clickTimer)) {
      this.clear(); return true;
    }
    if (event.shiftKey && this.root && event.key.startsWith("Arrow")) {
      const { beta, gamma } = this.root, step = this.model.manifest.parameters.xy_spacing;
      if (event.key === "ArrowLeft") this.setRoot(clamp(beta - step, .0001, .9999), gamma);
      else if (event.key === "ArrowRight") this.setRoot(clamp(beta + step, .0001, .9999), gamma);
      else if (event.key === "ArrowUp") this.setRoot(beta, Math.min(this.model.yhi, gamma + step));
      else if (event.key === "ArrowDown") this.setRoot(beta, Math.max(.0001, gamma - step));
      this.pause(); return true;
    }
    return false;
  }

  setRoot(beta, gamma) {
    if (!validRoot(beta, gamma)) return;
    if (this.root?.beta === beta && this.root?.gamma === gamma) return;
    this.root = { beta, gamma: Math.abs(gamma) }; this.correction = null; this.error = null;
    const id = ++this.revision;
    this.pending = beta === .5 ? null : { id, ...this.root };
    if (beta === .5) this.correction = new Float64Array(this.model.arrays.pi_x.length);
    this.updateUI(); this.changed(); this.dispatch();
  }
  clear() {
    const restoreFocus = document.activeElement === this.clearButton;
    this.cancelClick(); this.lastPlacement = null; this.error = null;
    this.root = null; this.correction = null; this.pending = null; this.revision++;
    this.updateUI(); this.changed(); this.plot.updateCursor();
    if (restoreFocus) this.plot.element.focus({ preventScroll: true });
  }
  dispatch() {
    if (this.busy || !this.pending) return;
    const job = this.pending; this.pending = null; this.busy = true;
    if (this.worker) this.worker.postMessage(job);
    else setTimeout(() => {
      try { this.complete({ id: job.id, correction: counterfactualCorrection(this.model.arrays.pi_x, job.beta, job.gamma) }); }
      catch (error) { this.complete({ id: job.id, error: error.message }); }
    }, 0);
  }
  complete({ id, correction, error }) {
    this.busy = false;
    if (id === this.revision && this.root) {
      this.correction = correction ?? null; this.error = error;
      this.updateUI(); this.changed();
    }
    this.dispatch();
  }
  get active() { return counterfactualActive(this.root, this.y); }
  setY(y) {
    const before = this.active; this.y = y;
    if (before !== this.active) { this.updateUI(); this.changed(); }
  }
  updateUI() {
    this.clearButton.hidden = !this.root;
    if (!this.root) { this.status.textContent = "Hypothetical quartet cleared."; return; }
    const { beta, gamma } = this.root;
    const description = `Hypothetical quartet: real parts ${beta.toFixed(3)} and ${(1-beta).toFixed(3)}, imaginary parts plus or minus ${gamma.toFixed(3)}.`;
    const state = this.error ? "The hypothetical curve could not be calculated."
      : !this.correction ? "Calculating counterfactual curve."
        : this.active ? "The counterfactual curve is active." : `The counterfactual curve activates at y ${gamma.toFixed(3)}.`;
    this.status.textContent = `${description} ${state}`;
    this.clearButton.title = `Clear ${description}`;
  }
  draw(ctx, plot) {
    if (!this.root) return;
    const drawn = new Set();
    ctx.save(); ctx.lineCap = "round";
    for (const root of rootQuartet(this.root.beta, this.root.gamma)) {
      const key = `${root.re}:${root.im}`;
      if (drawn.has(key)) continue; drawn.add(key);
      const x = plot.px(root.re), y = plot.py(root.im);
      ctx.beginPath(); ctx.moveTo(x-5,y-5); ctx.lineTo(x+5,y+5); ctx.moveTo(x-5,y+5); ctx.lineTo(x+5,y-5);
      ctx.strokeStyle = "#ffffffdf"; ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = HYPOTHETICAL_COLOR; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.restore();
  }
}
