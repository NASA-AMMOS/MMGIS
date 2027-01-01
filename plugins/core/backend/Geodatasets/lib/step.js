/**
 * Stepping from one geodataset feature to the next, for POST /search `offset`.
 */

const collator = new Intl.Collator("en");

// Numbers, then everything else as text, then missing values.
// Must order the same as compareValues in
// src/essence/Basics/UserInterface_/components/Description/featureStepping.js,
// which orders the features loaded in the browser.
function compareValues(a, b) {
  if (a == null || b == null) return (a == null) - (b == null);
  const aIsNumber = typeof a === "number";
  const bIsNumber = typeof b === "number";
  if (aIsNumber && bIsNumber) return a - b;
  if (aIsNumber !== bIsNumber) return aIsNumber ? -1 : 1;
  return collator.compare(String(a), String(b));
}

/**
 * Finds the feature a step lands on. Ties, and the default order, are newest id
 * first: the order GET /get returns features in.
 *
 * @param {{id: number, value: any, allowed: boolean}[]} rows allowed is false
 *   only for the starting feature, when it's outside of the restrictions
 * @param {number} id starting feature
 * @param {number|"first"|"last"} offset
 * @returns {number|null} id, null if there's nowhere to go
 */
function findStepId(rows, id, offset) {
  const order = [...rows].sort(
    (a, b) => compareValues(a.value, b.value) || b.id - a.id
  );
  if (offset === "first" || offset === "last") {
    const allowed = order.filter((r) => r.allowed);
    return allowed[offset === "first" ? 0 : allowed.length - 1]?.id ?? null;
  }
  const at = order.findIndex((r) => r.id === id);
  if (at === -1) return null;
  const step = order[at + offset];
  return step?.allowed ? step.id : null;
}

module.exports = { compareValues, findStepId };
