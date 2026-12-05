/** A hypothetical off-line quartet, minus the same quartet on Re(s) = 1/2. */
const NODES = [.09501250983763744, .2816035507792589, .4580167776572274, .6178762444026438,
  .755404408355003, .8656312023878318, .9445750230732326, .9894009349916499];
const WEIGHTS = [.1894506104550685, .1826034150449236, .16915651939500254, .14959598881657673,
  .12462897125553387, .09515851168249278, .06225352393864789, .027152459411754095];

export function validRoot(beta, gamma) {
  return Number.isFinite(beta) && beta > 0 && beta < 1 && Number.isFinite(gamma) && gamma !== 0;
}

export function rootQuartet(beta, gamma) {
  gamma = Math.abs(gamma);
  return [{ re: beta, im: gamma }, { re: 1 - beta, im: gamma },
    { re: beta, im: -gamma }, { re: 1 - beta, im: -gamma }];
}

/** Integrate over the horizontal displacement, not the oscillatory imaginary
 * argument. If c=1/2+i*gamma and a=|beta-1/2|, then
 *
 * Ei((c+a)u)+Ei((c-a)u)-2Ei(cu)
 *   = 2 exp(cu) integral_0^a [c sinh(vu)-v cosh(vu)]/(c^2-v^2) dv.
 *
 * This avoids subtracting nearly equal Ei values and is exactly zero at a=0.
 * Panels are refined near the denominator's poles before 16-point Gauss
 * integration. The phase gamma*u is constant throughout this integral.
 */
export function quartetDifference(beta, gamma) {
  if (!validRoot(beta, gamma)) throw new RangeError("Require 0 < beta < 1 and nonzero finite gamma");
  gamma = Math.abs(gamma);
  const displacement = Math.abs(beta - .5), nodes = [];
  function panel(low, high, depth = 0) {
    if (high - low > Math.hypot(.5 - high, gamma) && depth < 40) {
      const middle = (low + high) / 2;
      panel(low, middle, depth + 1); panel(middle, high, depth + 1); return;
    }
    const middle = (low + high) / 2, half = (high - low) / 2;
    for (let i = 0; i < NODES.length; i++) for (const sign of [-1, 1]) {
      const v = middle + sign * half * NODES[i];
      const real = (.5 - v) * (.5 + v) - gamma * gamma, denominator = real * real + gamma * gamma;
      nodes.push({ v, weight: half * WEIGHTS[i], real: real / denominator, im: -gamma / denominator });
    }
  }
  if (displacement) panel(0, displacement);
  return u => {
    if (displacement === 0) return 0;
    let real = 0, im = 0;
    for (const node of nodes) {
      const e = Math.expm1(node.v * u), exponential = 1 + e;
      const sinh = .5 * (e + e / exponential), cosh = 1 + .5 * e * e / exponential;
      const nr = .5 * sinh - node.v * cosh, ni = gamma * sinh;
      real += node.weight * (nr * node.real - ni * node.im);
      im += node.weight * (nr * node.im + ni * node.real);
    }
    return 2 * Math.exp(.5 * u) * (Math.cos(gamma * u) * real - Math.sin(gamma * u) * im);
  };
}

export function counterfactualCorrection(axis, beta, gamma) {
  const difference = quartetDifference(beta, gamma), result = new Float64Array(axis.length);
  if (beta === .5 || !axis.length || axis.at(-1) < 2) return result;
  const limit = Math.floor(Math.log2(axis.at(-1))), mu = new Int8Array(limit + 1).fill(1);
  const composite = new Uint8Array(limit + 1); mu[0] = 0;
  for (let p = 2; p <= limit; p++) {
    if (composite[p]) continue;
    for (let n = p; n <= limit; n += p) { composite[n] = 1; mu[n] *= -1; }
    for (let n = p * p; n <= limit; n += p * p) mu[n] = 0;
  }
  const logarithms = Float64Array.from(axis, Math.log);
  for (let m = 1; m <= limit; m++) {
    if (!mu[m]) continue;
    const threshold = 2 ** m, factor = -2 * mu[m] / m;
    for (let i = 0; i < axis.length; i++) {
      if (axis[i] >= threshold) result[i] += factor * difference(logarithms[i] / m);
    }
  }
  return result;
}

export function counterfactualActive(root, y) {
  return root !== null && y >= Math.abs(root.gamma);
}
