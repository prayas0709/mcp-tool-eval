// Pure scoring helpers, no I/O, so they can be unit tested on their own.

const CURRENCY_WORDS = {
  dollar: "USD", dollars: "USD", usd: "USD", buck: "USD", bucks: "USD",
  rupee: "INR", rupees: "INR", inr: "INR",
  euro: "EUR", euros: "EUR", eur: "EUR",
  pound: "GBP", pounds: "GBP", gbp: "GBP", sterling: "GBP",
  yen: "JPY", jpy: "JPY",
  yuan: "CNY", cny: "CNY", rmb: "CNY",
  franc: "CHF", francs: "CHF", chf: "CHF",
  aud: "AUD", cad: "CAD", sgd: "SGD", hkd: "HKD", nzd: "NZD", sek: "SEK", nok: "NOK", dkk: "DKK", zar: "ZAR", aed: "AED", sar: "SAR", brl: "BRL", mxn: "MXN",
};

export function normaliseValue(key, value) {
  if (value === null || value === undefined) return value;
  if (typeof value === "number") return value;
  const s = String(value).trim();
  if (key === "from" || key === "to" || key === "currency") {
    const lower = s.toLowerCase();
    if (CURRENCY_WORDS[lower]) return CURRENCY_WORDS[lower];
    return s.toUpperCase();
  }
  if (key === "location" || key === "country" || key === "coin" || key === "topic") {
    return s.toLowerCase().replace(/\s+/g, " ");
  }
  if (key === "days" || key === "limit" || key === "min_magnitude" || key === "amount") {
    const n = Number(s);
    return Number.isFinite(n) ? n : s;
  }
  return s.toLowerCase();
}

// Every expected key must be present and equal after normalisation. Extra keys are ignored:
// a case labels the arguments that matter, not every argument a router may fill in.
export function argsMatch(expected = {}, actual = {}) {
  for (const [key, want] of Object.entries(expected)) {
    const got = actual?.[key];
    if (got === undefined || got === null) return false;
    const a = normaliseValue(key, want);
    const b = normaliseValue(key, got);
    if (typeof a === "number" && typeof b === "number") {
      if (Math.abs(a - b) > 1e-9) return false;
    } else if (String(a) !== String(b)) {
      return false;
    }
  }
  return true;
}

// A case is a pass only when the right tool was chosen with the labelled arguments.
// Refusal cases pass when the router refused; a tool call on a refusal case is a miss.
export function scoreCase(entry, decision, run) {
  const expectedRefusal = entry.tool === "refuse";
  const refused = !decision?.tool;

  if (expectedRefusal) {
    return {
      selection: refused ? "correct_refusal" : "missed_refusal",
      args: refused ? "n/a" : "n/a",
      execution: "n/a",
      pass: refused,
    };
  }
  if (refused) {
    return { selection: "false_refusal", args: "n/a", execution: "n/a", pass: false };
  }
  const selection = decision.tool === entry.tool ? "correct" : "wrong_tool";
  const args = argsMatch(entry.args ?? {}, decision.args ?? {}) ? "match" : "mismatch";
  const execution = run?.ok ? "ok" : "error";
  return { selection, args, execution, pass: selection === "correct" && args === "match" && execution === "ok" };
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarise(rows) {
  const byCategory = {};
  for (const row of rows) {
    const c = (byCategory[row.category] ??= { total: 0, pass: 0 });
    c.total += 1;
    if (row.pass) c.pass += 1;
  }
  const toolRows = rows.filter((r) => r.expected !== "refuse");
  const refusalRows = rows.filter((r) => r.expected === "refuse");
  const latencies = rows.filter((r) => r.latency_ms != null).map((r) => r.latency_ms);
  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

  return {
    cases: rows.length,
    passed: rows.filter((r) => r.pass).length,
    accuracy_pct: pct(rows.filter((r) => r.pass).length, rows.length),
    tool_cases: toolRows.length,
    tool_selection_pct: pct(toolRows.filter((r) => r.selection === "correct").length, toolRows.length),
    args_pct: pct(
      toolRows.filter((r) => r.selection === "correct" && r.args === "match").length,
      toolRows.filter((r) => r.selection === "correct").length
    ),
    execution_pct: pct(
      toolRows.filter((r) => r.selection === "correct" && r.args === "match" && r.execution === "ok").length,
      toolRows.filter((r) => r.selection === "correct" && r.args === "match").length
    ),
    wrong_tool: toolRows.filter((r) => r.selection === "wrong_tool").length,
    false_refusals: toolRows.filter((r) => r.selection === "false_refusal").length,
    refusal_cases: refusalRows.length,
    correct_refusals: refusalRows.filter((r) => r.selection === "correct_refusal").length,
    missed_refusals: refusalRows.filter((r) => r.selection === "missed_refusal").length,
    latency_ms: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
    by_category: Object.fromEntries(
      Object.entries(byCategory).map(([k, v]) => [k, { ...v, pct: pct(v.pass, v.total) }])
    ),
  };
}
