import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { counterfactualActive, counterfactualCorrection, quartetDifference, rootQuartet, validRoot } from "./rh-counterfactual.mjs";
import { RootExperiment } from "./rh-interaction.mjs";

const reference = JSON.parse(await readFile(new URL("./test-rh-reference.json", import.meta.url), "utf8"));

test("quartet correction agrees with independent 80-digit Ei/Mobius references", () => {
  for (const row of reference.cases) {
    const actual = counterfactualCorrection(reference.x, row.beta, row.gamma);
    // The near-critical-line case is tiny: a relative check catches cancellation
    // errors that a general absolute tolerance would conceal.
    const nearLine = Math.abs(row.beta - .5) < 1e-5;
    for (let i = 0; i < actual.length; i++) {
      const expected = row.correction[i];
      const tolerance = nearLine ? 2e-12 * Math.abs(expected) + 1e-29 : 2e-11 + 2e-12 * Math.abs(expected);
      assert.ok(Math.abs(actual[i] - expected) <= tolerance,
        `beta=${row.beta}, gamma=${row.gamma}, x=${reference.x[i]}: ${actual[i]} vs ${expected}`);
    }
    const direct = quartetDifference(row.beta, row.gamma)(Math.log(1000));
    assert.ok(Math.abs(direct - row.difference_at_log_1000) <=
      (nearLine ? 2e-12 * Math.abs(direct) + 1e-29 : 2e-11));
  }
});

test("reflected and conjugate roots give the same correction", () => {
  const axis = Float64Array.from({ length: 1001 }, (_, i) => i);
  const a = counterfactualCorrection(axis, .2, 20);
  for (const [beta, gamma] of [[.8, 20], [.2, -20], [.8, -20]]) {
    const b = counterfactualCorrection(axis, beta, gamma);
    for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 2e-12);
  }
  assert.deepEqual(rootQuartet(.2, -20), [
    { re: .2, im: 20 }, { re: .8, im: 20 }, { re: .2, im: -20 }, { re: .8, im: -20 },
  ]);
});

test("moving the quartet to the critical line makes its correction exactly zero", () => {
  const axis = Float64Array.from({ length: 5001 }, (_, i) => i / 5);
  assert.ok(counterfactualCorrection(axis, .5, 20).every(value => value === 0));
  const close = counterfactualCorrection([100, 1000], .500001, 20);
  const twice = counterfactualCorrection([100, 1000], .500002, 20);
  for (let i = 0; i < close.length; i++) assert.ok(Math.abs(twice[i] / close[i] - 4) < 1e-8);
});

test("correction preserves the generator's x<2 and power-of-two cutoff conventions", () => {
  const b = .2, g = 20, f = quartetDifference(b, g);
  const values = counterfactualCorrection(reference.x, b, g);
  assert.deepEqual(Array.from(values.slice(0, 3)), [0, 0, 0]);
  const i = reference.x.indexOf(4);
  assert.ok(Math.abs(values[i - 1] + 2 * f(Math.log(reference.x[i - 1]))) < 1e-14);
  assert.ok(Math.abs(values[i] - (-2 * f(Math.log(4)) + f(Math.log(2)))) < 1e-14);
  assert.deepEqual(Array.from(counterfactualCorrection([], b, g)), []);
});

test("root validation and scrubber activation include negative-height symmetry", () => {
  for (const [b, g] of [[0, 2], [1, 2], [-.1, 2], [.2, 0], [NaN, 2], [.2, Infinity]]) {
    assert.equal(validRoot(b, g), false);
    assert.throws(() => quartetDifference(b, g), RangeError);
  }
  assert.equal(validRoot(.5, 2), true); // allowed while dragging through the line
  assert.equal(counterfactualActive(null, 100), false);
  for (const gamma of [-20, 20]) {
    const root = { beta: .2, gamma };
    assert.equal(counterfactualActive(root, 19.999), false);
    assert.equal(counterfactualActive(root, 20), true);
    assert.equal(counterfactualActive(root, 21), true);
    assert.equal(counterfactualActive(root, 0), false);
  }
});

function setup(t) {
  const originalDocument = globalThis.document, originalWorker = globalThis.Worker;
  const clear = { hidden: true, addEventListener() {} }, status = { textContent: "" };
  globalThis.document = { getElementById: id => id === "clear-root" ? clear : status };
  class WorkerStub {
    constructor() { this.messages = []; }
    postMessage(data) { this.messages.push(data); }
    terminate() { this.terminated = true; }
  }
  globalThis.Worker = WorkerStub;
  t.after(() => { globalThis.document = originalDocument; globalThis.Worker = originalWorker; });
  const plot = { bounds: { xmin: -1, xmax: 2, ymin: -10, ymax: 10 }, rect: { x: 0, y: 0, w: 300, h: 200 },
    px: x => (x + 1) * 100, py: y => (10 - y) * 10, updateCursor() {}, element: { focus() {} } };
  const model = { yhi: 237, arrays: { pi_x: new Float64Array([0, 2, 1000]) }, manifest: { parameters: { xy_spacing: .1 } } };
  const counts = { changes: 0, pauses: 0 };
  const experiment = new RootExperiment(plot, model, {
    changed: () => counts.changes++, pause: () => counts.pauses++,
  });
  return { experiment, plot, clear, status, counts };
}

