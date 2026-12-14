import { findTransactionsByFilters } from "../models/Transactions.js";
import {
  ToolArgError, parseDate, checkRange, startOfDay, endOfDay, oneOf, clampInt, optNumber, optText,
} from "../utils/toolArgs.js";

const PAGE_SIZE = 20;
const MAX_IDS = 50;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const parseIds = (value) => {
  if (value == null) return null;
  const ids = String(value).split(",");
  if (ids.length > MAX_IDS || !ids.every((id) => UUID_RE.test(id))) {
    throw new ToolArgError(`ids must be 1 to ${MAX_IDS} transaction ids`);
  }
  return ids;
};

/**
 * The transactions behind one figure in a chat answer. `query` is the `query`
 * object a tool saved in its evidence (utils/financeTools.js), plus `offset`.
 * Throws ToolArgError on bad values.
 *
 * @returns {Promise<{transactions: object[], count: number}>}
 */
export const findEvidenceTransactions = async (userId, query) => {
  const from = parseDate(query.from, "from");
  const to = parseDate(query.to, "to");
  checkRange(from, to);

  const groupBy = oneOf(query.group_by, ["category", "merchant"], "group_by", null);
  if (groupBy && (typeof query.group_key !== "string" || !query.group_key)) {
    throw new ToolArgError("group_key is required with group_by");
  }

  const { rows, count } = await findTransactionsByFilters(userId, {
    start: startOfDay(from),
    end: endOfDay(to),
    type: oneOf(query.type, ["debit", "credit"], "type", null),
    category: optText(query.category, "category"),
    merchant: optText(query.merchant, "merchant"),
    minAmount: optNumber(query.min_amount, "min_amount"),
    maxAmount: optNumber(query.max_amount, "max_amount"),
    suspiciousOnly: String(query.suspicious_only) === "true",
    groupBy,
    groupKey: query.group_key,
    ids: parseIds(query.ids),
    sort: oneOf(query.sort, ["newest", "oldest", "largest", "smallest"], "sort", "newest"),
    limit: PAGE_SIZE,
    offset: clampInt(query.offset, 0, 1_000_000, 0),
  });
  return { transactions: rows, count };
};
