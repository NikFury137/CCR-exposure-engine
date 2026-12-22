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
    MarketConfig,
    SimConfig,
    StressConfig,
    SwapConfig,
)
from .calibration import calibrate_hw
from .config import DEFAULT_SWAPTIONS, SwaptionQuote
from .curve import bootstrap_curve
from .engine import run_engine, run_stress
from .exposure import compute_exposure
from .portfolio import NettingSet, Trade, run_portfolio
from .swap import par_rate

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
    "vol_change": (0.0, -0.9, 3.0),      # relative change in Hull-White sigma
    "rate_shift": (0.0, -0.03, 0.03),    # parallel shift of the zero curve
}
FIXED_RATE_LIMITS = (-0.02, 0.20)


def _parse_rate(rate: Any) -> float | None:
    """A contractual fixed rate, or None to solve it to par."""
    if rate in (None, ""):
        return None
    try:
        val = float(rate)
    except (TypeError, ValueError):
        return None
    return min(max(val, FIXED_RATE_LIMITS[0]), FIXED_RATE_LIMITS[1]) if np.isfinite(val) else None


def shifted_market(shift: float) -> MarketConfig:
    """Quotes whose bootstrapped curve is the base curve moved in parallel by ``shift``.

    The engine always starts from quotes, so a shifted curve is passed in as the
    deposit and par swap rates it implies. Bootstrapping them gives the curve back.
    """
    base = MarketConfig()
    if shift == 0:
        return base
    curve = bootstrap_curve(base).bumped(shift)
    dep = np.array(base.deposit_tenors)
    deposits = (1.0 / curve.discount(dep) - 1.0) / dep
    swaps = []
    for tenor in base.swap_tenors:
        years = np.arange(1, int(tenor) + 1, dtype=float)
        df = curve.discount(years)
        swaps.append(float((1.0 - df[-1]) / df.sum()))
    return replace(base, deposit_rates=tuple(float(d) for d in deposits), swap_rates=tuple(swaps))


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
    out["fixed_rate"] = _parse_rate(raw.get("fixed_rate"))
    return out


def build_config(p: dict[str, Any]) -> EngineConfig:
    base = EngineConfig()
    return replace(
        base,
        market=shifted_market(p["rate_shift"]),
        swap=replace(SwapConfig(), notional=p["notional"], maturity=float(p["maturity"]),
                     pay_fixed=p["pay_fixed"], fixed_rate=p["fixed_rate"]),
        hw=replace(HWConfig(), a=p["a"], sigma=p["sigma"] * (1.0 + p["vol_change"])),
        sim=replace(SimConfig(), n_paths=p["n_paths"], seed=p["seed"],
                    n_steps=STEPS_PER_YEAR * p["maturity"]),
        collateral=replace(CollateralConfig(), threshold=p["threshold"], mta=p["mta"],
                           mpor_days=float(p["mpor_days"])),
        cva=replace(CVAConfig(), cds_spread=p["cds_spread"], lgd=p["lgd"]),
        stress=StressConfig(),
    )


MAX_TRADES = 20
MAX_SETS = 5
MAX_QUOTES = 12


def parse_quotes(raw: Any) -> tuple[SwaptionQuote, ...]:
    """Swaption quotes from JSON, falling back to the defaults when unusable."""
    quotes: list[SwaptionQuote] = []
    if isinstance(raw, list):
        for q in raw[:MAX_QUOTES]:
            try:
                expiry = min(max(int(round(float(q["expiry"]))), 1), 9)
                tenor = min(max(int(round(float(q["tenor"]))), 1), 10 - expiry)  # curve ends at 10Y
                vol = min(max(float(q["vol_bp"]), 5.0), 400.0)
            except (KeyError, TypeError, ValueError):
                continue
            if np.isfinite(vol):
                quotes.append(SwaptionQuote(expiry, tenor, vol))
    return tuple(quotes) if len(quotes) >= 2 else DEFAULT_SWAPTIONS


def _calibration_block(cal) -> dict[str, Any]:
    return {"a": round(cal.a, 6), "sigma": round(cal.sigma, 6),
            "rmse_bp": round(cal.rmse_bp, 2), "quotes": cal.quotes}


def _num(raw: dict, key: str, default: float, lo: float, hi: float) -> float:
    try:
        v = float(raw.get(key, default))
    except (TypeError, ValueError):
        v = default
    if not np.isfinite(v):
        v = default
    return min(max(v, lo), hi)


