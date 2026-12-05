import { PrimeZoomWindow } from "./plot-model.mjs?v=20261205-insets";
import { drawInsetGrid } from "./canvas-plot.mjs?v=20261205-insets";

const VERTICAL_STRETCH = 1.5;

/** A pinned inset connected to its draggable, keyboard-accessible source. */
export class PrimeInset {
  constructor(plot, model, drawCurves, { initialX, placement = "bottom-right", name = "Prime zoom window" } = {}) {
    Object.assign(this, { plot, model, drawCurves, placement });
    this.selection = new PrimeZoomWindow(model, plot.bounds, { initialX });
    this.clip = document.createElement("div"); this.clip.className = "prime-window-clip";
    this.handle = document.createElement("div"); this.handle.className = "prime-window";
    this.handle.tabIndex = 0; this.handle.setAttribute("role", "slider");
    this.handle.setAttribute("aria-label", name);
    this.handle.setAttribute("aria-orientation", "horizontal");
    this.handle.setAttribute("aria-describedby", "prime-help");
    this.clip.append(this.handle); plot.element.append(this.clip);
    this.handle.hidden = !this.selection.available;
    if (!this.selection.available) return;
    this.handle.setAttribute("aria-valuemin", this.selection.intervals[0][0]);
    this.handle.setAttribute("aria-valuemax", this.selection.intervals.at(-1)[1]);
    this.bindInteractions();
  }
  moveTo(x) { this.selection.moveTo(x); this.plot.request(); }
  bindInteractions() {
    let drag = null;
    this.handle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || drag) return;
      event.preventDefault(); event.stopPropagation(); this.handle.focus({ preventScroll: true });
      this.handle.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, pointerX: event.clientX, centerX: this.selection.centerX };
      this.handle.classList.add("dragging");
    });
    this.handle.addEventListener("pointermove", event => {
      if (!drag || event.pointerId !== drag.id) return;
      const span = this.selection.domain.xmax - this.selection.domain.xmin;
      this.moveTo(drag.centerX + (event.clientX - drag.pointerX) / this.plot.rect.w * span);
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
      this.handle.addEventListener(name, event => {
        if (drag?.id !== event.pointerId) return;
        drag = null; this.handle.classList.remove("dragging");
      });
    }
    this.handle.addEventListener("dblclick", event => {
      event.preventDefault(); this.selection.reset(); this.plot.request();
    });
    this.handle.addEventListener("keydown", event => {
      const step = this.model.manifest.parameters.x_spacing * (event.shiftKey ? 10 : 1);
      if (event.key === "ArrowLeft") this.moveTo(this.selection.centerX - step);
      else if (event.key === "ArrowRight") this.moveTo(this.selection.centerX + step);
      else if (event.key === "Home") this.moveTo(this.selection.intervals[0][0]);
      else if (event.key === "End") this.moveTo(this.selection.intervals.at(-1)[1]);
      else return;
      event.preventDefault(); event.stopPropagation();
    });
  }
  layout(plot) {
    const s = this.selection, b = s.bounds, r = plot.rect;
    if (!b) return;
    Object.assign(this.clip.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    Object.assign(this.handle.style, { left: `${plot.px(b.xmin) - r.x}px`, top: `${plot.py(b.ymax) - r.y}px`,
      width: `${plot.px(b.xmax) - plot.px(b.xmin)}px`, height: `${plot.py(b.ymin) - plot.py(b.ymax)}px` });
    this.handle.setAttribute("aria-valuenow", s.centerX);
    this.handle.setAttribute("aria-valuetext", `x ${s.centerX.toFixed(2)}, bottom y ${b.ymin.toFixed(2)}, ${s.magnification} times horizontal and ${s.magnification * VERTICAL_STRETCH} times vertical magnification`);

    // Keep the selected data rectangle fixed; only the pinned view is taller.
    const width = r.w * s.fractionX, height = r.h * s.fractionY * VERTICAL_STRETCH;
    const topLeft = this.placement === "top-left";
    const rect = { x: topLeft ? r.x + 8 : r.x + r.w - width - 8,
      y: topLeft ? r.y + 8 : r.y + r.h - height - 8, w: width, h: height };
    this.inset = { bounds: b, rect,
      px: x => rect.x + (x - b.xmin) / (b.xmax - b.xmin) * rect.w,
      py: y => rect.y + rect.h - (y - b.ymin) / (b.ymax - b.ymin) * rect.h };
    this.source = { x: plot.px(b.xmin), y: plot.py(b.ymax),
      w: plot.px(b.xmax) - plot.px(b.xmin), h: plot.py(b.ymin) - plot.py(b.ymax) };
  }
  drawConnections(ctx) {
    if (!this.inset) return;
    const a = this.source, b = this.inset.rect;
    // Join corresponding outer corners: left and right edges form an uncrossed
    // pair even when the inset's source is dragged past the other window.
    const topLeft = this.placement === "top-left";
    const sourceY = topLeft ? a.y : a.y + a.h;
    const insetY = topLeft ? b.y + b.h : b.y;
    ctx.save(); ctx.beginPath();
    ctx.moveTo(a.x, sourceY); ctx.lineTo(b.x, insetY);
    ctx.moveTo(a.x + a.w, sourceY); ctx.lineTo(b.x + b.w, insetY);
    ctx.strokeStyle = "#92979f"; ctx.lineWidth = .8; ctx.stroke(); ctx.restore();
  }
  drawInset(ctx) {
    if (!this.inset) return;
    const inset = this.inset, rect = inset.rect;
    ctx.save();
    ctx.fillStyle = "#fff"; ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    drawInsetGrid(ctx, inset);
    ctx.save(); ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
    this.drawCurves(ctx, inset); ctx.restore();
    ctx.strokeStyle = "#777e87"; ctx.lineWidth = 1; ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
  }
}
