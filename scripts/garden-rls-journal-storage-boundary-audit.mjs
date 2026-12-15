import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const garden = readFileSync("supabase/migrations/20261116000100_multi_user_rls.sql", "utf8");
const usernameBootstrap = readFileSync("supabase/migrations/20261124000100_unique_usernames.sql", "utf8");
const usernameSeed = usernameBootstrap.split("create or replace function public.gronote_claim_username")[0];
const username = readFileSync("supabase/migrations/20261130211935_make_username_claim_rpc_invoker_scoped.sql", "utf8");
const publicGrants = readFileSync("supabase/migrations/20261130000100_harden_public_data_access.sql", "utf8");
const journal = readFileSync("supabase-journal-photo-sync.sql", "utf8");
const storageMfa = readFileSync("supabase/storage-policies/require-active-session-mfa.sql", "utf8");

// Bootstrap migrations must be safe to re-run when an older version is still pending.
assert.ok(usernameBootstrap.includes("security invoker"), "The initial username-claim migration must not restore SECURITY DEFINER.");
assert.ok(usernameBootstrap.includes("grant select, insert, update on table public.gronote_usernames to authenticated"), "Replaying username bootstrap must preserve the invoker RPC table grants.");
assert.ok(usernameBootstrap.includes("on conflict (user_id) do nothing"), "Replaying username bootstrap must never overwrite an already claimed username.");
assert.doesNotMatch(usernameBootstrap, /on conflict\s*\(user_id\)\s*do update set username/i, "Username bootstrap must not reset existing usernames from stale auth metadata.");
assert.ok(publicGrants.includes("grant select, insert, update on table public.gronote_usernames to authenticated"), "Replaying public data hardening must preserve the invoker RPC table grants.");
assert.doesNotMatch(usernameBootstrap, /on conflict\s*\(user_id\)\s*do update set username/i, "Username bootstrap must not reset existing usernames from stale auth metadata.");
for (const [table, names] of [
  ["public.plants", ["Users can read own plants", "Users can insert own plants", "Users can update own plants", "Users can delete own plants"]],
  ["public.plant_logs", ["Users can read own plant logs", "Users can insert own plant logs", "Users can update own plant logs", "Users can delete own plant logs"]],
  ["public.user_plant_locations", ["Users can read own plant locations", "Users can insert own plant locations", "Users can update own plant locations", "Users can delete own plant locations"]]
]) {
  for (const name of names) assert.ok(garden.includes('drop policy if exists "' + name + '" on ' + table), "Bootstrap RLS migration must drop existing policy before recreating " + name + ".");
}

// Core garden records must have independent authenticated-owner policies for
// every supported operation. Admin access must not be smuggled into RLS.
for (const table of ["public.plants", "public.plant_logs", "public.user_plant_locations"]) {
  assert.ok(garden.includes("create policy"), "Owner-scoped policies must be declared.");
  assert.ok(garden.includes("on " + table), "Missing RLS policies for " + table + ".");
  assert.ok(garden.includes("for select to authenticated"), table + " must have an authenticated SELECT policy.");
  assert.ok(garden.includes("for insert to authenticated"), table + " must have an authenticated INSERT policy.");
  assert.ok(garden.includes("for update to authenticated"), table + " must have an authenticated UPDATE policy.");
  assert.ok(garden.includes("for delete to authenticated"), table + " must have an authenticated DELETE policy.");
}
assert.ok(garden.includes("(select auth.uid()) = user_id"), "Every garden record must be scoped to the authenticated owner.");
assert.ok(garden.includes("with check ((select auth.uid()) = user_id)"), "Writes must not allow reassignment to another owner.");
assert.ok(garden.includes("where p.id = plant_logs.plant_id and p.user_id = (select auth.uid())"),
  "Growth logs must be tied to a plant owned by the same authenticated user.");
assert.ok(garden.includes("drop policy if exists \"Users can manage own plants\""),
  "The broad legacy plant-management policy must be removed.");
assert.ok(garden.includes("drop policy if exists \"Users can manage own plant logs\""),
  "The broad legacy plant-log policy must be removed.");

// Username claims must execute as the caller, with row ownership enforced
// independently on reads and writes.
assert.ok(username.includes("alter function public.gronote_claim_username(text) security invoker"),
  "Username claiming must not run as SECURITY DEFINER.");
assert.ok(username.includes("on public.gronote_usernames for select to authenticated"), "Username reads must be authenticated.");
assert.ok(username.includes("on public.gronote_usernames for insert to authenticated"), "Username inserts must be authenticated.");
assert.ok(username.includes("on public.gronote_usernames for update to authenticated"), "Username updates must be authenticated.");
assert.ok(username.includes("using ((select auth.uid()) = user_id)"), "Username reads/updates must be owner-scoped.");
assert.ok(username.includes("with check ((select auth.uid()) = user_id)"), "Username writes must retain owner identity.");

// Journal photos must remain private, size/MIME constrained, and scoped to
// the first folder segment matching the authenticated user for all CRUD paths.
assert.ok(journal.includes("'journal-photos',\n  'journal-photos',\n  false,\n  10485760,\n  array['image/jpeg']"),
  "The journal photo bucket must be private and enforce its expected size and MIME limits.");
const photoOperations = [
  { operation: "select", policy: "Users can view own GROnote journal photos" },
  { operation: "insert", policy: "Users can upload own GROnote journal photos" },
  { operation: "update", policy: "Users can update own GROnote journal photos" },
  { operation: "delete", policy: "Users can delete own GROnote journal photos" }
];
for (const item of photoOperations) {
  assert.ok(journal.includes('create policy "' + item.policy + '"'), "Missing journal-photo " + item.operation + " policy.");
  assert.ok(journal.includes("on storage.objects for " + item.operation + " to authenticated"),
    "Journal-photo " + item.operation + " must be authenticated.");
}
assert.equal((journal.match(/\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/g) || []).length, 5,
  "Every journal photo policy must bind the first path segment to the authenticated owner, including UPDATE USING and WITH CHECK.");
assert.ok(journal.includes("set public = false"), "Bucket upsert must never make journal photos public.");

// Storage's restrictive MFA/session policy must apply to all authenticated
// operations, so permissive bucket policies cannot bypass the session guard.
assert.ok(storageMfa.includes('drop policy if exists "Require active session and enrolled MFA" on storage.objects'),
  "The restrictive Storage session policy must be replaceable idempotently.");
assert.ok(storageMfa.includes("as restrictive for all to authenticated"),
  "The active-session and MFA check must be a restrictive all-operation policy.");
assert.ok(storageMfa.includes("using (private.gronote_session_security_ok())"),
  "Storage reads/deletes must require an active secure session.");
assert.ok(storageMfa.includes("with check (private.gronote_session_security_ok())"),
  "Storage writes must require an active secure session.");

console.log("Garden RLS and journal Storage boundary audit passed: owner-scoped CRUD, same-owner plant/log relationship, invoker-scoped usernames, private photo paths and restrictive active-session/MFA enforcement.");
