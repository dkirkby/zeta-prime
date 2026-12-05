# The complex domain

For $s=x+iy$ with $\operatorname{Re}(s)>1$, the Riemann zeta function is

$$
\zeta(s)=\sum_{n=1}^{\infty}\frac{1}{n^s}.
$$

Elsewhere, $\zeta(s)$ is defined by analytic continuation, with a simple pole at $s=1$.
The colors show its magnitude or phase. The solid red line, at 50% opacity, marks $x=\tfrac12$ and matches the full red path in the range plot.

The blue dot marks the current $s=\tfrac12+iy$. A thicker blue tail fades backward along the red line over the last 5 units of $y$ by default, half the initial plot height. It covers the same interval as the blue tail in the range plot.

In magnitude mode, $|\zeta(s)|$, the black dots mark zeros: points where $\zeta(s)=0$.
The **trivial zeros** are the negative even integers $s=-2,-4,-6,\ldots$ on the real axis.
The **non-trivial zeros** appear in complex-conjugate pairs $s=\tfrac12\pm i\gamma_j$, with $\gamma_j>0$, along the red line $\operatorname{Re}(s)=\tfrac12$.

The **Riemann hypothesis** states that every non-trivial zero has real part $\tfrac12$.
It was proved with AI assistance in November 2026: Levent Alpöge, working with Claude,
[released a formal Lean proof](https://alpo.ge/remark.pdf) on 20 November.
The Lean and Mathlib communities [independently verified both the theorem statement and the proof](https://leanprover-community.github.io/blog/posts/riemann-hypothesis/).

## Try a hypothetical violation

The cursor becomes a **crosshair** where a click can place a hypothetical root:
$0<\beta<1$, $\beta\ne\tfrac12$, and $\gamma\ne0$.
A click creates one quartet of magenta crosses,

$$
\beta\pm i|\gamma|,\qquad (1-\beta)\pm i|\gamma|.
$$

Click another valid position to relocate it, or drag any magenta cross to move the
whole quartet. Dragging empty space still pans. **Clear** or **Delete** removes
the experiment; **Shift + arrow keys** moves it while this plot has focus.
Placing or dragging a root pauses playback.

The magenta crosses are hypothetical markers, not zeros of the calculated field.
They leave the actual zeta heatmap and critical-line image intact. In the prime
plot, a magenta dashed curve shows the effect after subtracting the same quartet's
contribution on the critical line. It appears when $y\ge|\gamma|$ and disappears
again when scrubbing below that height. Dragging toward $\beta=\tfrac12$ makes
the perturbation vanish.
