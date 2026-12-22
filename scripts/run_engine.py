"""Run the full engine and render every figure used in the README / notebook.

Usage:  python scripts/run_engine.py
Outputs paper-clean PNGs into figures/. Pure matplotlib; fixed seed via config.
"""

from __future__ import annotations

import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ccr import EngineConfig, run_engine, run_stress  # noqa: E402

FIGDIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "figures")
MM = 1e-6  # scale axis labels to $mm

plt.rcParams.update({
    "figure.dpi": 120,
    "savefig.dpi": 140,
    "savefig.bbox": "tight",
    "font.size": 11,
    "axes.grid": True,
    "grid.alpha": 0.3,
    "axes.spines.top": False,
    "axes.spines.right": False,
})


def _save(fig: plt.Figure, name: str) -> None:
    path = os.path.join(FIGDIR, name)
    fig.savefig(path)
    plt.close(fig)
    print(f"  wrote {os.path.relpath(path)}")


def fig_short_rates(res, n_show: int = 40) -> None:
    fig, ax = plt.subplots(figsize=(8, 4.2))
    idx = np.linspace(0, res.short_rates.shape[0] - 1, n_show).astype(int)
    ax.plot(res.times, res.short_rates[idx].T * 100, lw=0.7, alpha=0.5, color="steelblue")
    ax.plot(res.times, res.short_rates.mean(0) * 100, lw=2.2, color="black", label="mean")
    ax.set(title="(1) Hull-White short-rate paths",
           xlabel="time (years)", ylabel="short rate r(t)  (%)")
    ax.legend(frameon=False)
    _save(fig, "01_short_rate_paths.png")


def fig_mtm(res, n_show: int = 40) -> None:
    fig, ax = plt.subplots(figsize=(8, 4.2))
    idx = np.linspace(0, res.mtm_single.shape[0] - 1, n_show).astype(int)
    ax.plot(res.times, res.mtm_single[idx].T * MM, lw=0.7, alpha=0.5, color="indianred")
    ax.plot(res.times, res.mtm_single.mean(0) * MM, lw=2.2, color="black", label="mean MtM")
    ax.axhline(0, color="grey", lw=1)
    ax.set(title="(2) Swap mark-to-market paths (pay-fixed 5Y)",
           xlabel="time (years)", ylabel="MtM  ($mm)")
    ax.legend(frameon=False)
    _save(fig, "02_mtm_paths.png")


def fig_hump(res) -> None:
    e = res.exposure_single
    fig, ax = plt.subplots(figsize=(8, 4.6))
    ax.plot(e.times, e.ee * MM, lw=2.4, color="navy", label="EE (expected exposure)")
    ax.plot(e.times, e.eee * MM, lw=1.6, ls="--", color="navy", alpha=0.6, label="Effective EE")
    ax.plot(e.times, e.pfe[0.95] * MM, lw=2.2, color="crimson", label="PFE 95%")
    ax.plot(e.times, e.pfe[0.99] * MM, lw=1.6, ls=":", color="crimson", label="PFE 99%")
    t_peak = e.times[e.pfe[0.95].argmax()]
    ax.axvline(t_peak, color="grey", lw=1, ls="--")
    ax.annotate(f"hump ~ {t_peak:.1f}y\n(~1/3 of life)", xy=(t_peak, e.pfe[0.95].max() * MM),
                xytext=(t_peak + 0.4, e.pfe[0.95].max() * MM * 0.92), color="grey")
    ax.set(title="(3) The exposure hump  --  EE & PFE profiles",
           xlabel="time (years)", ylabel="exposure  ($mm)")
    ax.legend(frameon=False)
    _save(fig, "03_exposure_hump.png")


def fig_distribution(res) -> None:
    k = int(np.argmin(np.abs(res.times - res.cfg.swap.maturity / 3.0)))
    exp_k = np.maximum(res.mtm_single[:, k], 0.0)
    pfe95 = np.quantile(exp_k, 0.95)
    fig, ax = plt.subplots(figsize=(8, 4.2))
    ax.hist(exp_k * MM, bins=60, color="steelblue", alpha=0.8)
    ax.axvline(exp_k.mean() * MM, color="navy", lw=2, label=f"EE = {exp_k.mean()*MM:.3f}mm")
    ax.axvline(pfe95 * MM, color="crimson", lw=2, label=f"PFE 95% = {pfe95*MM:.3f}mm")
    ax.set(title=f"(4) Exposure distribution at t = {res.times[k]:.2f}y",
           xlabel="exposure max(V,0)  ($mm)", ylabel="paths")
    ax.legend(frameon=False)
    _save(fig, "04_exposure_distribution.png")


def fig_netting(res) -> None:
    fig, ax = plt.subplots(figsize=(8, 4.2))
    ax.plot(res.times, res.exposure_gross.ee * MM, lw=2.2, color="darkorange",
            label="EE non-netted (sum of trades)")
    ax.plot(res.times, res.exposure_net.ee * MM, lw=2.2, color="seagreen",
            label="EE netted (5Y pay-fix + 3Y rec-fix)")
    ax.set(title="(5) Netting benefit",
           xlabel="time (years)", ylabel="expected exposure  ($mm)")
    ax.legend(frameon=False)
    _save(fig, "05_netting.png")


