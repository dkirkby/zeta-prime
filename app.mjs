import { loadArrays } from "./load_arrays.mjs";
import { buildModel, clamp, colorMapWindow, createMagnitudeScale, magnitudeColor, MAGNITUDE_LEVELS, nearestIndex, pathPoint, phaseColor,
  readOptions, trailPoints, upperBound, visibleZeroPoints } from "./plot-model.mjs?v=20261205-insets";
import { CanvasPlot, drawDot } from "./canvas-plot.mjs?v=20261205-insets";
import { PrimeInset } from "./prime-inset.mjs?v=20261205-insets";
import { ZetaInterpolator } from "./zeta-interpolation.mjs?v=20261205-insets";
import { BicubicHeatmap } from "./zeta-heatmap.mjs?v=20261205-insets";
import { setupPlotHelp } from "./plot-help.mjs?v=20261205-insets";
import { HYPOTHETICAL_COLOR, RootExperiment } from "./rh-interaction.mjs?v=20261205-insets";

const $ = id => document.getElementById(id);
const CRITICAL_RED = "#c73935";
const PRIME_GREEN = "#23834b";
const PRIME_APPROXIMATION = "rgba(116, 51, 180, 0.7)";
const options = readOptions(window.location.search);
const state = { y: 0, k: -1, mode: "magnitude", playing: false, previousTime: null };
const magnitudePalette = Array.from({ length: MAGNITUDE_LEVELS + 1 }, (_, i) => magnitudeColor(i / MAGNITUDE_LEVELS));
const phasePalette = Array.from({ length: 1025 }, (_, i) => phaseColor(-Math.PI + i / 1024 * 2 * Math.PI));
let animationFrame = null;
let model, planePlot, pathPlot, primesPlot;
let heatmap;
let rootExperiment;
const primeInsets = [];

function paddedBounds(re, im) {
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (let i = 0; i < re.length; i++) {
    xmin = Math.min(xmin, re[i]); xmax = Math.max(xmax, re[i]);
    ymin = Math.min(ymin, im[i]); ymax = Math.max(ymax, im[i]);
  }
  const span = Math.max(xmax - xmin, ymax - ymin, .5) * 1.13;
  const xmid = (xmin + xmax) / 2, ymid = (ymin + ymax) / 2;
  return { xmin: xmid - span / 2, xmax: xmid + span / 2, ymin: ymid - span / 2, ymax: ymid + span / 2 };
}

function drawHeatmap(ctx, plot) {
  const a = model.arrays, b = plot.bounds;
  // Keep percentiles tied to the visible saved samples, independent of output
  // resolution. Interpolate complex values before applying this color scale.
  const firstX = nearestIndex(a.zeta_x, b.xmin), lastX = nearestIndex(a.zeta_x, b.xmax);
  const firstY = nearestIndex(model.mapY, b.ymin), lastY = nearestIndex(model.mapY, b.ymax);
  const width = lastX - firstX + 1, height = lastY - firstY + 1;
  const middleY = a.zeta_y.length - 1;
  const values = new Float64Array(width * height);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const signedY = lastY - row;
      const offset = 2 * (Math.abs(signedY - middleY) * a.zeta_x.length + firstX + col);
      let value;
      if (state.mode === "magnitude") value = a.zeta_polar[offset];
      else value = a.zeta_polar[offset + 1] * (signedY < middleY ? -1 : 1);
      values[row * width + col] = value;
    }
  }
  const magnitudePosition = state.mode === "magnitude" ? createMagnitudeScale(values) : null;
  const heatmapCanvas = heatmap.render(b, plot.rect.w, plot.rect.h, plot.dpr, state.mode, magnitudePosition);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(heatmapCanvas, plot.rect.x, plot.rect.y, plot.rect.w, plot.rect.h);
  // Keep the critical line identifiable in the moving map window.
  ctx.beginPath(); ctx.moveTo(plot.px(.5), plot.py(b.ymin)); ctx.lineTo(plot.px(.5), plot.py(b.ymax));
  strokeCriticalPath(ctx);
}

function strokeCriticalPath(ctx) {
  ctx.save();
  ctx.setLineDash([]); ctx.strokeStyle = CRITICAL_RED; ctx.globalAlpha = .5; ctx.lineWidth = 1;
  ctx.stroke(); ctx.restore();
}

