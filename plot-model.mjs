/** Pure numerical helpers shared by the page and its Node.js tests. */
export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function upperBound(values, target) {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] <= target) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function readOptions(search = "") {
  const params = new URLSearchParams(search);
  const positive = (name, fallback, allowZero = false) => {
    const text = params.get(name);
    const value = text === null || text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(value) && (allowZero ? value >= 0 : value > 0) ? value : fallback;
  };
  return { yfade: positive("yfade", 10, true), duration: positive("duration", 60),
    data: params.get("data") || "./data/" };
}

function assert(condition, message) {
  if (!condition) throw new Error(`Invalid dataset: ${message}`);
}

function median(values) {
  const ordered = values.filter(value => value > 0 && Number.isFinite(value)).sort((a, b) => a - b);
  return ordered.length ? ordered[Math.floor(ordered.length / 2)] : 0;
}

export function buildModel({ manifest, arrays }) {
  const needed = ["zeta_x", "zeta_y", "zeta_polar", "critical_y", "critical_zeta", "zeros", "k", "n", "prime_pi", "pi_x", "pi_approx"];
  for (const name of needed) assert(arrays[name] && manifest.arrays[name], `missing ${name}`);
  const a = arrays;
  for (const name of ["zeta_x", "zeta_y", "critical_y", "pi_x", "n"]) {
    assert(a[name].length > 0, `${name} is empty`);
    for (let i = 0; i < a[name].length; i++) {
      assert(Number.isFinite(a[name][i]), `${name} has non-finite coordinates`);
      if (i) assert(a[name][i] > a[name][i - 1], `${name} must increase`);
    }
  }
  const yhi = manifest.parameters.yhi;
  assert(Number.isFinite(yhi) && yhi >= 0, "yhi must be non-negative");
  assert(a.critical_y[0] === 0, "critical_y must start at zero");
  assert(a.critical_y.at(-1) >= yhi, "critical_y must reach yhi; regenerate with y_spacing dividing yhi");
  assert(a.zeta_y[0] === 0 && a.pi_x[0] === 0, "zeta_y and pi_x must start at zero");
  assert(a.zeta_polar.length === a.zeta_x.length * a.zeta_y.length * 2, "zeta grid shape mismatch");
  assert(a.critical_zeta.length === a.critical_y.length * 2, "critical-line shape mismatch");
  assert(a.zeros.length % 2 === 0, "zeros must contain real/imaginary pairs");
  const heights = Float64Array.from({ length: a.zeros.length / 2 }, (_, i) => a.zeros[2 * i + 1]);
  assert(heights.length === manifest.positiveZeroCount, "zero count mismatch");
  for (let i = 0; i < heights.length; i++) {
    assert(heights[i] > 0 && heights[i] <= yhi && (!i || heights[i] > heights[i - 1]), "zero heights must increase up to yhi");
  }
  assert(a.pi_approx.length === (heights.length + 1) * a.pi_x.length, "approximation shape mismatch");
  assert(a.prime_pi.length === a.n.length, "exact prime-counting shape mismatch");

  // Add the known zero locations as exact anchors between the critical-line
  // samples. A marker at a zero then lands on the origin, even if the y grid
  // does not happen to contain that ordinate.
  const points = [];
  let zeroIndex = 0;
  for (let i = 0; i < a.critical_y.length; i++) {
    const y = a.critical_y[i];
    while (zeroIndex < heights.length && heights[zeroIndex] < y) {
      points.push([heights[zeroIndex++], 0, 0]);
    }
    const isZero = zeroIndex < heights.length && heights[zeroIndex] === y;
    const re = a.critical_zeta[2 * i], im = a.critical_zeta[2 * i + 1];
    assert(Number.isFinite(re) && Number.isFinite(im), "non-finite critical-line value");
    points.push([y, isZero ? 0 : re, isZero ? 0 : im]);
    if (isZero) zeroIndex++;
  }
  const pathY = Float64Array.from(points, point => point[0]);
  const pathRe = Float64Array.from(points, point => point[1]);
  const pathIm = Float64Array.from(points, point => point[2]);
  const lengths = [];
  for (let i = 1; i < a.critical_y.length; i++) {
    lengths.push(Math.hypot(a.critical_zeta[2 * i] - a.critical_zeta[2 * i - 2],
      a.critical_zeta[2 * i + 1] - a.critical_zeta[2 * i - 1]));
  }
  const pathStep = median(lengths) || manifest.parameters.y_spacing;
  const middle = a.zeta_y.length - 1;
  const mapY = Float64Array.from({ length: 2 * middle + 1 }, (_, i) =>
    i < middle ? -a.zeta_y[middle - i] : a.zeta_y[i - middle]);
  return { manifest, arrays, yhi, heights, pathY, pathRe, pathIm, pathStep, mapY,
    zeroCount: y => upperBound(heights, clamp(y, 0, yhi)) };
}

