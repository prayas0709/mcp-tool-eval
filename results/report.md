# Tool-selection eval: lexical

Run 2026-12-21T07:00:40.718Z on Node v22.23.5. 102 cases, 7 tools.

| metric | value |
| --- | --- |
| cases passed | 96 / 102 (94.1%) |
| tool selection (tool cases) | 95% of 80 |
| arguments correct (of correct selections) | 97.4% |
| call succeeded (of correct selection + args) | 100% |
| wrong tool | 3 |
| false refusals | 1 |
| correct refusals | 22 / 22 |
| missed refusals | 0 |
| latency p50 / p95 | 43 ms / 1439 ms |

## By category

| category | passed | total | % |
| --- | --- | --- | --- |
| args | 8 | 8 | 100% |
| direct | 50 | 50 | 100% |
| refusal | 22 | 22 | 100% |
| near-miss | 4 | 8 | 50% |
| paraphrase | 12 | 14 | 85.7% |

## Failing cases

- **n03** (near-miss) "What's bitcoin worth in rupees compared to the dollar rate?" -> expected `crypto_price` {"coin":"bitcoin"}, got `currency_convert` {"from":"INR","to":"USD"} [wrong_tool/mismatch/ok]
- **n05** (near-miss) "What currency does Japan use and what's 100 dollars in it?" -> expected `currency_convert` {"amount":100,"from":"USD"}, got `refusal` {} [false_refusal/n/a/n/a]
- **n06** (near-miss) "Which country is Tokyo the capital of?" -> expected `wiki_summary` {"topic":"Tokyo"}, got `country_facts` {"country":"Tokyo"} [wrong_tool/mismatch/error] error: Error: No country found for "Tokyo"
- **n07** (near-miss) "Tell me about the 2011 Tohoku earthquake" -> expected `wiki_summary` {"topic":"2011 Tōhoku earthquake and tsunami"}, got `earthquakes_recent` {} [wrong_tool/mismatch/ok]
- **p13** (paraphrase) "Give me the background on the person who wrote the first algorithm" -> expected `wiki_summary` {"topic":"Ada Lovelace"}, got `wiki_summary` {"topic":"person who wrote the first algorithm"} [correct/mismatch/error] error: Error: HTTP 404 from en.wikipedia.org
- **p14** (paraphrase) "I keep hearing about MCP, what is it?" -> expected `wiki_summary` {"topic":"Model Context Protocol"}, got `wiki_summary` {"topic":"MCP"} [correct/mismatch/error] error: Error: "MCP" is a disambiguation page
