"""Correctness checks for the CCR exposure engine.

These are sanity/invariant tests, not a calibration suite. They encode the
properties an interviewer would probe: the curve reprices its own instruments,
the par swap is worth ~0 at inception, exposure is non-negative, EE <= PFE,
netting and collateral reduce exposure, and the Hull-White bond reprices the
initial curve. Run with ``pytest -q``.
"""

from __future__ import annotations

import numpy as np
import pytest

from ccr import EngineConfig, bootstrap_curve, run_engine
from ccr.config import SimConfig
from ccr.swap import Swap, par_rate, simulate_mtm
from ccr.hullwhite import HullWhite


@pytest.fixture(scope="module")
def fast_cfg() -> EngineConfig:
    """A lighter config so the suite runs quickly."""
    cfg = EngineConfig()
    cfg.sim = SimConfig(n_paths=2000, n_steps=130, seed=7)
    return cfg


@pytest.fixture(scope="module")
def result(fast_cfg):
    return run_engine(fast_cfg)


# --- Curve --------------------------------------------------------------------
def test_curve_reprices_deposits():
    cfg = EngineConfig()
    curve = bootstrap_curve(cfg.market)
    for tenor, rate in zip(cfg.market.deposit_tenors, cfg.market.deposit_rates):
        assert curve.discount(tenor) == pytest.approx(1.0 / (1.0 + rate * tenor), rel=1e-10)


def test_curve_reprices_par_swaps():
    cfg = EngineConfig()
    curve = bootstrap_curve(cfg.market)
    for tenor, s in zip(cfg.market.swap_tenors, cfg.market.swap_rates):
        n = int(round(tenor))
        dfs = curve.discount(np.arange(1, n + 1, dtype=float))
        annuity = dfs.sum()  # annual accruals = 1
        recovered = (1.0 - curve.discount(float(n))) / annuity
        assert recovered == pytest.approx(s, abs=1e-10)


# --- Hull-White ---------------------------------------------------------------
def test_hw_bond_reprices_initial_curve():
    cfg = EngineConfig()
    curve = bootstrap_curve(cfg.market)
    hw = HullWhite(cfg.hw.a, cfg.hw.sigma, curve)
    r0 = float(hw.alpha(0.0))
    for T in [0.5, 1.0, 2.5, 5.0, 10.0]:
        model = float(hw.zcb_matrix(0.0, np.array([T]), np.array([r0]))[0, 0])
        assert model == pytest.approx(float(curve.discount(T)), rel=1e-6)


def test_hw_B_limit():
    cfg = EngineConfig()
    curve = bootstrap_curve(cfg.market)
    hw = HullWhite(cfg.hw.a, cfg.hw.sigma, curve)
    # B(t,T) -> (T-t) as a -> 0; here just check monotone and positive.
    assert hw.B(0.0, 5.0) > hw.B(0.0, 1.0) > 0.0


# --- Swap ---------------------------------------------------------------------
def test_par_swap_zero_at_inception():
    cfg = EngineConfig()
    curve = bootstrap_curve(cfg.market)
    hw = HullWhite(cfg.hw.a, cfg.hw.sigma, curve)
    probe = Swap(cfg.swap.notional, cfg.swap.maturity, 0.0, cfg.swap.pay_fixed,
                 cfg.swap.fixed_freq, cfg.swap.float_freq)
    probe.fixed_rate = par_rate(probe, curve)
    times = np.linspace(0.0, cfg.swap.maturity, cfg.sim.n_steps + 1)
    r0 = np.array([float(hw.alpha(0.0))])
    v0 = simulate_mtm(probe, hw, times[:1], r0.reshape(1, 1))[0, 0]
    # ~0 relative to notional (small dual/numerical residue tolerated).
    assert abs(v0) < 1e-4 * cfg.swap.notional


# --- Exposure invariants ------------------------------------------------------
def test_exposure_non_negative(result):
    assert np.all(result.exposure_single.ee >= 0.0)
    for q, pfe in result.exposure_single.pfe.items():
        assert np.all(pfe >= 0.0)


def test_ee_le_pfe_where_itm(result):
    # PFE_alpha dominates EE only where at least (1-alpha) of paths are in the
    # money; near maturity, when <5% of paths are ITM, the 95% quantile is zero
    # while the mean over the rare ITM tail is positive -- a genuine property of
    # skewed exposure distributions, not a bug. We assert the dominance exactly
    # on the region where it must hold.
    value = result.mtm_single
    ee = result.exposure_single.ee
    pfe95 = result.exposure_single.pfe[0.95]
    itm_frac = (value > 0).mean(axis=0)
    region = itm_frac >= 0.05
    tol = 1e-9 * max(1.0, ee.max())
    assert np.all(pfe95[region] + tol >= ee[region])


def test_epe_le_peak_pfe(result):
    # The aggregate regulatory invariant: EPE <= peak PFE (95%).
    assert result.exposure_single.epe <= result.exposure_single.pfe[0.95].max()


def test_epe_le_eff_epe(result):
    # Effective EPE averages the running max of EE, so it dominates EPE.
    assert result.exposure_single.eff_epe + 1e-9 >= result.exposure_single.epe


def test_ead_is_alpha_times_eff_epe(result):
    assert result.exposure_single.ead == pytest.approx(1.4 * result.exposure_single.eff_epe)


# --- Netting & collateral -----------------------------------------------------
def test_netting_reduces_exposure(result):
    # Netted EPE must not exceed the gross (sum-of-trades) EPE.
    assert result.exposure_net.epe <= result.exposure_gross.epe + 1e-6


def test_collateral_reduces_exposure(result):
    # Collateral truncates exposure: collateralised EPE <= netted EPE.
    assert result.exposure_coll.epe <= result.exposure_net.epe + 1e-6


def test_collateral_does_not_eliminate_exposure(result):
    # MPoR gap risk means residual exposure remains strictly positive somewhere.
    assert result.exposure_coll.ee.max() > 0.0


# --- CVA ----------------------------------------------------------------------
def test_cva_positive_and_sane(result):
    assert result.cva_value > 0.0
    # CVA should be a small fraction of notional for a 5Y IR swap.
    assert result.cva_value < 0.05 * result.cfg.swap.notional