export function pathPoint(model, y) {
  y = clamp(y, 0, model.yhi);
  const start = Math.max(0, upperBound(model.pathY, y) - 1);
  if (model.pathY[start] === y || start === model.pathY.length - 1) {
    return { re: model.pathRe[start], im: model.pathIm[start] };
  }
  const end = start + 1;
  const mix = (y - model.pathY[start]) / (model.pathY[end] - model.pathY[start]);
  return { re: model.pathRe[start] + mix * (model.pathRe[end] - model.pathRe[start]),
    im: model.pathIm[start] + mix * (model.pathIm[end] - model.pathIm[start]) };
}

export function trailPoints(model, y, yfade) {
  if (yfade <= 0 || y <= 0) return [];
  const begin = Math.max(0, y - yfade);
  const points = [{ y: begin, ...pathPoint(model, begin) }];
  for (let i = upperBound(model.pathY, begin); i < model.pathY.length && model.pathY[i] < y; i++) {
    points.push({ y: model.pathY[i], re: model.pathRe[i], im: model.pathIm[i] });
  }
  points.push({ y, ...pathPoint(model, y) });
  return points.map(point => ({ ...point, alpha: clamp(1 - (y - point.y) / yfade, 0, 1) }));
}

export function nearestIndex(axis, value) {
  const right = upperBound(axis, value);
  if (right === 0) return 0;
  if (right === axis.length) return axis.length - 1;
  return value - axis[right - 1] <= axis[right] - value ? right - 1 : right;
}

export function polarAt(model, x, y, component) {
  const a = model.arrays;
  const ix = nearestIndex(a.zeta_x, x), iy = nearestIndex(a.zeta_y, Math.abs(y));
  const value = a.zeta_polar[2 * (iy * a.zeta_x.length + ix) + component];
  return component === 1 && y < 0 ? -value : value;
}

/** Exact zero locations are independent of the coarser sampled color grid. */
export function visibleZeroPoints(model, bounds) {
  const points = [];
  if (bounds.ymin <= 0 && bounds.ymax >= 0) {
    const first = Math.max(1, Math.ceil(-bounds.xmax / 2));
    const last = Math.floor(-bounds.xmin / 2);
    for (let n = first; n <= last; n++) points.push({ re: -2 * n, im: 0 });
  }
  const zeros = model.arrays.zeros;
  for (let i = 0; i < zeros.length; i += 2) {
    const re = zeros[i], height = zeros[i + 1];
    if (re < bounds.xmin || re > bounds.xmax) continue;
    for (const im of [height, -height]) {
      if (im >= bounds.ymin && im <= bounds.ymax) points.push({ re, im });
    }
  }
  return points;
}

export function primeBaselineAt(model, x) {
  const { pi_x: axis, pi_approx: values } = model.arrays;
  x = clamp(x, axis[0], axis.at(-1));
  const left = Math.max(0, upperBound(axis, x) - 1);
  if (left === axis.length - 1 || axis[left] === x) return values[left];
  const mix = (x - axis[left]) / (axis[left + 1] - axis[left]);
  return values[left] + mix * (values[left + 1] - values[left]);
}

