// Builds the static demo page from results/results.json.
//   node demo/build.js
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = JSON.parse(await fs.readFile(path.join(ROOT, "results", "results.json"), "utf8"));
const s = results.summary;

const esc = (v) =>
  String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const badge = (row) => {
  if (row.selection === "correct_refusal") return `<span class="pill ok">refused, correct</span>`;
  if (row.selection === "missed_refusal") return `<span class="pill bad">should have refused</span>`;
  if (row.selection === "false_refusal") return `<span class="pill bad">refused wrongly</span>`;
  if (row.selection === "wrong_tool") return `<span class="pill bad">wrong tool</span>`;
  if (row.args === "mismatch") return `<span class="pill warn">right tool, wrong args</span>`;
  if (row.execution === "error") return `<span class="pill warn">call failed</span>`;
  return `<span class="pill ok">pass</span>`;
};

const rows = results.rows
  .map(
    (r) => `<tr data-cat="${esc(r.category)}" data-pass="${r.pass}">
      <td class="mono">${esc(r.id)}</td>
      <td>${esc(r.request)}</td>
      <td class="mono">${esc(r.expected)}</td>
      <td class="mono">${esc(r.chosen ?? "refusal")}</td>
      <td>${badge(r)}</td>
    </tr>`
  )
  .join("\n");

