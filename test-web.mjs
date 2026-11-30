import test from "node:test";
import assert from "node:assert/strict";
import { loadArrays } from "./load_arrays.mjs";
import { buildModel, colorMapWindow, createMagnitudeScale, magnitudeColor, MAGNITUDE_LEVELS, nearestIndex, pathPoint, phaseColor, polarAt,
  primeBaselineAt, PrimeZoomWindow, readOptions, trailPoints, upperBound, Viewport, visibleZeroPoints } from "./plot-model.mjs";

function fixture() {
  const arrays = {
    zeta_x: new Float64Array([0, 1]), zeta_y: new Float64Array([0, 1, 2, 3]),
    zeta_polar: Float64Array.from({ length: 16 }, (_, i) => i % 2 ? i / 20 : i + 1),
    critical_y: new Float64Array([0, 1, 2, 3]),
    critical_zeta: new Float64Array([1, 0, .8, .5, -.5, .2, -.1, -1]),
    zeros: new Float64Array([.5, 1.5, .5, 2.5]), k: new Uint32Array([0, 1, 2]),
    n: new Uint32Array([1, 2, 3]), prime_pi: new Uint32Array([0, 1, 2]),
    pi_x: new Float64Array([0, 1.5, 3]), pi_approx: new Float64Array([0, 1, 2, 0, 1.5, 2.5, 0, 1.7, 2.8]),
  };
  return { manifest: { parameters: { yhi: 3, y_spacing: 1, xy_spacing: 1, x_spacing: 1.5 },
    nmax: 3, positiveZeroCount: 2, arrays: Object.fromEntries(Object.keys(arrays).map(name => [name, {}])) }, arrays };
}

test("URL parameters are optional and reject invalid numerical values", () => {
  assert.deepEqual(readOptions(), { yfade: 10, duration: 60, data: "./data/" });
  assert.deepEqual(readOptions("?yfade=3.5&duration=12&data=./data-test/"), { yfade: 3.5, duration: 12, data: "./data-test/" });
  assert.equal(readOptions("?yfade=0").yfade, 0);
  assert.equal(readOptions("?yfade=-1&duration=0").duration, 60);
  assert.equal(readOptions("?yfade=Infinity&duration=NaN").yfade, 10);
  assert.equal(readOptions("?yfade=&duration=").yfade, 10);
});

test("zero crossings are inclusive, ordered, and work when scrubbing backwards", () => {
  const model = buildModel(fixture());
  for (const [y, k] of [[0, 0], [1.499999, 0], [1.5, 1], [2.5, 2], [3, 2], [2, 1], [1, 0]]) {
    assert.equal(model.zeroCount(y), k);
  }
  assert.equal(upperBound([], 0), 0);
});

test("interpolation includes exact zero anchors", () => {
  const model = buildModel(fixture());
  assert.deepEqual([...model.pathY], [0, 1, 1.5, 2, 2.5, 3]);
  assert.deepEqual(pathPoint(model, 1.5), { re: 0, im: 0 });
  assert.deepEqual(pathPoint(model, 2.5), { re: 0, im: 0 });
  assert.deepEqual(pathPoint(model, 0), { re: 1, im: 0 });
  assert.deepEqual(pathPoint(model, 3), { re: -.1, im: -1 });
  assert.deepEqual(pathPoint(model, 1.25), { re: .4, im: .25 });
});

test("the recent trail clips and fades at y-yfade", () => {
  const model = buildModel(fixture());
  const trail = trailPoints(model, 2.75, 1);
  assert.equal(trail[0].y, 1.75); assert.equal(trail[0].alpha, 0);
  assert.equal(trail.at(-1).y, 2.75); assert.equal(trail.at(-1).alpha, 1);
  assert.ok(trail.some(point => point.y === 2.5 && point.re === 0 && point.im === 0));
  assert.equal(trailPoints(model, .5, 1)[0].alpha, .5);
  assert.deepEqual(trailPoints(model, 0, 10), []);
  assert.deepEqual(trailPoints(model, 1, 0), []);
});