/** A fixed rectangle following k=0, easing onto the bottom axis at the left edge. */
export class PrimeZoomWindow {
  constructor(model, domain, { initialX = domain.xmin + .1 * (domain.xmax - domain.xmin) } = {}) {
    this.model = model;
    this.domain = { ...domain };
    this.magnification = 5;
    this.fractionX = .32;
    this.fractionY = .34;
    this.width = (domain.xmax - domain.xmin) * this.fractionX / this.magnification;
    this.height = (domain.ymax - domain.ymin) * this.fractionY / this.magnification;
    const axis = model.arrays.pi_x;
    const xmin = Math.max(domain.xmin, axis[0]) + this.width / 2;
    const xmax = Math.min(domain.xmax, axis.at(-1)) - this.width / 2;
    this.intervals = xmin <= xmax ? [[xmin, xmax]] : [];
    this.available = this.intervals.length > 0;
    this.initialX = initialX;
    this.centerX = this.initialX;
    this.moveTo(this.initialX);
    this.initialX = this.centerX;
  }
  moveTo(x) {
    if (!this.available || !Number.isFinite(x)) return;
    let nearest = this.centerX, distance = Infinity;
    for (const [low, high] of this.intervals) {
      const candidate = clamp(x, low, high);
      if (Math.abs(candidate - x) < distance) { nearest = candidate; distance = Math.abs(candidate - x); }
    }
    this.centerX = nearest;
  }
  get centerY() {
    const floor = this.domain.ymin + this.height / 2;
    const left = this.intervals[0]?.[0] ?? this.centerX;
    const t = clamp((this.centerX - left) / this.width, 0, 1);
    const blend = t * t * (3 - 2 * t);
    const baseline = primeBaselineAt(this.model, this.centerX);
    const y = t === 1 ? baseline : floor + blend * (baseline - floor);
    return clamp(y, floor, this.domain.ymax - this.height / 2);
  }
  get bounds() {
    if (!this.available) return null;
    return { xmin: this.centerX - this.width / 2, xmax: this.centerX + this.width / 2,
      ymin: this.centerY - this.height / 2, ymax: this.centerY + this.height / 2 };
  }
  reset() { this.moveTo(this.initialX); }
}

/** A ten-unit map window, kept inside the saved (and reflected) grid. */
export function colorMapWindow(model, y) {
  const a = model.arrays, spacing = model.manifest.parameters.xy_spacing;
  let xmin = Math.max(-5, a.zeta_x[0]), xmax = Math.min(5, a.zeta_x.at(-1));
  if (xmax < xmin) throw new Error("The zeta grid must overlap the real interval [-5, 5]");
  if (xmax === xmin) { xmin -= spacing / 2; xmax += spacing / 2; }
  const limit = a.zeta_y.at(-1) || spacing;
  const radius = Math.min(5, limit);
  const center = clamp(y, -limit + radius, limit - radius);
  return { xmin, xmax, ymin: center - radius, ymax: center + radius };
}

export class Viewport {
  constructor(bounds, minimumX, minimumY, domain = bounds) {
    this.initial = { ...bounds };
    this.bounds = { ...bounds };
    this.domain = { ...domain };
    this.followingY = null;
    this.followOffsetY = 0;
    this.minimumX = Math.min(minimumX, bounds.xmax - bounds.xmin);
    this.minimumY = Math.min(minimumY, bounds.ymax - bounds.ymin);
  }
  reset() { this.bounds = { ...this.initial }; this.followOffsetY = 0; }
  confine() {
    for (const axis of ["x", "y"]) {
      const low = `${axis}min`, high = `${axis}max`;
      const span = this.bounds[high] - this.bounds[low];
      this.bounds[low] = clamp(this.bounds[low], this.domain[low], this.domain[high] - span);
      this.bounds[high] = this.bounds[low] + span;
    }
  }
  zoom(factor, anchorX = .5, anchorY = .5) {
    if (!(factor > 0 && Number.isFinite(factor))) return;
    const b = this.bounds;
    const width = b.xmax - b.xmin, height = b.ymax - b.ymin;
    const minimumFactor = Math.max(width / (this.initial.xmax - this.initial.xmin), height / (this.initial.ymax - this.initial.ymin));
    const maximumFactor = Math.min(width / this.minimumX, height / this.minimumY);
    factor = clamp(factor, minimumFactor, maximumFactor);
    const x = b.xmin + width * anchorX, y = b.ymin + height * anchorY;
    b.xmin = x - width / factor * anchorX; b.xmax = b.xmin + width / factor;
    b.ymin = y - height / factor * anchorY; b.ymax = b.ymin + height / factor;
    this.confine();
    this.rememberFollowOffset();
  }
  pan(dx, dy) {
    this.bounds.xmin += dx; this.bounds.xmax += dx;
    this.bounds.ymin += dy; this.bounds.ymax += dy;
    this.confine();
    this.rememberFollowOffset();
  }
  rememberFollowOffset() {
    if (this.followingY === null) return;
    const half = (this.bounds.ymax - this.bounds.ymin) / 2;
    const center = clamp(this.followingY, this.domain.ymin + half, this.domain.ymax - half);
    this.followOffsetY = (this.bounds.ymin + this.bounds.ymax) / 2 - center;
  }
  followY(y, window) {
    const previous = { ...this.bounds };
    const height = Math.min(this.bounds.ymax - this.bounds.ymin, window.ymax - window.ymin);
    this.initial = { ...window };
    this.followingY = y;
    const center = clamp(y, this.domain.ymin + height / 2, this.domain.ymax - height / 2);
    this.bounds.ymin = center + this.followOffsetY - height / 2;
    this.bounds.ymax = this.bounds.ymin + height;
    this.confine();
    return Object.keys(previous).some(key => previous[key] !== this.bounds[key]);
  }
}

