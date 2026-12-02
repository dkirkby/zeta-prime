import test from "node:test";
import assert from "node:assert/strict";
import { loadArrays } from "./load_arrays.mjs";
import { ZetaInterpolator } from "./zeta-interpolation.mjs";
import { createMagnitudeScale, magnitudeColor, MAGNITUDE_LEVELS, phaseColor } from "./plot-model.mjs";

// Independent analytic field with the same simple pole and conjugation symmetry:
// f(s) = 1/(s-1) + s + 2. Its regularized field is quadratic, so bicubic
// interpolation should reproduce it, including at boundaries and off-grid zeros.
function analytic(x, y, linear = false) {
  const denominator = (x - 1) ** 2 + y * y;
  return { re: (x - 1) / denominator + (linear ? 1 : x + 2),
    im: -y / denominator + (linear ? 0 : y) };
}
function fixture({ nx = 11, ny = 7, xlo = -2, step = .5, linear = false } = {}) {
  const x = Float64Array.from({ length: nx }, (_, i) => xlo + i * step);
  const y = Float64Array.from({ length: ny }, (_, i) => i * step);
  const polar = new Float64Array(nx * ny * 2);
  for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
    const offset = 2 * (iy * nx + ix), value = analytic(x[ix], y[iy], linear);
    polar[offset] = x[ix] === 1 && y[iy] === 0 ? Infinity : Math.hypot(value.re, value.im);
    polar[offset + 1] = Math.atan2(value.im, value.re);
  }
  return { arrays: { zeta_x: x, zeta_y: y, zeta_polar: polar }, manifest: { parameters: { xy_spacing: step } } };
}
function close(actual, expected, tolerance = 1e-11) {
  assert.ok(Math.hypot(actual.re - expected.re, actual.im - expected.im) <=
    tolerance * Math.max(1, Math.hypot(expected.re, expected.im)), `${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`);
}

test("polar conversion regularizes the pole and reproduces analytic samples", () => {
  const data = fixture(), interpolator = new ZetaInterpolator(data);
  assert.ok(interpolator.values.every(Number.isFinite));
  assert.equal(interpolator.values.byteLength, data.arrays.zeta_polar.byteLength);
  for (const x of data.arrays.zeta_x) for (const y of data.arrays.zeta_y) {
    if (x === 1 && y === 0) continue;
    close(interpolator.sample(x, y), analytic(x, y));
  }
  assert.equal(interpolator.sample(1, 0).re, Infinity);
  assert.ok(Number.isNaN(interpolator.sample(1, 0).im));
});

test("bicubic interpolation reproduces a quadratic regularized field through edges, zeros, and the pole neighborhood", () => {
  const interpolator = new ZetaInterpolator(fixture());
  for (const [x, y] of [[-1.99,.01], [-1.75,.25], [-.01,1.35], [.999,.004], [2.99,2.99], [1.01,-.001]]) {
    close(interpolator.sample(x, y), analytic(x, y));
  }
  for (const x of [(-1 - Math.sqrt(5)) / 2, (-1 + Math.sqrt(5)) / 2]) {
    const value = interpolator.sample(x, 0);
    assert.ok(Math.hypot(value.re, value.im) < 1e-12);
  }
});

test("phase wraps and conjugation do not create an artificial positive-real value", () => {
  const interpolator = new ZetaInterpolator(fixture());
  const upper = interpolator.sample(.8, .00001), lower = interpolator.sample(.8, -.00001);
  close(upper, analytic(.8, .00001)); close(lower, { re: upper.re, im: -upper.im });
  assert.ok(Math.abs(Math.atan2(upper.im, upper.re)) > 3.14);
  assert.ok(Math.abs(Math.atan2(lower.im, lower.re)) > 3.14);
  assert.ok(upper.im * lower.im < 0);
});

test("one-, two-, and three-sample axes have defined interpolation at boundaries", () => {
  const single = new ZetaInterpolator(fixture({ nx: 1, ny: 1, xlo: 2 }));
  close(single.sample(-100, 500), analytic(2, 0));
  const linear = new ZetaInterpolator(fixture({ nx: 2, ny: 2, xlo: 0, step: 1, linear: true }));
  close(linear.sample(.3, .7), analytic(.3, .7, true));
  const quadratic = new ZetaInterpolator(fixture({ nx: 3, ny: 3, xlo: 0, step: 1 }));
  for (const [x, y] of [[.15,.15], [1.3,.3], [1.99,1.99]]) close(quadratic.sample(x, y), analytic(x, y));
});

