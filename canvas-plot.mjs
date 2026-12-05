import { clamp, Viewport } from "./plot-model.mjs?v=20261205-insets";

const LABEL_COLOR = "#607187";
const FONT = '11px "Avenir Next", "Segoe UI", sans-serif';
const LABEL_FONT = 'italic 12px Georgia, "Times New Roman", serif';

/** Center an axis label, allowing a colored, vertically stacked fraction. */
function drawAxisLabel(ctx, label, x, y) {
  const parts = typeof label === "string" ? [{ text: label }] : label;
  const font = ctx.font;
  const widths = parts.map(part => part.fraction ? 8 : ctx.measureText(part.text).width);
  let left = x - widths.reduce((sum, width) => sum + width, 0) / 2;
  ctx.save(); ctx.textBaseline = "middle";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i], width = widths[i];
    ctx.fillStyle = part.color ?? LABEL_COLOR;
    if (part.fraction) {
      ctx.font = '8px Georgia, "Times New Roman", serif'; ctx.textAlign = "center";
      ctx.fillText(part.fraction[0], left + width / 2, y - 4);
      ctx.fillText(part.fraction[1], left + width / 2, y + 4);
      ctx.beginPath(); ctx.moveTo(left + .5, y); ctx.lineTo(left + width - .5, y);
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = .7; ctx.stroke();
    } else {
      ctx.font = font; ctx.textAlign = "left"; ctx.fillText(part.text, left, y);
    }
    left += width;
  }
  ctx.restore();
}

export function formatNumber(value) {
  if (Math.abs(value) < 1e-12) return "0";
  if (Math.abs(value) >= 1e5 || Math.abs(value) < 1e-3) return value.toExponential(1).replace("e+", "e");
  return String(Number(value.toPrecision(5))).replace("-", "−");
}

function ticks(low, high, target = 5) {
  const rough = (high - low) / target;
  const power = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / power;
  const step = [1, 2, 2.5, 5, 10].find(value => value >= normalized) * power;
  const values = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step * 1e-8 && values.length < 50; value += step) {
    values.push(Math.abs(value) < step * 1e-8 ? 0 : value);
  }
  return values;
}

