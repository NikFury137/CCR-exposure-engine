"""Central configuration for the CCR exposure engine.

Every parameter that drives the engine lives here in immutable dataclasses.
This keeps the rest of the code free of magic numbers and makes the model's
assumptions auditable in one place -- which is exactly how a middle-office risk
library should be organised. Nothing here is calibrated to live market data;
the numbers are *stylised but realistic* and are documented as such in the README.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class MarketConfig:
    """Synthetic par-instrument quotes used to bootstrap the initial curve.

    Deposits are simple money-market rates (quoted as simple interest to their
    tenor). Swaps are par fixed-for-floating rates with *annual* fixed coupons
    -- the canonical bootstrapping instrument set. Rates are mildly upward
    sloping, which is the typical shape that produces the classic exposure hump.
    """

    deposit_tenors: tuple[float, ...] = (1 / 12, 3 / 12, 6 / 12, 1.0)
    deposit_rates: tuple[float, ...] = (0.0300, 0.0310, 0.0325, 0.0350)

    swap_tenors: tuple[float, ...] = (2, 3, 4, 5, 6, 7, 8, 9, 10)
    swap_rates: tuple[float, ...] = (
        0.0370, 0.0380, 0.0388, 0.0395, 0.0400, 0.0405, 0.0410, 0.0415, 0.0420
    )
    swap_fixed_freq: int = 1  # annual fixed coupons on the bootstrap instruments


@dataclass(frozen=True)
class SwaptionQuote:
    """One at-the-money European swaption quote.

    expiry : years until the option expires
    tenor  : whole years of the underlying swap (annual fixed payments)
    vol_bp : normal (Bachelier) implied vol in basis points per year
    """

    expiry: float
    tenor: float
    vol_bp: float


# Illustrative ATM normal vols, not live market data. Replace with desk quotes.
DEFAULT_SWAPTIONS: tuple[SwaptionQuote, ...] = (
    SwaptionQuote(1, 2, 78.0),
    SwaptionQuote(1, 5, 80.0),
    SwaptionQuote(2, 5, 79.0),
    SwaptionQuote(3, 5, 76.0),
    SwaptionQuote(5, 2, 72.0),
    SwaptionQuote(5, 5, 70.0),
)


@dataclass(frozen=True)
class SwapConfig:
    """The core traded instrument: a single vanilla interest rate swap."""

    notional: float = 10_000_000.0
    maturity: float = 5.0
    fixed_freq: int = 1          # fixed leg pays annually
    float_freq: int = 2          # floating leg pays/resets semi-annually
    pay_fixed: bool = True       # base case: we pay fixed, receive floating
    fixed_rate: float | None = None  # solved to par at inception when None


@dataclass(frozen=True)
class NettingSwapConfig:
    """A partially offsetting trade used for the netting demonstration.

    A 3Y receive-fixed swap against the 5Y pay-fixed core trade. The two trades
    have opposing directional risk over the first three years, so a netting set
    that contains both has materially lower exposure than the sum of the legs.
    """

    notional: float = 10_000_000.0
    maturity: float = 3.0
    fixed_freq: int = 1
    float_freq: int = 2
    pay_fixed: bool = False      # receive-fixed -> offsets the core trade
    fixed_rate: float | None = None


@dataclass(frozen=True)
class HWConfig:
    """Hull-White 1-factor parameters.

    a     : mean-reversion speed (per year)
    sigma : short-rate volatility (absolute, per sqrt(year))

    These defaults are ILLUSTRATIVE. Use ``ccr.calibration.calibrate_hw`` to fit
    them to swaption vols. sigma = 1.00% with a = 5% gives a plausible spread of rate scenarios over a 5Y horizon without
    pretending to be a production calibration. See the README model-risk notes.
    """

    a: float = 0.05
    sigma: float = 0.0100


@dataclass(frozen=True)
class SimConfig:
    """Monte Carlo controls.

    n_steps must be a multiple of 10 so that the semi-annual reset dates of the
    5Y swap fall exactly on simulation nodes (0.5y = n_steps/10 steps). The
    default fortnightly grid (130 steps over 5y) also resolves the ~10
    business-day margin period of risk to a single step.
    """

    n_paths: int = 5000
    n_steps: int = 130
    seed: int = 20260531


@dataclass(frozen=True)
class CollateralConfig:
    """CSA (Credit Support Annex) parameters for the collateral demo."""

    threshold: float = 100_000.0      # unsecured amount below which no collateral is called
    mta: float = 25_000.0             # minimum transfer amount
    mpor_days: float = 10.0           # margin period of risk in business days
    busdays_per_year: float = 250.0

    @property
    def mpor_years(self) -> float:
        return self.mpor_days / self.busdays_per_year


@dataclass(frozen=True)
class CVAConfig:
    """Counterparty credit quality for the CVA capstone."""

    lgd: float = 0.60          # loss given default
    cds_spread: float = 0.0150  # flat 150bp CDS spread (credit-triangle proxy)

    @property
    def hazard(self) -> float:
        """Constant hazard rate from the credit triangle h = spread / LGD."""
        return self.cds_spread / self.lgd


@dataclass(frozen=True)
class DualCurveConfig:
    """OIS-discounting model switch parameters.

    We model the OIS (discount) curve as the projection curve shifted down by a
    constant deterministic basis. This is a single-factor teaching simplification
    of multi-curve discounting -- see the README "model switch" section.
    """

    ois_basis: float = 0.0015  # 15bp LIBOR/OIS-style basis


@dataclass(frozen=True)
class StressConfig:
    """One light stress scenario: parallel curve bump and HW vol bump."""

    curve_bump: float = 0.0050   # +50bp parallel shift on the zero curve
    sigma_mult: float = 1.50     # +50% Hull-White volatility


@dataclass
class EngineConfig:
    """Top-level config aggregating every sub-configuration."""

    market: MarketConfig = field(default_factory=MarketConfig)
    swap: SwapConfig = field(default_factory=SwapConfig)
    netting_swap: NettingSwapConfig = field(default_factory=NettingSwapConfig)
    hw: HWConfig = field(default_factory=HWConfig)
    sim: SimConfig = field(default_factory=SimConfig)
    collateral: CollateralConfig = field(default_factory=CollateralConfig)
    cva: CVAConfig = field(default_factory=CVAConfig)
    dual: DualCurveConfig = field(default_factory=DualCurveConfig)
    stress: StressConfig = field(default_factory=StressConfig)

    pfe_quantiles: tuple[float, ...] = (0.95, 0.99)
    eff_epe_horizon: float = 1.0  # Basel Effective EPE averaging window (years)

    @property
    def dt(self) -> float:
        return self.swap.maturity / self.sim.n_steps

    @property
    def mpor_steps(self) -> int:
        return max(1, round(self.collateral.mpor_years / self.dt))
