"""Numerical reference and Python-to-JavaScript integration checks."""

from fractions import Fraction
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

import mpmath as mp
import numpy as np

import generate_arrays as generator


class NumericalTests(unittest.TestCase):
    def test_grid_endpoints_and_exact_singular_coordinates(self):
        grid = generator.uniform_grid(Fraction("-0.2"), Fraction("1.05"), Fraction("0.1"))
        self.assertEqual(len(grid), 13)
        self.assertEqual(grid[2], 0)
        self.assertEqual(grid[-1], 1)
        np.testing.assert_array_equal(
            generator.uniform_grid(Fraction(0), Fraction(0), Fraction("0.1")), [0])
        with self.assertRaises(ValueError):
            generator.uniform_grid(Fraction(1), Fraction(2), Fraction(0))

    def test_zeta_against_mpmath_across_default_domain(self):
        points = [(-100., 100.), (-99.9, 0.1), (-99., 0.), (-50., 50.),
                  (0., 0.), (0., 100.), (1., 1e-10), (2., 0.), (100., 100.),
                  (0.5, 14.134725141734695), (0.5, 99.98), (-5., 237.),
                  (5., 237.), (0.5, 236.5), (1., 235.99), (-4.9, 120.1)]
        with mp.workdps(70):
            for x, y in points:
                with self.subTest(x=x, y=y):
                    expected = mp.zeta(mp.mpc(x, y))
                    mag, phase = generator.zeta_polar(x, y)
                    self.assertLessEqual(abs(mag - float(abs(expected))), float(abs(expected)) * 2e-13)
                    # Compare angles modulo 2pi, including the negative real axis.
                    difference = math.remainder(phase - float(mp.arg(expected)), 2 * math.pi)
                    self.assertLess(abs(difference), 2e-13)
                    actual_complex = generator.zeta_value(x, y)
                    actual_complex = complex(float(actual_complex.real), float(actual_complex.imag))
                    self.assertLessEqual(abs(actual_complex - complex(expected)), float(abs(expected)) * 2e-13)

    def test_pole_and_trivial_zeros(self):
        magnitude, phase = generator.zeta_polar(1., 0.)
        self.assertEqual(magnitude, math.inf)
        self.assertTrue(math.isnan(phase))
        for x in [-2., -4., -100.]:
            magnitude, phase = generator.zeta_polar(x, 0.)
            self.assertEqual(magnitude, 0)
            self.assertTrue(math.isnan(phase))

    def test_zeros_and_height_cutoff(self):
        self.assertEqual(generator.positive_zeros(Fraction(0)).shape, (0, 2))
        self.assertEqual(len(generator.positive_zeros(Fraction("14.13472514"))), 0)
        self.assertEqual(len(generator.positive_zeros(Fraction("14.13472515"))), 1)
        zeros = generator.positive_zeros(Fraction(100))
        self.assertEqual(len(zeros), 29)
        self.assertTrue((np.diff(zeros[:, 1]) > 0).all())
        with mp.workdps(50):
            for i in [0, 1, 28]:
                self.assertAlmostEqual(zeros[i, 1], float(mp.im(mp.zetazero(i + 1))), places=12)

    def test_sieve_and_mobius(self):
        self.assertEqual(generator.prime_counts(1).tolist(), [0])
        self.assertEqual(generator.prime_counts(10).tolist(), [0, 1, 2, 2, 3, 3, 4, 4, 4, 4])
        self.assertEqual(generator.prime_counts(1000)[-1], 168)
        mu = generator.mobius_values(30)
        self.assertEqual(mu[:11].tolist(), [0, 1, -1, -1, 0, -1, 1, -1, 0, 0, 1])
        for n in range(1, 31):
            self.assertEqual(sum(int(mu[d]) for d in range(1, n + 1) if n % d == 0), int(n == 1))

    def test_trivial_zero_correction_against_quadrature(self):
        points = np.array([2., 3., 10., 1000.])
        calculated = generator.trivial_zero_correction(np.log(points))
        with mp.workdps(50):
            for x, actual in zip(points, calculated):
                u = mp.log(float(x))
                expected = mp.quad(lambda v: 1 / (v * mp.expm1(2 * v)), [u, mp.inf])
                self.assertLess(abs(actual - float(expected)), 2e-15)

    def test_explicit_formula_every_prefix_against_independent_reference(self):
        x = np.array([0., 1., 1.1, 1.9, 2., 2.1, 3., np.nextafter(4., 0.),
                      4., np.nextafter(4., 5.), 7.9, 8., 10., 32., 100., 1000.])
        zeros = generator.positive_zeros(Fraction(26))
        actual = generator.prime_approximations(x, zeros)
        self.assertEqual(actual.shape, (4, len(x)))
        with mp.workdps(50):
            mu = generator.mobius_values(10)
            for i, value in enumerate(x):
                if value < 2:
                    np.testing.assert_array_equal(actual[:, i], 0)
                    continue
                xx = mp.mpf(float(value))
                expected = [mp.mpf(0) for _ in range(len(zeros) + 1)]
                for m in range(1, 11):
                    if xx < 2 ** m or mu[m] == 0:
                        continue
                    u = mp.log(xx) / m
                    integral = mp.quad(lambda v: 1 / (v * mp.expm1(2 * v)), [u, mp.inf])
                    j = mp.ei(u) - mp.log(2) + integral
                    expected[0] += int(mu[m]) * j / m
                    for k, (real, imag) in enumerate(zeros, start=1):
                        j -= 2 * mp.re(mp.ei(mp.mpc(float(real), float(imag)) * u))
                        expected[k] += int(mu[m]) * j / m
                np.testing.assert_allclose(actual[:, i], list(map(float, expected)), rtol=2e-13, atol=2e-13)

    def test_no_zero_rows_and_small_nmax(self):
        x = np.array([0., 0.5, 1.])
        np.testing.assert_array_equal(generator.prime_approximations(x, np.empty((0, 2))), np.zeros((1, 3)))


