import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const setupFiles = ["supabase-location-sync.sql"];

function inspectSetupSql(source) {
  const normalized = source.replace(/--[^\\n]*/g, " ").replace(/\\s+/g, " ").toLowerCase();
  const failures = [];
  const table = "public.user_plant_locations";

  if (!/create table if not exists public\\.user_plant_locations\\s*\\(/i.test(normalized)) {
    failures.push("must declare the public.user_plant_locations bootstrap table");
  }
  if (!/alter table public\\.user_plant_locations enable row level security\\s*;/i.test(normalized)) {
    failures.push("must enable row-level security on public.user_plant_locations");
  }
  if (!/user_id uuid primary key references auth\\.users\\(id\\) on delete cascade/i.test(normalized)) {
    failures.push("must bind each location record to an Auth user with cascading deletion");
  }

  const policies = [
    {
      operation: "select",
      pattern: /create policy "[^"]+" on public\\.user_plant_locations for select using \\(auth\\.uid\\(\\) = user_id\\)\\s*;/i
    },
    {
      operation: "insert",
      pattern: /create policy "[^"]+" on public\\.user_plant_locations for insert with check \\(auth\\.uid\\(\\) = user_id\\)\\s*;/i
    },
    {
      operation: "update",
      pattern: /create policy "[^"]+" on public\\.user_plant_locations for update using \\(auth\\.uid\\(\\) = user_id\\) with check \\(auth\\.uid\\(\\) = user_id\\)\\s*;/i
    }
  ];
  for (const policy of policies) {
    if (!policy.pattern.test(normalized)) {
      failures.push("must retain an authenticated-owner " + policy.operation + " policy for " + table);
    }
  }
  return failures;
}

const fixture = `
create table if not exists public.user_plant_locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  locations jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_plant_locations enable row level security;
create policy "Users can read their own plant locations"
  on public.user_plant_locations for select using (auth.uid() = user_id);
create policy "Users can insert their own plant locations"
  on public.user_plant_locations for insert with check (auth.uid() = user_id);
create policy "Users can update their own plant locations"
  on public.user_plant_locations for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;
assert.deepEqual(inspectSetupSql(fixture), [], "Valid owner-scoped setup SQL must pass.");
assert.ok(inspectSetupSql(fixture.replace("enable row level security;", "disable row level security;")).some(x => x.includes("enable row-level security")), "Missing RLS must fail.");
assert.ok(inspectSetupSql(fixture.replace("using (auth.uid() = user_id)", "using (true)")).some(x => x.includes("select policy")), "Unscoped SELECT must fail.");
assert.ok(inspectSetupSql(fixture.replace("with check (auth.uid() = user_id);", "with check (true);")).some(x => x.includes("insert policy") || x.includes("update policy")), "Unscoped write checks must fail.");

let checked = 0;
const failures = [];
for (const file of setupFiles) {
  if (!existsSync(file)) {
    failures.push("Required SQL bootstrap file is missing: " + file);
    continue;
  }
  checked++;
  failures.push(...inspectSetupSql(readFileSync(file, "utf8")).map(message => file + ": " + message + "."));
}
assert.equal(checked, setupFiles.length, "All declared SQL bootstrap files must be inspected.");
assert.deepEqual(failures, [], "Database bootstrap RLS audit failed.\\n" + failures.join("\\n"));
console.log("Database bootstrap RLS audit passed (" + checked + " setup SQL files; RLS and owner-scoped read/write policies verified).");
