r"""Collateral (variation margin) modelling under a CSA.

THE MECHANICS
-------------
Under a Credit Support Annex the counterparty posts variation margin against the
mark-to-market of the netting set, subject to two frictions:

  * Threshold (H): an unsecured amount. Collateral is only called on exposure
    above the threshold, so the required collateral is max(V - H, 0).
  * Minimum Transfer Amount (MTA): margin only moves when the *change* in the
    required amount is at least the MTA, to avoid trivial daily transfers.

MARGIN PERIOD OF RISK (MPoR).  The decisive risk feature. When a counterparty
defaults you do not get to re-margin instantaneously: there is a lag -- roughly
10 business days -- to detect the default, issue the final call, fail to receive
it, and close out/replace the trade. Over that window the trade keeps moving but
collateral is frozen at its last good level. We model this by basing the
collateral held at time t on the exposure observed at t - MPoR:

    C(t) = max( V(t - MPoR) - H, 0 ),   updated only when it moves by >= MTA,
    E_coll(t) = max( V(t) - C(t), 0 ).

WHY COLLATERAL TRUNCATES BUT DOES NOT ELIMINATE EXPOSURE.  If margining were
instantaneous and frictionless, E_coll would be capped at the threshold. The MPoR
lag means the residual exposure is the *gap risk* V(t) - V(t - MPoR): the market
move over the close-out window that arrives uncollateralised. So collateral
shears off the bulk of the exposure but leaves a thin MPoR-driven tail -- which is
exactly why even fully-collateralised books carry CVA capital.
"""

from __future__ import annotations

import numpy as np


def collateralised_exposure(
    value: np.ndarray,
    threshold: float,
    mta: float,
    mpor_steps: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Return (collateralised_exposure, collateral_held), both (n_paths, n_nodes).

    Collateral held at node k reflects the exposure ``mpor_steps`` nodes earlier
    (the margin period of risk), updated only when the required amount changes by
    at least the MTA.
    """
    value = np.asarray(value, dtype=float)
    n_paths, n_nodes = value.shape

    collateral = np.zeros((n_paths, n_nodes))
    posted = np.zeros(n_paths)  # collateral currently held, per path

    for k in range(n_nodes):
        lag = max(k - mpor_steps, 0)
        required = np.maximum(value[:, lag] - threshold, 0.0)
        move = np.abs(required - posted) >= mta
        posted = np.where(move, required, posted)
        collateral[:, k] = posted

    coll_exposure = np.maximum(value - collateral, 0.0)
    return coll_exposure, collateral
