r"""Counterparty-credit-exposure metrics from a simulated MtM cube.

WHY EXPOSURE = max(V, 0).  Credit exposure is what you stand to *lose* if the
counterparty defaults today: you only lose the trades that are in your favour
(positive MtM), because out-of-the-money positions you still owe and must pay.
So the exposure of a netting set is E(t) = max(V(t), 0), and the counterparty's
exposure to you (your negative exposure) is NE(t) = max(-V(t), 0).

THE METRICS (all are statistics of the path distribution of E(t)).
  EE(t)   Expected Exposure        = mean_paths E(t)
  ENE(t)  Expected Negative Exp.   = mean_paths NE(t)        (bilateral / DVA side)
  PFE(t)  Potential Future Exp.    = quantile_alpha E(t)     (95% primary, 99% shown)
  EPE     Expected Positive Exp.   = time-average of EE(t)
  EEE(t)  Effective EE             = running max of EE: max_{s<=t} EE(s)
  EffEPE  Effective EPE            = time-average of EEE(t) over the first year
  EAD     Exposure at Default      = 1.4 * EffEPE            (Basel IMM capital input)

The 1.4 multiplier (alpha factor) scales Effective EPE to a conservative loan-
equivalent for capital; it is the regulatory bridge from a simulated profile to a
single number a capital engine consumes.

THE HUMP.  For a par swap EE starts near zero (the trade is at par), then rises
as diffusion lets rates wander ~ sigma sqrt(t), and finally falls as coupons roll
off and remaining maturity shrinks. The product of a rising "how far rates moved"
and a falling "how much swap is left" peaks near 1/3 of the swap's life.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np


@dataclass
class ExposureProfile:
    times: np.ndarray
    ee: np.ndarray
    ene: np.ndarray
    eee: np.ndarray
    pfe: dict[float, np.ndarray]
    epe: float
    eff_epe: float
    ead: float
    extra: dict = field(default_factory=dict)


def _trapz(y: np.ndarray, t: np.ndarray) -> float:
    """Trapezoidal integral (NumPy-version agnostic: np.trapz was removed in 2.x)."""
    dt = np.diff(t)
    return float(np.sum(0.5 * (y[1:] + y[:-1]) * dt))


def _time_average(y: np.ndarray, t: np.ndarray) -> float:
    """Trapezoidal time-average of y over [t0, t_end]."""
    span = t[-1] - t[0]
    if span <= 0:
        return float(y[0])
    return _trapz(y, t) / span


def compute_exposure(
    value: np.ndarray,
    times: np.ndarray,
    quantiles: tuple[float, ...] = (0.95, 0.99),
    eff_epe_horizon: float = 1.0,
) -> ExposureProfile:
    """Reduce an (n_paths, n_nodes) MtM cube to an :class:`ExposureProfile`."""
    times = np.asarray(times, dtype=float)
    pos = np.maximum(value, 0.0)
    neg = np.maximum(-value, 0.0)

    ee = pos.mean(axis=0)
    ene = neg.mean(axis=0)
    pfe = {q: np.quantile(pos, q, axis=0) for q in quantiles}

    eee = np.maximum.accumulate(ee)  # Effective EE is non-decreasing by construction

    # Regulatory averaging window: [0, min(horizon, maturity)]. EPE and Effective
    # EPE share this window so the Basel invariant Effective EPE >= EPE holds by
    # construction (the running max dominates the level pointwise).
    mask = times <= eff_epe_horizon + 1e-9
    if mask.sum() > 1:
        epe = _time_average(ee[mask], times[mask])
        eff_epe = _time_average(eee[mask], times[mask])
    else:
        epe, eff_epe = float(ee[mask][0]), float(eee[mask][0])
    ead = 1.4 * eff_epe

    # Lifetime EPE (whole-trade average) is reported separately for the profile.
    epe_lifetime = _time_average(ee, times)

    return ExposureProfile(times=times, ee=ee, ene=ene, eee=eee, pfe=pfe,
                           epe=epe, eff_epe=eff_epe, ead=ead,
                           extra={"epe_lifetime": epe_lifetime})


def discounted_ee(value: np.ndarray, times: np.ndarray, curve) -> np.ndarray:
    """EE(t) discounted to today with the initial curve: P(0,t) * E[max(V,0)]."""
    ee = np.maximum(value, 0.0).mean(axis=0)
    return ee * curve.discount(times)


def cva(times: np.ndarray, ee_disc: np.ndarray, hazard: float, lgd: float) -> float:
    r"""Unilateral CVA approximation.

        CVA = LGD * sum_k EE*(t_k) * PD(t_{k-1}, t_k),

    with marginal default probability PD = S(t_{k-1}) - S(t_k) under a constant
    hazard rate, S(t) = exp(-hazard t), and EE* the *discounted* expected
    exposure. EE* is taken at the interval midpoint (trapezoidal default timing).
    """
    times = np.asarray(times, dtype=float)
    surv = np.exp(-hazard * times)
    pd = -np.diff(surv)                       # marginal default prob per interval
    ee_mid = 0.5 * (ee_disc[1:] + ee_disc[:-1])
    return float(lgd * np.sum(ee_mid * pd))