test("raster colors match an independent analytic field after panning, resizing, and switching modes", () => {
  const data = fixture(), interpolator = new ZetaInterpolator(data);
  const scale = createMagnitudeScale(data.arrays.zeta_polar.filter((_, i) => i % 2 === 0));
  const magnitude = Array.from({ length: MAGNITUDE_LEVELS + 1 }, (_, i) => magnitudeColor(i / MAGNITUDE_LEVELS));
  const argument = Array.from({ length: 1025 }, (_, i) => phaseColor(-Math.PI + i / 1024 * 2 * Math.PI));
  for (const [bounds, width, height] of [
    [{ xmin: -1.3, xmax: 1.7, ymin: -1.13, ymax: 1.47 }, 17, 13],
    [{ xmin: -1.3, xmax: 1.7, ymin: .17, ymax: 2.79 }, 17, 11],
    [{ xmin: -.9, xmax: 2.9, ymin: -2.71, ymax: -.13 }, 19, 15],
  ]) for (const [mode, palette] of [["magnitude", magnitude], ["argument", argument]]) {
    const pixels = interpolator.raster(bounds, width, height, mode, palette, scale);
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
      const x = bounds.xmin + (col + .5) / width * (bounds.xmax - bounds.xmin);
      const y = bounds.ymax - (row + .5) / height * (bounds.ymax - bounds.ymin);
      const value = analytic(x, y);
      const position = mode === "magnitude" ? scale(Math.hypot(value.re, value.im))
        : (Math.atan2(value.im, value.re) + Math.PI) / (2 * Math.PI);
      const expected = [...palette[Math.round(position * (palette.length - 1))], 255];
      assert.deepEqual([...pixels.subarray(4 * (row * width + col), 4 * (row * width + col + 1))], expected);
    }
  }
});

test("actual-grid interpolation agrees with direct high-precision zeta evaluations", async () => {
  const interpolator = new ZetaInterpolator(await loadArrays(new URL("./data/", import.meta.url)));
  // Direct Arb evaluations at off-grid points, including both trivial zeros,
  // the pole neighborhood, nontrivial zeros, and the highest saved boundary.
  for (const [x, y, re, im, tolerance] of [
    [-4.03,.04,-.00024172899742980281,.0003123862666840006,2e-6],
    [-2.015,-.023,.0004664411504421974,.0006776743705956562,2e-6],
    [1.001,.002,200.5772884952731,-399.9998543877067,2e-6],
    [.97,-.013,-27.48858319952507,12.159947661687884,2e-6],
    [.5,14.134725141734695,0,0,2e-5],
    [.5,229.33741330552535,0,0,.002],
    [.53,236.547,.13206899990720541,-.04738269671133851,.002],
    [-4.97,236.97,398744336.2240718,-144530189.74754435,.005],
    [4.97,236.97,1.0156249918978548,-.027190924408172203,2e-6],
  ]) close(interpolator.sample(x, y), { re, im }, tolerance);
  for (const x of [-2, -4]) assert.deepEqual(interpolator.sample(x, 0), { re: 0, im: 0 });
});

test("accelerated percentile lookup preserves the original empirical scale", () => {
  const samples = [...Array.from({ length: 4000 }, (_, i) => 1 + i * 1e-7), .001, .001, .1, 1e20];
  const scale = createMagnitudeScale(samples), sorted = samples.slice().sort((a,b) => a-b);
  const logs = [], ranks = [];
  for (let begin = 0; begin < sorted.length;) {
    let end = begin + 1; while (sorted[end] === sorted[begin]) end++;
    logs.push(Math.log(sorted[begin])); ranks.push((begin + end) / (2 * sorted.length)); begin = end;
  }
  for (const value of [.0001, .001, .03, ...samples, 1e30]) {
    const log = Math.log(value); let right = 0;
    while (right < logs.length && logs[right] <= log) right++;
    const rank = right === 0 ? ranks[0] : right === logs.length ? ranks.at(-1)
      : ranks[right-1] + (log-logs[right-1]) / (logs[right]-logs[right-1]) * (ranks[right]-ranks[right-1]);
    assert.ok(Math.abs(scale(value) - (.08 + .8 * rank)) < 1e-15);
  }
});
