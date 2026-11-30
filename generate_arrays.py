#!/usr/bin/env python3
"""Generate zeta and prime-counting arrays; run with `uv run generate_arrays.py`."""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
from fractions import Fraction
import importlib.metadata
import json
import math
import multiprocessing
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time

from flint import acb, arb, ctx, fmpq
import numpy as np
from scipy.special import exp1, expi


TARGET_BITS = 48
_worker_x: np.ndarray | None = None
_worker_precision = 96


def rational(text: str) -> Fraction:
    """Parse decimal CLI input without introducing endpoint rounding errors."""
    try:
        value = Fraction(text)
        if not math.isfinite(float(value)):
            raise ValueError
        return value
    except (ValueError, OverflowError, ZeroDivisionError) as exc:
        raise argparse.ArgumentTypeError("expected a finite decimal number") from exc


def uniform_grid(lo: Fraction, hi: Fraction, spacing: Fraction) -> np.ndarray:
    """Keep the requested spacing; include hi only if it lies on the grid."""
    if spacing <= 0 or hi < lo:
        raise ValueError("grid spacing must be positive and upper bound >= lower bound")
    count = int((hi - lo) // spacing) + 1
    values = np.fromiter((float(lo + i * spacing) for i in range(count)),
                         dtype="<f8", count=count)
    if not np.isfinite(values).all() or (np.diff(values) <= 0).any():
        raise ValueError("grid coordinates cannot be distinguished in Float64")
    return values


def zeta_value(x: float, y: float, precision: int = 96) -> acb:
    """Evaluate at the stored Float64 coordinates, refining the Arb enclosure."""
    bits = precision
    while bits <= 16 * precision:
        with ctx.workprec(bits):
            value = acb(float(x), float(y)).zeta()
        if value.is_zero() or value.rel_accuracy_bits() >= TARGET_BITS:
            return value
        bits *= 2
    raise ArithmeticError(f"zeta({x}+{y}i) did not reach {TARGET_BITS} accurate bits")


def zeta_polar(x: float, y: float, precision: int = 96) -> tuple[float, float]:
    if x == 1 and y == 0:
        return math.inf, math.nan
    # The phase is undefined at the exact trivial zeros.
    if y == 0 and x < 0 and x.is_integer() and int(x) % 2 == 0:
        return 0.0, math.nan
    value = zeta_value(x, y, precision)
    with ctx.workprec(precision):
        magnitude = float(abs(value))
        phase = math.nan if value.is_zero() else float(value.arg())
    if not math.isfinite(magnitude) or (magnitude == 0 and not value.is_zero()):
        raise ArithmeticError(f"zeta({x}+{y}i) magnitude is outside Float64 range")
    if not value.is_zero() and not math.isfinite(phase):
        raise ArithmeticError(f"zeta({x}+{y}i) phase could not be determined")
    return magnitude, phase


def _init_worker(x: np.ndarray, precision: int) -> None:
    global _worker_x, _worker_precision
    _worker_x = x
    _worker_precision = precision
    ctx.prec = precision


def _zeta_rows(start: int, y: np.ndarray) -> tuple[int, np.ndarray]:
    assert _worker_x is not None
    block = np.empty((len(y), len(_worker_x), 2), dtype="<f8")
    for iy, ordinate in enumerate(y):
        for ix, abscissa in enumerate(_worker_x):
            block[iy, ix] = zeta_polar(float(abscissa), float(ordinate), _worker_precision)
    return start, block


def log(message: str) -> None:
    print(message, flush=True)


def calculate_zeta_grid(path: Path, x: np.ndarray, y: np.ndarray,
                        workers: int, precision: int) -> None:
    output = np.memmap(path, dtype="<f8", mode="w+", shape=(len(y), len(x), 2))
    rows_per_task = max(1, min(16, 32768 // len(x)))
    tasks = [(start, y[start:start + rows_per_task])
             for start in range(0, len(y), rows_per_task)]
    started = time.monotonic()
    last_report = started
    done = 0

    def accept(result: tuple[int, np.ndarray]) -> None:
        nonlocal done, last_report
        start, block = result
        output[start:start + len(block)] = block
        done += len(block)
        now = time.monotonic()
        if now - last_report >= 5 or done == len(y):
            log(f"  zeta grid: {done}/{len(y)} rows ({now - started:.1f}s)")
            last_report = now

    if workers == 1:
        _init_worker(x, precision)
        for start, ordinates in tasks:
            accept(_zeta_rows(start, ordinates))
    else:
        # Spawn also works on macOS and avoids forking native-library state.
        with ProcessPoolExecutor(max_workers=workers,
                                 mp_context=multiprocessing.get_context("spawn"),
                                 initializer=_init_worker, initargs=(x, precision)) as pool:
            futures = [pool.submit(_zeta_rows, start, ordinates) for start, ordinates in tasks]
            for future in as_completed(futures):
                accept(future.result())
    output.flush()
    del output


def positive_zeros(yhi: Fraction, precision: int = 96) -> np.ndarray:
    """Enumerate in increasing height, retaining precisely the zeros <= yhi."""
    zeros = []
    index = 1
    while True:
        bits = precision
        while True:
            with ctx.workprec(bits):
                zero = acb.zeta_zero(index)
                bound = arb(fmpq(yhi.numerator, yhi.denominator))
                if zero.imag > bound:
                    return np.asarray(zeros, dtype="<f8").reshape(-1, 2)
                if zero.imag < bound or zero.imag == bound:
                    zeros.append((float(zero.real), float(zero.imag)))
                    break
            bits *= 2
            if bits > 16 * precision:
                raise ArithmeticError("cannot resolve whether a zero lies below yhi")
        index += 1


def prime_counts(nmax: int) -> np.ndarray:
    """pi(n) for n=1,...,nmax, using the sieve of Eratosthenes."""
    prime = np.ones(nmax + 1, dtype=np.bool_)
    prime[:2] = False
    for p in range(2, math.isqrt(nmax) + 1):
        if prime[p]:
            prime[p * p::p] = False
    return np.cumsum(prime[1:], dtype="<u4")


def mobius_values(limit: int) -> np.ndarray:
    mu = np.ones(limit + 1, dtype=np.int8)
    mu[0] = 0
    for p in range(2, limit + 1):
        # Every composite has already had its sign changed by a prime divisor.
        if all(p % q for q in range(2, math.isqrt(p) + 1)):
            mu[p::p] *= -1
            mu[p * p::p * p] = 0
    return mu


def trivial_zero_correction(log_x: np.ndarray, tolerance: float = 1e-15) -> np.ndarray:
    """Integral_x^infinity dt/[t(t^2-1)log(t)] = sum_{r>=1} E1(2r log x).

    All callers have x>=2, so this series converges geometrically. Bound the
    entire remaining tail, rather than stopping on the size of one term.
    """
    if len(log_x) == 0:
        return np.empty_like(log_x)
    if (log_x < math.log(2) - 1e-15).any():
        raise ValueError("the correction requires x>=2")
    result = np.zeros_like(log_x)
    umin = float(np.min(log_x))
    r = 0
    while True:
        r += 1
        result += exp1(2 * r * log_x)
        next_argument = 2 * (r + 1) * umin
        tail_bound = math.exp(-next_argument) / (next_argument * -math.expm1(-2 * umin))
        if tail_bound <= tolerance:
            return result


def prime_approximations(x: np.ndarray, zeros: np.ndarray) -> np.ndarray:
    """Rows k=0,...,K of the finite, Mobius-inverted explicit formula.

    J_k(t) = Ei(log t) - log 2 + T(t)
             - 2 sum_{j=1}^k Re Ei(rho_j log t).
    pi_k(x) = sum_{m=1}^{floor(log_2 x)} mu(m)/m J_k(x^(1/m)).

    The cutoff sets J_k(t)=0 for t<2, including pi_k(x)=0 for x<2.
    Compute Ei(rho log t) directly: taking the principal log of t**rho
    first would wrap its argument and produce the wrong zero contribution.
    """
    result = np.zeros((len(zeros) + 1, len(x)), dtype="<f8")
    if len(x) == 0 or x[-1] < 2:
        return result
    mmax = int(float(x[-1])).bit_length() - 1
    mu = mobius_values(mmax)
    for m in range(1, mmax + 1):
        if mu[m] == 0:
            continue
        start = int(np.searchsorted(x, 2 ** m))
        u = np.log(x[start:]) / m
        weight = float(mu[m]) / m
        result[0, start:] += weight * (expi(u) - math.log(2) + trivial_zero_correction(u))
        for j, (real, imag) in enumerate(zeros):
            result[j + 1, start:] -= 2 * weight * expi(complex(real, imag) * u).real
    np.cumsum(result, axis=0, out=result)
    if not np.isfinite(result).all():
        raise ArithmeticError("non-finite value in prime-counting approximation")
    return result


def array_spec(filename: str, dtype: str, shape: tuple[int, ...],
               axes: list[str], components: list[str] | None = None) -> dict:
    spec = {"file": filename, "dtype": dtype, "shape": list(shape),
            "axes": axes, "byteLength": math.prod(shape) * np.dtype(dtype).itemsize}
    if components is not None:
        spec["components"] = components
    return spec


def write_array(directory: Path, name: str, values: np.ndarray,
                axes: list[str], components: list[str] | None = None) -> dict:
    dtype = "<u4" if values.dtype.kind == "u" else "<f8"
    filename = name + (".u32" if dtype == "<u4" else ".f64")
    np.asarray(values, dtype=dtype).tofile(directory / filename)
    return array_spec(filename, dtype, values.shape, axes, components)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    for name, default, help_text in [
        ("yhi", "237", "maximum imaginary part (default includes 100 zero pairs)"),
        ("xlo", "-5", "minimum real part on the zeta grid"),
        ("xhi", "5", "maximum real part on the zeta grid"),
        ("xy-spacing", "0.1", "spacing in both directions on the zeta grid"),
        ("y-spacing", "0.01", "spacing on the critical line"),
        ("x-spacing", "0.2", "spacing for the prime-counting approximation"),
    ]:
        parser.add_argument("--" + name, type=rational, default=default, help=help_text)
    parser.add_argument("--nmax", type=int, default=1000, help="maximum integer for pi(n)")
    parser.add_argument("--output", type=Path, default=Path("data"), help="new or empty output directory")
    parser.add_argument("--workers", type=int, default=min(8, os.cpu_count() or 1),
                        help="worker processes for the 2D zeta grid")
    parser.add_argument("--precision-bits", type=int, default=96,
                        help="initial Arb precision; automatically increased when needed")
    args = parser.parse_args(argv)
    if args.yhi < 0 or args.xhi < args.xlo:
        parser.error("require yhi >= 0 and xhi >= xlo")
    if min(args.xy_spacing, args.y_spacing, args.x_spacing) <= 0:
        parser.error("all spacings must be positive")
    if not 1 <= args.nmax <= np.iinfo(np.uint32).max:
        parser.error("nmax must be an integer between 1 and 4294967295")
    if args.workers < 1 or args.precision_bits < 64:
        parser.error("require workers >= 1 and precision-bits >= 64")
    return args


def generate(args: argparse.Namespace) -> dict:
    output = args.output.resolve()
    if output.exists() and (not output.is_dir() or any(output.iterdir())):
        raise ValueError(f"output must be a new or empty directory: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    x = uniform_grid(args.xlo, args.xhi, args.xy_spacing)
    y = uniform_grid(Fraction(0), args.yhi, args.xy_spacing)
    critical_y = uniform_grid(Fraction(0), args.yhi, args.y_spacing)
    pi_x = uniform_grid(Fraction(0), Fraction(args.nmax), args.x_spacing)
    ctx.prec = args.precision_bits
    log("Enumerating nontrivial zeros...")
    zeros = positive_zeros(args.yhi, args.precision_bits)
    log(f"  {len(zeros)} positive-imaginary zeros at height <= {float(args.yhi):g}")
    estimated_bytes = (len(x) * len(y) * 16 + len(critical_y) * 16
                       + (len(zeros) + 1) * len(pi_x) * 8)
    log(f"Generating {len(y):,} x {len(x):,} zeta samples; "
        f"main arrays total {estimated_bytes / 1e6:.1f} MB")

    # Publish only after all arrays and the loader have been written successfully.
    with tempfile.TemporaryDirectory(prefix=".riemann-", dir=output.parent) as temporary:
        directory = Path(temporary)
        arrays = {}
        for name, values in [("zeta_x", x), ("zeta_y", y),
                             ("critical_y", critical_y), ("pi_x", pi_x)]:
            arrays[name] = write_array(directory, name, values, [name])
        arrays["zeros"] = write_array(directory, "zeros", zeros, ["zero", "component"], ["re", "im"])
        k = np.arange(len(zeros) + 1, dtype="<u4")
        arrays["k"] = write_array(directory, "k", k, ["k"])
        n = np.arange(1, args.nmax + 1, dtype="<u4")
        arrays["n"] = write_array(directory, "n", n, ["n"])
        arrays["prime_pi"] = write_array(directory, "prime_pi", prime_counts(args.nmax), ["n"])

        log("Evaluating the 2D zeta grid...")
        calculate_zeta_grid(directory / "zeta_polar.f64", x, y,
                            args.workers, args.precision_bits)
        arrays["zeta_polar"] = array_spec("zeta_polar.f64", "<f8", (len(y), len(x), 2),
                                         ["zeta_y", "zeta_x", "component"], ["mag", "arg"])
        log("Evaluating the critical line...")
        critical = np.empty((len(critical_y), 2), dtype="<f8")
        for i, ordinate in enumerate(critical_y):
            value = zeta_value(0.5, float(ordinate), args.precision_bits)
            critical[i] = (float(value.real), float(value.imag))
        if not np.isfinite(critical).all():
            raise ArithmeticError("critical-line values are outside Float64 range")
        arrays["critical_zeta"] = write_array(directory, "critical_zeta", critical,
                                               ["critical_y", "component"], ["re", "im"])
        log("Evaluating every prefix of the zero-based pi approximation...")
        approximations = prime_approximations(pi_x, zeros)
        arrays["pi_approx"] = write_array(directory, "pi_approx", approximations, ["k", "pi_x"])
        manifest = {
            "schemaVersion": 1,
            "createdUtc": datetime.now(timezone.utc).isoformat(),
            "byteOrder": "little",
            "order": "C",
            "parameters": {key: float(getattr(args, key)) for key in
                           ["yhi", "xlo", "xhi", "xy_spacing", "y_spacing", "x_spacing"]},
            "nmax": args.nmax,
            "positiveZeroCount": len(zeros),
            "precision": {"arbInitialBits": args.precision_bits, "zetaTargetBits": TARGET_BITS,
                          "output": "IEEE 754 Float64; exact pi and k use Uint32",
                          "note": "Evaluation precision does not bound the finite-zero truncation error."},
            "conventions": {
                "grid": "lo + i*spacing <= hi; upper endpoint included only when on the grid",
                "coordinates": "Calculations use the stored Float64 coordinates.",
                "phase": "principal argument in radians, in [-pi, pi]; NaN at exact zeros",
                "pole": "zeta(1) is stored as [Infinity, NaN] in zeta_polar",
                "primePi": "pi(n) counts primes <= n, n starts at 1",
                "k": "first k positive-imaginary zeros, each with its conjugate; k=0 has no zero terms",
                "smallX": "pi_approx is set to 0 for x<2, including x<=1",
                "jumps": "the infinite-zero limit uses midpoint values at primes",
                "mobiusCutoff": "m <= floor(log_2 x); finite-k curves can have small jumps at powers of 2",
            },
            "formula": {
                "J_k(t)": "Ei(log(t)) - log(2) + T(t) - 2*sum_{j=1}^k Re(Ei(rho_j*log(t)))",
                "T(t)": "integral_t^infinity du/[u*(u^2-1)*log(u)] = sum_{r>=1} E1(2*r*log(t))",
                "pi_k(x)": "sum_{m=1}^{floor(log_2(x))} mu(m)/m * J_k(x^(1/m)) for x>=2; otherwise 0",
                "trivialZeroTailAbsoluteBound": 1e-15,
            },
            "software": {name: importlib.metadata.version(name) for name in ["numpy", "python-flint", "scipy"]},
            "arrays": arrays,
        }
        (directory / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n")
        shutil.copyfile(Path(__file__).with_name("load_arrays.mjs"), directory / "load_arrays.mjs")
        output.mkdir(exist_ok=True)
        for path in directory.iterdir():
            if path.name != "manifest.json":
                path.replace(output / path.name)
        (directory / "manifest.json").replace(output / "manifest.json")
    log(f"Saved {sum(spec['byteLength'] for spec in arrays.values()):,} bytes of arrays to {output}")
    return manifest


def main() -> int:
    args = parse_args()
    try:
        generate(args)
    except (ValueError, ArithmeticError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