test("the lower half-plane uses conjugation without reflecting magnitudes", () => {
  const model = buildModel(fixture());
  assert.equal(polarAt(model, 0, 1, 0), polarAt(model, 0, -1, 0));
  assert.equal(polarAt(model, 0, 1, 1), -polarAt(model, 0, -1, 1));
  assert.equal(nearestIndex([0, .1, .2], .19), 2);
  assert.equal(nearestIndex([0], 5), 0);
});

test("zero points use exact saved heights, conjugates, and trivial zeros within the view", () => {
  const model = buildModel(fixture());
  assert.deepEqual(visibleZeroPoints(model, { xmin: -5, xmax: 5, ymin: -3, ymax: 3 }), [
    { re: -2, im: 0 }, { re: -4, im: 0 },
    { re: .5, im: 1.5 }, { re: .5, im: -1.5 },
    { re: .5, im: 2.5 }, { re: .5, im: -2.5 },
  ]);
  assert.deepEqual(visibleZeroPoints(model, { xmin: 0, xmax: 1, ymin: 1.4, ymax: 1.6 }), [{ re: .5, im: 1.5 }]);
  assert.deepEqual(visibleZeroPoints(model, { xmin: 0, xmax: 1, ymin: -2.6, ymax: -2.4 }), [{ re: .5, im: -2.5 }]);
  assert.deepEqual(visibleZeroPoints(model, { xmin: -5, xmax: 0, ymin: 1, ymax: 3 }), []);
});

test("zoom respects sampling limits and keeps bounds in the saved domain", () => {
  const view = new Viewport({ xmin: -100, xmax: 100, ymin: -100, ymax: 100 }, .8, .8);
  view.zoom(1e9);
  assert.ok(Math.abs(view.bounds.xmax - view.bounds.xmin - .8) < 1e-12);
  view.zoom(2, 1, 0);
  assert.ok(view.bounds.xmax <= 100 && view.bounds.ymin >= -100);
  view.zoom(1e-9);
  assert.deepEqual(view.bounds, view.initial);
  view.zoom(2, .7, .3);
  const b = view.bounds;
  assert.ok(Math.abs((b.xmin + .7 * (b.xmax - b.xmin)) - 40) < 1e-12);
  view.reset(); assert.deepEqual(view.bounds, view.initial);
});

test("the map starts at [-5,5], follows y, and stops at the saved upper edge", () => {
  const model = { arrays: { zeta_x: [-5, 0, 5], zeta_y: [0, 237] }, manifest: { parameters: { xy_spacing: .1 } } };
  assert.deepEqual(colorMapWindow(model, 0), { xmin: -5, xmax: 5, ymin: -5, ymax: 5 });
  assert.deepEqual(colorMapWindow(model, 50), { xmin: -5, xmax: 5, ymin: 45, ymax: 55 });
  assert.deepEqual(colorMapWindow(model, 237), { xmin: -5, xmax: 5, ymin: 227, ymax: 237 });
  const view = new Viewport(colorMapWindow(model, 0), .8, .8,
    { xmin: -5, xmax: 5, ymin: -237, ymax: 237 });
  view.zoom(2);
  view.followY(50, colorMapWindow(model, 50));
  assert.deepEqual(view.bounds, { xmin: -2.5, xmax: 2.5, ymin: 47.5, ymax: 52.5 });
  view.followY(237, colorMapWindow(model, 237));
  assert.deepEqual(view.bounds, { xmin: -2.5, xmax: 2.5, ymin: 232, ymax: 237 });
  view.reset();
  assert.deepEqual(view.bounds, { xmin: -5, xmax: 5, ymin: 227, ymax: 237 });
  view.followY(0, colorMapWindow(model, 0));
  assert.deepEqual(view.bounds, { xmin: -5, xmax: 5, ymin: -5, ymax: 5 });
});

