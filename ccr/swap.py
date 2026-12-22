r"""Interest-rate-swap schedule, par calibration, and path-wise valuation.

VALUATION IDENTITY
------------------
At any time t the swap value to the pay-fixed side is

    V(t) = N * ( FloatLeg(t) - FixedLeg(t) ),

    FixedLeg(t) = sum_{T_i > t} tau_i * K * P_dis(t, T_i),
    FloatLeg(t) = sum_{T_j > t} tau_j * L_j * P_dis(t, T_j),

where K is the contractual fixed rate and L_j is the floating rate for period j.
For a period whose reset has not yet happened (reset > t) the rate is the curve's
*forward* simple rate seen at t,

    L_j = (P_proj(t, T_{j-1}) / P_proj(t, T_j) - 1) / tau_j,

and for the single in-progress period (reset <= t < pay) the rate was fixed at the
last reset date and is

    L_m = (1 / P_proj(T_{m-1}, T_m) - 1) / tau_m,

evaluated from the short rate *on that path at the reset node*. We align the
simulation grid so every reset date is a node, so this lookup is exact.

SINGLE vs DUAL CURVE (the "model switch").
  * Single-curve: discounting and forward projection use the same curve, so
    P_dis = P_proj = the Hull-White bond. The floating leg telescopes to
    1 - P(t, T_end) for the post-reset part.
  * Dual-curve (OIS): forwards still come from the projection (HW) curve, but
    discounting uses a cheaper OIS curve. We model OIS as the projection curve
    shifted by a constant basis s: P_dis(t,T) = P_proj(t,T) * exp(s (T - t)).
    Lower OIS rates -> larger discount factors. We value every coupon explicitly
    rather than telescoping, so the same code serves both models.

PAR CALIBRATION.  At inception we solve K so V(0) = 0 under the single-curve model:
K = (1 - P(0,T_end)) / sum_i tau_i P(0,T_i). The same contractual K is reused under
the dual-curve model, so the dual-curve initial value is slightly non-zero -- a
deliberate illustration of why the discounting choice matters.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .curve import YieldCurve
from .hullwhite import HullWhite


@dataclass
class Swap:
    notional: float
    maturity: float
    fixed_rate: float
    pay_fixed: bool
    fixed_freq: int = 1
    float_freq: int = 2
    start: float = 0.0

    # --- Schedules ---------------------------------------------------------
    def fixed_schedule(self) -> tuple[np.ndarray, np.ndarray]:
        """Return (payment_dates, accruals) for the fixed leg."""
        step = 1.0 / self.fixed_freq
        n = int(round((self.maturity - self.start) * self.fixed_freq))
        pay = self.start + step * np.arange(1, n + 1)
        tau = np.full(n, step)
        return pay, tau

    def float_schedule(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Return (reset_dates, payment_dates, accruals) for the floating leg."""
        step = 1.0 / self.float_freq
        n = int(round((self.maturity - self.start) * self.float_freq))
        pay = self.start + step * np.arange(1, n + 1)
        reset = pay - step
        tau = np.full(n, step)
        return reset, pay, tau

    @property
    def sign(self) -> float:
        return 1.0 if self.pay_fixed else -1.0


def par_rate(swap_like, curve: YieldCurve) -> float:
    """Single-curve par fixed rate that makes the swap worth zero at inception."""
    pay, tau = swap_like.fixed_schedule()
    annuity = float(np.sum(tau * curve.discount(pay)))
    float_pv = float(curve.discount(swap_like.start) - curve.discount(swap_like.maturity))
    return float_pv / annuity


def _p_dis(hw: HullWhite, t: float, T: float, r: np.ndarray, dual: bool, basis: float) -> np.ndarray:
    """Discount-curve bond P_dis(t, T) for every path."""
    p = hw.zcb_matrix(t, np.array([T]), r)[:, 0]
    if dual:
        p = p * np.exp(basis * (T - t))
    return p


def simulate_mtm(
    swap: Swap,
    hw: HullWhite,
    times: np.ndarray,
    r: np.ndarray,
    dual: bool = False,
    ois_basis: float = 0.0,
) -> np.ndarray:
    """Path-wise mark-to-market of ``swap`` on every grid node.

    Parameters
    ----------
    times : (n_steps + 1,) grid of valuation times, dt constant.
    r     : (n_paths, n_steps + 1) simulated short rates.

    Returns an (n_paths, n_steps + 1) array of swap values.
    """
    times = np.asarray(times, dtype=float)
    n_paths, n_nodes = r.shape
    # Uniform grid spacing; guard the degenerate single-node case (inception
    # valuation), where only column 0 is read and dt is just a nominal divisor.
    dt = float(times[1] - times[0]) if n_nodes > 1 else 1.0
    eps = 1e-9

    fixed_pay, fixed_tau = swap.fixed_schedule()
    fl_reset, fl_pay, fl_tau = swap.float_schedule()

    value = np.zeros((n_paths, n_nodes))

    for k in range(n_nodes):
        t = times[k]
        r_k = r[:, k]

        # --- Fixed leg: discount remaining coupons -------------------------
        fmask = fixed_pay > t + eps
        fixed_pv = np.zeros(n_paths)
        if fmask.any():
            for T_pay, tau in zip(fixed_pay[fmask], fixed_tau[fmask]):
                fixed_pv += tau * swap.fixed_rate * _p_dis(hw, t, T_pay, r_k, dual, ois_basis)

        # --- Floating leg: per-period forward (or fixed) rate --------------
        flmask = fl_pay > t + eps
        float_pv = np.zeros(n_paths)
        if flmask.any():
            for T_reset, T_pay, tau in zip(fl_reset[flmask], fl_pay[flmask], fl_tau[flmask]):
                if T_reset <= t + eps:
                    # In-progress period: rate fixed at the last reset node.
                    idx = min(int(round(T_reset / dt)), n_nodes - 1)
                    p_res = hw.zcb_matrix(times[idx], np.array([T_pay]), r[:, idx])[:, 0]
                    rate = (1.0 / p_res - 1.0) / tau
                else:
                    # Future period: forward simple rate seen at t.
                    p_r = hw.zcb_matrix(t, np.array([T_reset]), r_k)[:, 0]
                    p_p = hw.zcb_matrix(t, np.array([T_pay]), r_k)[:, 0]
                    rate = (p_r / p_p - 1.0) / tau
                float_pv += tau * rate * _p_dis(hw, t, T_pay, r_k, dual, ois_basis)

        value[:, k] = swap.sign * swap.notional * (float_pv - fixed_pv)

    return value
