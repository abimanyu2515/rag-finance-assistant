/**
 * Turns debits into feature vectors that say how unusual each one is for this
 * user. Every row is compared only with EARLIER rows, so a score never uses
 * information from the future.
 *
 * 0 always means "normal" for a feature. The detector relies on that to explain
 * a score by resetting one feature at a time.
 */
export const FEATURES = ["amount", "time", "new_merchant", "frequency", "repeat", "small_burst"];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const IST_OFFSET = 5.5 * HOUR;
const MIN_CATEGORY_HISTORY = 5;
const REPEAT_WINDOW = 10 * MINUTE;
const BURST_WINDOW = 30 * MINUTE;
// "Small" means among this user's smallest 20% of earlier debits, not a fixed rupee amount.
const SMALL_QUANTILE = 0.2;

export const istHour = (ms) => new Date(ms + IST_OFFSET).getUTCHours();

// Plaid often sends a date without a time, which is stored as exactly 00:00 UTC.
const isDateOnly = (ms) => ms % DAY === 0;

const insertSorted = (list, value) => {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, value);
};

const sortedMedian = (s) => {
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * @param {object[]} debits - { amount, category, merchant, timestamp, fraudReview }
 * @param {{ hourOf?: (ms: number) => number, dateOnly?: (ms: number) => boolean }} [options]
 * @returns {Array<{ tx: object, vector: number[], facts: object }>} oldest first;
 *   `facts` holds the plain values behind each feature, for the reason texts
 */
export const buildFeatures = (debits, { hourOf = istHour, dateOnly = isDateOnly } = {}) => {
  const ordered = debits
    .map((tx) => ({ tx, ms: new Date(tx.timestamp).getTime() }))
    .sort((a, b) => a.ms - b.ms);

  const allAmounts = [];
  const byCategory = new Map(); // category → sorted amounts
  const maxPaid = new Map(); // merchant → largest earlier payment
  const firstPaid = new Map(); // merchant → time of the first payment
  const hours = new Array(24).fill(0);
  let timed = 0;
  let recent = []; // timed rows of the last hour

  return ordered.map(({ tx, ms }) => {
    const category = tx.category || "Uncategorized";
    const merchant = (tx.merchant || "").trim().toLowerCase();
    const hasTime = !dateOnly(ms);

    // Amount: against the category's usual, unless this merchant was already paid as much
    const own = byCategory.get(category) ?? [];
    const useCategory = own.length >= MIN_CATEGORY_HISTORY;
    const history = useCategory ? own : allAmounts;
    const usual = history.length ? sortedMedian(history) : tx.amount;
    const paidBefore = maxPaid.get(merchant);
    const ratio = Math.max(1, Math.min(tx.amount / usual, paidBefore ? tx.amount / paidBefore : Infinity));

    // Time: share of earlier debits within an hour of this one, against an even spread
    const hour = hasTime ? hourOf(ms) : null;
    let hourShare = null;
    if (hasTime) {
      const near = hours[(hour + 23) % 24] + hours[hour] + hours[(hour + 1) % 24];
      hourShare = (near + 1) / (timed + 8); // 8 three-hour windows, so no history = 1/8
    }

    recent = recent.filter((r) => ms - r.ms <= HOUR);
    const inLastHour = hasTime ? recent.length + 1 : 1; // including this one
    const twin = hasTime && merchant
      ? recent.findLast((r) => r.merchant === merchant && r.amount === tx.amount && ms - r.ms <= REPEAT_WINDOW)
      : undefined;
    const newMerchant = Boolean(merchant) && ms - (firstPaid.get(merchant) ?? ms) < DAY; // still new for a day

    // Small burst (card testing): earlier small charges at the same merchant in the last 30 minutes
    const small = allAmounts.length > 0 && tx.amount <= allAmounts[Math.floor(allAmounts.length * SMALL_QUANTILE)];
    const burst = hasTime && small && merchant ? recent.filter((r) => r.small && r.merchant === merchant && ms - r.ms <= BURST_WINDOW) : [];

    const row = {
      tx,
      vector: [
        Math.log(ratio),
        hasTime ? Math.max(0, Math.log(0.125 / hourShare)) : 0,
        newMerchant ? 1 : 0,
        Math.log(inLastHour),
        twin ? 1 : 0,
        Math.log(1 + burst.length),
      ],
      facts: {
        ratio, category: useCategory ? category : null, hour, hourShare, newMerchant, inLastHour,
        repeatMinutes: twin ? Math.max(1, Math.round((ms - twin.ms) / MINUTE)) : null,
        burstCount: burst.length ? burst.length + 1 : null, // including this one
        burstMinutes: burst.length ? Math.max(1, Math.round((ms - burst[0].ms) / MINUTE)) : null,
      },
    };

    // Confirmed fraud says nothing about this user's habits, but it does count
    // towards bursts and repeats.
    if (hasTime) recent.push({ ms, merchant, amount: tx.amount, small });
    if (tx.fraudReview !== "confirmed") {
      insertSorted(allAmounts, tx.amount);
      if (!byCategory.has(category)) byCategory.set(category, []);
      insertSorted(byCategory.get(category), tx.amount);
      if (merchant) {
        maxPaid.set(merchant, Math.max(paidBefore ?? 0, tx.amount));
        if (!firstPaid.has(merchant)) firstPaid.set(merchant, ms);
      }
      if (hasTime) {
        hours[hour]++;
        timed++;
      }
    }
    return row;
  });
};
