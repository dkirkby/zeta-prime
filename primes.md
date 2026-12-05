# Reconstructing the prime count

The green staircase is $\pi(x)=\#\{p\le x:p\text{ is prime}\}$, both in the main plot and the two zoom views.
The translucent purple curve (70% opacity) uses the first $k$ positive-imaginary zeros $\rho_j=\tfrac12+i\gamma_j$, each with its conjugate:

$$
J_k(t)=\operatorname{Ei}(\log t)-\log 2+T(t)
-2\sum_{j=1}^{k}\operatorname{Re}\operatorname{Ei}(\rho_j\log t),\qquad t\ge2,
$$

$$
T(t)=\int_t^\infty\frac{du}{u(u^2-1)\log u}.
$$

The term $T(t)$ is a small, positive correction from the trivial zeros.
Every argument used here satisfies $t\ge2$, so its range is

$$
0<T(t)\le T(2)\approx0.1400101.
$$

It decreases monotonically toward zero: $T(10)\approx0.0018397$ and $T(100)\approx9.8757\times10^{-6}$.

Möbius inversion gives the approximation used here:

$$
\pi_k(x)=\sum_{m=1}^{\lfloor\log_2 x\rfloor}\frac{\mu(m)}{m}\,
J_k\!\left(x^{1/m}\right),\qquad x\ge2.
$$

Here $\mu$ is the Möbius function. The [exponential integral](https://dlmf.nist.gov/6.2.E5) is defined for real $v>0$ by

$$
\operatorname{Ei}(v)=\operatorname{PV}\!\int_{-\infty}^{v}\frac{e^u}{u}\,du.
$$

The Cauchy principal value, $\operatorname{PV}$, handles the singularity at $u=0$.
For the complex arguments $\rho_j\log t$, we use its principal analytic continuation.

We set $\pi_k(x)=0$ for $x<2$. At $k=0$ the zero sum is empty; each additional pair adds an oscillatory correction.
In the infinite-zero limit, the explicit formula uses midpoint values at prime jumps.

The two zoom views enlarge their selected regions 5 times horizontally and 7.5 times vertically.
Their taller frames stretch the vertical detail by an extra factor of 1.5; the small selection rectangles keep their fixed size.

## Hypothetical off-line zeros

Placing a quartet in the domain plot adds a **magenta dashed counterfactual curve**
here and in both zoom views once $y\ge|\gamma|$. The green exact count and purple
original approximation remain available for comparison.

We subtract the contribution of the same quartet placed on the critical line,
isolating horizontal displacement rather than adding extra zeros. With
$u_m=\log(x)/m$, the correction is

$$
\begin{aligned}
\Delta\pi(x)=-2\sum_{m=1}^{\lfloor\log_2 x\rfloor}\frac{\mu(m)}{m}
\operatorname{Re}\bigl[&\operatorname{Ei}((\beta+i|\gamma|)u_m)\\
&+\operatorname{Ei}((1-\beta+i|\gamma|)u_m)\\
&-2\operatorname{Ei}((\tfrac12+i|\gamma|)u_m)\bigr].
\end{aligned}
$$

The magenta curve is $\pi_k(x)+\Delta\pi(x)$, with the same $x\ge2$ cutoff as the
original. At $\beta=\tfrac12$ the correction is exactly zero. This is a
counterfactual experiment, not a new prime-counting function; the displayed
range still clips negative values at zero.

## Why smaller values of $x$ sharpen first

Moving the scrubber adds **zero pairs**; the exact prime count stays fixed.
The zero terms supply oscillations whose phase is $\gamma_j\log x$.
Higher zeros therefore reveal finer detail in $\log x$.

If the highest included zero has height $H$, the characteristic resolution on the
ordinary $x$ axis scales roughly as $x/H$, up to constant factors.
The same set of zeros can resolve individual prime steps near small $x$, while
larger $x$ needs higher zeros to achieve comparable detail. This is a resolution
heuristic, not a promise of improvement at every step: finite sums can overshoot
and ring near jumps.
