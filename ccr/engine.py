"""High-level orchestration: turn an :class:`EngineConfig` into a full result set.

This is the glue the notebook, the figure script, and the tests all call, so the
exposure numbers they report are guaranteed identical. It runs the whole pipeline:

    curve -> simulate -> value -> aggregate -> net -> collateralise -> CVA -> stress.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np

from .collateral import collateralised_exposure
from .config import EngineConfig
from .curve import YieldCurve, bootstrap_curve
from .exposure import ExposureProfile, compute_exposure, cva, discounted_ee
from .hullwhite import HullWhite
from .swap import Swap, par_rate, simulate_mtm


@dataclass
class EngineResult:
    cfg: EngineConfig
    curve: YieldCurve
    hw: HullWhite
    times: np.ndarray
    short_rates: np.ndarray
    swap: Swap
    netting_swap: Swap
    mtm_single: np.ndarray
    mtm_dual: np.ndarray
    mtm_netting: np.ndarray
    exposure_single: ExposureProfile
    exposure_dual: ExposureProfile
    exposure_net: ExposureProfile            # netted portfolio
    exposure_gross: ExposureProfile          # sum of standalone exposures
    coll_exposure: np.ndarray
    collateral: np.ndarray
    exposure_coll: ExposureProfile
    cva_value: float
    extras: dict[str, Any] = field(default_factory=dict)


def _build_swap(swap_cfg, curve: YieldCurve) -> Swap:
    """Construct a swap, solving the par fixed rate when none is supplied."""
    probe = Swap(
        notional=swap_cfg.notional,
        maturity=swap_cfg.maturity,
        fixed_rate=0.0,
        pay_fixed=swap_cfg.pay_fixed,
        fixed_freq=swap_cfg.fixed_freq,
        float_freq=swap_cfg.float_freq,
    )
    k = swap_cfg.fixed_rate if swap_cfg.fixed_rate is not None else par_rate(probe, curve)
    probe.fixed_rate = k
    return probe


def run_engine(cfg: EngineConfig | None = None) -> EngineResult:
    cfg = cfg or EngineConfig()

    # --- Phase 1: curve -----------------------------------------------------
    curve = bootstrap_curve(cfg.market)

    # --- Phase 2: Hull-White ------------------------------------------------
    hw = HullWhite(cfg.hw.a, cfg.hw.sigma, curve)
    times = np.linspace(0.0, cfg.swap.maturity, cfg.sim.n_steps + 1)
    r = hw.simulate(times, cfg.sim.n_paths, cfg.sim.seed)

    # --- Phase 3: instruments ----------------------------------------------
    swap = _build_swap(cfg.swap, curve)
    net_swap = _build_swap(cfg.netting_swap, curve)

    # --- Phase 4: valuation + exposure (single & dual curve) ---------------
    mtm_single = simulate_mtm(swap, hw, times, r, dual=False)
    mtm_dual = simulate_mtm(swap, hw, times, r, dual=True, ois_basis=cfg.dual.ois_basis)
    mtm_net_trade = simulate_mtm(net_swap, hw, times, r, dual=False)

    exp_single = compute_exposure(mtm_single, times, cfg.pfe_quantiles, cfg.eff_epe_horizon)
    exp_dual = compute_exposure(mtm_dual, times, cfg.pfe_quantiles, cfg.eff_epe_horizon)

    # --- Phase 5a: netting --------------------------------------------------
    mtm_portfolio = mtm_single + mtm_net_trade
    exp_net = compute_exposure(mtm_portfolio, times, cfg.pfe_quantiles, cfg.eff_epe_horizon)
    # Non-netted ("gross") view: exposures summed trade-by-trade.
    gross_pos = np.maximum(mtm_single, 0.0) + np.maximum(mtm_net_trade, 0.0)
    exp_gross = compute_exposure(gross_pos, times, cfg.pfe_quantiles, cfg.eff_epe_horizon)

    # --- Phase 5b: collateral on the netting set ---------------------------
    coll_exp, collateral = collateralised_exposure(
        mtm_portfolio, cfg.collateral.threshold, cfg.collateral.mta, cfg.mpor_steps
    )
    exp_coll = compute_exposure(coll_exp, times, cfg.pfe_quantiles, cfg.eff_epe_horizon)

    # --- Phase 6: CVA on the core trade ------------------------------------
    ee_disc = discounted_ee(mtm_single, times, curve)
    cva_value = cva(times, ee_disc, cfg.cva.hazard, cfg.cva.lgd)

    return EngineResult(
        cfg=cfg, curve=curve, hw=hw, times=times, short_rates=r,
        swap=swap, netting_swap=net_swap,
        mtm_single=mtm_single, mtm_dual=mtm_dual, mtm_netting=mtm_net_trade,
        exposure_single=exp_single, exposure_dual=exp_dual,
        exposure_net=exp_net, exposure_gross=exp_gross,
        coll_exposure=coll_exp, collateral=collateral, exposure_coll=exp_coll,
        cva_value=cva_value,
        extras={"ee_disc": ee_disc},
    )


def run_stress(cfg: EngineConfig | None = None) -> dict[str, Any]:
    """Light stress test: parallel curve bump and Hull-White vol bump.

    Returns base / curve-bumped / vol-bumped exposure profiles and headline
    numbers (EPE, EAD, CVA) so the response to each shock can be tabulated.
    """
    cfg = cfg or EngineConfig()
    base = run_engine(cfg)

    # Curve bump: rebuild the curve shifted in parallel, keeping vol fixed.
    bumped_curve = base.curve.bumped(cfg.stress.curve_bump)
    hw_cb = HullWhite(cfg.hw.a, cfg.hw.sigma, bumped_curve)
    r_cb = hw_cb.simulate(base.times, cfg.sim.n_paths, cfg.sim.seed)
    swap_cb = _build_swap(cfg.swap, bumped_curve)  # re-par on the new curve
    mtm_cb = simulate_mtm(swap_cb, hw_cb, base.times, r_cb, dual=False)
    exp_cb = compute_exposure(mtm_cb, base.times, cfg.pfe_quantiles, cfg.eff_epe_horizon)
    cva_cb = cva(base.times, discounted_ee(mtm_cb, base.times, bumped_curve),
                 cfg.cva.hazard, cfg.cva.lgd)

    # Vol bump: same curve, higher Hull-White sigma.
    hw_vb = HullWhite(cfg.hw.a, cfg.hw.sigma * cfg.stress.sigma_mult, base.curve)
    r_vb = hw_vb.simulate(base.times, cfg.sim.n_paths, cfg.sim.seed)
    mtm_vb = simulate_mtm(base.swap, hw_vb, base.times, r_vb, dual=False)
    exp_vb = compute_exposure(mtm_vb, base.times, cfg.pfe_quantiles, cfg.eff_epe_horizon)
    cva_vb = cva(base.times, discounted_ee(mtm_vb, base.times, base.curve),
                 cfg.cva.hazard, cfg.cva.lgd)

    return {
        "base": {"profile": base.exposure_single, "cva": base.cva_value},
        "curve_bump": {"profile": exp_cb, "cva": cva_cb},
        "vol_bump": {"profile": exp_vb, "cva": cva_vb},
    }
