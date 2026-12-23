r"""Calibrate Hull-White ``a`` and ``sigma`` to European swaption volatilities.

WHY CALIBRATE.  The exposure profile scales almost linearly with ``sigma`` and
its shape depends on ``a``, so hand-set parameters make every exposure number
arbitrary. Calibration ties them to the market's price of rate volatility.

THE MARKET SIDE.  Swaptions are quoted as *normal* (Bachelier) implied vols in
basis points per year. For an at-the-money payer swaption with expiry T0, forward
swap rate S and annuity A = sum tau_i P(0, T_i), the Bachelier price is

    price = A * sigma_N * sqrt(T0) / sqrt(2 pi).

We only use ATM quotes, so the strike equals the forward swap rate.

THE MODEL SIDE (Jamshidian).  A payer swaption pays max(1 - sum c_i P(T0, T_i), 0)
at T0, with c_i = K tau_i and an extra 1 on the last coupon, so it is a put on a
coupon bond. In a one-factor model every P(T0, T_i) falls as the short rate r
rises, so the bond is monotone in r. Find r* where the coupon bond is worth 1.
The put then splits exactly into a sum of puts on single zero-coupon bonds, each
struck at X_i = P(T0, T_i; r*), and each has a closed form under Hull-White:

    ZBP = X P(0,T0) N(-h + sp) - P(0,Ti) N(-h),
    sp  = sigma sqrt((1 - exp(-2 a T0)) / (2 a)) B(T0, Ti),
    h   = ln(P(0,Ti) / (P(0,T0) X)) / sp + sp / 2.

THE FIT.  Minimise the sum of squared differences between model and market
implied normal vols (in bp) over ``a`` and ``sigma`` with a small Nelder-Mead
search written in NumPy, so no SciPy is needed. Vols are the natural error unit:
they are what a desk quotes and they weight short and long expiries evenly.

LIMITS.  Two parameters cannot match a whole vol surface. The fit report shows
the per-quote error so a bad fit is visible. The quotes in ``config.py`` are
illustrative, not live market data.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import erf, exp, log, pi, sqrt

import numpy as np

from .config import SwaptionQuote
from .curve import YieldCurve
from .hullwhite import HullWhite

A_BOUNDS = (0.005, 0.5)
SIGMA_BOUNDS = (0.001, 0.05)


def _ncdf(x: float) -> float:
    return 0.5 * (1.0 + erf(x / sqrt(2.0)))


def _swaption_schedule(q: SwaptionQuote) -> np.ndarray:
    """Annual fixed payment dates of the underlying swap."""
    n = int(round(q.tenor))
    return q.expiry + np.arange(1, n + 1, dtype=float)


def forward_swap_rate(q: SwaptionQuote, curve: YieldCurve) -> tuple[float, float]:
    """Return (forward par swap rate, annuity) for the swap underlying ``q``."""
    pay = _swaption_schedule(q)
    annuity = float(np.sum(curve.discount(pay)))  # annual accrual of 1.0
    rate = float(curve.discount(q.expiry) - curve.discount(pay[-1])) / annuity
    return rate, annuity


def bachelier_atm_price(vol_normal: float, expiry: float, annuity: float) -> float:
    """ATM payer (= receiver) swaption price per unit notional."""
    return annuity * vol_normal * sqrt(expiry) / sqrt(2.0 * pi)


def implied_normal_vol(price: float, expiry: float, annuity: float) -> float:
    """Invert the ATM Bachelier formula (closed form because the strike is ATM)."""
    return price * sqrt(2.0 * pi) / (annuity * sqrt(expiry))


def hw_payer_swaption(hw: HullWhite, q: SwaptionQuote, strike: float) -> float:
    """Hull-White (Jamshidian) price of a payer swaption, per unit notional."""
    curve = hw.curve
    t0 = q.expiry
    pay = _swaption_schedule(q)
    coupons = np.full(len(pay), strike)
    coupons[-1] += 1.0

    b = hw.B(t0, pay)
    a_coef = hw.A(t0, pay)

    def bond(r: float) -> float:
        return float(np.sum(coupons * a_coef * np.exp(-b * r)))

    lo, hi = -0.5, 0.5          # bond() is decreasing in r, so bisect on bond(r) = 1
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if bond(mid) > 1.0:
            lo = mid
        else:
            hi = mid
    r_star = 0.5 * (lo + hi)

    var_factor = (1.0 - exp(-2.0 * hw.a * t0)) / (2.0 * hw.a)
    p0 = float(curve.discount(t0))
    total = 0.0
    for c, ti, bi, ai in zip(coupons, pay, b, a_coef):
        x = float(ai * exp(-bi * r_star))                    # strike of this bond put
        sp = hw.sigma * sqrt(var_factor) * float(bi)
        p_i = float(curve.discount(ti))
        h = log(p_i / (p0 * x)) / sp + 0.5 * sp
        total += c * (x * p0 * _ncdf(-h + sp) - p_i * _ncdf(-h))
    return total


def hw_implied_vol(hw: HullWhite, q: SwaptionQuote) -> float:
    """The normal vol (decimal, per year) that the HW model implies for ``q``."""
    strike, annuity = forward_swap_rate(q, hw.curve)
    price = hw_payer_swaption(hw, q, strike)
    return float(implied_normal_vol(price, q.expiry, annuity))


@dataclass
class CalibrationResult:
    a: float
    sigma: float
    rmse_bp: float
    quotes: list[dict]
    iterations: int


def _nelder_mead(f, x0: np.ndarray, step: np.ndarray, max_iter: int = 300, tol: float = 1e-10):
    """Minimal Nelder-Mead for a handful of parameters. Returns (x, fx, iters)."""
    n = len(x0)
    pts = [x0] + [x0 + step[i] * np.eye(n)[i] for i in range(n)]
    vals = [f(p) for p in pts]
    it = 0
    for it in range(1, max_iter + 1):
        order = np.argsort(vals)
        pts = [pts[i] for i in order]
        vals = [vals[i] for i in order]
        if abs(vals[-1] - vals[0]) < tol * (1.0 + abs(vals[0])):
            break
        centroid = np.mean(pts[:-1], axis=0)
        xr = centroid + (centroid - pts[-1])
        fr = f(xr)
        if fr < vals[0]:
            xe = centroid + 2.0 * (centroid - pts[-1])
            fe = f(xe)
            pts[-1], vals[-1] = (xe, fe) if fe < fr else (xr, fr)
        elif fr < vals[-2]:
            pts[-1], vals[-1] = xr, fr
        else:
            xc = centroid + 0.5 * (pts[-1] - centroid)
            fc = f(xc)
            if fc < vals[-1]:
                pts[-1], vals[-1] = xc, fc
            else:
                pts = [pts[0]] + [pts[0] + 0.5 * (p - pts[0]) for p in pts[1:]]
                vals = [vals[0]] + [f(p) for p in pts[1:]]
    best = int(np.argmin(vals))
    return pts[best], vals[best], it


def calibrate_hw(
    curve: YieldCurve,
    quotes: tuple[SwaptionQuote, ...],
    a0: float = 0.05,
    sigma0: float = 0.01,
) -> CalibrationResult:
    """Fit Hull-White ``a`` and ``sigma`` to ATM swaption normal vols.

    Parameters are searched in log space, so they stay positive, and are clipped
    to the same limits the web API allows.
    """
    if len(quotes) < 2:
        raise ValueError("need at least two swaption quotes to fit a and sigma")

    def clip(x: np.ndarray) -> tuple[float, float]:
        a = float(np.clip(np.exp(x[0]), *A_BOUNDS))
        s = float(np.clip(np.exp(x[1]), *SIGMA_BOUNDS))
        return a, s

    def loss(x: np.ndarray) -> float:
        a, s = clip(x)
        hw = HullWhite(a, s, curve)
        err = [(hw_implied_vol(hw, q) - q.vol_bp / 1e4) * 1e4 for q in quotes]
        return float(np.sum(np.square(err)))

    x0 = np.array([log(a0), log(sigma0)])
    best, fbest, iters = None, np.inf, 0
    # Two starts guard against a poor local minimum along the a-sigma valley.
    for start in (x0, np.array([log(0.2), log(sigma0)])):
        x, fx, it = _nelder_mead(loss, start, np.array([0.5, 0.3]))
        iters += it
        if fx < fbest:
            best, fbest = x, fx
    a, s = clip(best)

    hw = HullWhite(a, s, curve)
    report = []
    for q in quotes:
        model = float(hw_implied_vol(hw, q) * 1e4)
        report.append({
            "expiry": q.expiry, "tenor": q.tenor,
            "market_bp": round(q.vol_bp, 2), "model_bp": round(model, 2),
            "error_bp": round(model - q.vol_bp, 2),
        })
    rmse = float(np.sqrt(np.mean([r["error_bp"] ** 2 for r in report])))
    return CalibrationResult(a=a, sigma=s, rmse_bp=rmse, quotes=report,
                             iterations=iters)
