/**
 * Isolation Forest (Liu, Ting & Zhou, 2008), no dependencies.
 *
 * Each tree splits a random sample on random features at random values. Unusual
 * points end up alone after few splits, so a short average path means a high score.
 * eval/compare_sklearn.py checks the scores against scikit-learn.
 */

// mulberry32, a tiny seeded PRNG: the same data always gives the same scores
export const makeRng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// Average path length of an unsuccessful search in a binary tree of n points
const averagePath = (n) => {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649015329) - (2 * (n - 1)) / n;
};

const sample = (rows, size, rng) => {
  const copy = [...rows];
  for (let i = 0; i < size; i++) {
    const j = i + Math.floor(rng() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, size);
};

const buildTree = (rows, depth, maxDepth, rng) => {
  if (rows.length <= 1 || depth >= maxDepth) return { size: rows.length };

  const splittable = [];
  for (let f = 0; f < rows[0].length; f++) {
    let min = Infinity;
    let max = -Infinity;
    for (const row of rows) {
      if (row[f] < min) min = row[f];
      if (row[f] > max) max = row[f];
    }
    if (max > min) splittable.push({ f, min, max });
  }
  if (splittable.length === 0) return { size: rows.length }; // all identical

  const { f, min, max } = splittable[Math.floor(rng() * splittable.length)];
  const value = min + rng() * (max - min);
  return {
    feature: f,
    value,
    left: buildTree(rows.filter((r) => r[f] <= value), depth + 1, maxDepth, rng),
    right: buildTree(rows.filter((r) => r[f] > value), depth + 1, maxDepth, rng),
  };
};

const pathLength = (tree, row) => {
  let node = tree;
  let depth = 0;
  while (node.feature !== undefined) {
    node = row[node.feature] <= node.value ? node.left : node.right;
    depth++;
  }
  return depth + averagePath(node.size);
};

/**
 * @param {number[][]} rows - one numeric feature vector per observation
 * @returns {(row: number[]) => number} scorer: 0 to 1, higher = more unusual
 */
export const fitIsolationForest = (rows, { trees = 100, sampleSize = 256, seed = 42 } = {}) => {
  if (rows.length < 2) throw new Error("Isolation Forest needs at least 2 rows");
  const rng = makeRng(seed);
  const size = Math.min(sampleSize, rows.length);
  const maxDepth = Math.ceil(Math.log2(size));
  const forest = Array.from({ length: trees }, () => buildTree(sample(rows, size, rng), 0, maxDepth, rng));
  const norm = averagePath(size);

  return (row) => {
    const mean = forest.reduce((sum, tree) => sum + pathLength(tree, row), 0) / trees;
    return 2 ** (-mean / norm);
  };
};
