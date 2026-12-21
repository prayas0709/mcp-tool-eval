// The tools the MCP server exposes. Every one calls a real public API, no keys.
// Each returns a small, normalised object: the eval scores the call, not the payload.

const TIMEOUT_MS = 12000;

const cache = new Map();
// CoinGecko's free tier rate limits hard. Space its calls out instead of hammering it.
const HOST_MIN_INTERVAL_MS = { "api.coinbase.com": 400 };

const hostQueues = new Map();

// Serialise calls per host so concurrent cases queue instead of bursting into a 429.
function throttle(url) {
  const host = new URL(url).host;
  const min = HOST_MIN_INTERVAL_MS[host];
  if (!min) return Promise.resolve();
  const previous = hostQueues.get(host) ?? Promise.resolve();
  const next = previous.then(() => new Promise((r) => setTimeout(r, min)));
  hostQueues.set(host, next);
  return next;
}

async function getJson(url, timeoutMs = TIMEOUT_MS, attempt = 1) {
  if (cache.has(url)) return cache.get(url);
  await throttle(url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": "mcp-tool-eval/1.0 (+https://github.com/prayas0709)" },
    });
    // Public APIs rate limit. Retry a 429 or a 5xx twice with a short backoff before failing.
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, attempt * 1200));
      return getJson(url, timeoutMs, attempt + 1);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    const json = await res.json();
    cache.set(url, json);
    return json;
  } finally {
    clearTimeout(timer);
  }
}

function round(n, places = 2) {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

async function geocode(location) {
  const geo = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&language=en&format=json`
  );
  const place = geo?.results?.[0];
  if (!place) throw new Error(`No place found for "${location}"`);
  return place;
}

// 1. Weather forecast: Open-Meteo. No key.
export async function weatherForecast({ location, days = 3 }) {
  const place = await geocode(location);
  const n = Math.min(Math.max(Number(days) || 3, 1), 7);
  const forecast = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=${n}&timezone=auto`
  );
  return {
    location: place.name,
    country: place.country_code ?? null,
    days: n,
    daily: (forecast.daily?.time ?? []).map((date, i) => ({
      date,
      max_c: round(forecast.daily.temperature_2m_max[i], 1),
      min_c: round(forecast.daily.temperature_2m_min[i], 1),
      rain_chance_pct: forecast.daily.precipitation_probability_max?.[i] ?? null,
    })),
  };
}

