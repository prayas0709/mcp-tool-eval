# mcp-tool-eval

A working MCP server with seven real tools, a 102-case tool-selection dataset, and an eval harness
that routes every case and then actually calls the chosen tool over MCP. One command reproduces
every number below.

The point is the gap between "the model picked a tool" and "the call worked". Most tool-use evals
stop at the first. This one runs the call, so a wrong argument, a bad slug or a tool that errors
counts against the score the same way a wrong choice does.

Live results page: **https://prayas0709.github.io/mcp-tool-eval/**

## What is here

- **A real MCP server** (`server/`) built on the official `@modelcontextprotocol/sdk`, speaking MCP over stdio,
  exposing seven tools that each call a public API with no key:
  weather forecast (Open-Meteo), air quality (Open-Meteo), currency conversion (Frankfurter, ECB rates),
  crypto spot price (Coinbase), country facts (World Bank), recent earthquakes (USGS), Wikipedia summary.
- **A labelled dataset** (`eval/dataset.jsonl`): 102 requests, each labelled with the tool that should be
  called, the arguments that matter, and a category. 22 of them should be refused.
- **A harness** (`eval/run.js`): routes each request, calls the chosen tool through a real MCP client, and
  scores selection, arguments, execution and refusals separately.
- **A baseline router** (`eval/router-lexical.js`): keyword cues plus BM25 over the tool descriptions, with
  rule-based argument extraction. Deterministic, no model, no network of its own.
- **A model adapter** (`eval/router-openai.js`): the same harness against any OpenAI-compatible endpoint with
  tool calling, so a real model can be measured on the same cases.

## Measured results

Run on 2026-12-21 (Node 22.23.5), lexical baseline, all 102 cases, every tool call executed against the live APIs:

| metric | value |
| --- | --- |
| cases passed | 96 / 102 (94.1%) |
| tool selection | 95% of 80 tool cases (3 wrong, 1 false refusal) |
| arguments correct | 97.4% of correct selections |
| call succeeded | 100% of correct selection + args |
| refusals | 22 / 22 correct, 0 missed |
| latency | p50 75 ms, p95 1342 ms (includes the public API call) |

By category:

| category | passed | total |
| --- | --- | --- |
| direct | 50 | 50 |
| args | 8 | 8 |
| refusal | 22 | 22 |
| paraphrase | 12 | 14 |
| near-miss | 4 | 8 |

### Read these numbers with the caveats attached

The 94.1% is a **baseline** number, not a model's, and it is flattering in three specific ways:

1. **The dataset and the router were written by the same person.** The direct slice uses the vocabulary of
   the tool descriptions, and the baseline's cue lists were written from those same descriptions, then
   iterated against this dataset. A number produced that way is optimistic by construction.
2. **The near-miss slice is the honest one.** It sits at 4/8. Those are the requests where two tools are
   genuinely close ("bitcoin worth in rupees compared to the dollar rate", "which country is Tokyo the
   capital of"), and the baseline gets half of them wrong.
3. **The paraphrase slice avoids the description's words on purpose** and lands at 12/14. It is the better
   indicator of how the approach generalises, and it is 8 points below the headline.

What the headline does say honestly: the harness works, the dataset is usable, the execution path is real,
and a deterministic baseline that never calls a model gets most single-intent requests right. What it does
not say: that this is how well a model would do, or that a 94% baseline is good enough to ship.

## Quick start

```bash
npm install
npm run eval          # routes all 102 cases and calls the chosen tool over MCP (~10 s)
npm test              # 23 tests: scoring, router, dataset checks, live MCP round trip
npm run demo          # rebuilds the static page in docs/ from results/results.json
npm run server        # runs the MCP server on stdio
```

The eval writes `results/results.json` (every case, with what was chosen, what came back, and why) and
`results/report.md` (the tables above, plus every failing case).

## Measuring a real model

```bash
BASE_URL=https://api.openai.com/v1 MODEL=gpt-4o-mini API_KEY=... npm run eval:openai
```

Any OpenAI-compatible endpoint works: vLLM, Ollama (`http://localhost:11434/v1`), Together, Groq, or a
vendor's compatibility layer. The adapter sends the tool schemas derived from the same zod definitions the
MCP server publishes, so the model sees exactly what an MCP client would see.

**I have not run the adapter against a hosted model.** There was no API key in the environment this was built
in, so the adapter is covered by the harness plumbing and by the schema conversion, not by a measured model
run. The repo does not claim a model number anywhere.

## What the harness scores

Each case produces four independent facts, and only a clean run of all four counts as a pass:

| fact | how it is judged |
| --- | --- |
| selection | the chosen tool equals the labelled tool, or the router refused when the case says refuse |
| arguments | every labelled argument is present and equal after normalisation (case, currency words to ISO codes, numbers) |
| execution | the MCP call returned data rather than an error |
| refusal | refusing a refusal case is a pass, refusing a tool case is a false refusal, calling a tool on a refusal case is a missed refusal |

Refusal cases are the interesting half. They include out-of-scope actions ("book me a flight"), predictions
("what will bitcoin be worth next month"), requests beyond a tool's range ("weather on 25 December 2027"),
unresolvable references ("summarise this document"), and under-specified requests ("tell me the weather"
with no place).

## The tools

| tool | API | key |
| --- | --- | --- |
| `weather_forecast` | Open-Meteo geocoding + forecast | none |
| `air_quality` | Open-Meteo air quality | none |
| `currency_convert` | Frankfurter (ECB reference rates) | none |
| `crypto_price` | Coinbase spot price | none |
| `country_facts` | World Bank country API | none |
| `earthquakes_recent` | USGS earthquake feed | none |
| `wiki_summary` | Wikipedia REST summary | none |

Notes from building it: CoinGecko's free tier rate limits hard from shared IPs (it produced a run full of
429s), and Binance returns 451 from some regions, so the crypto tool uses Coinbase. REST Countries moved to a
keyed API, so country facts come from the World Bank instead.

## Layout

```
server/index.js      MCP server: seven tools, zod schemas, stdio transport
server/tools.js      the tool implementations, one public API each
eval/dataset.jsonl   102 labelled cases
eval/router-lexical.js  the baseline: cues + BM25 + argument rules
eval/router-openai.js   adapter for any OpenAI-compatible model
eval/run.js          the harness: route, execute over MCP, score, report
eval/score.js        scoring rules, pure functions
docs/                the static results page (GitHub Pages source)
tests/               23 tests
```

## Limits

- One run, one machine, public APIs over the open internet. Latency includes the API call; re-running gives
  slightly different numbers because the data changes, not because the router does.
- The baseline is deterministic, so its selection numbers are stable; only execution and latency move.
- The dataset is small and written by one person. It covers seven tools and five categories, which is enough
  to show the harness works and not enough to claim a general capability.
- The model adapter is untested against a real model, as stated above.
- Tools were picked for having no key and no rate-limit trap, not because they are the most useful possible
  tools. A production set would look different.

## License

MIT. Copyright (c) 2026 Prayas Mohanty.
