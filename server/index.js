#!/usr/bin/env node
// A real MCP server over stdio: seven tools, each backed by a public API, no keys.
// Run it with:  node server/index.js
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { TOOL_IMPLS } from "./tools.js";

export const TOOLS = [
  {
    name: "weather_forecast",
    description:
      "Daily weather forecast for a city or place: maximum and minimum temperature and chance of rain, one to seven days ahead. Use for weather, temperature, rain or forecast questions about a place.",
    inputSchema: {
      location: z.string().describe("City or place name, for example 'Bengaluru' or 'Berlin'"),
      days: z.number().int().min(1).max(7).optional().describe("How many days ahead, 1 to 7. Default 3."),
    },
  },
  {
    name: "air_quality",
    description:
      "Current air pollution at a place: PM2.5, PM10 and the European air quality index. Use for air quality, pollution, smog or AQI questions. Not for temperature or rain.",
    inputSchema: {
      location: z.string().describe("City or place name"),
    },
  },
  {
    name: "currency_convert",
    description:
      "Convert an amount of money between two government-issued currencies using European Central Bank reference rates. Use for exchange rates and currency conversion, not for cryptocurrencies.",
    inputSchema: {
      amount: z.number().optional().describe("Amount to convert, default 1"),
      from: z.string().describe("Source currency ISO code, for example USD"),
      to: z.string().describe("Target currency ISO code, for example INR"),
    },
  },
  {
    name: "crypto_price",
    description:
      "Current spot price of a cryptocurrency in a fiat currency, from Coinbase. Use for bitcoin, ethereum or other coin prices, not for fiat-to-fiat exchange rates.",
    inputSchema: {
      coin: z.string().describe("Coin name, for example bitcoin or ethereum"),
      currency: z.string().optional().describe("Fiat currency code, default usd"),
    },
  },
  {
    name: "country_facts",
    description:
      "Facts about a country from World Bank data: capital city, region and income level. Use for questions about a country itself, not for its weather, air quality or exchange rate.",
    inputSchema: {
      country: z.string().describe("Country name in English, for example Japan"),
    },
  },
  {
    name: "earthquakes_recent",
    description:
      "Recent earthquakes worldwide above a magnitude threshold, from the USGS feed, most recent first. Use for earthquake, tremor or seismic activity questions.",
    inputSchema: {
      min_magnitude: z.number().optional().describe("Minimum magnitude, default 4.5"),
      days: z.number().int().min(1).max(30).optional().describe("How many days back, default 7"),
      limit: z.number().int().min(1).max(20).optional().describe("How many events, default 5"),
    },
  },
  {
    name: "wiki_summary",
    description:
      "A short encyclopedic summary of a person, place, concept or organisation from Wikipedia. Use for who or what questions and background reading.",
    inputSchema: {
      topic: z.string().describe("Topic or page title, for example Ada Lovelace"),
    },
  },
];

export function buildServer() {
  const server = new McpServer({ name: "mcp-tool-eval", version: "1.0.0" });

  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.inputSchema },
      async (args) => {
        try {
          const result = await TOOL_IMPLS[tool.name](args ?? {});
          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (err) {
          return { isError: true, content: [{ type: "text", text: `Error: ${err.message}` }] };
        }
      }
    );
  }
  return server;
}

const isMain = process.argv[1] && process.argv[1].endsWith("server/index.js");
if (isMain) {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
}