class IntegrationTests(unittest.TestCase):
    def test_cli_binary_layout_and_javascript_loader(self):
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary) / "dataset with spaces"
            command = [sys.executable, str(Path(generator.__file__)), "--output", str(output),
                       "--yhi", "22", "--xlo", "-4", "--xhi", "3", "--xy-spacing", "1",
                       "--y-spacing", "0.5", "--nmax", "32", "--x-spacing", "0.5", "--workers", "2"]
            subprocess.run(command, check=True, capture_output=True, text=True)
            manifest = json.loads((output / "manifest.json").read_text())
            self.assertEqual(manifest["positiveZeroCount"], 2)
            for spec in manifest["arrays"].values():
                data = np.fromfile(output / spec["file"], dtype=spec["dtype"])
                self.assertEqual(data.size, math.prod(spec["shape"]))
                self.assertEqual((output / spec["file"]).stat().st_size, spec["byteLength"])
            polar = np.fromfile(output / "zeta_polar.f64", dtype="<f8").reshape(23, 8, 2)
            self.assertEqual(polar[0, 5, 0], math.inf)
            self.assertTrue(math.isnan(polar[0, 5, 1]))
            self.assertEqual(polar[0, 2, 0], 0)
            self.assertTrue(math.isnan(polar[0, 2, 1]))
            # Compare the complete parallel result to direct serial evaluation.
            for iy in range(23):
                for ix in range(8):
                    np.testing.assert_allclose(polar[iy, ix], generator.zeta_polar(float(ix - 4), float(iy)),
                                               rtol=0, atol=0, equal_nan=True)
            if shutil.which("node") is None:
                self.fail("Node.js is needed to verify the JavaScript loader")
            javascript = r'''
                import assert from 'node:assert/strict';
                const { loadArrays, valueAt } = await import(process.argv[1]);
                const dataset = await loadArrays();
                const { arrays, manifest } = dataset;
                assert.equal(Object.keys(arrays).length, Object.keys(manifest.arrays).length);
                assert.ok(arrays.zeta_polar instanceof Float64Array);
                assert.ok(arrays.prime_pi instanceof Uint32Array);
                assert.equal(valueAt(dataset, 'zeta_polar', 0, 5, 0), Infinity);
                assert.ok(Number.isNaN(valueAt(dataset, 'zeta_polar', 0, 5, 1)));
                assert.equal(valueAt(dataset, 'zeta_polar', 0, 2, 0), 0);
                assert.ok(Number.isNaN(valueAt(dataset, 'zeta_polar', 0, 2, 1)));
                assert.ok(Math.abs(valueAt(dataset, 'zeta_polar', 0, 6, 0) - Math.PI ** 2 / 6) < 1e-14);
                assert.equal(valueAt(dataset, 'prime_pi', 31), 11);
                assert.equal(valueAt(dataset, 'pi_approx', 2, 1), 0);
                assert.deepEqual(manifest.arrays.pi_approx.shape, [3, 65]);
                assert.throws(() => valueAt(dataset, 'pi_approx', 3, 0), RangeError);
                const selected = await loadArrays(new URL('./', process.argv[1]), { names: ['n', 'prime_pi'] });
                assert.deepEqual(Object.keys(selected.arrays).sort(), ['n', 'prime_pi']);
                assert.throws(() => valueAt(selected, 'zeta_polar', 0, 0, 0));
                await assert.rejects(loadArrays(new URL('./', process.argv[1]), { names: ['missing'] }));
                console.log('JavaScript binary round trip passed');
            '''
            result = subprocess.run(["node", "--input-type=module", "-e", javascript,
                                     (output / "load_arrays.mjs").as_uri()],
                                    check=True, capture_output=True, text=True)
            self.assertIn("round trip passed", result.stdout)
            # Existing datasets are protected from accidental replacement.
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertIn("new or empty directory", result.stderr)

    def test_degenerate_grids(self):
        with tempfile.TemporaryDirectory() as temporary:
            args = generator.parse_args(["--output", str(Path(temporary) / "data"),
                                         "--yhi", "0", "--xlo", "2", "--xhi", "2",
                                         "--nmax", "1", "--x-spacing", "2", "--workers", "1"])
            manifest = generator.generate(args)
            self.assertEqual(manifest["positiveZeroCount"], 0)
            self.assertEqual(manifest["arrays"]["zeta_polar"]["shape"], [1, 1, 2])
            self.assertEqual(manifest["arrays"]["pi_approx"]["shape"], [1, 1])
            self.assertEqual(manifest["arrays"]["critical_zeta"]["shape"], [1, 2])

    def test_invalid_parameters(self):
        for options in [["--xy-spacing", "0"], ["--y-spacing", "-1"], ["--yhi", "-1"],
                        ["--xlo", "2", "--xhi", "1"], ["--nmax", "0"],
                        ["--workers", "0"], ["--precision-bits", "32"], ["--xhi", "inf"]]:
            with self.subTest(options=options), self.assertRaises(SystemExit):
                generator.parse_args(options)


if __name__ == "__main__":
    unittest.main()