def fig_collateral(res) -> None:
    fig, ax = plt.subplots(figsize=(8, 4.2))
    ax.plot(res.times, res.exposure_net.pfe[0.95] * MM, lw=2.2, color="crimson",
            label="PFE 95% uncollateralised")
    ax.plot(res.times, res.exposure_coll.pfe[0.95] * MM, lw=2.2, color="teal",
            label="PFE 95% collateralised (CSA + MPoR)")
    ax.axhline(res.cfg.collateral.threshold * MM, color="grey", lw=1, ls="--",
               label=f"threshold = {res.cfg.collateral.threshold*MM:.2f}mm")
    ax.set(title="(6) Collateral truncates the tail (residual = MPoR gap risk)",
           xlabel="time (years)", ylabel="PFE 95%  ($mm)")
    ax.legend(frameon=False)
    _save(fig, "06_collateral.png")


def fig_model_switch(res) -> None:
    fig, ax = plt.subplots(figsize=(8, 4.2))
    ax.plot(res.times, res.exposure_single.ee * MM, lw=2.2, color="navy",
            label="EE single-curve")
    ax.plot(res.times, res.exposure_dual.ee * MM, lw=2.2, ls="--", color="purple",
            label="EE dual-curve (OIS discounting)")
    ax.set(title="(7) Model switch: single- vs dual-curve discounting",
           xlabel="time (years)", ylabel="expected exposure  ($mm)")
    ax.legend(frameon=False)
    _save(fig, "07_model_switch.png")


def fig_stress(stress) -> None:
    fig, ax = plt.subplots(figsize=(8, 4.2))
    cmap = {"base": ("black", "base"),
            "curve_bump": ("darkorange", "+50bp curve"),
            "vol_bump": ("crimson", "+50% HW vol")}
    for key, (color, label) in cmap.items():
        p = stress[key]["profile"]
        ax.plot(p.times, p.pfe[0.95] * MM, lw=2.0, color=color, label=label)
    ax.set(title="(8) Stress test: PFE 95% response",
           xlabel="time (years)", ylabel="PFE 95%  ($mm)")
    ax.legend(frameon=False)
    _save(fig, "08_stress.png")


def fig_flow() -> None:
    fig, ax = plt.subplots(figsize=(11, 2.4))
    ax.axis("off")
    steps = ["curve\n(bootstrap)", "simulate\n(Hull-White)", "value\n(affine ZCB)",
             "aggregate\n(EE/PFE/EAD)", "collateralise\n(CSA + MPoR)"]
    n = len(steps)
    for i, s in enumerate(steps):
        x = i / (n - 1) * 0.9 + 0.05
        ax.add_patch(plt.Rectangle((x - 0.085, 0.35), 0.17, 0.3, fill=True,
                                   facecolor="#eef3fb", edgecolor="navy", lw=1.5,
                                   transform=ax.transAxes))
        ax.text(x, 0.5, s, ha="center", va="center", fontsize=10,
                transform=ax.transAxes)
        if i < n - 1:
            ax.annotate("", xy=(x + 0.105, 0.5), xytext=(x + 0.085, 0.5),
                        xycoords=ax.transAxes, textcoords=ax.transAxes,
                        arrowprops=dict(arrowstyle="-|>", color="navy", lw=1.8))
    ax.set_title("Engine flow", fontsize=12)
    _save(fig, "00_flow.png")


def main() -> None:
    os.makedirs(FIGDIR, exist_ok=True)
    print("Running engine...")
    res = run_engine(EngineConfig())
    print("Running stress...")
    stress = run_stress(EngineConfig())

    fig_flow()
    fig_short_rates(res)
    fig_mtm(res)
    fig_hump(res)
    fig_distribution(res)
    fig_netting(res)
    fig_collateral(res)
    fig_model_switch(res)
    fig_stress(stress)

    e = res.exposure_single
    print("\nHeadline numbers (notional ${:,.0f}):".format(res.cfg.swap.notional))
    print(f"  par fixed rate     : {res.swap.fixed_rate*100:.4f}%")
    print(f"  EPE / EffEPE / EAD : {e.epe:,.0f} / {e.eff_epe:,.0f} / {e.ead:,.0f}")
    print(f"  EE peak            : {e.ee.max():,.0f} @ {res.times[e.ee.argmax()]:.2f}y")
    print(f"  PFE95 / PFE99 peak : {e.pfe[0.95].max():,.0f} / {e.pfe[0.99].max():,.0f}")
    print(f"  netted vs gross EPE: {res.exposure_net.epe:,.0f} / {res.exposure_gross.epe:,.0f}")
    print(f"  collateralised EPE : {res.exposure_coll.epe:,.0f}")
    print(f"  CVA                : {res.cva_value:,.0f}  ({100*res.cva_value/res.cfg.swap.notional:.4f}% notional)")


if __name__ == "__main__":
    main()
