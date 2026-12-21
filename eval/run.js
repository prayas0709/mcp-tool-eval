#!/usr/bin/env node
// Run the tool-selection eval: every case is routed, then the chosen tool is called
// through the real MCP server. Writes results.json, report.md and the demo data.
//
//   node eval/run.js                    # lexical baseline
//   node eval/run.js --router openai    # any OpenAI-compatible endpoint
//   node eval/run.js --limit 10         # smoke run
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";
import { route, buildIndex } from "./router-lexical.js";
import { openAiRouter } from "./router-openai.js";
import { scoreCase, summarise } from "./score.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const out = { router: "lexical", concurrency: 4, limit: null, out: "results" };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--router") out.router = argv[++i];
    else if (a === "--concurrency") out.concurrency = Number(argv[++i]);
    else if (a === "--limit") out.limit = Number(argv[++i]);
    else if (a === "--out") out.out = argv[++i];
  }
  return out;
}

async function loadDataset(limit) {
  const raw = await fs.readFile(path.join(ROOT, "eval", "dataset.jsonl"), "utf8");
  const rows = raw
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  return limit ? rows.slice(0, limit) : rows;
}

async function connect() {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, "server", "index.js")],
  });
  const client = new Client({ name: "mcp-tool-eval-runner", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function callTool(client, name, args) {
  const started = Date.now();
  try {
    const res = await client.callTool({ name, arguments: args });
    const text = res?.content?.[0]?.text ?? "";
    return { ok: !res?.isError, ms: Date.now() - started, error: res?.isError ? text.slice(0, 300) : null, preview: text.slice(0, 220) };
  } catch (err) {
    return { ok: false, ms: Date.now() - started, error: String(err.message ?? err).slice(0, 300), preview: "" };
  }
}

async function pool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cases = await loadDataset(opts.limit);
  const client = await connect();
  const { tools } = await client.listTools();
  const index = buildIndex(tools);

  const router =
    opts.router === "openai"
      ? openAiRouter({
          baseUrl: process.env.BASE_URL ?? "https://api.openai.com/v1",
          apiKey: process.env.API_KEY ?? process.env.OPENAI_API_KEY,
          model: process.env.MODEL ?? "gpt-4o-mini",
          z,
        })
      : async (request) => route(request, tools, index);

  const startedAt = new Date().toISOString();
  const rows = await pool(cases, opts.concurrency, async (entry) => {
    let decision;
    try {
      decision = await router(entry.request, tools);
    } catch (err) {
      decision = { tool: null, args: {}, reason: `router_error: ${err.message}` };
    }
    const execution = decision.tool ? await callTool(client, decision.tool, decision.args ?? {}) : null;
    const scored = scoreCase(entry, decision, execution);
    return {
      id: entry.id,
      category: entry.category,
      request: entry.request,
      expected: entry.tool,
      expected_args: entry.args ?? {},
      chosen: decision.tool ?? null,
      chosen_args: decision.args ?? {},
      reason: decision.reason ?? null,
      selection: scored.selection,
      args: scored.args,
      execution: scored.execution,
      pass: scored.pass,
      latency_ms: execution?.ms ?? null,
      error: execution?.error ?? null,
      preview: execution?.preview ?? null,
    };
  });

  await client.close();
  const summary = summarise(rows);
  const results = {
    router: opts.router,
    model: opts.router === "openai" ? process.env.MODEL ?? "gpt-4o-mini" : null,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    node: process.version,
    tools: tools.map((t) => t.name),
    summary,
    rows,
  };

  const outDir = path.join(ROOT, opts.out);
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, "results.json"), JSON.stringify(results, null, 2));
  await fs.writeFile(path.join(outDir, "report.md"), renderReport(results));
  await fs.mkdir(path.join(ROOT, "demo"), { recursive: true });
  await fs.writeFile(path.join(ROOT, "demo", "data.json"), JSON.stringify(results, null, 2));

  console.log(`\n${opts.router} router: ${summary.passed}/${summary.cases} cases passed (${summary.accuracy_pct}%)`);
  console.log(
    `selection ${summary.tool_selection_pct}% · args ${summary.args_pct}% · execution ${summary.execution_pct}% · ` +
      `refusals ${summary.correct_refusals}/${summary.refusal_cases} · wrong tool ${summary.wrong_tool} · false refusals ${summary.false_refusals}`
  );
  console.log(`wrote ${path.relative(process.cwd(), path.join(outDir, "results.json"))} and report.md`);
}

function renderReport(results) {
  const s = results.summary;
  const failing = results.rows.filter((r) => !r.pass);
  const lines = [];
  lines.push(`# Tool-selection eval: ${results.router}${results.model ? ` (${results.model})` : ""}`);
  lines.push("");
  lines.push(`Run ${results.started_at} on Node ${results.node}. ${s.cases} cases, ${results.tools.length} tools.`);
  lines.push("");
  lines.push("| metric | value |");
  lines.push("| --- | --- |");
  lines.push(`| cases passed | ${s.passed} / ${s.cases} (${s.accuracy_pct}%) |`);
  lines.push(`| tool selection (tool cases) | ${s.tool_selection_pct}% of ${s.tool_cases} |`);
  lines.push(`| arguments correct (of correct selections) | ${s.args_pct}% |`);
  lines.push(`| call succeeded (of correct selection + args) | ${s.execution_pct}% |`);
  lines.push(`| wrong tool | ${s.wrong_tool} |`);
  lines.push(`| false refusals | ${s.false_refusals} |`);
  lines.push(`| correct refusals | ${s.correct_refusals} / ${s.refusal_cases} |`);
  lines.push(`| missed refusals | ${s.missed_refusals} |`);
  lines.push(`| latency p50 / p95 | ${s.latency_ms.p50 ?? "-"} ms / ${s.latency_ms.p95 ?? "-"} ms |`);
  lines.push("");
  lines.push("## By category");
  lines.push("");
  lines.push("| category | passed | total | % |");
  lines.push("| --- | --- | --- | --- |");
  for (const [cat, v] of Object.entries(s.by_category)) lines.push(`| ${cat} | ${v.pass} | ${v.total} | ${v.pct}% |`);
  lines.push("");
  lines.push("## Failing cases");
  lines.push("");
  if (!failing.length) lines.push("None.");
  for (const r of failing) {
    lines.push(`- **${r.id}** (${r.category}) "${r.request}" -> expected \`${r.expected}\` ${JSON.stringify(r.expected_args)}, ` +
      `got \`${r.chosen ?? "refusal"}\` ${JSON.stringify(r.chosen_args)} [${r.selection}/${r.args}/${r.execution}]${r.error ? ` error: ${r.error}` : ""}`);
  }
  lines.push("");
  return lines.join("\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
