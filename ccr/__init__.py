"""ccr -- a teaching-grade counterparty-credit-risk exposure engine.

A miniature institutional CCR exposure engine for a single interest rate swap:
manual curve bootstrapping, a Hull-White 1-factor short-rate model with the
closed-form affine bond, path-wise swap revaluation, and the full suite of
regulatory exposure metrics (EE, EPE, PFE, Effective EPE, EAD), plus netting,
collateral with margin period of risk, a CVA approximation and a stress test.

Everything is built from NumPy (and matplotlib for figures) -- no QuantLib.
"""

from .collateral import collateralised_exposure
from .config import EngineConfig
from .curve import YieldCurve, bootstrap_curve
from .engine import EngineResult, run_engine, run_stress
from .exposure import ExposureProfile, compute_exposure, cva, discounted_ee
from .hullwhite import HullWhite
from .swap import Swap, par_rate, simulate_mtm

__all__ = [
    "EngineConfig",
    "YieldCurve",
    "bootstrap_curve",
    "HullWhite",
    "Swap",
    "par_rate",
    "simulate_mtm",
    "ExposureProfile",
    "compute_exposure",
    "cva",
    "discounted_ee",
    "collateralised_exposure",
    "EngineResult",
    "run_engine",
    "run_stress",
]

__version__ = "0.1.0"
