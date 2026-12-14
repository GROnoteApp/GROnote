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
    else if (/\.sql$/i.test(entry.name)) sqlFiles.push(path);
  }
}
for (const root of roots) walk(root);
for (const name of readdirSync(".")) if (/^supabase.*\.sql$/i.test(name)) sqlFiles.push(name);
sqlFiles.sort();
assert.ok(sqlFiles.length >= 10, "Expected migration SQL files to be discovered.");

const escapeName = name => name.split(".").join("\\.");
function inspect(definition, tail, name) {
  const header = definition.slice(0, definition.search(/\bas\s+\$[a-z0-9_]*\$/i));
  if (!/\bsecurity\s+definer\b/i.test(header)) return { relevant: false, failures: [] };
  const pattern = escapeName(name);
  const grants = [...tail.matchAll(new RegExp("grant\\s+execute\\s+on\\s+function\\s+" + pattern + "\\s*\\([^;]*?\\)\\s+to\\s+([^;]+);", "gi"))];
  const revokes = [...tail.matchAll(new RegExp("revoke\\s+all\\s+on\\s+function\\s+" + pattern + "\\s*\\([^;]*?\\)\\s+from\\s+([^;]+);", "gi"))];
  const failures = [];
  if (!/\bset\s+search_path\s*=\s*''/i.test(header)) failures.push(name + " must pin an empty search_path.");
  if (grants.length !== 1) failures.push(name + " must have exactly one explicit EXECUTE grant.");
  if (revokes.length !== 1) failures.push(name + " must have exactly one explicit full privilege revocation.");
  let allowed = "";
  if (grants.length === 1) {
    const roles = grants[0][1].split(",").map(role => role.trim().toLowerCase()).filter(Boolean);
    if (roles.length !== 1 || !["service_role", "authenticated"].includes(roles[0])) failures.push(name + " has an over-broad EXECUTE grant.");
    else allowed = roles[0];
  }
  if (revokes.length === 1) {
    const revoked = revokes[0][1].split(",").map(role => role.trim().toLowerCase()).filter(Boolean);
    for (const role of ["public", "anon", "service_role", "authenticated"].filter(role => role !== allowed)) {
      if (!revoked.includes(role)) failures.push(name + " must revoke all privileges from " + role + ".");
    }
  }
  return { relevant: true, failures };
}

const fixtures = [
  ["create function public.safe() returns boolean language sql security definer set search_path = '' as $function$ select true; $function$;", "revoke all on function public.safe() from public, anon, authenticated; grant execute on function public.safe() to service_role;", true],
  ["create function public.unsafe() returns boolean language sql security definer as $function$ select true; $function$;", "grant execute on function public.unsafe() to public;", false],
  ["create function private.user_rpc() returns boolean language sql security definer set search_path = '' as $function$ select true; $function$;", "revoke all on function private.user_rpc() from public, anon, service_role; grant execute on function private.user_rpc() to authenticated;", true],
  ["create function public.wide() returns boolean language sql security definer set search_path = '' as $function$ select true; $function$;", "revoke all on function public.wide() from public, anon, authenticated; grant execute on function public.wide() to service_role, authenticated;", false]
];
for (const [definition, tail, expected] of fixtures) {
  const name = definition.match(/function\s+([a-z_][\w$]*\.[a-z_][\w$]*)/i)[1];
  const result = inspect(definition, tail, name);
  assert.equal(result.relevant && result.failures.length === 0, expected, "SECURITY DEFINER audit self-test failed.");
}

let checked = 0;
const failures = [];
for (const path of sqlFiles) {
  const source = readFileSync(path, "utf8");
  const starts = [...source.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+([a-z_][\w$]*\.[a-z_][\w$]*)\s*\(/gi)];
  const declared = [...source.matchAll(/\bsecurity\s+definer\b/gi)].length;
  let found = 0;
  for (let i = 0; i < starts.length; i++) {
    const section = source.slice(starts[i].index, i + 1 < starts.length ? starts[i + 1].index : source.length);
    const opening = section.match(/\bas\s+(\$[a-z0-9_]*\$)/i);
    if (!opening) {
      if (/\bsecurity\s+definer\b/i.test(section)) failures.push(path + ": SECURITY DEFINER body delimiter missing.");
      continue;
    }
    const delimiter = opening[1];
    const bodyStart = section.indexOf(delimiter) + delimiter.length;
    const closeAt = section.indexOf(delimiter, bodyStart);
    if (closeAt < 0) {
      if (/\bsecurity\s+definer\b/i.test(section.slice(0, bodyStart))) failures.push(path + ": SECURITY DEFINER body is not closed.");
      continue;
    }
    const definition = section.slice(0, closeAt + delimiter.length);
    const tail = section.slice(closeAt + delimiter.length);
    const result = inspect(definition, tail, starts[i][1]);
    if (result.relevant) {
      checked++;
      found++;
      failures.push(...result.failures.map(message => path + ": " + message));
    }
  }
  if (declared !== found) failures.push(path + ": every SECURITY DEFINER declaration must be attached to a discovered function.");
}
assert.ok(checked >= 6, "Expected at least six SECURITY DEFINER definitions; found " + checked + ".");
assert.deepEqual(failures, [], "Unsafe SECURITY DEFINER privileges found.\n" + failures.join("\n"));
console.log("PostgreSQL SECURITY DEFINER audit passed (" + checked + " definitions across " + sqlFiles.length + " SQL files).");
