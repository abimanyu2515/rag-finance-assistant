"""Checks our Isolation Forest (src/services/fraud/isolationForest.js) against scikit-learn.

    node src/scripts/evalFraud.js --export eval/data/vectors.json
    python eval/compare_sklearn.py eval/data/vectors.json

Needs: pip install scikit-learn scipy
Both are random forests, so scores differ slightly; what matters is that they
rank the transactions the same way. Scores are averaged over several sklearn seeds.
"""
import json
import sys

import numpy as np
from scipy.stats import spearmanr
from sklearn.ensemble import IsolationForest

with open(sys.argv[1], encoding="utf8") as f:
    data = json.load(f)
X = np.array(data["vectors"])
ours = np.array(data["scores"])


def sklearn_scores(seed):
    model = IsolationForest(n_estimators=100, max_samples=min(256, len(X)), random_state=seed)
    return -model.fit(X).score_samples(X)


runs = [sklearn_scores(seed) for seed in range(10)]
theirs = np.mean(runs, axis=0)
rho = spearmanr(ours, theirs).statistic
between = np.mean([spearmanr(run, theirs).statistic for run in runs])
print(f"{len(X)} transactions, features: {', '.join(data['features'])}")
print(f"Spearman, ours vs sklearn:              {rho:.3f}")
print(f"Spearman, one sklearn seed vs average:  {between:.3f}")
print(f"Mean absolute score difference:         {np.abs(ours - theirs).mean():.3f}")
sys.exit(0 if rho >= 0.95 else 1)