test("manual map panning persists while the scrubber advances and reset recenters", () => {
  const model = { arrays: { zeta_x: [-5, 0, 5], zeta_y: [0, 237] }, manifest: { parameters: { xy_spacing: .1 } } };
  const view = new Viewport(colorMapWindow(model, 0), .8, .8,
    { xmin: -5, xmax: 5, ymin: -237, ymax: 237 });
  view.followY(0, colorMapWindow(model, 0));
  view.pan(0, 20);
  view.followY(0, colorMapWindow(model, 0));
  assert.deepEqual(view.bounds, { xmin: -5, xmax: 5, ymin: 15, ymax: 25 });
  view.followY(50, colorMapWindow(model, 50));
  assert.deepEqual(view.bounds, { xmin: -5, xmax: 5, ymin: 65, ymax: 75 });
  view.zoom(2); view.pan(1, -2);
  view.followY(80, colorMapWindow(model, 80));
  assert.deepEqual(view.bounds, { xmin: -1.5, xmax: 3.5, ymin: 95.5, ymax: 100.5 });
  view.reset();
  assert.deepEqual(view.bounds, { xmin: -5, xmax: 5, ymin: 75, ymax: 85 });
  assert.equal(view.followOffsetY, 0);
});

test("panning and zooming the prime plot never expose negative y", () => {
  const view = new Viewport({ xmin: 0, xmax: 100, ymin: 0, ymax: 20 }, 1, .2);
  view.zoom(2); view.pan(-1e6, -1e6);
  assert.deepEqual(view.bounds, { xmin: 0, xmax: 50, ymin: 0, ymax: 10 });
  view.zoom(1e-9);
  assert.deepEqual(view.bounds, view.initial);
});

test("the prime detail window keeps a fixed size and follows k=0 beyond the left-edge transition", () => {
  const model = buildModel(fixture());
  assert.equal(primeBaselineAt(model, .75), .5);
  assert.equal(primeBaselineAt(model, 2.25), 1.5);
  const window = new PrimeZoomWindow(model, { xmin: 0, xmax: 3, ymin: 0, ymax: 3 });
  assert.ok(window.available);
  assert.equal(window.magnification, 5);
  assert.ok(Math.abs(3 * window.fractionX / window.width - 5) < 1e-12);
  assert.ok(Math.abs(3 * window.fractionY / window.height - 5) < 1e-12);
  for (const x of [-100, 0, .75, 1.4, 2.25, 3, 100]) {
    window.moveTo(x);
    const b = window.bounds;
    assert.ok(Math.abs(b.xmax - b.xmin - window.width) < 1e-12);
    assert.ok(Math.abs(b.ymax - b.ymin - window.height) < 1e-12);
    if (window.centerX >= window.intervals[0][0] + window.width) {
      assert.ok(Math.abs(window.centerY - primeBaselineAt(model, window.centerX)) < 1e-12);
    }
    assert.ok(b.xmin >= -1e-12 && b.xmax <= 3 + 1e-12);
    assert.ok(b.ymin >= -1e-12 && b.ymax <= 3 + 1e-12);
  }
});

test("changing higher-order approximation rows never moves the window", () => {
  const model = buildModel(fixture());
  const window = new PrimeZoomWindow(model, { xmin: 0, xmax: 3, ymin: 0, ymax: 3 });
  window.moveTo(1.25);
  const before = window.bounds;
  model.arrays.pi_approx.fill(999, model.arrays.pi_x.length);
  assert.deepEqual(window.bounds, before);
  window.reset();
  assert.equal(window.centerX, window.initialX);
  assert.equal(window.centerY, primeBaselineAt(model, window.initialX));
});

test("two prime windows retain independent initial locations, movement, and reset", () => {
  const data = fixture();
  data.arrays.pi_x = new Float64Array([0, 500, 1000]);
  data.arrays.pi_approx = new Float64Array([0, 95, 168]);
  const model = { arrays: data.arrays };
  const domain = { xmin: 0, xmax: 1000, ymin: 0, ymax: 180 };
  const first = new PrimeZoomWindow(model, domain, { initialX: 100 });
  const second = new PrimeZoomWindow(model, domain, { initialX: 900 });
  assert.equal(first.centerX, 100); assert.equal(second.centerX, 900);
  const secondBounds = second.bounds;
  first.moveTo(400);
  assert.deepEqual(second.bounds, secondBounds);
  assert.equal(first.centerY, primeBaselineAt(model, 400));
  first.reset(); assert.equal(first.centerX, 100);
  second.moveTo(-100); assert.equal(second.bounds.ymin, 0);
  second.reset(); assert.equal(second.centerX, 900);
});

