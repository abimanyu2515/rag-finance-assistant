import { FEATURES, buildFeatures } from "./features.js";
import { fitIsolationForest } from "./isolationForest.js";

/** The first debits only build history: everything is "new" to an empty account. */
export const LEARNING_DEBITS = 20;
/** Nothing is flagged below this, the forest would have too little to learn from. */
export const MIN_DEBITS = 50;
/** Chosen on the tuning seeds by src/scripts/evalFraud.js, see eval/fraud-results.md. */
export const THRESHOLD = 0.665;

const formatHour = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const formatRatio = (r) => (r < 10 ? Math.round(r * 10) / 10 : Math.round(r));

// When a feature is unusual enough to be worth telling the user, and how to say it.
const REASONS = {
  amount: {
    applies: (f) => f.ratio >= 2,
    text: (f) => `${formatRatio(f.ratio)}× your usual ${f.category ? `${f.category} spend` : "spend"}`,
  },
  time: {
    applies: (f) => f.hourShare != null && f.hourShare < 0.06,
    text: (f) => `at ${formatHour(f.hour)}, when you rarely spend`,
  },
  new_merchant: {
    applies: (f) => f.newMerchant,
    text: () => "new merchant",
  },
  frequency: {
    applies: (f) => f.inLastHour >= 3,
    text: (f) => `${f.inLastHour} payments within an hour`,
  },
  repeat: {
    applies: (f) => f.repeatMinutes != null,
    text: (f) => `same amount charged again within ${f.repeatMinutes} minute${f.repeatMinutes === 1 ? "" : "s"}`,
  },
  small_burst: {
    applies: (f) => f.burstCount != null,
    text: (f) => `${f.burstCount} small charges at this merchant within ${f.burstMinutes} minute${f.burstMinutes === 1 ? "" : "s"}, a sign of card testing`,
  },
};

const round3 = (n) => Math.round(n * 1000) / 1000;

/**
 * Scores one user's debits and explains the unusual ones. Pure: no database, so
 * the app and the evaluation run exactly the same code.
 *
 * A reason's contribution is how far the model's score falls when that one
 * feature is set back to normal, so the reasons come from the model itself.
 *
 * @param {object[]} transactions - app shape; credits are ignored
 * @param {object} [options] - threshold; without: features to switch off (evaluation
 *   only); hourOf / dateOnly: see buildFeatures
 * @returns {Array<{ tx, score: number|null, flagged: boolean,
 *   reasons: Array<{ code, text, contribution }> }>} oldest first; a null score
 *   means the row was used as history only
 */
export const detectFraud = (transactions, { threshold = THRESHOLD, without = [], ...featureOptions } = {}) => {
  const rows = buildFeatures(transactions.filter((t) => t.type === "debit"), featureOptions);
  const unscored = (tx) => ({ tx, score: null, flagged: false, reasons: [] });
  if (rows.length < MIN_DEBITS) return rows.map(({ tx }) => unscored(tx));

  for (const { vector } of rows) {
    for (const name of without) vector[FEATURES.indexOf(name)] = 0;
  }
  const training = rows.slice(LEARNING_DEBITS).filter((r) => r.tx.fraudReview !== "confirmed");
  if (training.length < 2) return rows.map(({ tx }) => unscored(tx));
  const scoreOf = fitIsolationForest(training.map((r) => r.vector));

  return rows.map(({ tx, vector, facts }, i) => {
    if (i < LEARNING_DEBITS) return unscored(tx);
    const score = scoreOf(vector);
    if (score < threshold) return { tx, score, flagged: false, reasons: [] };

    const reasons = FEATURES.flatMap((code, f) => {
      if (vector[f] === 0 || !REASONS[code].applies(facts)) return [];
      const contribution = score - scoreOf(vector.with(f, 0));
      return contribution > 0 ? [{ code, text: REASONS[code].text(facts), contribution: round3(contribution) }] : [];
    }).sort((a, b) => b.contribution - a.contribution);

    return { tx, score, flagged: reasons.length > 0, reasons };
  });
};
