import { makeRng } from "./fraud/isolationForest.js";
import { seriesKey } from "./cashflow/recurring.js";

/**
 * Synthetic INR transaction generator for demo accounts.
 *
 * Deterministic for a given (persona, months, seed, day it is run), so the
 * same "Load demo data" click twice produces the same external_ids and the
 * second import is a no-op.
 *
 * `isFraud` / `fraudType` are the ground truth for src/scripts/evalFraud.js, and
 * `isRecurring` / `recurringKey` for src/scripts/evalForecast.js. The import
 * ignores them: the app only shows what its detectors find.
 */

const VARIABLE_POOLS = {
  Food: {
    merchants: ["Swiggy", "Zomato", "Domino's Pizza", "Chai Point", "Starbucks", "Haldiram's", "Local Dhaba"],
    range: [120, 900],
  },
  Groceries: {
    merchants: ["BigBasket", "Blinkit", "Zepto", "DMart", "Reliance Fresh", "More Supermarket"],
    range: [250, 3200],
  },
  Transport: {
    merchants: ["Uber", "Ola", "Rapido", "Namma Metro", "IRCTC", "Indian Oil Petrol Pump"],
    range: [60, 1800],
  },
  Shopping: {
    merchants: ["Amazon", "Flipkart", "Myntra", "Ajio", "Decathlon", "Croma"],
    range: [400, 6000],
  },
  Health: {
    merchants: ["Apollo Pharmacy", "PharmEasy", "1mg", "Cult.fit"],
    range: [150, 2500],
  },
  Entertainment: {
    merchants: ["BookMyShow", "PVR Cinemas", "Steam India", "Spotify"],
    range: [150, 1500],
  },
};

const PERSONAS = {
  student: {
    dailyRate: 1.1,
    spendScale: 0.35, // variable-spend amounts relative to the base pools
    weights: { Food: 40, Groceries: 10, Transport: 25, Shopping: 12, Health: 3, Entertainment: 10 },
    recurring: [
      { day: 1, type: "credit", merchant: "Parents (UPI Transfer)", category: "Income", amount: [18000, 20000] },
      { day: 2, type: "debit", merchant: "Sunshine PG Accommodation", category: "Rent", amount: [6500, 6500] },
      { day: 5, type: "debit", merchant: "Jio Prepaid Recharge", category: "Bills", amount: [299, 299] },
      { day: 12, type: "debit", merchant: "Spotify Premium", category: "Subscriptions", amount: [119, 119] },
    ],
  },
  young_professional: {
    dailyRate: 1.7,
    spendScale: 0.9,
    weights: { Food: 30, Groceries: 18, Transport: 20, Shopping: 18, Health: 6, Entertainment: 8 },
    recurring: [
      { day: 1, type: "credit", merchant: "Acme Technologies Pvt Ltd (Salary)", category: "Income", amount: [85000, 85000] },
      { day: 3, type: "debit", merchant: "Rent - Landlord (NEFT)", category: "Rent", amount: [22000, 22000] },
      { day: 6, type: "debit", merchant: "Airtel Postpaid", category: "Bills", amount: [599, 599] },
      { day: 8, type: "debit", merchant: "BESCOM Electricity", category: "Bills", amount: [1100, 2300] },
      { day: 7, type: "debit", merchant: "Zerodha Coin SIP", category: "Investments", amount: [10000, 10000] },
      { day: 15, type: "debit", merchant: "Netflix", category: "Subscriptions", amount: [649, 649] },
    ],
  },
  family: {
    dailyRate: 2.2,
    spendScale: 1,
    weights: { Food: 18, Groceries: 34, Transport: 18, Shopping: 16, Health: 9, Entertainment: 5 },
    recurring: [
      { day: 1, type: "credit", merchant: "Infosys Ltd (Salary)", category: "Income", amount: [140000, 140000] },
      { day: 5, type: "debit", merchant: "HDFC Home Loan EMI", category: "Loan EMI", amount: [35500, 35500] },
      { day: 10, type: "debit", merchant: "Delhi Public School Fees", category: "Education", amount: [8200, 8200] },
      { day: 8, type: "debit", merchant: "Tata Power Electricity", category: "Bills", amount: [2500, 4600] },
      { day: 6, type: "debit", merchant: "JioFiber Broadband", category: "Bills", amount: [999, 999] },
      { day: 15, type: "debit", merchant: "Netflix", category: "Subscriptions", amount: [649, 649] },
      { day: 20, type: "debit", merchant: "LIC Premium", category: "Insurance", amount: [4200, 4200] },
    ],
  },
};