test("the leftmost window touches zero and smoothly rejoins the k=0 curve", () => {
  const data = fixture(); data.arrays.pi_approx.set([0, 10, 11]);
  const model = buildModel(data);
  const window = new PrimeZoomWindow(model, { xmin: 0, xmax: 3, ymin: 0, ymax: 12 });
  window.moveTo(-100);
  assert.equal(window.bounds.ymin, 0);
  assert.equal(window.bounds.xmin, 0);
  assert.ok(window.centerY < primeBaselineAt(model, window.centerX));
  const left = window.centerX, rejoin = left + window.width;
  window.moveTo(left + window.width / 2);
  assert.ok(window.bounds.ymin > 0);
  assert.ok(window.centerY < primeBaselineAt(model, window.centerX));
  window.moveTo(rejoin);
  assert.ok(Math.abs(window.centerY - primeBaselineAt(model, rejoin)) < 1e-12);
  const joined = window.centerY;
  window.moveTo(rejoin - 1e-9);
  assert.ok(Math.abs(window.centerY - joined) < 1e-7);
});

test("a constant zero dataset places the fixed window flush with the bottom", () => {
  const data = fixture(); data.arrays.pi_approx.fill(0);
  const window = new PrimeZoomWindow(buildModel(data), { xmin: 0, xmax: 3, ymin: 0, ymax: 3 });
  assert.equal(window.available, true);
  for (const x of [0, 1, 2, 3]) {
    window.moveTo(x);
    assert.equal(window.bounds.ymin, 0);
    assert.equal(window.bounds.ymax, window.height);
  }
});

test("color palettes are bounded and the phase palette closes continuously", () => {
  assert.deepEqual(phaseColor(-Math.PI), phaseColor(Math.PI));
  for (const position of [-Infinity, 0, .3, 1, Infinity]) {
    assert.ok(magnitudeColor(position).every(value => value >= 0 && value <= 255));
  }
});

test("percentile colors reserve the endpoints and preserve ordering across extreme magnitudes", () => {
  const values = [Number.MIN_VALUE, 1e-100, 1e-10, .001, .01, 1, 100, 1e100, Number.MAX_VALUE];
  const magnitudePosition = createMagnitudeScale([0, Infinity, NaN, -1, ...values]);
  assert.equal(magnitudePosition(0), 0);
  assert.equal(magnitudePosition(Infinity), 1);
  let previous = 0;
  for (const value of values) {
    const position = magnitudePosition(value);
    assert.ok(position > previous && position < 1);
    previous = position;
  }
  assert.ok(Number.isNaN(magnitudePosition(NaN)));
  assert.ok(Number.isNaN(magnitudePosition(-1)));
});

test("percentile ranks handle ties, constant fields, and missing finite samples", () => {
  const scale = createMagnitudeScale([1, 1, 1, 10]);
  assert.equal(scale(1), .08 + .8 * 3 / 8);
  assert.equal(scale(10), .08 + .8 * 7 / 8);
  assert.ok(scale(2) > scale(1) && scale(2) < scale(10));
  assert.ok(Math.abs(createMagnitudeScale([1, 1, 1])(1) - .48) < 1e-12);
  const empty = createMagnitudeScale([0, Infinity, NaN]);
  assert.ok(Number.isFinite(empty(1)));
  assert.equal(empty(0), 0); assert.equal(empty(Infinity), 1);
});

test("magnitude colors increase monotonically in every channel", () => {
  let previous = magnitudeColor(0);
  for (let i = 1; i <= MAGNITUDE_LEVELS; i++) {
    const color = magnitudeColor(i / MAGNITUDE_LEVELS);
    assert.ok(color.every((channel, j) => channel >= previous[j]));
    previous = color;
  }
});

