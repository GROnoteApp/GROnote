import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseFunctionConfig(config) {
  const sections = new Map();
  let currentName = null;
  for (const line of config.split(/\r?\n/)) {
    const header = line.match(/^\[functions\.([a-z0-9-]+)\]$/);
    if (header) {
      currentName = header[1];
      const section = sections.get(currentName) || { count: 0, values: [] };
      section.count++;
      sections.set(currentName, section);
      continue;
    }
    if (/^\s*\[/.test(line)) {
      currentName = null;
      continue;
    }
    if (currentName) {
      const setting = line.match(/^\s*verify_jwt\s*=\s*(.*?)\s*$/);
      if (setting) sections.get(currentName).values.push(setting[1]);
    }
  }
  return sections;
}

function validateFunctionConfig(functionNames, config) {
  const sections = parseFunctionConfig(config);
  const errors = [];
  for (const name of functionNames) {
    const section = sections.get(name);
    if (!section) errors.push(name + ": missing explicit [functions." + name + "] config section");
    else {
      if (section.count !== 1) errors.push(name + ": function config section must appear exactly once");
      if (section.values.length !== 1 || !["true", "false"].includes(section.values[0])) {
        errors.push(name + ": verify_jwt must be declared exactly once as true or false");
      }
    }
  }
  for (const name of sections.keys()) {
    if (!functionNames.includes(name)) errors.push(name + ": config section has no discovered index.ts entry point");
  }
  return errors;
}

const fixtures = [
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = true\n", errors: [] },
  { names: ["alpha"], config: "", errors: ["alpha: missing explicit [functions.alpha] config section"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = true\nverify_jwt = false\n", errors: ["alpha: verify_jwt must be declared exactly once as true or false"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = maybe\n", errors: ["alpha: verify_jwt must be declared exactly once as true or false"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = false\n[functions.orphan]\nverify_jwt = true\n", errors: ["orphan: config section has no discovered index.ts entry point"] },
  { names: ["alpha"], config: "[functions.alpha]\nverify_jwt = true\n[functions.alpha]\nverify_jwt = true\n", errors: ["alpha: function config section must appear exactly once", "alpha: verify_jwt must be declared exactly once as true or false"] }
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
