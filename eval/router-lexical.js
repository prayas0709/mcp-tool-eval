// A deterministic lexical baseline router: BM25 over the tool descriptions, plus
// rule-based argument extraction and refusal rules. No model, no network, no keys.
// It exists to give the harness a reference number that anyone can reproduce.

const STOP = new Set(
  "a an the is are was were be been to of in on at for from by with and or if then than that this these those it its i me my we our you your he she they them what which who whom whose how when where why do does did can could should would will shall may might must please give tell show get find some any about into over under again more most other such no not only own same so too very just".split(
    " "
  )
);

const COINS = {
  btc: "bitcoin", bitcoin: "bitcoin", xbt: "bitcoin",
  eth: "ethereum", ethereum: "ethereum", ether: "ethereum",
  sol: "solana", solana: "solana",
  doge: "dogecoin", dogecoin: "dogecoin",
  ada: "cardano", cardano: "cardano",
  xrp: "ripple", ripple: "ripple",
  bnb: "binancecoin", polkadot: "polkadot", dot: "polkadot",
};

const CURRENCY_WORDS = {
  dollar: "USD", dollars: "USD", usd: "USD", bucks: "USD",
  rupee: "INR", rupees: "INR", inr: "INR",
  euro: "EUR", euros: "EUR", eur: "EUR",
  pound: "GBP", pounds: "GBP", gbp: "GBP", sterling: "GBP",
  yen: "JPY", jpy: "JPY", yuan: "CNY", rmb: "CNY", cny: "CNY",
  franc: "CHF", francs: "CHF", chf: "CHF",
  aud: "AUD", cad: "CAD", sgd: "SGD", hkd: "HKD", nzd: "NZD", sek: "SEK",
  nok: "NOK", dkk: "DKK", zar: "ZAR", aed: "AED", sar: "SAR", brl: "BRL", mxn: "MXN",
};

// Actions none of the tools can perform. Deliberately general, not per-case.
const OUT_OF_SCOPE = /\b(book|booking|reserve|send|e-?mail|schedule|calendar|meeting|remind|order|translate|delete|remove|unsubscribe|recommend|script|scrape|crawl|deploy|restart|turn (on|off)|unread|balance|salary|cover letter|stock|share price|market cap|ceo)\b/i;
// Deictic references (this document, my file) cannot be resolved by any tool here.
const DEICTIC = /\b(this|that|my|the)\s+(document|doc|file|pdf|email|message|text|paragraph|spreadsheet|report)\b/i;
// Predictions and future prices are not something a spot-price tool can answer.
const PREDICTION = /\b(will|would|going to)\b[^?]*\b(be worth|price|cost|trading at)\b|\bpredict\b|\bnext (month|year|week)\b/i;

const ABOVE = /(?:above|over|greater than|at least|min(?:imum)?(?: magnitude)?|magnitude(?: of)?|>)\s*(\d+(?:\.\d+)?)/i;

function tokenise(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t));
}

function toolDocument(tool) {
  const params = Object.entries(tool.inputSchema ?? {})
    .map(([name, schema]) => `${name} ${schema?.description ?? ""}`)
    .join(" ");
  return `${tool.name} ${tool.description} ${params}`.replace(/_/g, " ");
}

export function buildIndex(tools) {
  const docs = tools.map((t) => tokenise(toolDocument(t)));
  const df = new Map();
  for (const doc of docs) for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
  const avgLen = docs.reduce((s, d) => s + d.length, 0) / docs.length;
  return { tools, docs, df, avgLen, n: docs.length };
}

function bm25(index, queryTokens, docIdx, k1 = 1.2, b = 0.75) {
  const doc = index.docs[docIdx];
  const tf = new Map();
  for (const t of doc) tf.set(t, (tf.get(t) ?? 0) + 1);
  let score = 0;
  for (const term of queryTokens) {
    const f = tf.get(term) ?? 0;
    if (!f) continue;
    const idf = Math.log(1 + (index.n - (index.df.get(term) ?? 0) + 0.5) / ((index.df.get(term) ?? 0) + 0.5));
    score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * doc.length) / index.avgLen)));
  }
  return score;
}

const MULTIWORD_CURRENCIES = [
  [/\bsingapore dollars?\b/i, "SGD"],
  [/\baustralian dollars?\b/i, "AUD"],
  [/\bcanadian dollars?\b/i, "CAD"],
  [/\bnew zealand dollars?\b/i, "NZD"],
  [/\bhong kong dollars?\b/i, "HKD"],
  [/\bus dollars?\b/i, "USD"],
];