test("percentiles reveal structure even in a nearly constant field with an extreme outlier", () => {
  const values = Array.from({ length: 1000 }, (_, i) => 1 + i * 1e-6);
  const scale = createMagnitudeScale([...values, 1e200]);
  const colors = new Set(values.map(value => magnitudeColor(scale(value)).join(",")));
  assert.ok(colors.size > 250);
  assert.ok(scale(values[900]) - scale(values[100]) > .6);
  assert.notDeepEqual(magnitudeColor(scale(values[0])), magnitudeColor(scale(0)));
  assert.notDeepEqual(magnitudeColor(scale(1e200)), magnitudeColor(scale(Infinity)));
});

test("incomplete critical-line coverage has a useful error", () => {
  const data = fixture(); data.manifest.parameters.yhi = 3.1;
  assert.throws(() => buildModel(data), /y_spacing dividing yhi/);
});

test("the committed dataset axes match their declared ranges and spacings", async () => {
  const { manifest, arrays } = await loadArrays(new URL("./data/", import.meta.url));
  const p = manifest.parameters;
  for (const [name, low, high, step] of [
    ["zeta_x", p.xlo, p.xhi, p.xy_spacing],
    ["zeta_y", 0, p.yhi, p.xy_spacing],
    ["critical_y", 0, p.yhi, p.y_spacing],
    ["pi_x", 0, manifest.nmax, p.x_spacing],
    ["n", 1, manifest.nmax, 1],
    ["k", 0, manifest.positiveZeroCount, 1],
  ]) {
    const axis = arrays[name], tolerance = 1e-12 * Math.max(1, Math.abs(low), Math.abs(high));
    assert.ok(step > 0 && Number.isFinite(step), `${name}: positive finite spacing`);
    assert.equal(axis.length, Math.floor((high - low) / step + 1e-9) + 1, `${name}: sample count`);
    for (let i = 0; i < axis.length; i++) {
      assert.ok(Math.abs(axis[i] - (low + i * step)) <= tolerance, `${name}: coordinate ${i}`);
    }
    assert.ok(axis.at(-1) <= high + tolerance && axis.at(-1) + step > high - tolerance,
      `${name}: final sample covers the declared range`);
  }
  for (const [name, spec] of Object.entries(manifest.arrays)) {
    assert.equal(arrays[name].byteLength, spec.byteLength, `${name}: binary length`);
  }
});

test("the actual generated dataset loads and interpolates every zero to the origin", async () => {
  const dataset = await loadArrays(new URL("./data/", import.meta.url));
  const model = buildModel(dataset);
  assert.equal(model.yhi, dataset.manifest.parameters.yhi);
  assert.equal(model.heights.length, dataset.manifest.positiveZeroCount);
  assert.equal(model.zeroCount(0), 0); assert.equal(model.zeroCount(model.yhi), model.heights.length);
  for (const height of model.heights) assert.deepEqual(pathPoint(model, height), { re: 0, im: 0 });
  assert.equal(pathPoint(model, 0).re, dataset.arrays.critical_zeta[0]);
  assert.equal(pathPoint(model, model.yhi).im, dataset.arrays.critical_zeta.at(-1));
  assert.ok(model.pathStep > 0);
  const magnitudePosition = createMagnitudeScale(dataset.arrays.zeta_polar.filter((_, i) => i % 2 === 0));
  // The saved trivial zeros must contrast with their nearest nonzero y samples,
  // including after the same palette quantization used by the browser.
  for (const x of [-2, -4]) {
    if (!dataset.arrays.zeta_x.includes(x) || dataset.arrays.zeta_y.length < 2) continue;
    assert.equal(polarAt(model, x, 0, 0), 0);
    const magnitude = polarAt(model, x, dataset.arrays.zeta_y[1], 0);
    const position = Math.round(magnitudePosition(magnitude) * MAGNITUDE_LEVELS) / MAGNITUDE_LEVELS;
    assert.notDeepEqual(magnitudeColor(position), magnitudeColor(0));
  }
});
