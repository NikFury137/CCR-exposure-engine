import numpy as np
import pytest

from ccr.config import CollateralConfig, EngineConfig, SimConfig
from ccr.engine import run_engine
from ccr.portfolio import NettingSet, Trade, run_portfolio, validate
from ccr.web import parse_portfolio, run_scenario

SIM = SimConfig(n_paths=2000)


def _run(trades, sets, **kw):
    return run_portfolio(trades, sets, sim=SIM, **kw)


def test_single_trade_matches_the_base_engine():
    # Same paths, same swap: the portfolio engine must reproduce the old engine.
    cfg = EngineConfig(sim=SimConfig(n_paths=2000, n_steps=130))
    base = run_engine(cfg).exposure_single
    # base engine grid is 130 steps over 5y = 26 per year, the same as portfolio
    res = _run([Trade("A", 10e6, 0, 5, True, "S")], [NettingSet("S")])
    assert res.total_profile.ead == pytest.approx(base.ead, rel=1e-9)
    assert np.allclose(res.total_profile.ee, base.ee)


def test_netting_set_reduces_exposure_versus_gross():
    trades = [Trade("A", 10e6, 0, 5, True, "S"), Trade("B", 10e6, 0, 3, False, "S")]
    res = _run(trades, [NettingSet("S")])
    assert res.total_uncollateralised.epe < res.total_gross.epe
    assert res.total_uncollateralised.ead < res.total_gross.ead


def test_separate_netting_sets_do_not_offset():
    a = Trade("A", 10e6, 0, 5, True, "S1")
    b = Trade("B", 10e6, 0, 3, False, "S2")
    split = _run([a, b], [NettingSet("S1"), NettingSet("S2")])
    joined = _run([a, replace_set(b, "S1")], [NettingSet("S1"), NettingSet("S2")])
    assert split.total_uncollateralised.epe > joined.total_uncollateralised.epe
    # With no netting between the sets, the split total is the sum of the sets.
    summed = sum(p.ee for p in split.set_profile.values())
    assert np.allclose(split.total_profile.ee, summed)


def replace_set(t, ns):
    return Trade(t.id, t.notional, t.start, t.end, t.pay_fixed, ns, t.fixed_rate)


def test_csa_reduces_exposure_of_its_set_only():
    trades = [Trade("A", 10e6, 0, 5, True, "S1"), Trade("B", 10e6, 0, 5, True, "S2")]
    csa = CollateralConfig(threshold=0.0, mta=0.0)
    res = _run(trades, [NettingSet("S1", csa), NettingSet("S2")])
    assert res.set_profile["S1"].epe < res.set_profile["S2"].epe
    assert res.cva_value < res.cva_uncollateralised
    # The two trades are identical, so S2 equals S1 without the CSA.
    assert res.set_profile["S2"].ee.max() == pytest.approx(res.set_gross_profile["S2"].ee.max())


def test_contributions_add_up_to_set_ee():
    trades = [Trade("A", 10e6, 0, 5, True, "S"), Trade("B", 6e6, 0, 3, False, "S"),
              Trade("C", 4e6, 1, 6, True, "S")]
    res = _run(trades, [NettingSet("S")])
    total = sum(res.contribution[t.id] for t in trades)
    assert np.allclose(total, res.set_profile["S"].ee)


def test_perfect_hedge_has_zero_exposure():
    trades = [Trade("A", 10e6, 0, 5, True, "S"), Trade("H", 10e6, 0, 5, False, "S")]
    res = _run(trades, [NettingSet("S")])
    # A perfect hedge: the set is worth zero on every path.
    assert np.allclose(res.set_profile["S"].ee, 0.0, atol=1e-6)


def test_partial_hedge_has_negative_contribution():
    trades = [Trade("A", 10e6, 0, 5, True, "S"), Trade("H", 5e6, 0, 5, False, "S")]
    res = _run(trades, [NettingSet("S")])
    assert res.contribution["H"].min() < 0 and res.contribution["H"].mean() < 0


def test_forward_starting_swap_is_worth_zero_at_inception_and_has_exposure():
    res = _run([Trade("F", 10e6, 2, 6, True, "S")], [NettingSet("S")])
    assert abs(res.mtm["F"][0, 0]) < 1.0
    assert res.total_profile.ee.max() > 0
    assert res.total_profile.ee.min() >= 0


def test_exposure_is_never_negative_and_ee_not_above_pfe():
    trades = [Trade("A", 10e6, 0, 5, True, "S"), Trade("B", 5e6, 1, 8, False, "T")]
    res = _run(trades, [NettingSet("S", CollateralConfig()), NettingSet("T")])
    p = res.total_profile
    assert p.ee.min() >= 0
    assert np.all(p.ee <= p.pfe[0.95] + 1e-6)
    assert p.eff_epe >= p.epe


def test_validation_errors():
    with pytest.raises(ValueError):
        validate([], [NettingSet("S")])
    with pytest.raises(ValueError):
        validate([Trade("A", 1e6, 3, 3, True, "S")], [NettingSet("S")])
    with pytest.raises(ValueError):
        validate([Trade("A", 1e6, 0, 5, True, "X")], [NettingSet("S")])


def test_parse_portfolio_clamps_and_repairs():
    trades, sets = parse_portfolio({
        "netting_sets": [{"id": "S1", "collateralised": True, "threshold": -5}],
        "trades": [
            {"notional": 1, "start": 8, "end": 2, "netting_set": "nope"},
            {"id": "x", "end": 99, "fixed_rate": "abc"},
        ] + [{}] * 40,
    })
    assert len(trades) == 20
    t0 = trades[0]
    assert t0.netting_set == "S1" and t0.notional == 1_000_000
    assert t0.start < t0.end <= 10
    assert trades[1].end == 10 and trades[1].fixed_rate is None
    assert sets[0].csa.threshold == 0
    assert len({t.id for t in trades}) == len(trades)


def test_portfolio_scenario_json_and_calibration():
    out = run_scenario({
        "n_paths": 1000, "calibrate": True,
        "netting_sets": [{"id": "A", "collateralised": True}, {"id": "B"}],
        "trades": [
            {"id": "t1", "end": 5, "netting_set": "A"},
            {"id": "t2", "end": 3, "pay_fixed": False, "netting_set": "A"},
            {"id": "t3", "start": 1, "end": 7, "netting_set": "B"},
        ],
    })
    assert set(out["netting_sets"]) == {"A", "B"}
    assert len(out["trades"]) == 3 and len(out["times"]) == 7 * 26 + 1
    assert out["calibration"]["rmse_bp"] < 5
    assert out["params"]["sigma"] == pytest.approx(out["calibration"]["sigma"], abs=1e-6)
    assert out["cva"] < out["cva_uncollateralised"]


def test_single_trade_calibrate_flag_changes_parameters():
    base = run_scenario({"n_paths": 1000})
    cal = run_scenario({"n_paths": 1000, "calibrate": True})
    assert cal["params"]["sigma"] != base["params"]["sigma"]
    assert "calibration" in cal and "calibration" not in base