function extractCurrencies(request) {
  const hits = [];
  let text = request;
  for (const [re, code] of MULTIWORD_CURRENCIES) {
    const m = re.exec(text);
    if (m) {
      hits.push({ code, at: m.index });
      text = text.slice(0, m.index) + " ".repeat(m[0].length) + text.slice(m.index + m[0].length);
    }
  }
  for (const m of text.matchAll(/\b([a-zA-Z]{3,})\b/g)) {
    const code = CURRENCY_WORDS[m[1].toLowerCase()];
    if (code) hits.push({ code, at: m.index });
  }
  for (const m of text.matchAll(/\b[A-Z]{3}\b/g)) hits.push({ code: m[0], at: m.index });
  hits.sort((a, b) => a.at - b.at);
  const out = [];
  for (const h of hits) if (!out.includes(h.code)) out.push(h.code);
  return out;
}

// Direction matters: "500 USD to INR" and "how many rupees for 300 dollars" name the same
// pair in opposite order. The target is the currency after in/into/to when one is named.
function orderCurrencies(request, codes) {
  if (codes.length < 2) return codes;
  // "how many rupees do I get for 300 dollars": the currency asked about is the target.
  const howMany = request.match(/how (?:many|much)\s+([A-Z]{3}|dollars?|rupees?|euros?|pounds?|yen|francs?)\b/i);
  if (howMany) {
    const target = CURRENCY_WORDS[howMany[1].toLowerCase()] ?? howMany[1].toUpperCase();
    const rest = codes.filter((c) => c !== target);
    return [rest[0], target].filter(Boolean);
  }
  const m = request.match(/\b([A-Z]{3}|dollars?|rupees?|euros?|pounds?|yen|francs?)\b\s+(?:to|into|in|->)\s+\b([A-Z]{3}|dollars?|rupees?|euros?|pounds?|yen|francs?)\b/i);
  if (!m) return codes;
  const map = (w) => CURRENCY_WORDS[w.toLowerCase()] ?? w.toUpperCase();
  const from = map(m[1]);
  const to = map(m[2]);
  return [from, to];
}

function extractAmount(request) {
  const m = request.match(/(?:^|[\s$€£₹])(\d[\d,]*(?:\.\d+)?)\s*(?:usd|inr|eur|gbp|jpy|chf|aud|cad|sgd|dollars?|rupees?|euros?|pounds?|yen|bucks|k\b)?/i);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

const NOT_A_PLACE = /^(what|which|who|whom|whose|how|when|where|why|is|are|was|were|tell|give|show|convert|summarise|summarize|weather|air|forecast|bitcoin|ethereum|btc|eth|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

function cleanPlace(candidate) {
  const parts = candidate.replace(/['’]s\b/g, "").trim().split(/\s+/);
  while (parts.length && NOT_A_PLACE.test(parts[0])) parts.shift();
  return parts.length ? parts.join(" ") : undefined;
}

function extractPlace(request) {
  const cleaned = request.replace(/[?.!]+$/, "");
  const prep = cleaned.match(/\b(?:in|at|for|near|of|from)\s+([A-Z][\w'’-]*(?:\s+[A-Z][\w'’-]*)*)/);
  if (prep) return cleanPlace(prep[1]);
  for (const m of cleaned.matchAll(/\b([A-Z][a-z][\w'’-]*(?:\s+[A-Z][\w'’-]*)*)/g)) {
    const cleanedPlace = cleanPlace(m[1]);
    if (cleanedPlace) return cleanedPlace;
  }
  return undefined;
}

function extractTopic(request) {
  let t = request.trim().replace(/[?.!]+$/, "");
  const patterns = [
    /^who\s+(?:was|is|were|are)\s+(.+)$/i,
    /^who\s+(?:founded|owns|runs|created|started|invented)\s+(.+)$/i,
    /^what\s+(?:is|was|are)\s+(.+)$/i,
    /^tell\s+me\s+about\s+(.+)$/i,
    /^summari[sz]e\s+(?:the\s+)?(.+)$/i,
    /^summary\s+of\s+(?:the\s+)?(.+)$/i,
    /^wikipedia\s+summary\s+of\s+(?:the\s+)?(.+)$/i,
    /^give\s+me\s+the\s+background\s+on\s+(.+)$/i,
    /^(?:i\s+keep\s+hearing\s+about|i\s+keep\s+reading\s+about)\s+(.+?),?\s+what\s+is\s+it$/i,
    /^which\s+country\s+is\s+(.+?)\s+the\s+capital\s+of$/i,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) return m[1].replace(/^(the|a|an)\s+/i, "").replace(/^city of\s+/i, "").trim();
  }
  return undefined;
}

function extractDays(request) {
  const r = request.toLowerCase();
  if (/\byesterday\b/.test(r)) return 1;
  if (/\btoday\b|\bright now\b|\bcurrently\b/.test(r)) return 1;
  if (/\btomorrow\b/.test(r)) return 1;
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  const num = "(\\d{1,2}|one|two|three|four|five|six|seven)";
  const m = r.match(new RegExp(`\\b(?:last|past|next|in the next|over the next|within)\\s+${num}\\s+days?\\b`));
  if (m) return words[m[1]] ?? Number(m[1]);
  const m2 = r.match(new RegExp(`\\b${num}\\s*-?\\s*days?\\b`));
  if (m2) return words[m2[1]] ?? Number(m2[1]);
  if (/\bthis week\b|\blast week\b|\bpast week\b|\bthis weekend\b/.test(r)) return 7;
  if (/\bthis month\b|\blast month\b|\bpast month\b/.test(r)) return 30;
  return undefined;
}

function extractLimit(request) {
  const r = request.toLowerCase();
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, twenty: 20 };
  const m = r.match(/\b(?:top|show me|show|give me|list)\s+(\d{1,2}|one|two|three|four|five|ten|twenty)\b/);
  if (m) return words[m[1]] ?? Number(m[1]);
  const m2 = r.match(/\b(\d{1,2}|one|two|three|four|five|ten|twenty)\s+(?:strongest|recent|latest|biggest)\b/);
  if (m2) return words[m2[1]] ?? Number(m2[1]);
  return undefined;
}