const catRows = Object.entries(s.by_category)
  .map(([cat, v]) => `<tr><td>${esc(cat)}</td><td class="num">${v.pass}</td><td class="num">${v.total}</td><td class="num">${v.pct}%</td></tr>`)
  .join("\n");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MCP tool-selection eval</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 40px 20px 72px; background: #fbfbfa; color: #1b1b1b;
         font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 960px; margin: 0 auto; }
  h1 { font-size: 30px; line-height: 1.2; margin: 0 0 8px; letter-spacing: -0.01em; }
  h2 { font-size: 19px; margin: 36px 0 10px; }
  .sub { color: #5c5c5c; margin: 0 0 24px; }
  .tag { display: inline-block; font-size: 12px; letter-spacing: .04em; text-transform: uppercase;
         color: #6b6b6b; border: 1px solid #ddd9d1; border-radius: 999px; padding: 2px 9px; margin-bottom: 18px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 0 0 8px; }
  .card { background: #fff; border: 1px solid #e6e4df; border-radius: 8px; padding: 14px 16px; }
  .card .k { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: #6b6b6b; }
  .card .v { font-size: 24px; font-weight: 650; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; margin: 0 0 16px; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid #e6e4df; vertical-align: top; }
  th { background: #f5f4f1; font-weight: 600; }
  td.num, th.num { text-align: right; }
  .mono { font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  code { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #f0efec; padding: 1px 5px; border-radius: 3px; }
  pre { font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #fff;
        border: 1px solid #e3e1dc; border-radius: 6px; padding: 14px 16px; overflow-x: auto; }
  pre code { background: none; padding: 0; }
  .pill { display: inline-block; font-size: 12px; padding: 1px 8px; border-radius: 999px; white-space: nowrap; }
  .pill.ok { background: #e7f4ea; color: #1e6b32; }
  .pill.warn { background: #fdf2dc; color: #7a5200; }
  .pill.bad { background: #fbe6e6; color: #8a1f1f; }
  .filters { display: flex; gap: 8px; flex-wrap: wrap; margin: 0 0 12px; }
  .filters button { font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px; border: 1px solid #ddd9d1;
                    background: #fff; cursor: pointer; }
  .filters button[aria-pressed="true"] { background: #1b1b1b; color: #fff; border-color: #1b1b1b; }
  .note { border-left: 3px solid #d8d5cd; padding: 2px 0 2px 14px; color: #4a4a4a; margin: 0 0 16px; }
  a { color: #0b5cad; }
  footer { margin-top: 44px; padding-top: 18px; border-top: 1px solid #e6e4df; color: #6b6b6b; font-size: 14px; }
</style>
</head>
<body>
<main>
<span class="tag">Eval harness</span>
<h1>MCP tool-selection eval</h1>
<p class="sub">A real MCP server with ${results.tools.length} tools over public APIs, ${s.cases} labelled tool-selection cases,
and a harness that routes each one and then actually calls the chosen tool over MCP.
Reproduce with <code>npm run eval</code>.</p>

<div class="cards">
  <div class="card"><div class="k">cases passed</div><div class="v">${s.passed}/${s.cases}</div><div class="sub" style="margin:0;font-size:13px">${s.accuracy_pct}%</div></div>
  <div class="card"><div class="k">tool selection</div><div class="v">${s.tool_selection_pct}%</div><div class="sub" style="margin:0;font-size:13px">of ${s.tool_cases} tool cases</div></div>
  <div class="card"><div class="k">arguments correct</div><div class="v">${s.args_pct}%</div><div class="sub" style="margin:0;font-size:13px">of correct selections</div></div>
  <div class="card"><div class="k">call succeeded</div><div class="v">${s.execution_pct}%</div><div class="sub" style="margin:0;font-size:13px">right tool and args</div></div>
  <div class="card"><div class="k">refusals</div><div class="v">${s.correct_refusals}/${s.refusal_cases}</div><div class="sub" style="margin:0;font-size:13px">${s.missed_refusals} missed</div></div>
  <div class="card"><div class="k">latency p50 / p95</div><div class="v">${s.latency_ms.p50 ?? "-"}<span style="font-size:15px"> / ${s.latency_ms.p95 ?? "-"} ms</span></div></div>
</div>

<h2>What is being measured</h2>
<p>The system under test is the <strong>${esc(results.router)}</strong> router${results.model ? ` (${esc(results.model)})` : ""}:
a deterministic keyword-plus-BM25 baseline that reads the same tool descriptions a model would. No hosted model was called.
The harness is model-agnostic: <code>--router openai</code> points it at any OpenAI-compatible endpoint, so the same
${s.cases} cases can be run against a real model and compared on the same numbers.</p>
<p class="note">The baseline was written and iterated against this dataset by the same person who wrote the tool descriptions,
so its number is optimistic for a hand-built baseline. It is a reference floor, not a model's score. The paraphrase
slice is the most honest slice, because its wording deliberately avoids the words in the descriptions.</p>

<h2>By category</h2>
<table>
  <thead><tr><th>category</th><th class="num">passed</th><th class="num">total</th><th class="num">%</th></tr></thead>
  <tbody>${catRows}</tbody>
</table>

<h2>Every case</h2>
<div class="filters" id="filters">
  <button data-f="all" aria-pressed="true">all ${s.cases}</button>
  <button data-f="pass" aria-pressed="false">passing ${s.passed}</button>
  <button data-f="fail" aria-pressed="false">failing ${s.cases - s.passed}</button>
  <button data-f="direct" aria-pressed="false">direct</button>
  <button data-f="paraphrase" aria-pressed="false">paraphrase</button>
  <button data-f="near-miss" aria-pressed="false">near-miss</button>
  <button data-f="args" aria-pressed="false">args</button>
  <button data-f="refusal" aria-pressed="false">refusal</button>
</div>
<table id="cases">
  <thead><tr><th>id</th><th>request</th><th>expected</th><th>chosen</th><th>result</th></tr></thead>
  <tbody>
${rows}
  </tbody>
</table>

<h2>Reproduce</h2>
<pre><code>npm install
npm run eval        # routes every case and calls the chosen tool over MCP
npm test            # unit tests, dataset checks, live MCP round trip
npm run demo        # regenerates this page</code></pre>

<footer>
Run ${esc(results.started_at)} on Node ${esc(results.node)}.
Repo: <a href="https://github.com/prayas0709/mcp-tool-eval">github.com/prayas0709/mcp-tool-eval</a>.
Per-case results in <code>results/results.json</code> and <code>results/report.md</code>.
</footer>
</main>
<script>
const buttons = [...document.querySelectorAll('#filters button')];
const rows = [...document.querySelectorAll('#cases tbody tr')];
buttons.forEach((b) => b.addEventListener('click', () => {
  buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const f = b.dataset.f;
  rows.forEach((r) => {
    const show = f === 'all' || (f === 'pass' && r.dataset.pass === 'true') || (f === 'fail' && r.dataset.pass === 'false') || r.dataset.cat === f;
    r.style.display = show ? '' : 'none';
  });
}));
</script>
</body>
</html>
`;

await fs.writeFile(path.join(ROOT, "demo", "index.html"), html);
await fs.writeFile(path.join(ROOT, "demo", "data.json"), JSON.stringify(results, null, 2));
console.log(`demo/index.html written (${html.length} bytes), demo/data.json written`);
