import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseFunctionConfig(config) {
  const sections = new Map();
  const pattern = /^\[functions\.([a-z0-9-]+)\]\s*\r?\n([\s\S]*?)(?=^\[|$)/gm;
  for (const match of config.matchAll(pattern)) {
    const name = match[1];
    const values = [...match[2].matchAll(/^\s*verify_jwt\s*=\s*(true|false)\s*$/gm)]
      .map(value => value[1]);
    sections.set(name, values);
  }
  return sections;
}

function validateFunctionConfig(functionNames, config) {
  const sections = parseFunctionConfig(config);
  const errors = [];
  for (const name of functionNames) {
    const values = sections.get(name);
    if (!values) errors.push(name + ": missing explicit [functions." + name + "] config section");
    else if (values.length !== 1) errors.push(name + ": verify_jwt must be declared exactly once");
  }
  for (const name of sections.keys()) {
    if (!functionNames.includes(name)) errors.push(name + ": config section has no discovered index.ts entry point");
  }
  return errors;
}

const fixtures = [
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = true\n", errors: [] },
  { names: ["alpha"], config: "", errors: ["alpha: missing explicit [functions.alpha] config section"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = true\nverify_jwt = false\n", errors: ["alpha: verify_jwt must be declared exactly once"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = maybe\n", errors: ["alpha: verify_jwt must be declared exactly once"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = false\n[functions.orphan]\nverify_jwt = true\n", errors: ["orphan: config section has no discovered index.ts entry point"] }
];
for (const fixture of fixtures) {
  assert.deepEqual(validateFunctionConfig(fixture.names, fixture.config), fixture.errors,
    "Gateway config completeness self-test failed.");
}

const functionsRoot = "supabase/functions";
const discoveredFunctions = readdirSync(functionsRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .filter(name => existsSync(join(functionsRoot, name, "index.ts")))
  .sort();
assert.ok(discoveredFunctions.length > 0, "Edge Function entry points must be discovered.");

const config = readFileSync("supabase/config.toml", "utf8");
const errors = validateFunctionConfig(discoveredFunctions, config);
assert.deepEqual(errors, [],
  "Every Edge Function must have one explicit gateway JWT setting, with no stale config sections.");

console.log("Edge Function gateway config completeness audit passed (" +
  discoveredFunctions.length + " entry points explicitly classified).");
