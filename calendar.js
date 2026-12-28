// Personal reading year: 1 Sep – 31 Aug. Year 25 = 1 Sep 2026 – 31 Aug 2027.
// Used by build.js (Node) and admin.js (browser). Book dates stay normal dates; only the grouping changes.
const OFFSET = 2001; // year N starts on 1 Sep of calendar year N + 2001

// 'YYYY-MM-DD' -> reading year number
export function yearOf(date) {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  return (m >= 9 ? y : y - 1) - OFFSET;
}

export const yearRange = (n) => [`${n + OFFSET}-09-01`, `${n + OFFSET + 1}-08-31`];

export const today = () => new Date().toISOString().slice(0, 10);