/** Two canvas layers keep the expensive heatmap separate from moving markers. */
export class CanvasPlot {
  constructor(element, { bounds, minimumX, minimumY, domain = bounds, square = false, heatmap = false,
    xLabel, yLabel, labelFont = LABEL_FONT, base, overlay = () => {}, prepare = () => false, interactive = true }) {
    this.element = element;
    this.viewport = new Viewport(bounds, minimumX, minimumY, domain);
    Object.assign(this, { square, heatmap, xLabel, yLabel, labelFont, base, overlay, prepare });
    this.baseCanvas = document.createElement("canvas");
    this.overlayCanvas = document.createElement("canvas");
    this.baseCanvas.setAttribute("aria-hidden", "true");
    this.overlayCanvas.setAttribute("aria-hidden", "true");
    element.append(this.baseCanvas, this.overlayCanvas);
    this.pointers = new Map();
    this.gesture = null;
    this.interaction = null;
    this.dirty = true;
    this.pending = false;
    this.resizeObserver = new ResizeObserver(() => this.request(true));
    this.resizeObserver.observe(element);
    if (interactive) this.bindInteractions();
    this.request(true);
  }
  get bounds() { return this.viewport.bounds; }
  px(x) { return this.rect.x + (x - this.bounds.xmin) / (this.bounds.xmax - this.bounds.xmin) * this.rect.w; }
  py(y) { return this.rect.y + this.rect.h - (y - this.bounds.ymin) / (this.bounds.ymax - this.bounds.ymin) * this.rect.h; }
  clip(context, callback) {
    const r = this.rect;
    context.save(); context.beginPath(); context.rect(r.x, r.y, r.w, r.h); context.clip();
    callback(context);
    context.restore();
  }
  request(base = false) {
    this.dirty ||= base;
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      this.render();
    });
  }
  render() {
    if (this.prepare(this)) this.dirty = true;
    const width = this.element.clientWidth, height = this.element.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (width !== this.width || height !== this.height || dpr !== this.dpr) {
      Object.assign(this, { width, height, dpr });
      for (const canvas of [this.baseCanvas, this.overlayCanvas]) {
        canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      }
      const availableW = Math.max(20, width - 55), availableH = Math.max(20, height - 43);
      const aspect = this.dataAspect ?? 1;
      const w = this.square ? Math.min(availableW, availableH * aspect) : availableW;
      const h = this.square ? w / aspect : availableH;
      this.rect = { x: 46 + (availableW - w) / 2, y: 8 + (availableH - h) / 2, w, h };
      // Position sibling overlay controls against the data area, not the card.
      this.element.parentElement?.style.setProperty("--plot-left", `${this.rect.x}px`);
      this.element.parentElement?.style.setProperty("--plot-right", `${width - this.rect.x - this.rect.w}px`);
      this.element.parentElement?.style.setProperty("--plot-top", `${this.rect.y}px`);
      this.dirty = true;
    }
    if (this.dirty) {
      const ctx = this.baseCanvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height);
      this.clip(ctx, () => this.base(ctx, this));
      this.drawAxes(ctx);
      this.dirty = false;
    }
    const context = this.overlayCanvas.getContext("2d");
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    this.clip(context, () => this.overlay(context, this));
    this.updateCursor();
  }
  drawAxes(ctx) {
    const r = this.rect;
    const xticks = ticks(this.bounds.xmin, this.bounds.xmax, r.w < 280 ? 3 : 5);
    const yticks = ticks(this.bounds.ymin, this.bounds.ymax, r.h < 200 ? 3 : 5);
    ctx.font = FONT; ctx.lineWidth = 1;
    this.clip(ctx, () => {
      for (const [values, vertical] of [[xticks, true], [yticks, false]]) {
        for (const value of values) {
          ctx.strokeStyle = this.heatmap ? (value === 0 ? "#ffffff10" : "#ffffff08") : (value === 0 ? "#c5d1e0" : "#e9eef5");
          ctx.beginPath();
          if (vertical) { ctx.moveTo(this.px(value), r.y); ctx.lineTo(this.px(value), r.y + r.h); }
          else { ctx.moveTo(r.x, this.py(value)); ctx.lineTo(r.x + r.w, this.py(value)); }
          ctx.stroke();
        }
      }
    });
    ctx.strokeStyle = "#cbd6e4"; ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = LABEL_COLOR; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const value of xticks) {
      const label = formatNumber(value), half = ctx.measureText(label).width / 2;
      ctx.fillText(label, clamp(this.px(value), half + 2, this.width - half - 2), r.y + r.h + 6);
    }
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (const value of yticks) ctx.fillText(formatNumber(value), r.x - 6, this.py(value));
    ctx.font = this.labelFont;
    drawAxisLabel(ctx, this.xLabel, r.x + r.w / 2, r.y + r.h + 26);
    ctx.save(); ctx.translate(r.x - 36, r.y + r.h / 2); ctx.rotate(-Math.PI / 2);
    drawAxisLabel(ctx, this.yLabel, 0, 0); ctx.restore();
  }
  local(event) {
    const box = this.element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  inside(point) {
    const r = this.rect;
    return r && point.x >= r.x && point.x <= r.x + r.w && point.y >= r.y && point.y <= r.y + r.h;
  }
  zoom(factor, point) {
    const r = this.rect;
    this.viewport.zoom(factor, clamp((point.x - r.x) / r.w, 0, 1), clamp(1 - (point.y - r.y) / r.h, 0, 1));
    this.request(true);
  }
  panPixels(dx, dy) {
    const b = this.bounds;
    this.viewport.pan(-dx / this.rect.w * (b.xmax - b.xmin), dy / this.rect.h * (b.ymax - b.ymin));
    this.request(true);
  }
  updateCursor(point = this.lastPointer) {
    if (this.pointers.size && (this.gesture?.moved || this.gesture?.handle != null || this.pointers.size > 1)) {
      this.element.style.cursor = "grabbing";
    } else this.element.style.cursor = point && this.inside(point) ? this.interaction?.cursor(point) ?? "" : "";
  }
  bindInteractions() {
    const el = this.element;
    el.addEventListener("wheel", event => {
      const point = this.local(event);
      if (!this.inside(point)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.height : 1;
      this.zoom(Math.exp(clamp(-event.deltaY * unit * .002, -2, 2)), point);
    }, { passive: false });
    el.addEventListener("dblclick", event => {
      if (!this.inside(this.local(event))) return;
      this.interaction?.doubleClick?.();
      event.preventDefault(); this.viewport.reset(); this.request(true);
    });
    el.addEventListener("pointerdown", event => {
      const point = this.local(event);
      if (event.button !== 0 || !this.inside(point)) return;
      event.preventDefault(); el.focus({ preventScroll: true });
      el.setPointerCapture(event.pointerId); this.pointers.set(event.pointerId, point);
      this.lastPointer = point;
      if (this.pointers.size === 1) {
        this.interaction?.cancelClick?.();
        const handle = this.interaction?.pick(point) ?? null;
        this.gesture = { start: point, handle, moved: false };
        if (handle !== null) this.interaction.dragStart?.(handle);
      } else this.gesture = { start: point, handle: null, moved: true };
      el.classList.add("dragging");
      this.updateCursor();
    });
    el.addEventListener("pointermove", event => {
      const point = this.local(event); this.lastPointer = point;
      if (!this.pointers.has(event.pointerId)) { this.updateCursor(point); return; }
      const before = [...this.pointers.values()];
      this.pointers.set(event.pointerId, point);
      const after = [...this.pointers.values()];
      if (before.length === 1) {
        const gesture = this.gesture;
        if (gesture.handle !== null) {
          if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > 2) gesture.moved = true;
          if (gesture.moved) this.interaction.drag(gesture.handle, point);
        } else if (gesture.moved || Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > 4) {
          const previous = gesture.moved ? before[0] : gesture.start;
          gesture.moved = true; this.panPixels(point.x - previous.x, point.y - previous.y);
        }
      }
      else {
        const middle = pair => ({ x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 });
        const distance = pair => Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        const previous = middle(before), current = middle(after);
        this.panPixels(current.x - previous.x, current.y - previous.y);
        if (distance(before) > 0) this.zoom(distance(after) / distance(before), current);
      }
      this.updateCursor();
    });
    el.addEventListener("pointerleave", () => {
      if (!this.pointers.size) { this.lastPointer = null; this.updateCursor(); }
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
      el.addEventListener(name, event => {
        if (!this.pointers.has(event.pointerId)) return;
        const point = this.local(event);
        if (name === "pointerup" && this.pointers.size === 1 && !this.gesture.moved && this.gesture.handle === null && this.inside(point)) {
          this.interaction?.click(point);
        }
        this.pointers.delete(event.pointerId);
        if (!this.pointers.size) { el.classList.remove("dragging"); this.gesture = null; }
        else this.gesture = { start: [...this.pointers.values()][0], handle: null, moved: true };
        this.updateCursor();
      });
    }
    el.addEventListener("keydown", event => {
      if (!this.rect) return;
      if (this.interaction?.keyDown(event)) { event.preventDefault(); return; }
      const b = this.bounds, width = b.xmax - b.xmin, height = b.ymax - b.ymin;
      if (event.key === "+" || event.key === "=") this.viewport.zoom(1.6);
      else if (event.key === "-" || event.key === "_") this.viewport.zoom(1 / 1.6);
      else if (event.key === "Home") this.viewport.reset();
      else if (event.key === "ArrowRight") this.viewport.pan(width * .1, 0);
      else if (event.key === "ArrowLeft") this.viewport.pan(-width * .1, 0);
      else if (event.key === "ArrowUp") this.viewport.pan(0, height * .1);
      else if (event.key === "ArrowDown") this.viewport.pan(0, -height * .1);
      else return;
      event.preventDefault(); this.request(true);
    });
  }
}

/** A label-free grid for the edge-to-edge inset. */
export function drawInsetGrid(ctx, plot) {
  const r = plot.rect, b = plot.bounds;
  const xticks = ticks(b.xmin, b.xmax, r.w < 150 ? 2 : 3);
  const yticks = ticks(b.ymin, b.ymax, 2);
  ctx.save(); ctx.lineWidth = 1;
  ctx.strokeStyle = "#e7edf5";
  for (const x of xticks) {
    ctx.beginPath(); ctx.moveTo(plot.px(x), r.y); ctx.lineTo(plot.px(x), r.y + r.h); ctx.stroke();
  }
  for (const y of yticks) {
    ctx.beginPath(); ctx.moveTo(r.x, plot.py(y)); ctx.lineTo(r.x + r.w, plot.py(y)); ctx.stroke();
  }
  ctx.restore();
}

export function drawDot(ctx, plot, x, y) {
  const px = plot.px(x), py = plot.py(y);
  ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#245ed7"; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.stroke();
  ctx.beginPath(); ctx.arc(px, py, 7.5, 0, Math.PI * 2);
  ctx.strokeStyle = "#20344b66"; ctx.lineWidth = 1; ctx.stroke();
}
