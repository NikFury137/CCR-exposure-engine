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