export const DEMO_PERSONAS = Object.keys(PERSONAS);

const monthlyIncomeOf = (profile) => profile.recurring.find((r) => r.category === "Income").amount[0];

/** Starting bank balance saved with a demo load: 1.5 × the persona's monthly income. */
export const demoStartingBalance = (persona) => {
  const profile = PERSONAS[persona];
  if (!profile) throw new Error(`Unknown persona "${persona}". Use one of: ${DEMO_PERSONAS.join(", ")}`);
  return 1.5 * monthlyIncomeOf(profile);
};

const UNKNOWN_MERCHANTS = ["QPAY*XZ8812", "UNKNWN MERCHANT 4471", "GiftCardHub Online", "FASTCASH*TRF 0093"];
const FOREIGN_MERCHANTS = ["AliExpress (USD)", "Booking.com (EUR)", "Shein Global (USD)", "Unknown Merchant Lagos (USD)"];
const TESTING_MERCHANTS = ["WEBPAY*TEST 220", "DGTL*SVC 7781", "PAYU*9931X", "MICROPAY 5520"];

// Genuine one-off merchants, so "never paid before" is not a giveaway for fraud.
const LOCAL_SHOPS = {
  Food: ["Anand Bhavan", "Cafe Mondegar", "Biryani Blues", "The Dosa House", "Corner House Ice Cream", "Theobroma"],
  Groceries: ["Sri Lakshmi Stores", "Nature's Basket", "Green Valley Fruits", "Annapurna Provisions"],
  Shopping: ["Sapna Book House", "Lifestyle", "Westside", "Bata", "Titan World", "Fabindia"],
  Health: ["Dr. Rao Dental Clinic", "Lenskart", "MedPlus", "Vijaya Diagnostics"],
  Transport: ["Shell Petrol Pump", "RedBus", "FASTag Recharge", "Bounce"],
  Entertainment: ["Wonderla", "INOX", "Smaaash", "Comedy Club"],
};
const BIG_PURCHASES = [["Croma", "Shopping"], ["Amazon", "Shopping"], ["IRCTC", "Transport"], ["Reliance Digital", "Shopping"], ["MakeMyTrip", "Transport"]];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const IST_OFFSET = 330 * MINUTE;

