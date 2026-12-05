# Riemann zeta and prime-counting data

The reviewed default dataset is committed in `data/`, ready for the static page.
Generate a separate copy of all four numerical datasets with a uv-managed Python environment:

```sh
uv run --locked generate_arrays.py --output data-new
```

uv installs Python 3.12 and the locked dependencies as needed. No manual environment
activation is required. The output directory must be new or empty (`data/` is the
script's default; the command above uses `data-new/` to preserve the included dataset).
`manifest.json` is published last, after successful generation. The output also
includes a copy of `load_arrays.mjs`.

## Parameters

```sh
uv run --locked generate_arrays.py \
  --yhi 237 --xlo -5 --xhi 5 \
  --xy-spacing 0.1 --y-spacing 0.01 \
  --nmax 1000 --x-spacing 0.2 \
  --output data-new --workers 8
```

These numerical arguments are the defaults. `--workers` defaults to the smaller
of 8 and the available CPU count. `--precision-bits` defaults to 96.
Use `--help` to see all options. Negative bounds can also be written as `--xlo=-5`.
The default height 237 includes exactly 100 positive-imaginary zeros: the 100th
is at approximately 236.5242 and the 101st at 237.7698. These spacings keep all
default binary arrays together at about 8.51 MB.

Every uniform axis uses `lo + i * spacing <= hi`. Both endpoints are included
when the spacing divides the interval exactly; otherwise the last point is below
the upper bound. The requested spacing is never changed. Decimal inputs determine
the sample count exactly, then coordinates are rounded to Float64 and saved
explicitly; numerical functions are evaluated at those stored coordinates.

## Interactive static page

Serve the repository locally, then open <http://127.0.0.1:8000/>:

```sh
uv run --locked python -m http.server 8000 --bind 127.0.0.1
```

`index.html`, `styles.css`, and the `.mjs` modules form a static site. There is no
JavaScript dependency installation, bundler, external font, or CDN requirement.
The page reads `data/manifest.json` and its binary files through `load_arrays.mjs`.

Each plot has a small `?` button near the center of the three-plot layout.
These open Markdown help with inline `$...$` and display `$$...$$` LaTeX:

- `domain.md`: top-left plot; full-height help on the right half of the viewport.
- `range.md`: top-right plot; full-height help on the left half of the viewport.
- `primes.md`: bottom plot; full-width help in the top half of the viewport.

Edit these three files directly; they are fetched again when help opens.
The placeholders include the zeta series (valid for Re(s)>1) and the actual
finite-zero, Möbius-inverted formulas used by the generator. Playback pauses
when help opens. Close with `×`, Escape, or a click outside the panel; keyboard
focus returns to the triggering button. The uncovered plot remains visible.

Marked, DOMPurify, and KaTeX are vendored in `vendor/`, including local equation
fonts and licenses. Their JavaScript loads on first use. Markdown is sanitized
before equations are typeset; fenced and inline code retain literal dollar signs.

The two top plots show ζ(s) over the complex plane and the image of the critical
line. The map starts with both axes spanning [−5, +5]. Its ten-unit vertical window
follows the scrubber, keeping the current y centered until the upper saved-data
edge is reached. Its real axis stays within [−5, +5]. For narrower candidate
datasets, the window uses their available extent. The lower half of the color
map uses ζ(x−iy) = conjugate(ζ(x+iy)). Magnitude colors use the empirical
percentile distribution of finite positive samples in the visible window.
Ties receive their midpoint rank, with interpolation in log magnitude between
samples. Finite values use the interior of a sequential palette; exact zeros
map to black and the pole to white. Every RGB channel increases monotonically.
The distribution is recomputed when the visible region changes, so colors show
relative magnitude within that view, rather than a fixed scale across views.
This reveals small variations even in regions where |ζ| is close to one.
Grid lines are faint, and the critical-line guide at Re(s)=½ is solid red at
50% opacity. A fading blue tail along it marks the recently visited values of y.
Small black points mark
exact zeros in magnitude mode: nontrivial zeros come from the saved zero table,
including their conjugates, and trivial zeros are the negative even integers.
An outlined white point identifies the pole at s=1. These annotations remain
crisp independently of the 0.1 grid spacing. The browser converts the existing
polar samples into the real and imaginary parts of `(s−1)ζ(s)`, assigning its
removable singularity at s=1 the value 1. Catmull–Rom bicubic interpolation of
these components produces a smooth field; dividing by s−1 restores ζ before
computing magnitude or phase and applying the color map. Quadratic continuation
handles grid boundaries. This avoids interpolating across phase wraps or feeding
Infinity and undefined zero phases into the interpolation stencil.
WebGL 2 renders at device-pixel resolution, with a Canvas 2D fallback at CSS-pixel
resolution. GPU display calculations use Float32; large datasets outside its
usable range fall back to Float64. The fallback caches horizontally interpolated source rows during
vertical following. No binary files are duplicated or regenerated. Interpolation
smooths the display; its numerical accuracy remains limited by the saved spacing.
Phase uses a cyclic scale from −π to +π;
undefined phase at zeros is neutral gray.
Plot titles and legends are omitted, with a small magnitude/phase toggle
overlaid on the data area's top-left corner. Axis values use an 11px font with
compact margins. Upper axis labels use a smaller 12px font. The critical-line
image axes label ζ(½ + i y), with ½ drawn as a red, vertically stacked fraction.

The critical-line plot always shows the complete calculated path as a solid red
line at 50% opacity, matching the domain plot's critical line. Thicker blue tails
in both upper plots cover the same last `yfade` units and fade toward their older
ends. The default is 5 units of y, half the initial domain window's height.
The moving point uses linear interpolation of the stored complex values, with
the known zeta zeros inserted as exact anchors at the origin.

The bottom plot overlays exact, right-continuous π(x) in green and the saved approximation
row k. Playback begins paused at y=0 with k=0. Passing a zero includes its conjugate
pair; scrubbing backwards removes the pair again. Playback pauses at yhi; Play at
the end restarts from zero. Switching browser tabs pauses playback. The prime
plot's vertical range starts at zero, clipping negative approximation values.
Its y-axis reads “Number of primes ≤ x”. The approximation is purple at 70%
opacity in both the overview and insets, contrasting with the opaque green
staircase. Instructions are available to screen readers, with no
visible text or endpoint labels below the scrubber.

To try a hypothetical RH violation, click inside the critical strip
`0 < Re(s) < 1`, away from its center and the real axis. A crosshair cursor
marks valid placement locations. One magenta-cross quartet appears at
`β ± iγ` and `(1−β) ± iγ`; another click replaces it. Drag any cross to move
the quartet, with a grab cursor distinguishing it from placement. Editing pauses
playback. Empty-space dragging still pans, and double-click resets the view.
The small **Clear** button appears only while an experiment exists. Delete or
Backspace also clears it when the domain plot has focus; Shift+arrow moves it
by `xy_spacing`. Dragging stays inside the critical strip and saved height.

Once the scrubber reaches `|γ|`, a magenta dashed curve appears in the prime overview
and both insets alongside the unchanged purple approximation and green count.
It disappears when scrubbing back below that height. Its correction is the
off-line quartet contribution **minus the contribution of the same quartet
collapsed onto Re(s)=½**, using the generator's same finite Möbius cutoff.
Thus it vanishes exactly on the critical line and isolates the horizontal
displacement, without increasing the zero count. The zeta field, critical-line
path, and tabulated values remain the actual calculated data.

The browser evaluates this difference directly by a short, adaptively partitioned
16-point Gauss integral over the horizontal displacement. This avoids cancellation
between nearly equal complex exponential integrals near the critical line.
A module worker computes one correction array per edit, caches it during
scrubbing, and discards outdated drag results; a main-thread fallback supports
browsers without workers. No new numerical data files are needed. The finite
counterfactual curve can overshoot the plot's fixed vertical limits, including
the y≥0 clipping used for the original approximation. `primes.md` gives its formula.

The lower plot has two hollow, fixed-size selection rectangles, each connected
by gray corner lines to an inset with **5× horizontal and 7.5× vertical magnification**.
The inset frames and their contents are stretched vertically by 1.5×; the source
rectangles retain their original sizes and data bounds.
The selections start at 10% and 90% of the x range
(n=100 and n=900 with the default dataset), with insets pinned to the top-left
and bottom-right corners respectively. All window outlines are gray. Drag either
rectangle horizontally to choose its region independently; its center follows
the saved k=0 approximation, using linear interpolation.
Near the left boundary, a smooth transition moves the rectangle down so its
bottom is exactly y=0 at the leftmost position. Over one rectangle-width of
horizontal travel it rejoins the k=0 curve. Its vertical position is clamped
inside the plot. Vertical pointer movement does not change its size or placement.
Each inset has no padding or axis values; its contents fill the frame.
Both show the same exact π and current k-row as the
overview, so it updates as the scrubber crosses zeros without moving the selection.
The rectangle and magnification remain fixed as it moves, and its bounds stay
inside the data and at y ≥ 0.

Pan and zoom in the lower plot are replaced by dragging these rectangles. Focus either
and use left/right keys for steps of `x_spacing`, Shift for ten steps, or Home/End
for the ends. Double-click the rectangle to restore its starting position.
The insets are passive views. Datasets too narrow to fit a rectangle
omit the detail windows; flat zero curves place them against the bottom axis.

Configure playback without adding controls to the page:

| URL parameter | Default | Meaning |
| --- | --- | --- |
| `yfade` | `5` | Length of both blue tails in y units; `0` hides both |
| `duration` | `60` | Seconds for a complete traversal from 0 to yhi |
| `data` | `./data/` | Dataset directory, resolved relative to the page |

For example: <http://127.0.0.1:8000/?yfade=8&duration=30>.
Invalid numerical URL parameters fall back to the defaults.

In the upper plots, scroll or pinch to zoom; drag to pan; double-click to reset.
Alternatively focus a plot and use `+`, `−`, arrow keys, and `Home`. The scrubber
supports arrow keys in steps of `y_spacing`, Shift+arrow for ten steps, and
Home/End. The layout stacks the top plots on narrow screens.

Zoom is limited by the saved sampling:

- The color map keeps at least eight `xy_spacing` intervals visible on each
  axis, bounded by the moving window. It interpolates the saved complex values
  and continues following y while zoomed. Panning can explore the full saved
  imaginary range, and the pan offset persists when the scrubber advances.
  Reset recenters the current ten-unit window.
- The critical-line image keeps at least eight median distances between
  adjacent saved ζ samples visible. This limit therefore follows `y_spacing`
  and the actual speed of the curve in the complex plane.
- The prime overview stays fixed. Its two insets have fixed 5× horizontal and
  7.5× vertical magnification; dragging changes only the source rectangles' positions.

Both complex plots use equal units on their horizontal and vertical axes.
Zooming stays within the current bounds; panning stays within the saved domain.
The prime plot always remains at y ≥ 0. When the entire dataset is smaller
than a zoom limit, the initial extent is the limit.

The page requires `critical_y` to reach `yhi`, so choose `y_spacing` dividing
`yhi`. It reports a useful error instead of extrapolating an incomplete path.
The data ranges and zero counts come from the manifest; the map's viewing window
is limited to ten units. To compare another candidate:

```sh
uv run --locked generate_arrays.py --output data-candidate \
  --yhi 20 --xlo -20 --xhi 20 --xy-spacing 0.25 \
  --y-spacing 0.05 --nmax 40 --x-spacing 0.25
```

Then visit <http://127.0.0.1:8000/?data=./data-candidate/>. Candidate directories
matching `data-*/` remain ignored while their ranges and spacings are reviewed locally.
Only the selected `data/` dataset is committed and deployed.

Run the web model and real-data integration checks with:

```sh
node --test test-web.mjs test-zeta-interpolation.mjs test-help-content.mjs test-rh-counterfactual.mjs
```

With the local server running, open <http://127.0.0.1:8000/test-renderer.html>
for GPU-versus-Float64 pixel comparisons near zeros and the pole, a Retina-size
rendering benchmark, and a context-loss/fallback check. This developer test page
is excluded from the deployed site.

The counterfactual tests compare against checked-in 80-digit mpmath Ei references,
including roots near the real axis, strip boundaries, and critical line. They
also check symmetry, the neutral on-line limit, power-of-two cutoffs, placement
cursors, dragging, activation, and stale-worker cancellation.

### GitHub Pages

Repository: [dkirkby/zeta-prime](https://github.com/dkirkby/zeta-prime).
In **Settings → Pages**, the publishing source is **GitHub Actions**.

The [deployment workflow](.github/workflows/deploy-pages.yml) runs when a GitHub
release is **published**, including published prereleases. Create the release
from a tag containing this workflow and the reviewed dataset. The workflow checks
out that release's commit, runs the Node.js model and dataset checks, packages
the page and committed `data/`, and deploys through GitHub's official Pages actions.
Draft releases and ordinary pushes do not deploy. Numerical arrays are not
regenerated during deployment.

The site URL after the first release deployment is
<https://dkirkby.github.io/zeta-prime/>. Relative assets and data URLs support this
project subpath. The `github-pages` environment must permit release tags to deploy.
See [GitHub's custom-workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## Files and indexing

All binary files use **little-endian** numbers in **C order** (last index varies
fastest). `manifest.json` gives each file's dtype, shape, axes, component order,
and byte length. Files have no binary header.

| Array | Default shape | Contents |
| --- | --- | --- |
| `zeta_polar` | `[2371, 101, 2]` | `[y_index, x_index, component]`; components `[mag, arg]` |
| `critical_zeta` | `[23701, 2]` | `[y_index, component]` at real part 0.5; components `[re, im]` |
| `prime_pi` | `[1000]` | Exact π(n), n = 1, …, 1000; Uint32 |
| `pi_approx` | `[101, 5001]` | `[k, x_index]`, including k = 0 and all 100 positive zeros with height ≤ 237 |
| `zeros` | `[100, 2]` | Positive-imaginary zeros in increasing height, components `[re, im]` |
| `zeta_x`, `zeta_y`, `critical_y`, `pi_x` | one-dimensional | Explicit Float64 coordinates |
| `n`, `k` | one-dimensional | Integer coordinates; Uint32 |

Numerical values are Float64 except the specified Uint32 arrays. The complete
default dataset is about 8.51 MB. Phase is in radians in `[-π, π]`. The pole at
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
const magnitude = valueAt(dataset, 'zeta_polar', 0, 50, 0);
const phase = valueAt(dataset, 'zeta_polar', 0, 50, 1);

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
