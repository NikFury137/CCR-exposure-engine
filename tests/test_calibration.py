import numpy as np
import pytest

from ccr.calibration import (
    bachelier_atm_price, calibrate_hw, forward_swap_rate, hw_implied_vol,
    hw_payer_swaption, implied_normal_vol,
)
from ccr.config import DEFAULT_SWAPTIONS, MarketConfig, SwaptionQuote
from ccr.curve import bootstrap_curve
from ccr.hullwhite import HullWhite


@pytest.fixture(scope="module")
def curve():
    return bootstrap_curve(MarketConfig())


def test_bachelier_roundtrip():
    price = bachelier_atm_price(0.0080, 2.0, 4.3)
    assert implied_normal_vol(price, 2.0, 4.3) == pytest.approx(0.0080)


def test_forward_swap_rate_reprices_curve_par_swap(curve):
    # A 0y x 5y "forward" swap rate is the par rate the curve was built from.
    rate, annuity = forward_swap_rate(SwaptionQuote(0.0, 5, 0), curve)
    assert rate == pytest.approx(0.0395, abs=1e-6)
    assert annuity > 4.0


def test_swaption_price_is_positive_and_rises_with_sigma(curve):
    q = SwaptionQuote(2, 5, 0)
    k, _ = forward_swap_rate(q, curve)
    lo = hw_payer_swaption(HullWhite(0.05, 0.005, curve), q, k)
    hi = hw_payer_swaption(HullWhite(0.05, 0.015, curve), q, k)
    assert 0 < lo < hi


def test_deep_itm_and_far_otm_limits(curve):
    # Deep in the money is worth about intrinsic value, far out about zero.
    q = SwaptionQuote(1, 5, 0)
    hw = HullWhite(0.05, 0.01, curve)
    k, annuity = forward_swap_rate(q, curve)
    deep_itm = hw_payer_swaption(hw, q, k - 0.05)
    assert deep_itm == pytest.approx(0.05 * annuity, rel=0.02)
    assert hw_payer_swaption(hw, q, k + 0.05) < 1e-4


def test_hw_vol_roughly_sigma_for_short_tenor(curve):
    # For a short expiry and tenor the normal vol is close to sigma.
    q = SwaptionQuote(1, 1, 0)
    vol = hw_implied_vol(HullWhite(0.01, 0.01, curve), q)
    assert vol == pytest.approx(0.01, rel=0.1)


def test_calibration_recovers_known_parameters(curve):
    truth = HullWhite(0.03, 0.008, curve)
    quotes = tuple(SwaptionQuote(q.expiry, q.tenor, hw_implied_vol(truth, q) * 1e4)
                   for q in DEFAULT_SWAPTIONS)
    res = calibrate_hw(curve, quotes)
    assert res.a == pytest.approx(0.03, rel=1e-3)
    assert res.sigma == pytest.approx(0.008, rel=1e-3)
    assert res.rmse_bp < 0.01


def test_calibration_to_default_quotes_is_close_and_reported(curve):
    res = calibrate_hw(curve, DEFAULT_SWAPTIONS)
    assert 0.005 <= res.a <= 0.5 and 0.001 <= res.sigma <= 0.05
    assert res.rmse_bp < 5.0                   # two parameters, six quotes
    assert len(res.quotes) == len(DEFAULT_SWAPTIONS)
    assert all(np.isfinite(q["model_bp"]) for q in res.quotes)


def test_calibration_needs_two_quotes(curve):
    with pytest.raises(ValueError):
        calibrate_hw(curve, DEFAULT_SWAPTIONS[:1])


@pytest.mark.parametrize("expiry,tenor", [(1, 5), (3, 5), (5, 2)])
def test_closed_form_matches_direct_integration(curve, expiry, tenor):
    # Independent check: integrate the payoff over the short rate's Gaussian law
    # under the T0-forward measure, without the Jamshidian decomposition.
    a, s = 0.05, 0.01
    hw = HullWhite(a, s, curve)
    q = SwaptionQuote(expiry, tenor, 0)
    k, _ = forward_swap_rate(q, curve)
    var = s**2 * (1 - np.exp(-2 * a * expiry)) / (2 * a)
    mean = float(hw.alpha(expiry)) - (s / a) ** 2 * (1 - np.exp(-a * expiry)) + var / a
    z = np.linspace(-8, 8, 20001)
    pay = expiry + np.arange(1, tenor + 1, dtype=float)
    bonds = hw.zcb_matrix(expiry, pay, mean + np.sqrt(var) * z)
    weight = np.exp(-z**2 / 2) / np.sqrt(2 * np.pi) * (z[1] - z[0])
    # the measure is right: forward bonds average to today's forward prices
    p0 = float(curve.discount(expiry))
    assert np.allclose(weight @ bonds, curve.discount(pay) / p0, rtol=1e-5)
    payoff = np.maximum(1 - k * bonds.sum(axis=1) - bonds[:, -1], 0)
    assert hw_payer_swaption(hw, q, k) == pytest.approx(p0 * float(weight @ payoff), rel=1e-4)
