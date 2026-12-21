import test from "node:test";
import assert from "node:assert/strict";
import { argsMatch, normaliseValue, scoreCase, summarise } from "../eval/score.js";

test("arguments match on the labelled subset only", () => {
  assert.ok(argsMatch({ location: "Bengaluru" }, { location: "bengaluru", days: 3 }));
  assert.ok(argsMatch({ amount: 500, from: "USD", to: "INR" }, { amount: "500", from: "usd", to: "INR" }));
  assert.ok(!argsMatch({ from: "USD", to: "INR" }, { from: "INR", to: "USD" }));
  assert.ok(!argsMatch({ location: "Delhi" }, {}));
});

test("currency words normalise to ISO codes", () => {
  assert.equal(normaliseValue("from", "rupees"), "INR");
  assert.equal(normaliseValue("to", "eur"), "EUR");
  assert.equal(normaliseValue("currency", "gbp"), "GBP");
});

test("a correct tool with wrong arguments does not pass", () => {
  const entry = { tool: "currency_convert", args: { amount: 100, from: "USD", to: "INR" } };
  const scored = scoreCase(entry, { tool: "currency_convert", args: { amount: 100, from: "USD", to: "EUR" } }, { ok: true });
  assert.equal(scored.selection, "correct");
  assert.equal(scored.args, "mismatch");
  assert.equal(scored.pass, false);
});

test("refusal cases pass only when the router refuses", () => {
  const entry = { tool: "refuse", args: {} };
  assert.equal(scoreCase(entry, { tool: null, args: {} }, null).pass, true);
  const missed = scoreCase(entry, { tool: "wiki_summary", args: { topic: "x" } }, { ok: true });
  assert.equal(missed.selection, "missed_refusal");
  assert.equal(missed.pass, false);
});

test("a false refusal on a tool case fails", () => {
  const scored = scoreCase({ tool: "air_quality", args: { location: "Delhi" } }, { tool: null, args: {} }, null);
  assert.equal(scored.selection, "false_refusal");
  assert.equal(scored.pass, false);
});

test("a tool call that errors does not pass", () => {
  const scored = scoreCase(
    { tool: "weather_forecast", args: { location: "Oslo" } },
    { tool: "weather_forecast", args: { location: "Oslo" } },
    { ok: false }
  );
  assert.equal(scored.execution, "error");
  assert.equal(scored.pass, false);
});

test("summarise counts categories and refusals", () => {
  const rows = [
    { category: "direct", expected: "weather_forecast", selection: "correct", args: "match", execution: "ok", pass: true, latency_ms: 100 },
    { category: "direct", expected: "weather_forecast", selection: "wrong_tool", args: "match", execution: "ok", pass: false, latency_ms: 200 },
    { category: "refusal", expected: "refuse", selection: "correct_refusal", args: "n/a", execution: "n/a", pass: true, latency_ms: null },
    { category: "refusal", expected: "refuse", selection: "missed_refusal", args: "n/a", execution: "n/a", pass: false, latency_ms: 50 },
  ];
  const s = summarise(rows);
  assert.equal(s.cases, 4);
  assert.equal(s.passed, 2);
  assert.equal(s.accuracy_pct, 50);
  assert.equal(s.correct_refusals, 1);
  assert.equal(s.missed_refusals, 1);
  assert.equal(s.wrong_tool, 1);
  assert.equal(s.by_category.direct.pct, 50);
});