function buildArgs(toolName, request) {
  const args = {};
  switch (toolName) {
    case "weather_forecast": {
      const place = extractPlace(request);
      if (place) args.location = place;
      const days = extractDays(request);
      if (days) args.days = days;
      break;
    }
    case "air_quality": {
      const place = extractPlace(request);
      if (place) args.location = place;
      break;
    }
    case "currency_convert": {
      const amount = extractAmount(request);
      if (amount !== undefined) args.amount = amount;
      const codes = orderCurrencies(request, extractCurrencies(request));
      if (codes[0]) args.from = codes[0];
      if (codes[1]) args.to = codes[1];
      break;
    }
    case "crypto_price": {
      const r = request.toLowerCase();
      for (const [word, id] of Object.entries(COINS)) {
        if (new RegExp(`\\b${word}\\b`).test(r)) {
          args.coin = id;
          break;
        }
      }
      const codes = extractCurrencies(request).filter((c) => c !== "USD" || /\busd|dollars?\b/i.test(request));
      const wanted = codes.find((c) => /^(USD|INR|EUR|GBP|JPY|CHF|AUD|CAD|SGD)$/.test(c));
      if (wanted) args.currency = wanted.toLowerCase();
      break;
    }
    case "country_facts": {
      const m = request.match(/\b(?:capital|region|income|population|about)\s+(?:of|for)\s+([A-Z][\w'’-]*(?:\s+[A-Z][\w'’-]*)*)/);
      const place = m?.[1] ?? extractPlace(request);
      if (place) args.country = cleanPlace(place) ?? place.trim();
      break;
    }
    case "earthquakes_recent": {
      const mag = request.match(ABOVE);
      if (mag) args.min_magnitude = Number(mag[1]);
      const days = extractDays(request);
      if (days) args.days = days;
      const limit = extractLimit(request);
      if (limit) args.limit = limit;
      break;
    }
    case "wiki_summary": {
      const topic = extractTopic(request);
      if (topic) args.topic = topic;
      break;
    }
  }
  return args;
}