function drawFullPath(ctx, plot) {
  ctx.beginPath();
  for (let i = 0; i < model.pathY.length; i++) {
    const x = plot.px(model.pathRe[i]), y = plot.py(model.pathIm[i]);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  strokeCriticalPath(ctx);
}

function drawPlaneOverlay(ctx, plot) {
  if (options.yfade > 0 && state.y > 0) {
    const begin = Math.max(0, state.y - options.yfade);
    const x = plot.px(.5), oldest = plot.py(begin), newest = plot.py(state.y);
    const fade = ctx.createLinearGradient(x, oldest, x, newest);
    fade.addColorStop(0, `rgba(36, 94, 215, ${clamp(1 - (state.y - begin) / options.yfade, 0, 1)})`);
    fade.addColorStop(1, "#245ed7");
    ctx.save(); ctx.beginPath(); ctx.moveTo(x, oldest); ctx.lineTo(x, newest);
    ctx.strokeStyle = fade; ctx.lineWidth = 2.7; ctx.lineCap = "round"; ctx.stroke(); ctx.restore();
  }
  if (state.mode === "magnitude") {
    ctx.fillStyle = "#000";
    for (const point of visibleZeroPoints(model, plot.bounds)) {
      ctx.beginPath(); ctx.arc(plot.px(point.re), plot.py(point.im), 2.1, 0, 2 * Math.PI); ctx.fill();
    }
    const b = plot.bounds;
    if (b.xmin <= 1 && b.xmax >= 1 && b.ymin <= 0 && b.ymax >= 0) {
      // The pole has infinite magnitude. Keep its white endpoint identifiable
      // even among the brightest finite percentile colors.
      ctx.beginPath(); ctx.arc(plot.px(1), plot.py(0), 3, 0, 2 * Math.PI);
      ctx.fillStyle = "#fffff5"; ctx.fill();
      ctx.strokeStyle = "#303b46"; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  drawDot(ctx, plot, .5, state.y);
  rootExperiment?.draw(ctx, plot);
}

function drawRecentPath(ctx, plot) {
  const points = trailPoints(model, state.y, options.yfade);
  ctx.lineWidth = 2.7; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    ctx.globalAlpha = (a.alpha + b.alpha) / 2;
    ctx.beginPath(); ctx.moveTo(plot.px(a.re), plot.py(a.im)); ctx.lineTo(plot.px(b.re), plot.py(b.im));
    ctx.strokeStyle = "#245ed7"; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const point = pathPoint(model, state.y);
  drawDot(ctx, plot, point.re, point.im);
}

function drawPrimes(ctx, plot) {
  const a = model.arrays, b = plot.bounds;
  const nx = a.pi_x.length, offset = Math.max(state.k, 0) * nx;
  const first = Math.max(0, upperBound(a.pi_x, b.xmin) - 1);
  const last = Math.min(nx, upperBound(a.pi_x, b.xmax) + 1);
  ctx.beginPath();
  for (let i = first; i < last; i++) {
    const x = plot.px(a.pi_x[i]), y = plot.py(a.pi_approx[offset + i]);
    if (i === first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = PRIME_APPROXIMATION; ctx.lineWidth = 2; ctx.stroke();

  const correction = rootExperiment?.active ? rootExperiment.correction : null;
  if (correction) {
    ctx.save(); ctx.beginPath();
    for (let i = first; i < last; i++) {
      const x = plot.px(a.pi_x[i]), y = plot.py(a.pi_approx[offset + i] + correction[i]);
      if (i === first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = HYPOTHETICAL_COLOR; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    ctx.stroke(); ctx.restore();
  }

  // Right-continuous exact staircase; n starts at 1, with pi(0)=0 supplied here.
  const start = Math.max(0, upperBound(a.n, b.xmin) - 1);
  const end = Math.min(a.n.length, upperBound(a.n, b.xmax) + 1);
  ctx.beginPath();
  ctx.moveTo(plot.px(start ? a.n[start - 1] : 0), plot.py(start ? a.prime_pi[start - 1] : 0));
  for (let i = start; i < end; i++) {
    ctx.lineTo(plot.px(a.n[i]), plot.py(i ? a.prime_pi[i - 1] : 0));
    ctx.lineTo(plot.px(a.n[i]), plot.py(a.prime_pi[i]));
  }
  ctx.lineTo(plot.px(a.n.at(-1)), plot.py(a.prime_pi.at(-1)));
  ctx.strokeStyle = PRIME_GREEN; ctx.lineWidth = 1.3; ctx.stroke();
}

function createPlots() {
  const p = model.manifest.parameters, a = model.arrays;
  heatmap = new BicubicHeatmap(new ZetaInterpolator(model), { magnitude: magnitudePalette, argument: phasePalette },
    () => planePlot?.request(true));
  const planeBounds = colorMapWindow(model, state.y);
  const xspan = planeBounds.xmax - planeBounds.xmin;
  const yspan = planeBounds.ymax - planeBounds.ymin;
  // Match physical units on both complex axes, including rectangular saved ranges.
  const planeMinX = Math.min(8 * p.xy_spacing, xspan);
  const planeMinY = Math.min(8 * p.xy_spacing, yspan);
  const mapLimit = a.zeta_y.at(-1) || p.xy_spacing;
  planePlot = new CanvasPlot($("plane-plot"), {
    bounds: planeBounds, minimumX: planeMinX, minimumY: planeMinY, square: true, heatmap: true,
    domain: { xmin: planeBounds.xmin, xmax: planeBounds.xmax, ymin: -mapLimit, ymax: mapLimit },
    xLabel: "Re s", yLabel: "Im s", base: drawHeatmap,
    prepare: plot => plot.viewport.followingY !== state.y && plot.viewport.followY(state.y, colorMapWindow(model, state.y)),
    overlay: drawPlaneOverlay,
  });
  // Rectangular map windows need a rectangular plotting area to retain equal
  // units; the plot class uses the initial ratio for that geometry.
  planePlot.dataAspect = xspan / yspan;
  const pathBounds = paddedBounds(model.pathRe, model.pathIm);
  const criticalLabel = component => [{ text: `${component} ζ(` },
    { fraction: ["1", "2"], color: CRITICAL_RED }, { text: " + i y)" }];
  pathPlot = new CanvasPlot($("path-plot"), {
    bounds: pathBounds, minimumX: 8 * model.pathStep, minimumY: 8 * model.pathStep,
    square: true, xLabel: criticalLabel("Re"), yLabel: criticalLabel("Im"), base: drawFullPath, overlay: drawRecentPath,
  });
  let high = a.prime_pi.at(-1);
  for (const value of a.pi_approx) high = Math.max(high, value);
  const ymax = Math.max(high, 1) * 1.07;
  const xmax = Math.max(model.manifest.nmax, p.x_spacing);
  primesPlot = new CanvasPlot($("primes-plot"), {
    bounds: { xmin: 0, xmax, ymin: 0, ymax },
    minimumX: 8 * p.x_spacing, minimumY: ymax * Math.min(1, 8 * p.x_spacing / xmax),
    xLabel: "x", yLabel: "Number of primes ≤ x", labelFont: '12px "Avenir Next", "Segoe UI", sans-serif',
    base: drawPrimes, interactive: false,
    overlay: (ctx, plot) => {
      // Connectors go behind both inset panels, including when windows cross.
      for (const inset of primeInsets) inset.layout(plot);
      for (const inset of primeInsets) inset.drawConnections(ctx);
      for (const inset of primeInsets) inset.drawInset(ctx);
    },
  });
  for (const [fraction, placement, name] of [
    [.1, "top-left", "First prime zoom window"],
    [.9, "bottom-right", "Second prime zoom window"],
  ]) primeInsets.push(new PrimeInset(primesPlot, model, drawPrimes, { initialX: fraction * xmax, placement, name }));
  rootExperiment = new RootExperiment(planePlot, model, {
    pause: () => setPlaying(false),
    changed: () => { planePlot.request(); primesPlot.request(true); },
  });
}

function setPlaying(playing) {
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  animationFrame = null;
  state.playing = playing && model.yhi > 0;
  state.previousTime = null;
  $("play-label").textContent = state.playing ? "Pause" : "Play";
  $("play").setAttribute("aria-label", state.playing ? "Pause" : "Play");
  $("play").setAttribute("aria-pressed", String(state.playing));
  $("play-icon").innerHTML = state.playing ? '<path d="M5 4h3.5v12H5zm6.5 0H15v12h-3.5z"/>' : '<path d="M6 3.5 16 10 6 16.5Z"/>';
  if (state.playing) animationFrame = requestAnimationFrame(animate);
}

function setY(y) {
  state.y = clamp(Number(y), 0, model.yhi);
  const k = model.zeroCount(state.y);
  $("scrubber").value = state.y;
  $("scrubber").style.setProperty("--progress", `${model.yhi ? state.y / model.yhi * 100 : 0}%`);
  $("scrubber").setAttribute("aria-valuetext", `y ${state.y.toFixed(3)}, ${k} zero pairs`);
  $("y-value").textContent = state.y.toFixed(3);
  rootExperiment?.setY(state.y);
  if (k !== state.k) {
    state.k = k;
    $("zero-count").replaceChildren(document.createTextNode(`${k} / ${model.heights.length}`), Object.assign(document.createElement("span"), { textContent: "zero pairs" }));
    $("next-zero").textContent = k < model.heights.length ? `Next zero ${model.heights[k].toFixed(4)}` : "All saved zeros included";
    [...$("zero-ticks").children].forEach((tick, i) => tick.classList.toggle("passed", i < k));
    primesPlot.request(true);
  }
  planePlot.request(); pathPlot.request();
}

function animate(timestamp) {
  animationFrame = null;
  if (!state.playing) return;
  if (state.previousTime !== null) {
    const delta = Math.max(0, timestamp - state.previousTime) / 1000;
    setY(state.y + delta / options.duration * model.yhi);
  }
  state.previousTime = timestamp;
  if (state.y >= model.yhi) setPlaying(false);
  else animationFrame = requestAnimationFrame(animate);
}

function bindControls() {
  $("play").addEventListener("click", () => {
    if (!state.playing && state.y >= model.yhi) setY(0);
    setPlaying(!state.playing);
  });
  $("scrubber").addEventListener("input", event => { state.previousTime = null; setY(event.target.value); });
  $("scrubber").addEventListener("keydown", event => {
    const increment = model.manifest.parameters.y_spacing * (event.shiftKey ? 10 : 1);
    if (event.key === "ArrowRight" || event.key === "ArrowUp") setY(state.y + increment);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") setY(state.y - increment);
    else if (event.key === "Home") setY(0);
    else if (event.key === "End") setY(model.yhi);
    else return;
    event.preventDefault(); state.previousTime = null;
  });
  for (const [id, mode] of [["magnitude", "magnitude"], ["argument", "argument"]]) {
    $(id).addEventListener("click", () => {
      state.mode = mode;
      $("magnitude").setAttribute("aria-pressed", String(mode === "magnitude"));
      $("argument").setAttribute("aria-pressed", String(mode === "argument"));
      planePlot.request(true);
    });
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) setPlaying(false); });
}

async function start() {
  $("load-error").hidden = true;
  $("load-status").hidden = false;
  try {
    if (window.location.protocol === "file:") throw new Error("Serve the page over HTTP so the browser can read the numerical arrays.");
    const dataUrl = new URL(options.data, window.location.href);
    model = buildModel(await loadArrays(dataUrl));
    createPlots(); bindControls();
    $("scrubber").max = model.yhi;
    $("scrubber").disabled = model.yhi === 0;
    $("play").disabled = model.yhi === 0;
    for (const height of model.heights) {
      const tick = document.createElement("span"); tick.style.left = `${height / model.yhi * 100}%`;
      $("zero-ticks").append(tick);
    }
    $("magnitude").disabled = false; $("argument").disabled = false;
    setY(0);
    $("load-status").hidden = true;
    document.documentElement.dataset.ready = "true";
  } catch (error) {
    $("load-status").hidden = true;
    $("load-error").hidden = false;
    $("error-message").textContent = `The numerical data could not be loaded. ${error.message}`;
    console.error(error);
  }
}

$("retry").addEventListener("click", () => window.location.reload());
setupPlotHelp({ pause: () => setPlaying(false) });
start();
