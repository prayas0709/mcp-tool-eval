import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function connect() {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, "server", "index.js")],
  });
  const client = new Client({ name: "mcp-tool-eval-tests", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

test("the server speaks MCP over stdio and lists its tools with schemas", async () => {
  const client = await connect();
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "air_quality",
      "country_facts",
      "crypto_price",
      "currency_convert",
      "earthquakes_recent",
      "weather_forecast",
      "wiki_summary",
    ]);
    for (const t of tools) {
      assert.ok(t.description.length > 40, `${t.name} needs a description a router can read`);
      assert.equal(t.inputSchema.type, "object");
      assert.ok(t.inputSchema.properties);
    }
  } finally {
    await client.close();
  }
});

test("a real tool call returns structured data", async () => {
  const client = await connect();
  try {
    const res = await client.callTool({ name: "country_facts", arguments: { country: "Japan" } });
    assert.ok(!res.isError, JSON.stringify(res.content));
    const data = JSON.parse(res.content[0].text);
    assert.equal(data.name, "Japan");
    assert.equal(data.capital, "Tokyo");
    assert.equal(typeof data.income_level, "string");
  } finally {
    await client.close();
  }
});

test("the server reports a bad argument as an error instead of throwing", async () => {
  const client = await connect();
  try {
    const res = await client.callTool({ name: "country_facts", arguments: { country: "Narnia" } });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /No country found/);
  } finally {
    await client.close();
  }
});

test("currency conversion defaults to an amount of 1", async () => {
  const client = await connect();
  try {
    const res = await client.callTool({ name: "currency_convert", arguments: { from: "USD", to: "INR" } });
    assert.ok(!res.isError, JSON.stringify(res.content));
    const data = JSON.parse(res.content[0].text);
    assert.equal(data.amount, 1);
    assert.equal(data.from, "USD");
    assert.ok(data.rate > 1);
  } finally {
    await client.close();
  }
});
