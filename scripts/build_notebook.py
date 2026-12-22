"""Generate the narrative walkthrough notebook from source.

We build the .ipynb as plain JSON (no nbformat dependency) so the notebook is
fully regenerable and stays in lock-step with the package API. Run:

    python scripts/build_notebook.py

The notebook imports the ``ccr`` package, re-derives the theory in prose + LaTeX,
and reproduces every figure inline. One optional Plotly chart is included.
"""

from __future__ import annotations

import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "notebooks", "ccr_walkthrough.ipynb")


def md(text: str) -> dict:
    return {"cell_type": "markdown", "metadata": {},
            "source": [l + "\n" for l in text.strip("\n").split("\n")]}


def code(text: str) -> dict:
    return {"cell_type": "code", "metadata": {}, "execution_count": None,
            "outputs": [], "source": [l + "\n" for l in text.strip("\n").split("\n")]}


CELLS = [
    md(r"""
# Counterparty Credit Risk Exposure Engine -- Walkthrough

A teaching-grade institutional CCR exposure engine for a single 5Y interest rate
swap. This notebook imports the `ccr` package and walks the full pipeline:

> **curve -> simulate -> value -> aggregate -> collateralise -> CVA -> stress**

Everything is built from NumPy (and matplotlib for figures) -- no QuantLib.
Parameters are stylised but realistic and documented as such.
"""),
    code("""
import sys, os
sys.path.insert(0, os.path.abspath(".."))
import numpy as np
import matplotlib.pyplot as plt

from ccr import EngineConfig, run_engine, run_stress
from ccr import bootstrap_curve, HullWhite

plt.rcParams.update({"figure.figsize": (8, 4.2), "axes.grid": True, "grid.alpha": 0.3})
MM = 1e-6  # display values in $mm

cfg = EngineConfig()
res = run_engine(cfg)
print("par fixed rate: %.4f%%" % (res.swap.fixed_rate * 100))
"""),

    md(r"""
## Phase 1 -- Curves & bootstrapping

We need the discount curve $P(0,T)$. We observe par quotes, not discount factors,
so we **bootstrap**:

* **Deposits** give the short end directly: $P(0,T) = 1 / (1 + d\,T)$.
* **Par swaps** satisfy $S \sum_i \tau_i P(0,T_i) = 1 - P(0,T_n)$, which we solve
  for the last unknown discount factor:
  $$P(0,T_n) = \frac{1 - S \sum_{i=1}^{n-1}\tau_i P(0,T_i)}{1 + S\,\tau_n}.$$

We store continuously-compounded zeros $z(t)$ (with $P=e^{-z(t)t}$) and
interpolate linearly in $t$.
"""),
    code("""
curve = res.curve
t = np.linspace(0.05, 10, 200)
fig, ax = plt.subplots()
ax.plot(t, curve.zero(t) * 100, label="zero rate z(t)")
ax.plot(t, curve.fwd_inst(t) * 100, label="inst. forward f(0,t)", ls="--")
ax.set(xlabel="t (years)", ylabel="rate (%)", title="Bootstrapped curve")
ax.legend(frameon=False); plt.show()
"""),

    md(r"""
## Phase 2 -- Hull-White & the affine ZCB

Risk-neutral short rate
$$dr_t = (\theta(t) - a\,r_t)\,dt + \sigma\,dW_t^Q.$$

**Affine bond.** $P(t,T) = A(t,T)\,e^{-B(t,T) r_t}$ with
$$B(t,T) = \frac{1 - e^{-a(T-t)}}{a},$$
$$A(t,T) = \frac{P^M(0,T)}{P^M(0,t)}\exp\!\Big(B(t,T) f^M(0,t) - \tfrac{\sigma^2}{4a}(1-e^{-2at})B(t,T)^2\Big).$$

We simulate with the **exact** OU transition (no Euler bias) on
$r_t = x_t + \alpha(t)$, then reprice the swap from the closed-form bond at every
node -- **no nested Monte Carlo**.
"""),
    code("""
idx = np.linspace(0, res.short_rates.shape[0]-1, 40).astype(int)
fig, ax = plt.subplots()
ax.plot(res.times, res.short_rates[idx].T * 100, lw=0.6, alpha=0.5, color="steelblue")
ax.plot(res.times, res.short_rates.mean(0) * 100, color="black", lw=2, label="mean")
ax.set(xlabel="t (years)", ylabel="r(t) (%)", title="(1) Short-rate paths")
ax.legend(frameon=False); plt.show()
"""),
    code("""
# Sanity check: the affine bond reprices the initial curve at t=0.
hw = res.hw
r0 = float(hw.alpha(0.0))
for T in [1.0, 2.5, 5.0]:
    model = float(hw.zcb_matrix(0.0, np.array([T]), np.array([r0]))[0, 0])
    print("T=%.1f  model P=%.6f  curve P=%.6f" % (T, model, float(curve.discount(T))))
"""),

    md(r"""
## Phase 3 -- Swap valuation

At any $t$, to the pay-fixed side
$$V(t) = N\big(\text{Float}(t) - \text{Fixed}(t)\big),\quad
\text{Fixed}(t) = \sum_{T_i>t}\tau_i K\,P_{dis}(t,T_i).$$

Forwards come from the projection curve; discounting from $P_{dis}$. The fixed
rate $K$ is solved so $V(0)=0$ -- a **par** swap.
"""),
    code("""
idx = np.linspace(0, res.mtm_single.shape[0]-1, 40).astype(int)
fig, ax = plt.subplots()
ax.plot(res.times, res.mtm_single[idx].T * MM, lw=0.6, alpha=0.5, color="indianred")
ax.plot(res.times, res.mtm_single.mean(0) * MM, color="black", lw=2, label="mean")
ax.axhline(0, color="grey", lw=1)
ax.set(xlabel="t (years)", ylabel="MtM ($mm)", title="(2) Swap MtM paths")
ax.legend(frameon=False); plt.show()
print("V(0) mean = %.2f (par swap ~ 0)" % res.mtm_single[:, 0].mean())
"""),

    md(r"""
## Phase 4 -- Exposure metrics & the hump

Credit exposure is $E(t) = \max(V(t), 0)$ -- you only lose the in-the-money trades.

| metric | definition |
|---|---|
| EE(t) | $\mathbb{E}[\max(V_t,0)]$ |
| PFE(t) | quantile$_\alpha$ of $\max(V_t,0)$ (95% / 99%) |
| EPE | time-average of EE (regulatory 1y window) |
| Effective EE | running max of EE |
| Effective EPE | time-average of Effective EE over the first year |
| **EAD** | $1.4 \times$ Effective EPE (the IMM capital input) |

**Why it humps:** diffusion grows like $\sqrt{t}$ while remaining cashflows roll
off; the product peaks near $\tfrac13$ of the swap's life.
"""),
    code("""
e = res.exposure_single
fig, ax = plt.subplots(figsize=(8, 4.6))
ax.plot(e.times, e.ee*MM, lw=2.4, color="navy", label="EE")
ax.plot(e.times, e.eee*MM, lw=1.5, ls="--", color="navy", alpha=0.6, label="Effective EE")
ax.plot(e.times, e.pfe[0.95]*MM, lw=2.2, color="crimson", label="PFE 95%")
ax.plot(e.times, e.pfe[0.99]*MM, lw=1.5, ls=":", color="crimson", label="PFE 99%")
ax.set(xlabel="t (years)", ylabel="exposure ($mm)", title="(3) The exposure hump")
ax.legend(frameon=False); plt.show()
print("EPE %.0f | EffEPE %.0f | EAD %.0f | PFE95 peak %.0f" %
      (e.epe, e.eff_epe, e.ead, e.pfe[0.95].max()))
"""),
    code("""
k = int(np.argmin(np.abs(res.times - cfg.swap.maturity/3)))
exp_k = np.maximum(res.mtm_single[:, k], 0.0)
fig, ax = plt.subplots()
ax.hist(exp_k*MM, bins=60, color="steelblue", alpha=0.8)
ax.axvline(exp_k.mean()*MM, color="navy", lw=2, label="EE")
ax.axvline(np.quantile(exp_k, 0.95)*MM, color="crimson", lw=2, label="PFE 95%")
ax.set(xlabel="exposure ($mm)", ylabel="paths",
       title="(4) Exposure distribution at t=%.2fy" % res.times[k])
ax.legend(frameon=False); plt.show()
"""),

    md(r"""
### Model switch -- single vs dual (OIS) curve

Single-curve uses one curve for forwards and discounting. Dual-curve discounts on
a cheaper OIS curve (here a deterministic basis), keeping HW forwards. Same
contractual $K$, so the exposure *profile* shifts even though a par swap's day-one
value barely moves.
"""),
    code("""
fig, ax = plt.subplots()
ax.plot(res.times, res.exposure_single.ee*MM, lw=2.2, color="navy", label="single-curve")
ax.plot(res.times, res.exposure_dual.ee*MM, lw=2.2, ls="--", color="purple", label="dual-curve (OIS)")
ax.set(xlabel="t (years)", ylabel="EE ($mm)", title="(7) Model switch")
ax.legend(frameon=False); plt.show()
print("V(0) single = %.2f | dual = %.2f" % (res.mtm_single[:,0].mean(), res.mtm_dual[:,0].mean()))
"""),

    md(r"""
## Phase 5 -- Netting & collateral

**Netting:** adding a 3Y receive-fixed trade partially offsets the 5Y pay-fixed
core trade. A legal netting set is exposed to $\max(\sum_i V_i, 0)$, which is
$\le \sum_i \max(V_i,0)$ -- the netting benefit.

**Collateral (CSA):** threshold $H$, MTA, and a ~10 business-day **Margin Period
of Risk**. Collateral held at $t$ reflects exposure at $t-\text{MPoR}$, so the
residual $V(t)-V(t-\text{MPoR})$ -- *gap risk* -- survives. Collateral
**truncates** but does not **eliminate** exposure.
"""),
    code("""
fig, ax = plt.subplots()
ax.plot(res.times, res.exposure_gross.ee*MM, lw=2.2, color="darkorange", label="non-netted")
ax.plot(res.times, res.exposure_net.ee*MM, lw=2.2, color="seagreen", label="netted")
ax.set(xlabel="t (years)", ylabel="EE ($mm)", title="(5) Netting benefit")
ax.legend(frameon=False); plt.show()
print("EPE netted %.0f vs gross %.0f" % (res.exposure_net.epe, res.exposure_gross.epe))
"""),
    code("""
fig, ax = plt.subplots()
ax.plot(res.times, res.exposure_net.pfe[0.95]*MM, lw=2.2, color="crimson", label="uncollateralised")
ax.plot(res.times, res.exposure_coll.pfe[0.95]*MM, lw=2.2, color="teal", label="collateralised")
ax.axhline(cfg.collateral.threshold*MM, color="grey", ls="--", lw=1, label="threshold")
ax.set(xlabel="t (years)", ylabel="PFE 95% ($mm)", title="(6) Collateral truncates the tail")
ax.legend(frameon=False); plt.show()
"""),

    md(r"""
## Phase 6 -- CVA & stress test

**CVA** discounts the expected exposure against the counterparty's default
probability:
$$\mathrm{CVA} = \mathrm{LGD}\sum_k EE^*(t_k)\,\big(S(t_{k-1})-S(t_k)\big),\quad
S(t)=e^{-h t},\; h=\tfrac{\text{spread}}{\text{LGD}}.$$

**Wrong-way risk (qualitative):** if exposure and counterparty default
probability are positively correlated -- e.g. you bought CDS protection from a
seller whose own credit is correlated to the reference name -- realised loss
exceeds this independence-assuming CVA. We **define** it but do not model it.
"""),
    code("""
print("CVA = %.0f  (%.4f%% of notional)" % (res.cva_value, 100*res.cva_value/cfg.swap.notional))

stress = run_stress(cfg)
fig, ax = plt.subplots()
for key, color in [("base","black"),("curve_bump","darkorange"),("vol_bump","crimson")]:
    p = stress[key]["profile"]
    ax.plot(p.times, p.pfe[0.95]*MM, lw=2, color=color,
            label="%s (EAD %.3fmm, CVA %.0f)" % (key, p.ead*MM, stress[key]["cva"]))
ax.set(xlabel="t (years)", ylabel="PFE 95% ($mm)", title="(8) Stress test")
ax.legend(frameon=False); plt.show()
"""),

    md(r"""
### Optional: interactive exposure profile (Plotly)

A single interactive chart -- hover to read EE / PFE off the hump. Requires
`plotly`; skipped gracefully if not installed.
"""),
    code("""
try:
    import plotly.graph_objects as go
    e = res.exposure_single
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=e.times, y=e.ee*MM, name="EE", line=dict(color="navy")))
    fig.add_trace(go.Scatter(x=e.times, y=e.pfe[0.95]*MM, name="PFE 95%", line=dict(color="crimson")))
    fig.add_trace(go.Scatter(x=e.times, y=e.pfe[0.99]*MM, name="PFE 99%",
                             line=dict(color="crimson", dash="dot")))
    fig.update_layout(title="Interactive exposure profile", xaxis_title="t (years)",
                      yaxis_title="exposure ($mm)", template="simple_white", height=420)
    fig.show()
except ImportError:
    print("plotly not installed -- skipping interactive chart")
"""),

    md(r"""
---
### What this demonstrates

curve construction · Hull-White simulation · affine pricing · EE/EPE/PFE ·
Effective EPE & **EAD** (IMM) · netting · CSA collateral with **MPoR** · the
single/dual-curve **model switch** · CVA · **stress testing**. See the README for
the full narrative and model-risk notes.
""")
]


def main() -> None:
    nb = {
        "cells": CELLS,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python", "version": "3.x"},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(nb, f, indent=1)
    print(f"wrote {os.path.relpath(OUT, ROOT)}  ({len(CELLS)} cells)")


if __name__ == "__main__":
    main()
