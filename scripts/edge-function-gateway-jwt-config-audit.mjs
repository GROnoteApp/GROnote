import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const config = readFileSync("supabase/config.toml", "utf8");
const root = "supabase/functions";
const handlers = readdirSync(root, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .filter(name => existsSync(join(root, name, "index.ts")))
  .sort();

const expectedGatewayJwtOptOuts = [
  "govee-sensor-sampler",
  "send-app-feedback",
  "send-feed-reminders",
  "username-login",
  "username-password-reset",
  "weekly-govee-summary",
  "weekly-outdoor-weather"
].sort();

function parseFunctionPolicies(source) {
  const sections = [...source.matchAll(/^\[functions\.([a-z0-9-]+)\]\s*\r?\n([\s\S]*?)(?=^\[|$)/gm)];
  const policies = new Map();
  for (const section of sections) {
    const name = section[1];
    assert.ok(!policies.has(name), "Duplicate Supabase function configuration section: " + name);
    const values = [...section[2].matchAll(/^\s*verify_jwt\s*=\s*(true|false)\s*$/gm)];
    assert.equal(values.length, 1, name + " must declare exactly one explicit verify_jwt boolean.");
    policies.set(name, values[0][1] === "true");
  }
  return policies;
}

const fixtures = [
  ["[functions.alpha]\nverify_jwt = true\n", true],
  ["[functions.alpha]\nverify_jwt = false\n", false]
];
for (const [fixture, expected] of fixtures) {
  assert.equal(parseFunctionPolicies(fixture).get("alpha"), expected);
}
assert.throws(() => parseFunctionPolicies("[functions.alpha]\n"), /exactly one explicit/);
assert.throws(() => parseFunctionPolicies("[functions.alpha]\nverify_jwt = true\n[functions.alpha]\nverify_jwt = false\n"), /Duplicate/);
assert.throws(() => parseFunctionPolicies("[functions.alpha]\nverify_jwt = maybe\n"), /exactly one explicit/);

const policies = parseFunctionPolicies(config);
assert.deepEqual([...policies.keys()].sort(), handlers,
  "Every deployed Edge Function must have exactly one explicit Supabase gateway JWT policy, with no stale or unknown entries.");
const optOuts = [...policies].filter(([, enabled]) => !enabled).map(([name]) => name).sort();
assert.deepEqual(optOuts, expectedGatewayJwtOptOuts,
  "Only the reviewed handler-authenticated endpoints may disable gateway JWT verification.");
for (const [name, enabled] of policies) {
  if (!expectedGatewayJwtOptOuts.includes(name)) {
    assert.equal(enabled, true, name + " must retain Supabase gateway JWT verification.");
  }
}
console.log("Explicit Edge Function gateway JWT configuration audit passed (" + handlers.length +
  " handlers; " + optOuts.length + " reviewed opt-outs; " + (handlers.length - optOuts.length) + " gateway-verified).");