test("placement cursors distinguish the strip, excluded axes, and draggable crosses", t => {
  const { experiment: e } = setup(t);
  for (const point of [{ x: 120, y: 70 }, { x: 180, y: 130 }]) assert.equal(e.cursor(point), "crosshair");
  for (const point of [{ x: 99, y: 70 }, { x: 150, y: 70 }, { x: 120, y: 100 }, { x: 201, y: 70 }]) {
    assert.equal(e.canPlace(point), false); assert.equal(e.cursor(point), "grab");
  }
  e.setRoot(.2, 3);
  for (const point of [{ x: 120, y: 70 }, { x: 180, y: 70 }, { x: 120, y: 130 }, { x: 180, y: 130 }]) {
    assert.equal(e.cursor(point), "grab"); assert.notEqual(e.pick(point), null);
  }
});

test("dragging any symmetry partner moves one quartet and clamps it to the saved strip", t => {
  const { experiment: e } = setup(t);
  for (let handle = 0; handle < 4; handle++) {
    e.drag(handle, { x: 130, y: 60 });
    assert.ok(Math.abs(e.root.beta - (handle % 2 ? .7 : .3)) < 1e-15);
    assert.equal(e.root.gamma, 4);
  }
  e.drag(0, { x: -100, y: -1e6 });
  assert.equal(e.root.beta, .0001); assert.equal(e.root.gamma, 237);
  e.drag(0, { x: 150, y: 100 });
  assert.equal(e.root.beta, .5); assert.equal(e.root.gamma, .0001);
  assert.ok(e.correction.every(value => value === 0));
});

test("worker queue keeps the latest drag, ignores stale results, and cannot resurrect a cleared root", t => {
  const { experiment: e, clear } = setup(t);
  e.setRoot(.2, 3); const first = e.worker.messages.at(-1);
  e.setRoot(.25, 4); e.setRoot(.3, 5);
  assert.equal(e.worker.messages.length, 2); // axis init + first job
  e.complete({ id: first.id, correction: new Float64Array([0, 1, 2]) });
  assert.equal(e.correction, null);
  const latest = e.worker.messages.at(-1);
  assert.equal(latest.beta, .3); assert.equal(latest.gamma, 5);
  e.complete({ id: latest.id, correction: new Float64Array([0, 3, 4]) });
  assert.deepEqual(Array.from(e.correction), [0, 3, 4]);
  e.setY(5); assert.equal(e.active, true);
  e.setY(4.99); assert.equal(e.active, false);
  e.setRoot(.4, 6); const pending = e.worker.messages.at(-1);
  e.clear(); assert.equal(clear.hidden, true);
  e.complete({ id: pending.id, correction: new Float64Array([0, 9, 9]) });
  assert.equal(e.root, null); assert.equal(e.correction, null); assert.equal(e.active, false);
});

test("Delete clears, Shift-arrow moves roots, and reset cancels pending placement", t => {
  const { experiment: e, counts } = setup(t);
  e.click({ x: 120, y: 70 }); e.doubleClick(); assert.equal(e.clickTimer, null); assert.equal(e.root, null);
  e.setRoot(.2, 3);
  assert.equal(e.keyDown({ key: "ArrowRight" }), false); // ordinary keys still pan
  assert.equal(e.keyDown({ key: "ArrowRight", shiftKey: true }), true);
  assert.ok(Math.abs(e.root.beta - .3) < 1e-15); assert.equal(counts.pauses, 1);
  e.lastPlacement = { previous: { beta: .1, gamma: 2 }, time: performance.now() };
  e.dragStart(); e.doubleClick(); // a slow double-click can hit the just-created cross
  assert.equal(e.root.beta, .1); assert.equal(e.root.gamma, 2);
  assert.equal(e.keyDown({ key: "Delete" }), true);
  assert.equal(e.root, null); assert.equal(e.keyDown({ key: "Delete" }), false);
});

test("a failed worker falls back to the same numerical correction", async t => {
  const { experiment: e } = setup(t), worker = e.worker;
  const completed = new Promise(resolve => { e.changed = () => { if (e.correction) resolve(); }; });
  e.setRoot(.2, 20);
  let prevented = false;
  worker.onerror({ preventDefault() { prevented = true; } });
  await completed;
  assert.equal(prevented, true); assert.equal(worker.terminated, true); assert.equal(e.worker, null);
  const row = reference.cases[0];
  assert.ok(Math.abs(e.correction.at(-1) - row.correction.at(-1)) < 1e-12);
});

test("Clear returns focus to the plot even when hiding the button drops focus", t => {
  const { experiment: e, plot, clear } = setup(t);
  e.setRoot(.2, 20);
  let focused = false;
  plot.element.focus = () => { focused = true; };
  Object.defineProperty(clear, "hidden", { set() { document.activeElement = null; } });
  document.activeElement = clear;
  e.clear(); assert.equal(focused, true); assert.equal(e.root, null);
});
