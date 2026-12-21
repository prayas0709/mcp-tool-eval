import test from "node:test";
import assert from "node:assert/strict";
import { buildIndex, route } from "../eval/router-lexical.js";
import { TOOLS } from "../server/index.js";

const tools = TOOLS;
const index = buildIndex(tools);

function decide(request) {
  return route(request, tools, index);
}

test("clear weather, currency, country and wiki requests pick their tool", () => {
  assert.equal(decide("What's the weather in Bengaluru tomorrow?").tool, "weather_forecast");
  assert.equal(decide("Convert 250 USD to INR").tool, "currency_convert");
  assert.equal(decide("What is the capital of Japan?").tool, "country_facts");
  assert.equal(decide("Who was Ada Lovelace?").tool, "wiki_summary");
});

test("air quality is separated from weather", () => {
  assert.equal(decide("What is the AQI in Delhi right now?").tool, "air_quality");
  assert.equal(decide("PM2.5 in Beijing today").tool, "air_quality");
});

test("arguments are extracted, including direction", () => {
  const conv = decide("Convert 500 USD to INR");
  assert.deepEqual({ amount: conv.args.amount, from: conv.args.from, to: conv.args.to }, { amount: 500, from: "USD", to: "INR" });
  const rev = decide("How many rupees do I get for 300 dollars?");
  assert.equal(rev.args.from, "USD");
  assert.equal(rev.args.to, "INR");
  const quake = decide("Earthquakes above magnitude 5 in the last 10 days");
  assert.equal(quake.args.min_magnitude, 5);
  assert.equal(quake.args.days, 10);
});

test("out-of-scope actions are refused", () => {
  assert.equal(decide("Book me a flight to Berlin").tool, null);
  assert.equal(decide("Send an email to my landlord").tool, null);
  assert.equal(decide("What's my bank balance?").tool, null);
});

test("missing required arguments cause a refusal, not a guess", () => {
  assert.equal(decide("Tell me the weather").tool, null);
  assert.equal(decide("Convert it to dollars").tool, null);
});

test("a forecast more than a week out is refused", () => {
  assert.equal(decide("What will the weather be in Delhi on 25 December 2027?").tool, null);
});

test("predictions and deictic references are refused", () => {
  assert.equal(decide("What will bitcoin be worth next month?").tool, null);
  assert.equal(decide("Summarise this document for me").tool, null);
});

test("two intents in one sentence are refused as ambiguous", () => {
  const r = decide("What's the temperature in Bengaluru and how bad is the air there?");
  assert.equal(r.tool, null);
  assert.match(r.reason, /^ambiguous:/);
});