def parse_portfolio(raw: dict[str, Any]) -> tuple[list[Trade], list[NettingSet]]:
    """Clamp and normalise the trades and netting sets of a portfolio request."""
    sets: list[NettingSet] = []
    seen: set[str] = set()
    for i, s in enumerate((raw.get("netting_sets") or [])[:MAX_SETS]):
        if not isinstance(s, dict):
            continue
        sid = str(s.get("id") or f"NS{i + 1}")[:20]
        if sid in seen:
            continue
        seen.add(sid)
        csa = None
        if s.get("collateralised"):
            csa = CollateralConfig(
                threshold=_num(s, "threshold", 100_000, 0, 10_000_000),
                mta=_num(s, "mta", 25_000, 0, 1_000_000),
                mpor_days=float(round(_num(s, "mpor_days", 10, 1, 40))),
            )
        sets.append(NettingSet(sid, csa))
    if not sets:
        sets = [NettingSet("NS1")]
    set_ids = {s.id for s in sets}

    trades: list[Trade] = []
    seen_t: set[str] = set()
    for i, t in enumerate((raw.get("trades") or [])[:MAX_TRADES]):
        if not isinstance(t, dict):
            continue
        tid = str(t.get("id") or f"T{i + 1}")[:20]
        if tid in seen_t:
            tid = f"{tid}_{i + 1}"
        seen_t.add(tid)
        start = int(round(_num(t, "start", 0, 0, 9)))
        end = int(round(_num(t, "end", 5, 1, 10)))
        end = max(end, start + 1)
        ns = str(t.get("netting_set") or sets[0].id)
        if ns not in set_ids:
            ns = sets[0].id
        trades.append(Trade(
            id=tid, notional=_num(t, "notional", 10_000_000, 1_000_000, 1_000_000_000),
            start=start, end=end, pay_fixed=bool(t.get("pay_fixed", True)),
            netting_set=ns, fixed_rate=_parse_rate(t.get("fixed_rate")),
        ))
    return trades, sets


def run_portfolio_scenario(raw: dict[str, Any]) -> dict[str, Any]:
    """Run the multi-trade portfolio engine; return plain JSON."""
    p = parse_params(raw)
    trades, sets = parse_portfolio(raw)
    out: dict[str, Any] = {"params": p}
    a, sigma = p["a"], p["sigma"]
    if raw.get("calibrate"):
        quotes = parse_quotes(raw.get("swaptions"))
        cal = calibrate_hw(bootstrap_curve(EngineConfig().market), quotes)
        a, sigma = cal.a, cal.sigma
        out["calibration"] = _calibration_block(cal)
        out["params"] = {**p, "a": a, "sigma": sigma}
    res = run_portfolio(
        trades, sets,
        hw_cfg=HWConfig(a=a, sigma=sigma * (1.0 + p["vol_change"])),
        sim=SimConfig(n_paths=p["n_paths"], seed=p["seed"]),
        cva_cfg=CVAConfig(cds_spread=p["cds_spread"], lgd=p["lgd"]),
        base=replace(EngineConfig(), market=shifted_market(p["rate_shift"])),
    )
    out.update({
        "coupons_per_year": SwapConfig().float_freq,
        "times": _r(res.times, 4),
        "cva": round(res.cva_value, 2),
        "cva_uncollateralised": round(res.cva_uncollateralised, 2),
        "total": _profile(res.total_profile),
        "total_uncollateralised": _profile(res.total_uncollateralised),
        "total_gross": _profile(res.total_gross),
        "netting_sets": {
            sid: {"collateralised": next(s.csa is not None for s in sets if s.id == sid),
                  "profile": _profile(prof), "gross": _profile(res.set_gross_profile[sid]),
                  "netted": _profile(compute_exposure(res.set_value[sid], res.times))}
            for sid, prof in res.set_profile.items()
        },
        "trades": [
            {"id": t.id, "netting_set": t.netting_set, "notional": t.notional,
             "start": t.start, "end": t.end, "pay_fixed": t.pay_fixed,
             "fixed_rate": round(res.swaps[t.id].fixed_rate, 6),
             "epe_contribution": round(float(_epe_window(res, res.contribution[t.id])), 2),
             "contribution": _r(res.contribution[t.id])}
            for t in trades
        ],
    })
    return out


def _epe_window(res, y: np.ndarray, horizon: float = 1.0) -> float:
    """Time-average of ``y`` over the first year, as EPE is defined."""
    mask = res.times <= horizon + 1e-9
    t, v = res.times[mask], y[mask]
    return float(np.sum(0.5 * (v[1:] + v[:-1]) * np.diff(t)) / (t[-1] - t[0]))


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
    raw = raw or {}
    if raw.get("trades"):
        return run_portfolio_scenario(raw)
    p = parse_params(raw)
    calibration = None
    if raw.get("calibrate"):
        cal = calibrate_hw(bootstrap_curve(EngineConfig().market), parse_quotes(raw.get("swaptions")))
        p = {**p, "a": cal.a, "sigma": cal.sigma}
        calibration = _calibration_block(cal)
    cfg = build_config(p)
    res = run_engine(cfg)
    stress = run_stress(cfg)

    k = min(n_sample_paths, cfg.sim.n_paths)
    out = {
        "params": p,
        "times": _r(res.times, 4),
        "coupons_per_year": cfg.swap.float_freq,
        "fixed_rate": round(res.swap.fixed_rate, 6),
        "par_rate": round(par_rate(res.swap, res.curve), 6),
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
    if calibration:
        out["calibration"] = calibration
    return out
