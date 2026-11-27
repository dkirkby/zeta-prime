# Riemann zeta and prime-counting data

Generate all four requested numerical datasets with a uv-managed Python environment:

```sh
uv run --locked generate_arrays.py
```

uv installs Python 3.12 and the locked dependencies as needed. No manual environment
activation is required. Results go into `data/`, which must be new or empty.
`manifest.json` is published last, after successful generation. The output also
includes a copy of `load_arrays.mjs`.

## Parameters

```sh
uv run --locked generate_arrays.py \
  --yhi 100 --xlo -100 --xhi 100 \
  --xy-spacing 0.1 --y-spacing 0.02 \
  --nmax 1000 --x-spacing 0.1 \
  --output data --workers 8
```

These numerical arguments are the defaults. `--workers` defaults to the smaller
of 8 and the available CPU count. `--precision-bits` defaults to 96.
Use `--help` to see all options. Negative bounds can also be written as `--xlo=-100`.

Every uniform axis uses `lo + i * spacing <= hi`. Both endpoints are included
when the spacing divides the interval exactly; otherwise the last point is below
the upper bound. The requested spacing is never changed. Decimal inputs determine
the sample count exactly, then coordinates are rounded to Float64 and saved
explicitly; numerical functions are evaluated at those stored coordinates.

## Files and indexing

All binary files use **little-endian** numbers in **C order** (last index varies
fastest). `manifest.json` gives each file's dtype, shape, axes, component order,
and byte length. Files have no binary header.

| Array | Default shape | Contents |
| --- | --- | --- |
| `zeta_polar` | `[1001, 2001, 2]` | `[y_index, x_index, component]`; components `[mag, arg]` |
| `critical_zeta` | `[5001, 2]` | `[y_index, component]` at real part 0.5; components `[re, im]` |
| `prime_pi` | `[1000]` | Exact π(n), n = 1, …, 1000; Uint32 |
| `pi_approx` | `[30, 10001]` | `[k, x_index]`, including k = 0 and all 29 positive zeros with height ≤ 100 |
| `zeros` | `[29, 2]` | Positive-imaginary zeros in increasing height, components `[re, im]` |
| `zeta_x`, `zeta_y`, `critical_y`, `pi_x` | one-dimensional | Explicit Float64 coordinates |
| `n`, `k` | one-dimensional | Integer coordinates; Uint32 |

Numerical values are Float64 except the specified Uint32 arrays. The complete
default dataset is about 35 MB. Phase is in radians in `[-π, π]`. The pole at
`(1, 0)` is `[Infinity, NaN]`; exact trivial zeros have `[0, NaN]` because their
phase is undefined. These values are preserved in the binary files.

## Load from JavaScript

The same loader works in Node.js and in a browser served over HTTP:

```js
import { loadArrays, valueAt } from './data/load_arrays.mjs';

const dataset = await loadArrays();
const { manifest, arrays } = dataset;

// Flat Float64Array, plus shape information in the manifest.
console.log(manifest.arrays.zeta_polar.shape);
const magnitude = valueAt(dataset, 'zeta_polar', 0, 1000, 0);
const phase = valueAt(dataset, 'zeta_polar', 0, 1000, 1);

// Row for k=10, across all x coordinates. subarray() makes a view, without copying.
const nx = arrays.pi_x.length;
const piWithTenPairs = arrays.pi_approx.subarray(10 * nx, 11 * nx);
console.log(arrays.prime_pi[999]); // π(1000) = 168
```

Load only selected arrays, or load from another location:

```js
const dataset = await loadArrays(new URL('./data/', import.meta.url), {
  names: ['pi_x', 'pi_approx', 'k'],
});
```

Relative locations are resolved against the loader module. Browser use requires
HTTP serving; opening an HTML file with `file://` does not provide filesystem
access. For a local server, run `uv run python -m http.server 8000` in this directory.

## Explicit formula and conventions

For x ≥ 2, the approximation is the finite Möbius inversion

```text
M(x)    = floor(log_2(x))
π_k(x)  = sum_{m=1}^{M(x)} μ(m)/m * J_k(x^(1/m))
J_k(t)  = Ei(log(t)) - log(2) + T(t)
          - 2 sum_{j=1}^k Re Ei(ρ_j log(t))
T(t)    = integral_t^∞ du / [u (u² - 1) log(u)]
        = sum_{r=1}^∞ E1(2r log(t))
```

Each k adds a positive-imaginary zero and its conjugate. All prefix rows are
saved. The real part of `Ei(ρ log(t))` is evaluated directly, without wrapping
`ρ log(t)` through the principal logarithm of `t**ρ`. The trivial-zero correction
T is included, and its unevaluated series tail is bounded by `1e-15`.

The Möbius cutoff follows J(t) = 0 below 2. Accordingly every approximation is
set to zero for x < 2, covering the requested convention at x ≤ 1. The finite-k
curves can have small jumps at powers of two where the cutoff changes. The k=0
row is the non-oscillatory part of this formula; it is not the separately
defined Riemann R function. As more zero pairs are included, the formula targets
the midpoint at prime jumps, while `prime_pi` counts primes ≤ n. Finite sums
can oscillate and overshoot; they are saved without clipping or rounding.

Zeta evaluation uses FLINT/Arb ball arithmetic, starting at 96 bits and refining
until at least 48 bits of relative accuracy are enclosed before conversion to
Float64. SciPy evaluates the vectorized exponential integrals in the explicit
formula. The aim is about 10–12 reliable numerical digits away from singular
or ill-conditioned values. **This is evaluation precision, not an accuracy claim
for π_k relative to exact π.** The latter depends on the finite zero cutoff.
Arb enumerates zeros in order; no external table is downloaded.

References: [explicit formula and Möbius cutoff](https://math.ucr.edu/home/baez/mathematical/riemann_explicit_formula/riemann_explicit_formula.html),
[python-flint zeta/zero methods](https://python-flint.readthedocs.io/en/latest/acb.html),
[uv environments](https://docs.astral.sh/uv/guides/projects/).

## Validation

```sh
uv run --locked python -m unittest -v
```

Tests compare zeta values against 70-digit mpmath references across the default
domain, compare the explicit formula with independent high-precision quadrature,
check zero-height boundaries, and exercise serial/parallel output, singular
values, binary layouts, and the JavaScript loader through Node.js. Node.js is
needed for the integration test but not for data generation.
