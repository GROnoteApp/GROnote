import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const roots = ["supabase/migrations", "supabase-migrations", "supabase/storage-policies"];
const sqlFiles = [];
function walk(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (/\\.sql$/i.test(entry.name)) sqlFiles.push(path);
  }
}
for (const root of roots) walk(root);
for (const name of readdirSync(".")) {
  if (/^supabase.*\\.sql$/i.test(name)) sqlFiles.push(name);
}
sqlFiles.sort();
assert.ok(sqlFiles.length >= 10, "The database privilege audit must discover the migration and policy SQL surface.");

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&");

function inspectDefinition(definition, tail, qualifiedName) {
  const header = definition.slice(0, definition.search(/\\bas\\s+\\$[a-z0-9_]*\\$/i));
  const grants = [...tail.matchAll(new RegExp(
    "grant\\s+execute\\s+on\\s+function\\s+" + escapeRegExp(qualifiedName) +
    "\\s*\\([^;]*?\\)\\s+to\\s+([^;]+);", "gi"
  ))];
  const revokes = [...tail.matchAll(new RegExp(
    "revoke\\s+all\\s+on\\s+function\\s+" + escapeRegExp(qualifiedName) +
    "\\s*\\([^;]*?\\)\\s+from\\s+([^;]+);", "gi"
  ))];
  if (!/\\bsecurity\\s+definer\\b/i.test(header)) return { relevant: false, failures: [] };

  const failures = [];
  if (!/\\bset\\s+search_path\\s*=\\s*''/i.test(header)) {
    failures.push(qualifiedName + " must pin an empty search_path in its SECURITY DEFINER declaration.");
  }
  if (grants.length !== 1) {
    failures.push(qualifiedName + " must have exactly one explicit EXECUTE grant.");
  }
  if (revokes.length !== 1) {
    failures.push(qualifiedName + " must have exactly one explicit full privilege revocation.");
  }

  let allowedRole = "";
  if (grants.length === 1) {
    const roles = grants[0][1].split(",").map(role => role.trim().toLowerCase()).filter(Boolean);
    if (roles.length !== 1 || !["service_role", "authenticated"].includes(roles[0])) {
      failures.push(qualifiedName + " may grant EXECUTE only to service_role or authenticated, never PUBLIC or anon.");
    } else {
      allowedRole = roles[0];
    }
  }

  if (revokes.length === 1) {
    const revoked = revokes[0][1].split(",").map(role => role.trim().toLowerCase()).filter(Boolean);
    const required = ["public", "anon", "service_role", "authenticated"].filter(role => role !== allowedRole);
    for (const role of required) {
      if (!revoked.includes(role)) failures.push(qualifiedName + " must revoke all privileges from " + role + ".");
    }
  }
  return { relevant: true, failures };
}

const fixtures = [
  {
    definition: "create or replace function public.safe_rpc() returns boolean language sql security definer set search_path = '' as $function$ select true; $function$;",
    tail: "revoke all on function public.safe_rpc() from public, anon, authenticated; grant execute on function public.safe_rpc() to service_role;",
    valid: true
  },
  {
    definition: "create function public.unsafe_rpc() returns boolean language sql security definer as $function$ select true; $function$;",
    tail: "grant execute on function public.unsafe_rpc() to public;",
    valid: false
  },
  {
    definition: "create function private.user_rpc() returns boolean language sql security definer set search_path = '' as $function$ select true; $function$;",
    tail: "revoke all on function private.user_rpc() from public, anon, service_role; grant execute on function private.user_rpc() to authenticated;",
    valid: true
  },
  {
    definition: "create function public.wide_rpc() returns boolean language sql security definer set search_path = '' as $function$ select true; $function$;",
    tail: "revoke all on function public.wide_rpc() from public, anon, authenticated; grant execute on function public.wide_rpc() to service_role, authenticated;",
    valid: false
  }
];
for (const fixture of fixtures) {
  const result = inspectDefinition(fixture.definition, fixture.tail,
    fixture.definition.match(/function\\s+([a-z_][\\w$]*\\.[a-z_][\\w$]*)/i)[1]);
  assert.equal(result.relevant && result.failures.length === 0, fixture.valid,
    "SECURITY DEFINER privilege audit self-test failed.");
}

let checked = 0;
const failures = [];
for (const path of sqlFiles) {
  const source = readFileSync(path, "utf8");
  const starts = [...source.matchAll(/\\bcreate\\s+(?:or\\s+replace\\s+)?function\\s+([a-z_][\\w$]*\\.[a-z_][\\w$]*)\\s*\\(/gi)];
  const securityDefinerCount = [...source.matchAll(/\\bsecurity\\s+definer\\b/gi)].length;
  let foundDefinerCount = 0;

  for (let index = 0; index < starts.length; index++) {
    const start = starts[index].index;
    const nextStart = index + 1 < starts.length ? starts[index + 1].index : source.length;
    const declaration = source.slice(start, nextStart);
    const opening = declaration.match(/\\bas\\s+(\\$[a-z0-9_]*\\$)/i);
    if (!opening) {
      if (/\\bsecurity\\s+definer\\b/i.test(declaration)) {
        failures.push(path + ": a SECURITY DEFINER function has no auditable SQL body delimiter.");
      }
      continue;
    }
    const delimiter = opening[1];
    const closeAt = declaration.indexOf(delimiter, declaration.indexOf(delimiter) + delimiter.length);
    if (closeAt < 0) {
      if (/\\bsecurity\\s+definer\\b/i.test(declaration.slice(0, declaration.indexOf(delimiter)))) {
        failures.push(path + ": a SECURITY DEFINER function body is not closed.");
      }
      continue;
    }

    const definition = declaration.slice(0, closeAt + delimiter.length);
    const tail = declaration.slice(closeAt + delimiter.length);
    const name = starts[index][1];
    const result = inspectDefinition(definition, tail, name);
    if (result.relevant) {
      checked++;
      foundDefinerCount++;
      for (const failure of result.failures) failures.push(path + ": " + failure);
    }
  }
  if (securityDefinerCount !== foundDefinerCount) {
    failures.push(path + ": every SECURITY DEFINER declaration must be attached to a discovered, auditable function.");
  }
}

assert.ok(checked >= 6, "The audit must cover the current privileged database function set (found " + checked + ").");
assert.deepEqual(failures, [], "Unsafe SECURITY DEFINER function privileges found.\\n" + failures.join("\\n"));
console.log("PostgreSQL SECURITY DEFINER audit passed (" + checked + " function definitions across " + sqlFiles.length + " SQL files; empty search paths and least-privilege grants enforced).");
