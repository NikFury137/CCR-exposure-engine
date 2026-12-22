# CCR Exposure Engine

Monte Carlo counterparty credit risk exposure for interest rate swaps, written in Python with NumPy. No QuantLib.

The engine prices a 5Y payer swap ($10mm notional) on simulated Hull-White rate paths and reports EE, EPE, PFE, Effective EPE, EAD and CVA. It also covers netting, CSA collateral, single vs dual-curve discounting and a stress test.

A web app (React page plus a Python API) lets you change the inputs and re-run the engine. See [Web app](#web-app).

![Exposure profile](figures/03_exposure_hump.png)

## What it does

| Step | Module | Method |
|---|---|---|
| Curve | `ccr/curve.py` | Bootstraps zero rates from deposits (1M to 1Y) and annual par swaps (2Y to 10Y), linear in zero rate |
| Rates model | `ccr/hullwhite.py` | Hull-White 1F fitted to the curve, exact OU transition (no Euler error), closed-form zero-coupon bonds |
| Valuation | `ccr/swap.py` | Swap repriced on every path and date from the closed-form bonds. Fixed rate solved to par |
| Exposure | `ccr/exposure.py` | EE, EPE, PFE (95%, 99%), Effective EE/EPE over 1Y, EAD = 1.4 × Effective EPE, CVA |
| Collateral | `ccr/collateral.py` | CSA with $100k threshold, $25k MTA, 10-day margin period of risk |
| Calibration | `ccr/calibration.py` | Fits Hull-White `a` and `σ` to at-the-money swaption normal vols (Jamshidian closed form, NumPy-only search) |
| Portfolio | `ccr/portfolio.py` | Up to 10Y swaps in several netting sets, each with its own CSA or none, plus each trade's share of the exposure |
| Run | `ccr/engine.py` | `run_engine()` and `run_stress()` |
| Web API | `ccr/web.py`, `api/run.py` | Takes inputs as JSON, runs the engine and stress test, returns results |

All parameters are in `ccr/config.py`. Hull-White `a = 5%` and `σ = 1%` are the hand-set defaults, used for the results below. Calibration is optional.

## Results

5,000 paths, 130 time steps, fixed seed.

| Metric | Value |
|---|---:|
| Par fixed rate | 3.95% |
| EPE (1Y) | $64k |
| Effective EPE | $87k |
| EAD | $122k |
| Peak EE | $185k at 2.5Y |
| Peak PFE 95% / 99% | $697k / $942k |
| EPE, two swaps unnetted → netted | $176k → $39k |
| EPE, netted → collateralised | $39k → $31k |
| CVA (150bp CDS, 60% LGD) | $6.0k |

Stress test:

| Scenario | EAD | Peak EE | CVA |
|---|---:|---:|---:|
| Base | $122k | $185k | $6.0k |
| Curve +50bp | $121k | $185k | $5.7k |
| Vol +50% | $183k | $267k | $9.6k |

## Calibration

`calibrate_hw(curve, quotes)` fits `a` and `σ` to swaption vols. The six quotes in `ccr/config.py` are illustrative, not market data. On them the fit gives `a = 3.13%`, `σ = 0.808%`, with an RMSE of 2.9bp. Two constant parameters cannot match a whole vol surface, so the miss on each quote is reported.

## Portfolio

```python
from ccr.config import CollateralConfig
from ccr.portfolio import NettingSet, Trade, run_portfolio

res = run_portfolio(
    [Trade("T1", 10e6, 0, 5, True, "NS1"),    # id, notional, start, end, pay fixed, netting set
     Trade("T2", 10e6, 0, 3, False, "NS1"),
     Trade("T3", 5e6, 1, 8, True, "NS2")],
    [NettingSet("NS1", CollateralConfig()), NettingSet("NS2")],
)
print(res.total_profile.ead, res.cva_value)
```

Trades net inside a set and never across sets. Each trade's contribution adds up to its set's EE before collateral.

## Figures

| File | Shows |
|---|---|
| `00_flow.png` | Engine flow |
| `01_short_rate_paths.png` | Simulated short rates |
| `02_mtm_paths.png` | Swap MtM paths |
| `03_exposure_hump.png` | EE and PFE profiles |
| `04_exposure_distribution.png` | Exposure distribution at one date |
| `05_netting.png` | Netted vs unnetted |
| `06_collateral.png` | Collateralised vs uncollateralised |
| `07_model_switch.png` | Single vs dual-curve |
| `08_stress.png` | Stress test |

## Tests

`tests/test_engine.py` (14 tests) checks that the curve reprices its inputs, Hull-White reprices the initial curve, the par swap is worth zero at inception, exposure is never negative, EE ≤ PFE, EPE is no more than Effective EPE or peak PFE, EAD = 1.4 × Effective EPE, and netting and collateral both reduce exposure. `tests/test_web.py` (3 tests) checks the web API's defaults, input limits and other maturities. `tests/test_calibration.py` checks the swaption formula against direct integration and that calibration recovers known parameters. `tests/test_portfolio.py` checks that one trade reproduces the base engine, that netting and CSAs act only within their set, and that contributions add up.

## Web app

The page is laid out like a ledger: time runs down it, and every ruled row is a coupon date. It has four views.

| View | Shows |
|---|---|
| One swap | EAD, how it is reached, what moves it, the profile by coupon, netting with a second swap, sample paths |
| Portfolio | Up to 20 trades in 5 netting sets: what netting and collateral save, and what each trade adds |
| Compare | Two runs back to back: the base case, both stresses, and up to 8 runs saved on the device |
| Limit | Where PFE 95% passes a credit limit you set, including between coupons |

Inputs: the swap (side, notional, 3 to 10Y, fixed rate or par), a change in volatility, a parallel shift in rates, CDS spread, LGD, CSA terms, Hull-White `a` and `σ` or swaption quotes to fit, paths (up to 10,000) and seed. The page refuses values outside the engine's range and says what the range is.

Two things to know when reading the figures:

- With the fixed rate left empty, the swap is re-solved to par when rates move, as in the stress test. Enter a fixed rate to hold it: a 3.95% payer has an EAD of $351k after +50bp, against $121k when reset.
- A row shows the last simulated date before the coupon, about two weeks earlier. The step at the rule is the value just after payment.

It works on phones, by keyboard and in dark mode. Share makes a link that holds the inputs after the `#`, so they are not sent to the server in the page address. Vibration can be turned off under Inputs, and every vibration also has a visible cue.

`npm test` runs the front-end logic tests.

Run locally:

```bash
pip install -r requirements.txt
npm install
python -c "from http.server import ThreadingHTTPServer; import runpy; ThreadingHTTPServer(('127.0.0.1', 8765), runpy.run_path('api/run.py')['handler']).serve_forever()" &
npm run dev        # opens on localhost:5173, /api is forwarded to :8765
```

Deploy: import the repo in Vercel. `vercel.json` builds the page with Vite and serves `api/run.py` as a Python function.

## Layout

```
ccr/          engine package
api/          Vercel Python function
src/          React page (views.jsx the four views, Ledger.jsx the profile, state.js and profile.js the logic)
scripts/      run_engine.py (prints results, writes figures/), build_notebook.py
notebooks/    ccr_walkthrough.ipynb
tests/        engine, web API, calibration and portfolio tests
figures/      PNG output
```

## Requirements

Python 3.10+. The engine needs only NumPy (`requirements.txt`). Figures, tests and the notebook also need matplotlib, pytest and, optionally, plotly (`requirements-dev.txt`). The web page needs Node 18+.

```bash
pip install -r requirements-dev.txt
python scripts/run_engine.py
python -m pytest
```

## Limitations

- Portfolios hold vanilla swaps only, with whole-year start and end dates, facing one counterparty.
- Calibration uses illustrative at-the-money quotes and constant `a` and `σ`.
- The stress test and dual-curve case cover the single swap, not portfolios.
- CVA assumes exposure and default are independent (no wrong-way risk).
- The dual-curve case uses a flat 15bp basis, not a separate OIS curve.