/** @param {{ persona?: string, months?: number, seed?: number, now?: Date }} [options] */
export const generateDemoTransactions = ({ persona = "young_professional", months = 6, seed = 42, now = new Date() } = {}) => {
  const profile = PERSONAS[persona];
  if (!profile) throw new Error(`Unknown persona "${persona}". Use one of: ${DEMO_PERSONAS.join(", ")}`);
  months = Math.min(Math.max(Math.round(Number(months) || 6), 1), 12);

  const rng = makeRng(seed);
  const between = (min, max) => min + rng() * (max - min);
  const int = (min, max) => Math.floor(between(min, max + 1));
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const roundAmt = (n) => (n >= 1000 ? Math.round(n) : Math.round(n * 100) / 100);

  const monthlyIncome = monthlyIncomeOf(profile);
  const categories = Object.entries(profile.weights);
  const totalWeight = categories.reduce((s, [, w]) => s + w, 0);
  const pickCategory = () => {
    let r = rng() * totalWeight;
    for (const [cat, w] of categories) if ((r -= w) < 0) return cat;
    return categories[0][0];
  };

  // Days are Indian calendar days whatever the server's time zone: the UTC fields
  // of `day` hold the IST date, and at() turns them into the real instant.
  const today = new Date(now.getTime() + IST_OFFSET);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months + 1, 1));
  const at = (day, hour, minute = int(0, 59)) =>
    new Date(day.getTime() + (hour * 60 + minute) * MINUTE + int(0, 59) * 1000 - IST_OFFSET);

  const txs = [];
  const add = (type, merchant, category, amount, timestamp, recurring = false) =>
    txs.push({
      type, merchant, category, amount: roundAmt(amount), timestamp, isFraud: false,
      isRecurring: recurring, recurringKey: recurring ? seriesKey(type, merchant) : null,
    });

  for (let day = start; day <= today; day = new Date(day.getTime() + DAY)) {
    const monthIndex = (day.getUTCFullYear() - start.getUTCFullYear()) * 12 + day.getUTCMonth() - start.getUTCMonth();
    const drift = 1 + 0.03 * monthIndex; // spending creeps up slowly

    for (const r of profile.recurring) {
      if (day.getUTCDate() === r.day) add(r.type, r.merchant, r.category, between(r.amount[0], r.amount[1]), at(day, int(9, 11)), true);
    }

    const weekend = day.getUTCDay() === 0 || day.getUTCDay() === 6;
    const count = Math.floor(profile.dailyRate * (weekend ? 1.4 : 1) + rng());
    for (let i = 0; i < count; i++) {
      const category = pickCategory();
      const pool = VARIABLE_POOLS[category];
      // skew toward the low end of the range: most purchases are small
      const amount = pool.range[0] + Math.pow(rng(), 2) * (pool.range[1] - pool.range[0]);
      const merchant = rng() < 0.05 ? pick(LOCAL_SHOPS[category]) : pick(pool.merchants);
      const lateNight = (category === "Food" || category === "Transport") && rng() < 0.06;
      add("debit", merchant, category, amount * profile.spendScale * drift, at(day, lateNight ? pick([23, 24, 25]) : int(8, 22)));
    }

    // a genuine big purchase (phone, flights) every couple of months
    if (rng() < 0.015) {
      const [merchant, category] = pick(BIG_PURCHASES);
      add("debit", merchant, category, between(0.1, 0.3) * monthlyIncome, at(day, int(10, 21)));
    }

    // occasional refunds / cashback
    if (rng() < 0.03) {
      add("credit", pick(["Amazon Refund", "Flipkart Refund", "CRED Cashback", "Paytm Cashback"]), "Refunds", between(50, 2500), at(day, 12));
    }
  }

  // Inject fraud events, about 1.5% of rows and at least one of each kind.
  // Sizes scale with income so a student's fraud isn't a family's salary.
  const debits = txs.filter((t) => t.type === "debit" && t.category !== "Rent");
  const dayOf = (t) => new Date(Math.floor((t.timestamp.getTime() + IST_OFFSET) / DAY) * DAY);
  const addFraud = (fraudType, merchant, category, amount, timestamp) =>
    txs.push({ type: "debit", merchant, category, amount: roundAmt(amount), timestamp, isFraud: true, fraudType, isRecurring: false, recurringKey: null });

  const kinds = [
    // large payment to an unknown merchant in the middle of the night
    (base) => addFraud("night_theft", pick(UNKNOWN_MERCHANTS), "Shopping", between(0.3, 0.7) * monthlyIncome, at(dayOf(base), int(2, 4))),
    // the same charge again a few minutes later
    (base) => addFraud("double_charge", base.merchant, base.category, base.amount, new Date(base.timestamp.getTime() + int(2, 5) * MINUTE)),
    // foreign purchase during the day
    (base) => addFraud("foreign", pick(FOREIGN_MERCHANTS), "Shopping", between(0.1, 0.3) * monthlyIncome, new Date(base.timestamp)),
    // a stolen card being tested with several tiny charges
    (base) => {
      const merchant = pick(TESTING_MERCHANTS);
      let t = at(dayOf(base), int(9, 22)).getTime();
      for (let n = int(3, 5); n > 0; n--) {
        addFraud("card_testing", merchant, "Shopping", between(1, 99), new Date(t));
        t += int(1, 6) * MINUTE;
      }
    },
    // hijacked account: a merchant the user knows, but more than usual and at night
    (base) => {
      const merchant = pick(VARIABLE_POOLS.Shopping.merchants);
      addFraud("account_takeover", merchant, "Shopping", between(0.08, 0.2) * monthlyIncome, at(dayOf(base), int(1, 4)));
    },
  ];
  const events = Math.max(kinds.length, Math.round(txs.length * 0.015));
  for (let i = 0; i < events; i++) kinds[i % kinds.length](pick(debits));

  return txs
    .filter((t) => t.timestamp <= now)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((t, index) => ({
      ...t,
      name: t.merchant,
      timestamp: t.timestamp.toISOString(),
      externalId: `demo-${persona}-${seed}-${index}`,
    }));
};
