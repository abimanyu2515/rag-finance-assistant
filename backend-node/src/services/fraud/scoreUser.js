import { findAllDebits, saveFraudScores } from "../../models/Transactions.js";
import { detectFraud } from "./detector.js";

/**
 * Scores all of a user's debits again and saves the result. It has to be all of
 * them: new rows change what is normal for the others. Rows the user already
 * reviewed keep their status and reasons.
 *
 * @returns {Promise<string[]>} ids of the alerts waiting for review
 */
export const scoreUser = async (userId) => {
  const results = detectFraud(await findAllDebits(userId));
  await saveFraudScores(userId, results.map(({ tx, score, flagged, reasons }) => ({
    id: tx._id,
    score,
    reasons: flagged ? reasons : null,
  })));
  return results.filter((r) => r.flagged && !r.tx.fraudReview).map((r) => r.tx._id);
};
