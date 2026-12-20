import assert from "node:assert/strict";
import { test } from "node:test";
import { detectFraud, LEARNING_DEBITS, MIN_DEBITS } from "./detector.js";
import { FEATURES, buildFeatures } from "./features.js";
import { fitIsolationForest, makeRng } from "./isolationForest.js";

const DAY = 86_400_000;
const START = Date.parse("2026-01-01T00:00:00+05:30");

// Day n at an IST time
const at = (day, hour, minute = 0) => new Date(START + day * DAY + (hour * 60 + minute) * 60_000).toISOString();
const debit = (day, hour, fields = {}) =>
  ({ type: "debit", amount: 200, category: "Food", merchant: "Swiggy", timestamp: at(day, hour), ...fields });

// 100 ordinary daytime meals at two merchants
const habits = () => {
  const rng = makeRng(1);
  return Array.from({ length: 100 }, (_, i) =>
    debit(i, 10 + Math.floor(rng() * 10), { amount: 150 + Math.round(rng() * 100), merchant: rng() < 0.5 ? "Swiggy" : "Zomato" }));
};
const feature = (row, name) => row.vector[FEATURES.indexOf(name)];

test("forest: an outlier scores higher than the crowd, and runs repeat", () => {
  const rng = makeRng(7);
  const rows = Array.from({ length: 300 }, () => [rng(), rng()]);
  const score = fitIsolationForest([...rows, [10, 10]]);
  assert.ok(score([10, 10]) > 0.7);
  assert.ok(score([0.5, 0.5]) < 0.5);
  assert.equal(fitIsolationForest(rows)([3, 3]), fitIsolationForest(rows)([3, 3]));
});

test("a large night payment to a new merchant is flagged with all three reasons", () => {
  const odd = debit(100, 2, { amount: 1200, merchant: "QPAY*XZ" });
  const result = detectFraud([...habits(), odd]).find((r) => r.tx === odd);
  assert.ok(result.flagged);
  assert.deepEqual(result.reasons.map((r) => r.code).sort(), ["amount", "new_merchant", "time"]);
  const texts = result.reasons.map((r) => r.text).join(" | ");
  assert.match(texts, /× your usual Food spend/);
  assert.match(texts, /at 2 AM/);
  assert.match(texts, /new merchant/);
});

test("features only use earlier rows", () => {
  const base = habits();
  const before = buildFeatures(base).map((r) => r.vector);
  const after = buildFeatures([...base, debit(200, 3, { amount: 90000, merchant: "Later" })]).map((r) => r.vector);
  assert.deepEqual(after.slice(0, base.length), before);
});

test("monthly rent is normal after the first payment", () => {
  const rent = [5, 35, 65, 95].map((day) => debit(day, 10, { amount: 22000, category: "Rent", merchant: "Landlord" }));
  const rows = buildFeatures([...habits(), ...rent]).filter((r) => rent.includes(r.tx));
  assert.ok(feature(rows[0], "amount") > 0);
  for (const row of rows.slice(1)) assert.equal(feature(row, "amount"), 0);
  assert.ok(detectFraud([...habits(), ...rent]).every((r) => !r.flagged || r.tx === rent[0]));
});

test("date-only rows get no time, frequency or repeat signal", () => {
  const dateOnly = [1, 2, 3].map(() => debit(0, 0, { timestamp: "2026-04-20T00:00:00.000Z" }));
  for (const row of buildFeatures([...habits(), ...dateOnly]).filter((r) => dateOnly.includes(r.tx))) {
    for (const name of ["time", "frequency", "repeat", "small_burst"]) assert.equal(feature(row, name), 0);
  }
});

test("a repeated charge is recognised", () => {
  const twins = [debit(100, 13), debit(100, 13, { timestamp: at(100, 13, 3) })];
  const row = buildFeatures([...habits(), ...twins]).at(-1);
  assert.equal(feature(row, "repeat"), 1);
  assert.equal(row.facts.repeatMinutes, 3);
});

test("a merchant confirmed as fraud still counts as new next time", () => {
  const first = debit(100, 13, { merchant: "QPAY" });
  const next = debit(105, 13, { merchant: "QPAY" });
  const isNew = (fraudReview) => feature(buildFeatures([...habits(), { ...first, fraudReview }, next]).at(-1), "new_merchant");
  assert.equal(isNew(null), 0);
  assert.equal(isNew("confirmed"), 1);
});

test("nothing is flagged while learning, and credits are ignored", () => {
  const few = [...habits().slice(0, MIN_DEBITS - 2), debit(99, 3, { amount: 90000, merchant: "X" })];
  assert.ok(detectFraud(few).every((r) => r.score === null && !r.flagged));
  const rows = detectFraud([...habits(), { ...debit(5, 3), type: "credit" }]);
  assert.equal(rows.length, 100);
  assert.ok(rows.slice(0, LEARNING_DEBITS).every((r) => r.score === null));
});

test("a burst of small charges at one merchant is card testing", () => {
  const probe = [0, 2, 5, 9].map((minute, i) =>
    debit(100, 14, { amount: 10 + i, merchant: "MICROPAY", timestamp: at(100, 14, minute) }));
  const rows = buildFeatures([...habits(), ...probe]).filter((r) => probe.includes(r.tx));
  assert.equal(feature(rows[0], "small_burst"), 0); // nothing earlier to compare with
  assert.equal(rows[3].facts.burstCount, 4);
  assert.equal(rows[3].facts.burstMinutes, 9);
  const last = detectFraud([...habits(), ...probe]).find((r) => r.tx === probe[3]);
  assert.ok(last.flagged);
  assert.ok(last.reasons.some((r) => r.code === "small_burst"));
});

test("two ordinary-sized charges at one merchant are not a small burst", () => {
  const meals = [debit(100, 13, { amount: 240 }), debit(100, 13, { amount: 250, timestamp: at(100, 13, 15) })];
  const row = buildFeatures([...habits(), ...meals]).at(-1);
  assert.equal(feature(row, "small_burst"), 0);
});