// 2. Air quality: Open-Meteo air-quality API. No key. Deliberately close to weather.
export async function airQuality({ location }) {
  const place = await geocode(location);
  const data = await getJson(
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=pm2_5,pm10,european_aqi&timezone=auto`
  );
  return {
    location: place.name,
    time: data?.current?.time ?? null,
    pm2_5: data?.current?.pm2_5 ?? null,
    pm10: data?.current?.pm10 ?? null,
    european_aqi: data?.current?.european_aqi ?? null,
  };
}

// 3. Currency conversion: Frankfurter (ECB reference rates). No key.
export async function currencyConvert({ amount = 1, from, to }) {
  const f = String(from).toUpperCase();
  const t = String(to).toUpperCase();
  if (f === t) return { amount: Number(amount), from: f, to: t, rate: 1, converted: Number(amount), date: null };
  const data = await getJson(`https://api.frankfurter.app/latest?amount=${Number(amount)}&from=${f}&to=${t}`);
  const converted = data?.rates?.[t];
  if (converted === undefined) throw new Error(`No rate for ${f}->${t}`);
  return {
    amount: Number(amount),
    from: f,
    to: t,
    rate: round(converted / Number(amount), 6),
    converted: round(converted, 4),
    date: data.date ?? null,
  };
}

// 4. Crypto price: Coinbase spot price. No key. (CoinGecko's free tier rate limits hard
// from shared IPs, and Binance geo-blocks some regions, so Coinbase is the dependable one.)
const COINBASE_SYMBOLS = {
  bitcoin: "BTC", ethereum: "ETH", solana: "SOL", dogecoin: "DOGE",
  cardano: "ADA", ripple: "XRP", binancecoin: "BNB", polkadot: "DOT",
};

export async function cryptoPrice({ coin, currency = "usd" }) {
  const id = String(coin).toLowerCase().trim();
  const symbol = COINBASE_SYMBOLS[id] ?? id.toUpperCase();
  const vs = String(currency).toUpperCase().trim();
  const data = await getJson(`https://api.coinbase.com/v2/prices/${symbol}-${vs}/spot`);
  const price = Number(data?.data?.amount);
  if (!Number.isFinite(price)) throw new Error(`No price for "${coin}" in ${vs}`);
  return { coin: id, currency: vs.toLowerCase(), price };
}

// 5. Country facts: World Bank country API. No key.
// The World Bank spells some countries differently from the common name; resolve those here
// so a caller can pass "Vietnam" and get Viet Nam's data back.
const COUNTRY_ALIASES = {
  vietnam: "Viet Nam",
  russia: "Russian Federation",
  "south korea": "Korea, Rep.",
  "north korea": "Korea, Dem. People's Rep.",
  iran: "Iran, Islamic Rep.",
  egypt: "Egypt, Arab Rep.",
  venezuela: "Venezuela, RB",
  yemen: "Yemen, Rep.",
  "ivory coast": "Cote d'Ivoire",
  "czech republic": "Czechia",
  turkey: "Turkiye",
  laos: "Lao PDR",
  syria: "Syrian Arab Republic",
  "democratic republic of the congo": "Congo, Dem. Rep.",
};

let countryListCache = null;
export async function countryFacts({ country }) {
  if (!countryListCache) {
    const list = await getJson("https://api.worldbank.org/v2/country?format=json&per_page=400");
    countryListCache = list?.[1] ?? [];
  }
  const needle = (COUNTRY_ALIASES[String(country).trim().toLowerCase()] ?? String(country).trim()).toLowerCase();
  const hit =
    countryListCache.find((c) => c.name.toLowerCase() === needle) ??
    countryListCache.find((c) => c.name.toLowerCase().startsWith(needle)) ??
    countryListCache.find((c) => c.iso2Code?.toLowerCase() === needle);
  if (!hit) throw new Error(`No country found for "${country}"`);
  const one = await getJson(`https://api.worldbank.org/v2/country/${hit.id}?format=json`);
  const c = one?.[1]?.[0] ?? hit;
  return {
    name: c.name,
    iso3: c.id,
    capital: c.capitalCity ?? null,
    region: c.region?.value ?? null,
    income_level: c.incomeLevel?.value ?? null,
  };
}

// 6. Recent earthquakes: USGS. No key.
export async function earthquakesRecent({ min_magnitude = 4.5, days = 7, limit = 5 } = {}) {
  const start = new Date(Date.now() - Math.min(Math.max(Number(days) || 7, 1), 30) * 86400000).toISOString().slice(0, 10);
  const mag = Number(min_magnitude) || 4.5;
  const n = Math.min(Math.max(Number(limit) || 5, 1), 20);
  const data = await getJson(
    `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${start}` +
      `&minmagnitude=${mag}&orderby=time&limit=${n}`
  );
  return {
    window_days: Number(days) || 7,
    min_magnitude: mag,
    count: data?.features?.length ?? 0,
    events: (data?.features ?? []).map((f) => ({
      magnitude: f.properties?.mag ?? null,
      place: f.properties?.place ?? null,
      time: new Date(f.properties?.time ?? 0).toISOString(),
    })),
  };
}

// 7. Wikipedia summary: REST API. No key.
export async function wikiSummary({ topic }) {
  const title = String(topic).trim().replace(/\s+/g, "_");
  const data = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
  if (data?.type === "disambiguation") throw new Error(`"${topic}" is a disambiguation page`);
  return {
    title: data?.title ?? null,
    description: data?.description ?? null,
    extract: data?.extract ?? null,
    url: data?.content_urls?.desktop?.page ?? null,
  };
}

export const TOOL_IMPLS = {
  weather_forecast: weatherForecast,
  air_quality: airQuality,
  currency_convert: currencyConvert,
  crypto_price: cryptoPrice,
  country_facts: countryFacts,
  earthquakes_recent: earthquakesRecent,
  wiki_summary: wikiSummary,
};
