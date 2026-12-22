r"""Hull-White 1-factor short-rate model and its affine bond formula.

THE SDE
-------
We model the instantaneous short rate r_t under the risk-neutral measure Q as a
mean-reverting Gaussian (Ornstein-Uhlenbeck) process with a time-dependent drift:

    dr_t = (theta(t) - a * r_t) dt + sigma * dW_t^Q.

    a      : mean-reversion speed,
    sigma  : short-rate volatility,
    theta(t): a deterministic function chosen so the model reprices today's curve.

MEASURE / GIRSANOV (brief).  We work directly under Q; W^Q is a Q-Brownian motion.
Under the physical measure P the drift carries an extra market-price-of-risk term
lambda(t) sigma; Girsanov's theorem says changing P -> Q shifts the drift but
leaves sigma unchanged. For exposure measured under Q this is all we need; we do
not estimate lambda. (Some desks compute exposures under P; we keep to Q and note
the choice in the README.)

EULER DISCRETISATION (the conceptual baseline).  Taking Ito and Euler as known,
the naive scheme is

    r_{t+dt} = r_t + (theta(t) - a r_t) dt + sigma sqrt(dt) Z,   Z ~ N(0,1).

We do NOT use this in production paths because the OU part has an *exact* Gaussian
transition, so we can step without discretisation bias (see `simulate`).

THE AFFINE TERM STRUCTURE (the new idea).  Hull-White is an affine model: the
zero-coupon bond price is exponential-affine in the state,

    P(t, T) = A(t, T) * exp(-B(t, T) * r_t).

Derivation sketch. Guess P = exp(-B(t,T) r - C(t,T)) with B(T,T)=C(T,T)=0. Plug
into the bond PDE  dP/dt + (theta - a r) dP/dr + 1/2 sigma^2 d2P/dr2 = r P  and
match powers of r. The r^1 terms give the Riccati ODE  -B' + a B = 1, whose
solution with B(T,T)=0 is

    B(t, T) = (1 - exp(-a (T - t))) / a.

The r^0 terms pin down C; rather than integrate theta directly we use the
standard fitted form that makes the model reprice the initial curve P^M(0, .):

    A(t, T) = (P^M(0,T) / P^M(0,t))
              * exp( B(t,T) f^M(0,t) - (sigma^2 / (4a)) (1 - exp(-2 a t)) B(t,T)^2 ).

One checks A(0, T) exp(-B(0,T) r_0) = P^M(0, T): the model is calibrated to the
curve by construction (no fitting required).

SIMULATION WITHOUT theta.  Write r_t = x_t + alpha(t) with x an OU process of
zero mean and alpha the deterministic level that absorbs theta:

    dx_t = -a x_t dt + sigma dW_t,   x_0 = 0,
    alpha(t) = f^M(0,t) + (sigma^2 / (2 a^2)) (1 - exp(-a t))^2.

x has an exact transition  x_{t+dt} = x_t e^{-a dt} + sigma sqrt((1-e^{-2 a dt})/(2a)) Z,
so we never discretise the drift. r_0 = alpha(0) = f^M(0,0), the curve's short rate.

KEY PAYOFF FOR CCR.  Because P(t, T) is closed-form in r_t, we revalue the swap
at every future node from the *simulated* short rate with no nested Monte Carlo.
"""

from __future__ import annotations

import numpy as np

from .curve import YieldCurve


class HullWhite:
    def __init__(self, a: float, sigma: float, curve: YieldCurve) -> None:
        self.a = float(a)
        self.sigma = float(sigma)
        self.curve = curve

    # --- Affine building blocks --------------------------------------------
    def B(self, t: float, T: np.ndarray | float) -> np.ndarray:
        T = np.asarray(T, dtype=float)
        return (1.0 - np.exp(-self.a * (T - t))) / self.a

    def A(self, t: float, T: np.ndarray | float) -> np.ndarray:
        T = np.asarray(T, dtype=float)
        p_t = self.curve.discount(t)
        p_T = self.curve.discount(T)
        f_t = self.curve.fwd_inst(t)
        b = self.B(t, T)
        adj = b * f_t - (self.sigma**2 / (4.0 * self.a)) * (1.0 - np.exp(-2.0 * self.a * t)) * b**2
        return (p_T / p_t) * np.exp(adj)

    def zcb_matrix(self, t: float, T: np.ndarray | float, r: np.ndarray) -> np.ndarray:
        """P(t, T) for every (path, maturity) pair.

        Returns an (n_paths, n_maturities) array given a scalar valuation time
        ``t``, a 1-D array of maturities ``T`` and a 1-D array of short rates
        ``r`` (one per path).
        """
        T = np.atleast_1d(np.asarray(T, dtype=float))
        r = np.atleast_1d(np.asarray(r, dtype=float))
        b = self.B(t, T)              # (n_T,)
        a_coef = self.A(t, T)         # (n_T,)
        return a_coef[None, :] * np.exp(-b[None, :] * r[:, None])  # (n_paths, n_T)

    # --- Deterministic level absorbing theta -------------------------------
    def alpha(self, t: np.ndarray | float) -> np.ndarray:
        t = np.asarray(t, dtype=float)
        f = self.curve.fwd_inst(t)
        return f + (self.sigma**2 / (2.0 * self.a**2)) * (1.0 - np.exp(-self.a * t)) ** 2

    # --- Exact-transition path simulation ----------------------------------
    def simulate(self, times: np.ndarray, n_paths: int, seed: int) -> np.ndarray:
        """Simulate the short rate on ``times`` for ``n_paths`` paths.

        Returns an (n_paths, n_steps + 1) array. Uses the exact OU transition for
        the zero-mean part x, then adds the deterministic level alpha(t).
        """
        times = np.asarray(times, dtype=float)
        n_steps = len(times) - 1
        rng = np.random.default_rng(seed)

        x = np.zeros((n_paths, n_steps + 1))
        for k in range(n_steps):
            dt = times[k + 1] - times[k]
            decay = np.exp(-self.a * dt)
            std = self.sigma * np.sqrt((1.0 - np.exp(-2.0 * self.a * dt)) / (2.0 * self.a))
            z = rng.standard_normal(n_paths)
            x[:, k + 1] = x[:, k] * decay + std * z

        return x + self.alpha(times)[None, :]
