"""JSON wrapper around the engine for the web frontend (api/run.py)."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import numpy as np

from .config import (
    CollateralConfig,
    CVAConfig,
    EngineConfig,
    HWConfig,
    SimConfig,
    StressConfig,
    SwapConfig,
)
from .engine import run_engine, run_stress

STEPS_PER_YEAR = 26  # keeps every semi-annual payment date on a grid node

# name: (default, min, max)
LIMITS: dict[str, tuple[float, float, float]] = {
    "maturity": (5, 3, 10),
    "notional": (10_000_000, 1_000_000, 1_000_000_000),
    "a": (0.05, 0.005, 0.5),
    "sigma": (0.01, 0.001, 0.05),
    "n_paths": (5000, 500, 10000),
    "seed": (20260531, 0, 2**31 - 1),
    "threshold": (100_000, 0, 10_000_000),
    "mta": (25_000, 0, 1_000_000),
    "mpor_days": (10, 1, 40),
    "cds_spread": (0.015, 0.0, 0.10),
    "lgd": (0.60, 0.05, 1.0),
}


def parse_params(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Fill defaults, coerce types and clamp every input to its allowed range."""
    raw = raw or {}
    out: dict[str, Any] = {}
    for name, (default, lo, hi) in LIMITS.items():
        try:
            val = float(raw.get(name, default))
        except (TypeError, ValueError):
            val = float(default)
        if not np.isfinite(val):
            val = float(default)
        out[name] = min(max(val, lo), hi)
    for name in ("maturity", "n_paths", "seed", "mpor_days"):
        out[name] = int(round(out[name]))
    out["pay_fixed"] = bool(raw.get("pay_fixed", True))
    return out


def build_config(p: dict[str, Any]) -> EngineConfig:
    base = EngineConfig()
    return replace(
        base,
        swap=replace(SwapConfig(), notional=p["notional"], maturity=float(p["maturity"]),
                     pay_fixed=p["pay_fixed"]),
        hw=replace(HWConfig(), a=p["a"], sigma=p["sigma"]),
        sim=replace(SimConfig(), n_paths=p["n_paths"], seed=p["seed"],
                    n_steps=STEPS_PER_YEAR * p["maturity"]),
        collateral=replace(CollateralConfig(), threshold=p["threshold"], mta=p["mta"],
                           mpor_days=float(p["mpor_days"])),
        cva=replace(CVAConfig(), cds_spread=p["cds_spread"], lgd=p["lgd"]),
        stress=StressConfig(),
    )


def _r(x: np.ndarray, nd: int = 2) -> list[float]:
    return [round(float(v), nd) for v in np.asarray(x)]


def _profile(e) -> dict[str, Any]:
    return {
        "ee": _r(e.ee), "eee": _r(e.eee),
        "pfe95": _r(e.pfe[0.95]), "pfe99": _r(e.pfe[0.99]),
        "epe": round(e.epe, 2), "eff_epe": round(e.eff_epe, 2), "ead": round(e.ead, 2),
        "peak_ee": round(float(e.ee.max()), 2),
        "peak_ee_time": round(float(e.times[int(e.ee.argmax())]), 3),
        "peak_pfe95": round(float(e.pfe[0.95].max()), 2),
        "peak_pfe99": round(float(e.pfe[0.99].max()), 2),
    }


def run_scenario(raw: dict[str, Any] | None = None, n_sample_paths: int = 25) -> dict[str, Any]:
    """Run the engine and stress test for one set of inputs; return plain JSON."""
    p = parse_params(raw)
    cfg = build_config(p)
    res = run_engine(cfg)
    stress = run_stress(cfg)

    k = min(n_sample_paths, cfg.sim.n_paths)
    return {
        "params": p,
        "times": _r(res.times, 4),
        "par_rate": round(res.swap.fixed_rate, 6),
        "cva": round(res.cva_value, 2),
        "single": _profile(res.exposure_single),
        "dual": _profile(res.exposure_dual),
        "gross": _profile(res.exposure_gross),
        "netted": _profile(res.exposure_net),
        "collateralised": _profile(res.exposure_coll),
        "sample_rates": [_r(row, 6) for row in res.short_rates[:k]],
        "sample_mtm": [_r(row, 0) for row in res.mtm_single[:k]],
        "stress": {
            name: {"ead": round(v["profile"].ead, 2),
                   "peak_ee": round(float(v["profile"].ee.max()), 2),
                   "cva": round(v["cva"], 2),
                   "ee": _r(v["profile"].ee)}
            for name, v in stress.items()
        },
    }
