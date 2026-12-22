r"""Yield-curve construction by bootstrapping.

THE CONCEPT
-----------
Everything downstream needs one object: a function that returns the discount
factor P(0, T) -- today's price of $1 paid at T. We do not observe P directly;
we observe par quotes on liquid instruments (deposits and swaps) and must
*bootstrap* the discount factors that are simultaneously consistent with all of
them.

DEPOSITS (simple money-market rates).  A deposit with simple rate d and tenor T
pays 1 + d*T at maturity, so its present value identity is

    1 = (1 + d * T) * P(0, T)   =>   P(0, T) = 1 / (1 + d * T).

That gives the short end of the curve directly.

PAR SWAPS.  A par swap with annual fixed rate S and maturity T_n = n years
exchanges a fixed leg for a floating leg with zero up-front value. The floating
leg of a par swap is worth (1 - P(0, T_n)) (it is equivalent to receiving a
floating note redeeming at par), and the fixed leg is worth S * sum tau_i P(0, T_i).
Setting them equal:

    S * sum_{i=1}^{n} tau_i P(0, T_i) = 1 - P(0, T_n).

Solving for the *last* unknown discount factor (all earlier ones already known
from shorter instruments) gives the bootstrap recursion

    P(0, T_n) = (1 - S * sum_{i=1}^{n-1} tau_i P(0, T_i)) / (1 + S * tau_n).

Walking from the shortest swap to the longest peels off one discount factor at a
time -- hence "bootstrapping". We provide annual swap quotes for every year so
the recursion is exact with no interpolation inside the bootstrap.

REPRESENTATION & INTERPOLATION.  We store the curve as continuously-compounded
zero rates z(t) where P(0, t) = exp(-z(t) t), and interpolate z linearly in t.
Linear-in-zero interpolation keeps instantaneous forwards well behaved (piecewise
linear), which matters because Hull-White needs f(0, t) = -d/dt ln P(0, t).
Interpolation choice is itself a model-risk axis -- see the README.
"""

from __future__ import annotations

import numpy as np


class YieldCurve:
    """An interpolated continuously-compounded zero curve."""

    def __init__(self, times: np.ndarray, zeros: np.ndarray) -> None:
        order = np.argsort(times)
        self.times = np.asarray(times, dtype=float)[order]
        self.zeros = np.asarray(zeros, dtype=float)[order]

    def zero(self, t: np.ndarray | float) -> np.ndarray:
        """Continuously-compounded zero rate, flat-extrapolated past the ends."""
        t = np.asarray(t, dtype=float)
        return np.interp(t, self.times, self.zeros)

    def discount(self, t: np.ndarray | float) -> np.ndarray:
        """Discount factor P(0, t) = exp(-z(t) * t)."""
        t = np.asarray(t, dtype=float)
        return np.exp(-self.zero(t) * t)

    def fwd_inst(self, t: np.ndarray | float, h: float = 1e-4) -> np.ndarray:
        r"""Instantaneous forward f(0, t) = -d/dt ln P(0, t).

        Computed by a symmetric finite difference of ln P, clamped at t = 0
        (where it reduces to a one-sided difference and returns the short rate).
        """
        t = np.asarray(t, dtype=float)
        tu = t + h
        td = np.maximum(t - h, 0.0)
        ln_pu = -self.zero(tu) * tu
        ln_pd = -self.zero(td) * td
        return -(ln_pu - ln_pd) / (tu - td)

    def bumped(self, bump: float) -> "YieldCurve":
        """Return a parallel-shifted copy (used by the stress test)."""
        return YieldCurve(self.times.copy(), self.zeros + bump)


def bootstrap_curve(market) -> YieldCurve:
    """Bootstrap a :class:`YieldCurve` from deposit and par-swap quotes."""
    node_t: list[float] = []
    node_df: list[float] = []

    # --- Short end: deposits give discount factors directly -----------------
    for tenor, rate in zip(market.deposit_tenors, market.deposit_rates):
        df = 1.0 / (1.0 + rate * tenor)
        node_t.append(float(tenor))
        node_df.append(df)

    # Discount factors at integer-year nodes, seeded with any whole-year deposit
    # (e.g. the 1Y deposit) so the swap recursion has its starting point.
    df_year: dict[int, float] = {
        int(round(t)): df
        for t, df in zip(node_t, node_df)
        if abs(t - round(t)) < 1e-9 and t >= 1
    }

    tau = 1.0 / market.swap_fixed_freq  # annual accrual on bootstrap swaps

    # --- Long end: peel off one discount factor per swap --------------------
    for tenor, s in zip(market.swap_tenors, market.swap_rates):
        n = int(round(tenor))
        annuity = sum(tau * df_year[i] for i in range(1, n))  # years 1..n-1, all known
        df_n = (1.0 - s * annuity) / (1.0 + s * tau)
        df_year[n] = df_n
        node_t.append(float(n))
        node_df.append(df_n)

    # --- Convert to zero rates and assemble the curve -----------------------
    t_arr = np.asarray(node_t, dtype=float)
    df_arr = np.asarray(node_df, dtype=float)
    keep = t_arr > 0
    t_arr, df_arr = t_arr[keep], df_arr[keep]
    zeros = -np.log(df_arr) / t_arr

    order = np.argsort(t_arr)
    t_arr, zeros = t_arr[order], zeros[order]

    # Prepend t = 0 with a flat short rate so discount(0) = 1 cleanly.
    t_arr = np.concatenate([[0.0], t_arr])
    zeros = np.concatenate([[zeros[0]], zeros])

    return YieldCurve(t_arr, zeros)
