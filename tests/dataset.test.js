import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TOOLS } from "../server/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cases = fs
  .readFileSync(path.join(ROOT, "eval", "dataset.jsonl"), "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

test("every case has the fields the harness reads", () => {
  for (const c of cases) {
    assert.equal(typeof c.id, "string", `bad id in ${JSON.stringify(c)}`);
    assert.equal(typeof c.request, "string");
    assert.ok(c.request.length > 3);
    assert.ok(["direct", "paraphrase", "near-miss", "args", "refusal"].includes(c.category), `bad category in ${c.id}`);
    assert.equal(typeof c.args, "object");
  }
});

test("ids are unique", () => {
  const ids = cases.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("every expected tool exists, or is a refusal", () => {
  const names = new Set(TOOLS.map((t) => t.name));
  for (const c of cases) {
    if (c.tool === "refuse") {
      assert.deepEqual(c.args, {}, `${c.id} refusal should not expect arguments`);
    } else {
      assert.ok(names.has(c.tool), `${c.id} expects unknown tool ${c.tool}`);
    }
  }
});

test("the dataset covers every tool and both halves of the problem", () => {
  const expected = new Set(cases.map((c) => c.tool));
  for (const tool of TOOLS) assert.ok(expected.has(tool.name), `no cases for ${tool.name}`);
  assert.ok(expected.has("refuse"));
  assert.ok(cases.filter((c) => c.category === "paraphrase").length >= 10);
  assert.ok(cases.filter((c) => c.tool === "refuse").length >= 15);
});
