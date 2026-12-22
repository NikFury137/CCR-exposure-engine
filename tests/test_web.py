from ccr.web import parse_params, run_scenario


def test_defaults_match_engine_defaults():
    out = run_scenario({})
    assert abs(out["par_rate"] - 0.0395) < 1e-6
    assert abs(out["single"]["ead"] - 121_839) < 1
    assert len(out["times"]) == len(out["single"]["ee"]) == 131


def test_inputs_are_clamped():
    p = parse_params({"n_paths": 10**9, "sigma": -1, "maturity": "abc"})
    assert p["n_paths"] == 10000
    assert p["sigma"] == 0.001
    assert p["maturity"] == 5


def test_other_maturity_runs():
    out = run_scenario({"maturity": 7, "n_paths": 1000, "pay_fixed": False})
    assert len(out["times"]) == 7 * 26 + 1
    assert min(out["single"]["ee"]) >= 0


def test_rate_shift_equals_the_engines_own_curve_stress():
    base = run_scenario({"n_paths": 1000})
    up = run_scenario({"n_paths": 1000, "rate_shift": 0.005})
    assert abs(up["single"]["ead"] - base["stress"]["curve_bump"]["ead"]) < 0.1
    assert abs(up["cva"] - base["stress"]["curve_bump"]["cva"]) < 0.1


def test_vol_change_equals_the_engines_own_vol_stress():
    base = run_scenario({"n_paths": 1000})
    up = run_scenario({"n_paths": 1000, "vol_change": 0.5})
    assert abs(up["single"]["ead"] - base["stress"]["vol_bump"]["ead"]) < 0.1


def test_a_held_fixed_rate_is_not_reset_when_rates_move():
    held = run_scenario({"n_paths": 1000, "fixed_rate": 0.0395, "rate_shift": 0.005})
    reset = run_scenario({"n_paths": 1000, "rate_shift": 0.005})
    assert held["fixed_rate"] == 0.0395 and held["par_rate"] > 0.044
    assert held["single"]["ead"] > 2 * reset["single"]["ead"]  # a payer gains when rates rise


def test_fixed_rate_input_is_cleaned():
    assert parse_params({"fixed_rate": ""})["fixed_rate"] is None
    assert parse_params({"fixed_rate": "x"})["fixed_rate"] is None
    assert parse_params({"fixed_rate": float("nan")})["fixed_rate"] is None
    assert parse_params({"fixed_rate": 9})["fixed_rate"] == 0.20


def test_portfolio_reports_each_set_before_and_after_collateral():
    out = run_scenario({
        "n_paths": 1000, "netting_sets": [{"id": "A", "collateralised": True, "threshold": 0}, {"id": "B"}],
        "trades": [{"id": "1", "netting_set": "A"}, {"id": "2", "netting_set": "B"}]})
    a, b = out["netting_sets"]["A"], out["netting_sets"]["B"]
    assert a["profile"]["ead"] < a["netted"]["ead"]
    assert b["profile"]["ead"] == b["netted"]["ead"]
    total = sum(t["epe_contribution"] for t in out["trades"])
    assert abs(total - out["total_uncollateralised"]["epe"]) < 1
