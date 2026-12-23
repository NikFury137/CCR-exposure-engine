r"""Multi-trade portfolio exposure with several netting sets and per-set CSAs.

THE STRUCTURE
-------------
A portfolio is a list of swaps. Each swap belongs to one netting set. Inside a
netting set the trades offset each other, so the set's exposure is

    E_set(t) = max( sum_{i in set} V_i(t), 0 ).

Across netting sets nothing offsets, so the counterparty's total exposure is the
plain sum of the sets, path by path:

    E_total(t) = sum_set E_set(t).

Each netting set can have its own CSA (threshold, MTA, margin period of risk), or
none. All trades share one simulation, so the paths are correlated the way the
market is, and the sums above are taken on the same path.

WHO DRIVES THE EXPOSURE (Euler allocation).  The set's expected exposure splits
exactly into per-trade pieces,

    EE_set(t) = sum_i E[ V_i(t) * 1{V_set(t) > 0} ],

because max(V, 0) = V when V > 0 and the set value is the sum of its trades. A
trade that hedges the rest of the set shows a negative piece: it lowers the
set's exposure. The pieces always add up to the set's EE, which a test checks.

LIMITS.  Vanilla fixed-for-floating swaps only, with whole-year start and end
dates. One counterparty, one credit curve, no wrong-way risk.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

import numpy as np

from .collateral import collateralised_exposure
from .config import CollateralConfig, CVAConfig, EngineConfig, HWConfig, SimConfig
from .curve import YieldCurve, bootstrap_curve
from .exposure import ExposureProfile, compute_exposure, cva, discounted_ee
from .hullwhite import HullWhite
from .swap import Swap, par_rate, simulate_mtm

STEPS_PER_YEAR = 26  # keeps every semi-annual date on a grid node


@dataclass(frozen=True)
class Trade:
    id: str
    notional: float
    start: int          # whole years from today; 0 = starts now
    end: int            # whole years from today
    pay_fixed: bool
    netting_set: str
    fixed_rate: float | None = None   # solved to par when None


@dataclass(frozen=True)
class NettingSet:
    id: str
    csa: CollateralConfig | None = None   # None = uncollateralised


@dataclass
class PortfolioResult:
    times: np.ndarray
    curve: YieldCurve
    hw: HullWhite
    swaps: dict[str, Swap]
    mtm: dict[str, np.ndarray]               # per trade
    set_value: dict[str, np.ndarray]         # per netting set, signed
    set_exposure: dict[str, np.ndarray]      # per set, after CSA if any
    set_profile: dict[str, ExposureProfile]
    set_gross_profile: dict[str, ExposureProfile]  # no netting inside the set
    total_profile: ExposureProfile
    total_uncollateralised: ExposureProfile  # netted, no CSA anywhere
    total_gross: ExposureProfile             # no netting and no CSA
    contribution: dict[str, np.ndarray]      # per trade, EE contribution over time
    cva_value: float
    cva_uncollateralised: float
    extras: dict = field(default_factory=dict)


def validate(trades: list[Trade], sets: list[NettingSet]) -> None:
    if not trades:
        raise ValueError("portfolio needs at least one trade")
    ids = [t.id for t in trades]
    if len(set(ids)) != len(ids):
        raise ValueError("trade ids must be unique")
    set_ids = {s.id for s in sets}
    if len(set_ids) != len(sets):
        raise ValueError("netting set ids must be unique")
    for t in trades:
        if t.netting_set not in set_ids:
            raise ValueError(f"trade {t.id} refers to unknown netting set {t.netting_set}")
        if not (0 <= t.start < t.end <= 10):
            raise ValueError(f"trade {t.id}: need 0 <= start < end <= 10")
        if t.notional <= 0:
            raise ValueError(f"trade {t.id}: notional must be positive")


def _make_swap(t: Trade, curve: YieldCurve) -> Swap:
    probe = Swap(notional=t.notional, maturity=float(t.end), fixed_rate=0.0,
                 pay_fixed=t.pay_fixed, start=float(t.start))
    probe.fixed_rate = t.fixed_rate if t.fixed_rate is not None else par_rate(probe, curve)
    return probe


def run_portfolio(
    trades: list[Trade],
    sets: list[NettingSet],
    hw_cfg: HWConfig | None = None,
    sim: SimConfig | None = None,
    cva_cfg: CVAConfig | None = None,
    base: EngineConfig | None = None,
) -> PortfolioResult:
    validate(trades, sets)
    base = base or EngineConfig()
    hw_cfg = hw_cfg or base.hw
    cva_cfg = cva_cfg or base.cva
    horizon = max(t.end for t in trades)
    n_steps = STEPS_PER_YEAR * horizon
    sim = replace(sim or base.sim, n_steps=n_steps)
    q, eff_h = base.pfe_quantiles, base.eff_epe_horizon
    dt = horizon / n_steps

    curve = bootstrap_curve(base.market)
    hw = HullWhite(hw_cfg.a, hw_cfg.sigma, curve)
    times = np.linspace(0.0, horizon, n_steps + 1)
    r = hw.simulate(times, sim.n_paths, sim.seed)

    swaps = {t.id: _make_swap(t, curve) for t in trades}
    mtm = {t.id: simulate_mtm(swaps[t.id], hw, times, r) for t in trades}

    set_value: dict[str, np.ndarray] = {}
    set_exposure: dict[str, np.ndarray] = {}
    set_profile: dict[str, ExposureProfile] = {}
    set_gross: dict[str, ExposureProfile] = {}
    contribution: dict[str, np.ndarray] = {}
    zeros = np.zeros((sim.n_paths, n_steps + 1))
    total_exp, total_unc, total_gross = zeros.copy(), zeros.copy(), zeros.copy()

    for ns in sets:
        members = [t for t in trades if t.netting_set == ns.id]
        if not members:
            continue
        v = sum(mtm[t.id] for t in members)
        set_value[ns.id] = v
        unc = np.maximum(v, 0.0)
        if ns.csa is not None:
            steps = max(1, round(ns.csa.mpor_years / dt))
            exp_paths, _ = collateralised_exposure(v, ns.csa.threshold, ns.csa.mta, steps)
        else:
            exp_paths = unc
        set_exposure[ns.id] = exp_paths
        set_profile[ns.id] = compute_exposure(exp_paths, times, q, eff_h)
        gross = sum(np.maximum(mtm[t.id], 0.0) for t in members)
        set_gross[ns.id] = compute_exposure(gross, times, q, eff_h)
        itm = v > 0.0
        for t in members:
            contribution[t.id] = np.where(itm, mtm[t.id], 0.0).mean(axis=0)
        total_exp += exp_paths
        total_unc += unc
        total_gross += gross

    total_profile = compute_exposure(total_exp, times, q, eff_h)
    total_unc_profile = compute_exposure(total_unc, times, q, eff_h)
    total_gross_profile = compute_exposure(total_gross, times, q, eff_h)

    ee_disc = discounted_ee(total_exp, times, curve)
    cva_value = cva(times, ee_disc, cva_cfg.hazard, cva_cfg.lgd)
    cva_unc = cva(times, discounted_ee(total_unc, times, curve), cva_cfg.hazard, cva_cfg.lgd)

    return PortfolioResult(
        times=times, curve=curve, hw=hw, swaps=swaps, mtm=mtm,
        set_value=set_value, set_exposure=set_exposure, set_profile=set_profile,
        set_gross_profile=set_gross, total_profile=total_profile,
        total_uncollateralised=total_unc_profile, total_gross=total_gross_profile,
        contribution=contribution, cva_value=cva_value, cva_uncollateralised=cva_unc,
    )