// Domain cue words per tool: the vocabulary a person writes down when they read the
// tool descriptions. Weight 3 for a strong cue, 1 for a weak one. This is the part of
// the baseline that is hand-written, and the README says so.
const CUES = {
  weather_forecast: {
    3: ["weather", "forecast", "rain", "raining", "umbrella", "temperature", "hot", "cold", "warmer", "snow", "storm", "storms", "humid"],
    1: ["days", "tomorrow", "weekend", "week"],
  },
  air_quality: {
    3: ["air", "aqi", "pollution", "polluted", "smog", "haze", "pm2.5", "pm10", "mask", "smoke"],
    1: ["quality", "breathe"],
  },
  currency_convert: {
    3: ["convert", "exchange", "rate", "dollars", "dollar", "rupees", "euros", "euro", "pounds", "yen", "francs", "currency", "usd", "inr", "eur", "gbp", "jpy", "chf", "aud", "cad", "sgd", "bucks"],
    1: ["money", "amount"],
  },
  crypto_price: {
    3: ["bitcoin", "btc", "ethereum", "ether", "eth", "solana", "sol", "dogecoin", "doge", "cardano", "ripple", "xrp", "crypto", "cryptocurrency", "coin", "trading"],
    1: ["price", "worth", "rate"],
  },
  country_facts: {
    3: ["capital", "region", "income", "country", "countries", "government"],
    1: ["population", "facts"],
  },
  earthquakes_recent: {
    3: ["earthquake", "earthquakes", "quake", "quakes", "seismic", "tremor", "richter", "magnitude", "shook", "shake"],
    1: ["recent", "strongest", "biggest"],
  },
  wiki_summary: {
    3: ["who", "summary", "summarise", "summarize", "background", "wikipedia", "founded", "history", "born"],
    1: ["what", "tell", "about", "is", "was"],
  },
};

const REQUIRED = {
  weather_forecast: ["location"],
  air_quality: ["location"],
  currency_convert: ["from", "to"],
  crypto_price: ["coin"],
  country_facts: ["country"],
  earthquakes_recent: [],
  wiki_summary: ["topic"],
};

const MIN_SCORE = 2;

function cueScore(toolName, request) {
  const r = ` ${request.toLowerCase()} `;
  const cues = CUES[toolName] ?? {};
  let score = 0;
  for (const [weight, words] of Object.entries(cues)) {
    for (const w of words) {
      if (new RegExp(`(^|[^a-z0-9.])${w.replace(".", "\\.")}([^a-z0-9]|$)`, "i").test(r)) score += Number(weight);
    }
  }
  return score;
}

export function route(request, tools, index = buildIndex(tools)) {
  const tokens = tokenise(request);
  const ranked = tools
    .map((tool, i) => ({
      tool: tool.name,
      // Cues dominate; BM25 on the tool description breaks ties between similar tools.
      score: cueScore(tool.name, request) + 0.5 * bm25(index, tokens, i),
    }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];

  if (OUT_OF_SCOPE.test(request)) return { tool: null, args: {}, reason: "out_of_scope", score: best?.score };
  if (DEICTIC.test(request)) return { tool: null, args: {}, reason: "unresolvable_reference", score: best?.score };
  if (PREDICTION.test(request)) return { tool: null, args: {}, reason: "prediction", score: best?.score };

  // A forecast more than a week out is outside what the tool supports.
  const iso = request.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const natural = request.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i)
    ?? request.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];
  let when = null;
  if (iso) when = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
  else if (natural) {
    const first = natural[1];
    const second = natural[2];
    const monthName = /^\d+$/.test(first) ? second : first;
    const day = Number(/^\d+$/.test(first) ? first : second);
    const month = MONTHS.indexOf(String(monthName).toLowerCase());
    const year = Number(natural[3]);
    if (month >= 0 && day && year) when = new Date(Date.UTC(year, month, day));
  }
  if (when && Number.isFinite(when.getTime()) && when.getTime() - Date.now() > 7 * 86400000) {
    return { tool: null, args: {}, reason: "beyond_tool_range", score: best?.score };
  }

  if (!best || best.score < MIN_SCORE) return { tool: null, args: {}, reason: "low_confidence", score: best?.score };
  const second = ranked[1];
  const twoClauses = /[,;]|\band\b/i.test(request);
  if (twoClauses && second && best.score >= 3 && second.score >= 3 && best.score - second.score < 1.5) {
    return { tool: null, args: {}, reason: `ambiguous:${best.tool}|${second.tool}`, score: best.score };
  }

  const args = buildArgs(best.tool, request);
  const missing = (REQUIRED[best.tool] ?? []).filter((k) => args[k] === undefined);
  if (missing.length) return { tool: null, args: {}, reason: `missing_${missing.join("_")}`, score: best.score };

  return { tool: best.tool, args, reason: "matched", score: Math.round(best.score * 100) / 100 };
}
