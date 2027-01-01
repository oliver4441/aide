import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Feature wiring audit (static, deterministic).
 *
 * Guards the class of bug where a UI feature ships without a working
 * backend/database path:
 *  1. Every `prisma.<model>` accessor used in server code is a real model
 *     in prisma/schema.prisma (catches typos that compile under a stale
 *     client but throw at runtime).
 *  2. Every literal client fetch to /api/... maps to an existing
 *     route.ts under src/app/api (catches UI calling endpoints that don't exist).
 *  3. No src/ directory contains both a .ts/.tsx and a .mjs/.js
 *     implementation with the same basename — webpack resolves the .js/.mjs
 *     sibling for extensionless imports, silently binding missing exports
 *     to `undefined` (the inventoryLedger bug: POST /api/sales 500s and the
 *     inventory movements/transfers endpoints were dead in production).
 *  4. No API route contains stub markers, and every route file exports at
 *     least one HTTP handler.
 */

const ROOT = new URL("../..", import.meta.url).pathname;

function walk(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      out.push(...walk(p, exts));
    } else if (exts.some((e) => p.endsWith(e))) {
      out.push(p);
    }
  }
  return out;
}

const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
const modelAccessors = new Set(
  [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1][0].toLowerCase() + m[1].slice(1))
);
assert.ok(modelAccessors.size > 50, "schema model scan should find the app models");

const serverFiles = [
  ...walk(join(ROOT, "src/app/api"), [".ts"]),
  ...walk(join(ROOT, "src/lib"), [".ts"]),
];

test("every prisma.<model> accessor in server code exists in the schema", () => {
  const problems = [];
  for (const file of serverFiles) {
    const text = readFileSync(file, "utf8");
    const usesTx = text.includes("$transaction");
    const patterns = [/\bprisma\.([a-zA-Z]\w*)/g];
    if (usesTx) patterns.push(/\btx\.([a-zA-Z]\w*)/g);
    for (const pattern of patterns) {
      for (const m of text.matchAll(pattern)) {
        const accessor = m[1];
        if (!modelAccessors.has(accessor)) {
          problems.push(`${relative(ROOT, file)}: prisma accessor "${accessor}" is not a schema model`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});

function routePatterns() {
  const routes = [];
  for (const file of walk(join(ROOT, "src/app/api"), ["route.ts"])) {
    const rel = relative(join(ROOT, "src/app/api"), file).replace(/\/route\.ts$/, "");
    // Fetch paths are absolute (/api/...), so patterns carry the "api" prefix.
    routes.push({ file, segments: rel === "" ? ["api"] : ["api", ...rel.split("/")] });
  }
  return routes;
}

function pathMatches(patternSegs, actualSegs) {
  for (let i = 0; i < patternSegs.length; i++) {
    const p = patternSegs[i];
    if (p.startsWith("[...")) return true; // catch-all matches the rest
    if (i >= actualSegs.length) return false;
    const a = actualSegs[i];
    // Template placeholders in the actual path (e.g. `/api/${type}s/${id}`)
    // can resolve to the literal segment, so they match any one segment.
    if (a.includes("[param]")) continue;
    if (p.startsWith("[") && p.endsWith("]")) continue; // [param] matches one segment
    if (p !== a) return false;
  }
  return patternSegs.length === actualSegs.length;
}

test("every literal client fetch to /api/... has a matching route file", () => {
  const routes = routePatterns();
  const clientFiles = [
    ...walk(join(ROOT, "src/app"), [".ts", ".tsx"]),
    ...walk(join(ROOT, "src/components"), [".ts", ".tsx"]),
  ];
  const problems = [];
  const fetchRe = /\bfetch\(\s*([`'"])(\/api\/[^`'"]*)\1/g;
  for (const file of clientFiles) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(fetchRe)) {
      let raw = m[2];
      raw = raw.split("?")[0].split("#")[0];
      if (raw.includes("${")) {
        // Template literal: collapse ${...} placeholders to [param] segments.
        raw = raw.replace(/\$\{[^}]*\}/g, "[param]");
        if (raw.startsWith("/api/[param]") || raw.includes("/[param]/[param]")) {
          // still checkable segment-wise below
        }
      }
      const segs = raw.split("/").filter(Boolean);
      if (segs.some((s) => s.includes("${"))) continue; // non-static template, skip
      const ok = routes.some((r) => pathMatches(r.segments, segs));
      if (!ok) problems.push(`${relative(ROOT, file)}: no route for ${raw}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("no ambiguous .ts/.mjs sibling implementations in src/", () => {
  const problems = [];
  const implExts = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts"];
  const byBase = new Map();
  for (const file of walk(join(ROOT, "src"), implExts)) {
    if (/\.d\.(ts|mts)$/.test(file)) continue; // declarations are not implementations
    const dir = file.slice(0, file.lastIndexOf("/"));
    const base = file
      .slice(file.lastIndexOf("/") + 1)
      .replace(/\.(ts|tsx|js|jsx|mjs|mts)$/, "");
    const ext = file.slice(file.lastIndexOf("."));
    const key = `${dir}/${base}`;
    if (!byBase.has(key)) byBase.set(key, new Set());
    byBase.get(key).add(ext);
  }
  for (const [key, exts] of byBase) {
    const hasTs = exts.has(".ts") || exts.has(".tsx");
    const hasJs = exts.has(".js") || exts.has(".jsx") || exts.has(".mjs") || exts.has(".mts");
    if (hasTs && hasJs) {
      problems.push(`${relative(ROOT, key)}: both TS and JS implementations exist (${[...exts].join(", ")})`);
    }
  }
  assert.deepEqual(problems, []);
});

test("no stub markers in API routes; every route exports a handler", () => {
  const problems = [];
  for (const file of walk(join(ROOT, "src/app/api"), ["route.ts"])) {
    const text = readFileSync(file, "utf8");
    if (/not implemented|coming soon|TODO:?\s*implement/i.test(text)) {
      problems.push(`${relative(ROOT, file)}: stub marker found`);
    }
    const handlerRe =
      /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/;
    const constRe = /export\s+const\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/;
    const reExportRe = /export\s*\{[^}]*\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/;
    if (!handlerRe.test(text) && !constRe.test(text) && !reExportRe.test(text)) {
      problems.push(`${relative(ROOT, file)}: no exported HTTP handler`);
    }
  }
  assert.deepEqual(problems, []);
});

test("route files exist for the finance + payroll + integrations surface", () => {
  const expected = [
    "src/app/api/statements/pl/route.ts",
    "src/app/api/statements/balance-sheet/route.ts",
    "src/app/api/statements/cash-flow/route.ts",
    "src/app/api/statements/trial-balance/route.ts",
    "src/app/api/statements/vat/route.ts",
    "src/app/api/payroll/route.ts",
    "src/app/api/integrations/api-keys/route.ts",
    "src/app/api/integrations/webhooks/route.ts",
    "src/app/api/inventory/movements/route.ts",
    "src/app/api/inventory/transfers/route.ts",
    "src/app/api/sales/route.ts",
    "src/app/api/accounts/route.ts",
  ];
  for (const rel of expected) {
    assert.ok(existsSync(join(ROOT, rel)), `missing route file: ${rel}`);
  }
});
