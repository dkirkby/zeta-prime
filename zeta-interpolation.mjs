/** Bicubic interpolation of (s - 1) zeta(s), converted from the stored polar grid. */
import { clamp } from "./plot-model.mjs?v=20261201-bicubic";

// Catmull–Rom weights give a C1 interpolant. Quadratic endpoint continuation
// supplies the missing neighbor without flattening the field at its boundaries.
function stencil(position, count) {
  if (count === 1) return { indices: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
  position = clamp(position, 0, count - 1);
  const cell = Math.min(Math.floor(position), count - 2), t = position - cell;
  if (count === 2) return { indices: [0, 1, 1, 1], weights: [1 - t, t, 0, 0] };
  const t2 = t * t, t3 = t2 * t;
  const w = [-.5 * t + t2 - .5 * t3, 1 - 2.5 * t2 + 1.5 * t3,
    .5 * t + 2 * t2 - 1.5 * t3, -.5 * t2 + .5 * t3];
  if (cell === 0) return { indices: [0, 1, 2, 2],
    weights: [3 * w[0] + w[1], -3 * w[0] + w[2], w[0] + w[3], 0] };
  if (cell === count - 2) return { indices: [cell - 1, cell, cell + 1, cell + 1],
    weights: [w[0] + w[3], w[1] - 3 * w[3], w[2] + 3 * w[3], 0] };
  return { indices: [cell - 1, cell, cell + 1, cell + 2], weights: w };
}

function recover(re, im, x, y) {
  const a = x - 1, denominator = a * a + y * y;
  if (denominator === 0) return { re: Infinity, im: NaN };
  if (re === 0 && im === 0) return { re: 0, im: 0 };
  return { re: (a * re + y * im) / denominator, im: (a * im - y * re) / denominator };
}

export class ZetaInterpolator {
  constructor({ arrays, manifest }) {
    this.x = arrays.zeta_x; this.y = arrays.zeta_y;
    this.nx = this.x.length; this.ny = this.y.length;
    this.step = manifest.parameters.xy_spacing;
    this.values = new Float64Array(arrays.zeta_polar.length);
    this.rows = new Map();
    for (let iy = 0; iy < this.ny; iy++) {
      for (let ix = 0; ix < this.nx; ix++) {
        const offset = 2 * (iy * this.nx + ix), x = this.x[ix], y = this.y[iy];
        const magnitude = arrays.zeta_polar[offset], phase = arrays.zeta_polar[offset + 1];
        if (x === 1 && y === 0) { this.values[offset] = 1; continue; }
        if (magnitude === 0) continue; // Exact zeros have undefined phase.
        const re = magnitude * Math.cos(phase), im = y === 0 ? 0 : magnitude * Math.sin(phase);
        this.values[offset] = (x - 1) * re - y * im;
        this.values[offset + 1] = (x - 1) * im + y * re;
      }
    }
  }

  /** Return a complex value; interpolate only the saved upper half-plane. */
  sample(x, y) {
    x = clamp(x, this.x[0], this.x.at(-1));
    y = Math.sign(y) * clamp(Math.abs(y), 0, this.y.at(-1));
    const xs = stencil((x - this.x[0]) / this.step, this.nx);
    const ys = stencil(Math.abs(y) / this.step, this.ny);
    let re = 0, im = 0;
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const offset = 2 * (ys.indices[j] * this.nx + xs.indices[i]);
        const weight = ys.weights[j] * xs.weights[i];
        re += weight * this.values[offset]; im += weight * this.values[offset + 1];
      }
    }
    return recover(re, y < 0 ? -im : im, x, y);
  }

  prepareColumns(bounds, width) {
    if (this.width === width && this.xmin === bounds.xmin && this.xmax === bounds.xmax) return;
    Object.assign(this, { width, xmin: bounds.xmin, xmax: bounds.xmax });
    this.rows.clear();
    this.columns = Array.from({ length: width }, (_, i) => {
      const x = clamp(bounds.xmin + (i + .5) / width * (bounds.xmax - bounds.xmin), this.x[0], this.x.at(-1));
      return { x, ...stencil((x - this.x[0]) / this.step, this.nx) };
    });
  }

  horizontalRow(iy) {
    if (this.rows.has(iy)) return this.rows.get(iy);
    const output = new Float64Array(this.width * 2), data = this.values, row = iy * this.nx;
    for (let col = 0; col < this.width; col++) {
      const { indices: i, weights: w } = this.columns[col];
      const a = 2 * (row + i[0]), b = 2 * (row + i[1]), c = 2 * (row + i[2]), d = 2 * (row + i[3]);
      output[2 * col] = w[0] * data[a] + w[1] * data[b] + w[2] * data[c] + w[3] * data[d];
      output[2 * col + 1] = w[0] * data[a + 1] + w[1] * data[b + 1] + w[2] * data[c + 1] + w[3] * data[d + 1];
    }
    this.rows.set(iy, output);
    return output;
  }

  /** Fill display pixels after interpolation, then magnitude/phase and color mapping.
   * Horizontal results survive vertical panning; only visible source rows are kept.
   */
  raster(bounds, width, height, mode, palette, magnitudePosition, pixels = new Uint8ClampedArray(width * height * 4)) {
    this.prepareColumns(bounds, width);
    const plans = Array.from({ length: height }, (_, row) => {
      const y = bounds.ymax - (row + .5) / height * (bounds.ymax - bounds.ymin);
      return { y: Math.sign(y) * Math.min(Math.abs(y), this.y.at(-1)),
        ...stencil(Math.abs(y) / this.step, this.ny) };
    });
    const used = new Set(plans.flatMap(plan => plan.indices));
    for (const row of this.rows.keys()) if (!used.has(row)) this.rows.delete(row);
    for (let row = 0; row < height; row++) {
      const { y, indices, weights: w } = plans[row];
      const [a, b, c, d] = indices.map(index => this.horizontalRow(index));
      const sign = y < 0 ? -1 : 1, y2 = y * y;
      for (let col = 0; col < width; col++) {
        const i = 2 * col, x = this.columns[col].x - 1, denominator = x * x + y2;
        const re = w[0] * a[i] + w[1] * b[i] + w[2] * c[i] + w[3] * d[i];
        const im = sign * (w[0] * a[i + 1] + w[1] * b[i + 1] + w[2] * c[i + 1] + w[3] * d[i + 1]);
        let position;
        if (mode === "magnitude") {
          const square = (re * re + im * im) / denominator;
          const magnitude = square > 0 && Number.isFinite(square) ? Math.sqrt(square)
            : Math.hypot(re, im) / Math.sqrt(denominator);
          position = denominator === 0 ? 1 : magnitudePosition(magnitude);
        } else {
          const zr = (x * re + y * im) / denominator, zi = (x * im - y * re) / denominator;
          position = denominator === 0 || (re === 0 && im === 0) ? NaN
            : clamp((Math.atan2(zi, zr) + Math.PI) / (2 * Math.PI), 0, 1);
        }
        const color = Number.isNaN(position) ? [222, 230, 240] : palette[Math.round(position * (palette.length - 1))];
        const offset = 4 * (row * width + col);
        pixels[offset] = color[0]; pixels[offset + 1] = color[1]; pixels[offset + 2] = color[2]; pixels[offset + 3] = 255;
      }
    }
    return pixels;
  }
}