export const MAGNITUDE_LEVELS = 4096;
export const MAGNITUDE_COLORS = [[0,0,0],[72,80,124],[74,124,160],[111,177,190],[208,224,216],[255,255,245]];
const MAGNITUDE_STOPS = [0, .08, .30, .55, .80, 1];

/** Equalize the visible samples, reserving the endpoints for zeros and the pole.
 * Ties get their midpoint rank; interpolation in log magnitude avoids banding
 * between samples. Each visible cell has equal weight, including conjugates.
 */
export function createMagnitudeScale(samples) {
  const sorted = Float64Array.from(samples).filter(value => value > 0 && Number.isFinite(value));
  sorted.sort();
  const logs = [], ranks = [];
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    while (end < sorted.length && sorted[end] === sorted[start]) end++;
    logs.push(Math.log(sorted[start]));
    ranks.push((start + end) / (2 * sorted.length));
    start = end;
  }
  // Narrow each pixel's binary search to a log-magnitude bucket. This keeps the
  // exact same percentile interpolation when rendering hundreds of thousands
  // of pixels, including densely clustered samples near |zeta| = 1.
  const bucketCount = 2048, minimum = logs[0], maximum = logs.at(-1);
  const bucketScale = maximum > minimum ? bucketCount / (maximum - minimum) : 0;
  const buckets = bucketScale ? Uint32Array.from({ length: bucketCount + 1 }, (_, i) =>
    upperBound(logs, minimum + i / bucketScale)) : null;
  const position = magnitude => {
    if (magnitude === 0) return 0;
    if (magnitude === Infinity) return 1;
    if (!(magnitude > 0)) return NaN;
    const log = Math.log(magnitude);
    let low = 0, high = logs.length;
    if (buckets && log > minimum && log < maximum) {
      const bucket = Math.min(bucketCount - 1, Math.floor((log - minimum) * bucketScale));
      low = Math.max(0, buckets[bucket] - 1);
      high = Math.min(logs.length, buckets[bucket + 1] + 1);
      // Protect the bracket from rounding at a bucket boundary.
      if ((low && logs[low - 1] > log) || (high < logs.length && logs[high] <= log)) { low = 0; high = logs.length; }
    }
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (logs[middle] <= log) low = middle + 1;
      else high = middle;
    }
    const right = low;
    let rank = .5;
    if (logs.length) {
      if (!right) rank = ranks[0];
      else if (right === logs.length) rank = ranks.at(-1);
      else {
        const mix = (log - logs[right - 1]) / (logs[right] - logs[right - 1]);
        rank = ranks[right - 1] + mix * (ranks[right] - ranks[right - 1]);
      }
    }
    return .08 + .80 * rank;
  };
  return Object.assign(position, { logs, ranks });
}

export function magnitudeColor(position) {
  const p = clamp(position, 0, 1);
  let index = 0;
  while (index < MAGNITUDE_COLORS.length - 2 && p > MAGNITUDE_STOPS[index + 1]) index++;
  const mix = (p - MAGNITUDE_STOPS[index]) / (MAGNITUDE_STOPS[index + 1] - MAGNITUDE_STOPS[index]);
  return MAGNITUDE_COLORS[index].map((value, channel) => Math.round(value + mix * (MAGNITUDE_COLORS[index + 1][channel] - value)));
}

export function phaseColor(phase) {
  // A cyclic palette: -pi and +pi have exactly the same color.
  const t = (phase + Math.PI) / (2 * Math.PI);
  return [0, 2 / 3, 1 / 3].map(offset => Math.round(145 + 91 * Math.cos(2 * Math.PI * (t + offset))));
}
