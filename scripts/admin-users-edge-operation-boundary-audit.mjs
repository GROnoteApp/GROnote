import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
const section = (start, end) => {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, "Expected administrator handler section: " + start);
  return source.slice(a, b);
};

assert.ok(source.includes('const allowedOrigin = "https://gronote.pages.dev";') &&
  source.includes('requestOrigin !== allowedOrigin') &&
  source.includes('if (req.method === "OPTIONS")') &&
  source.includes('if (req.method !== "POST")'),
  "Admin endpoint must enforce the production origin and HTTP method boundary.");
assert.ok(source.includes('Deno.env.get("SUPABASE_ANON_KEY")') &&
  source.includes('Deno.env.get("' + ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_") + '")') &&
  source.includes('caller.auth.getUser(token)') &&
  source.includes('user.app_metadata?.role !== "admin"'),
  "Service-role access must follow verified user authentication and administrator-role validation.");
const serviceClient = source.indexOf('const admin = createClient(url, service');
const roleCheck = source.indexOf('user.app_metadata?.role !== "admin"');
assert.ok(serviceClient > roleCheck,
  "Service-role client must not be initialized before the administrator role check.");
assert.ok(source.includes('admin.rpc("gronote_user_has_verified_mfa"') &&
  source.includes('tokenClaims?.aal !== "aal2"') &&
  source.includes('admin.rpc("gronote_admin_session_is_active"') &&
  source.includes('activeSession !== true'),
  "Privileged actions must enforce verified MFA when required and a currently active Auth session.");
assert.ok(source.includes('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i') &&
  source.includes('typeof tokenClaims?.session_id === "string"'),
  "Administrator session identifiers must be present and UUID-validated.");
assert.ok(source.includes('p_key: "admin-api-ip:" + ip') &&
  source.includes('p_max_attempts: 120') &&
  source.includes('p_key: "admin-api-user:" + user.id') &&
  source.includes('p_max_attempts: 60') &&
  source.includes('if (ipRateError)') &&
  source.includes('if (rateError)'),
  "Administrator operations must enforce independent IP and account rate limits and fail closed.");
assert.ok(source.includes('readLimitedRequestBody(req, 16384)') &&
  source.includes('if (bodyResult.error)') &&
  source.includes('JSON.parse(rawBody)'),
  "Request bodies must be size-limited and malformed JSON rejected.");

const deleteHandler = section('async function deleteAccountById(targetId: string)', '\n    if (action === "delete-user")');
assert.ok(deleteHandler.includes('targetId === user.id') &&
  deleteHandler.includes('target.user.app_metadata?.role === "admin"'),
  "Deletion must reject self-deletion and administrator targets.");
assert.ok(deleteHandler.includes('await walkFolder(targetId)') &&
  deleteHandler.includes('storage.remove(batch)') &&
  deleteHandler.includes('admin.from(table).delete().eq("user_id", targetId)') &&
  deleteHandler.includes('admin.auth.admin.deleteUser(targetId)'),
  "Deletion must clean up target-owned Storage and database records before deleting Auth.");
assert.ok(deleteHandler.indexOf('admin.auth.admin.deleteUser(targetId)') >
  deleteHandler.indexOf('admin.from(table).delete()') &&
  deleteHandler.indexOf('admin.auth.admin.deleteUser(targetId)') >
  deleteHandler.indexOf('storage.remove(batch)'),
  "Auth deletion must remain the final destructive operation.");

const deleteEmail = section('if (action === "delete-email")', '\n    if (action === "list")');
assert.ok(deleteEmail.includes('.trim().toLowerCase()') &&
  deleteEmail.includes('admin.auth.admin.listUsers({ page, perPage: 200 })') &&
  deleteEmail.includes('data.users.find') &&
  deleteEmail.includes('while (page <= MAX_AUTH_USER_PAGES)') &&
  deleteEmail.includes('if (data.users.length < 200)') &&
  deleteEmail.includes('usersExhausted = true;') &&
  deleteEmail.includes('if (!usersExhausted)') &&
  deleteEmail.includes('}, 503);'),
  "Email-based deletion must normalize input, use bounded Auth pagination and fail closed when the directory exceeds the supported limit.");

const list = section('if (action === "list")', '\n    if (action === "invite")');
assert.ok(list.includes('allUsers.map(u => ({') &&
  list.includes('id: u.id') &&
  list.includes('email: u.email') &&
  list.includes('role: u.app_metadata?.role === "admin" ? "admin" : "user"') &&
  !list.includes('identities:') &&
  !list.includes('app_metadata:'),
  "User listing must return an explicit minimal projection rather than full Auth records.");

const invite = section('if (action === "invite")', '\n    if (action === "disable"');
assert.ok(invite.includes('target.origin !== appOrigin') &&
  invite.includes('target.searchParams.get("invite") !== "1"') &&
  invite.includes('admin.auth.admin.inviteUserByEmail(email') &&
  invite.includes('data: { name, full_name: name }'),
  "Invitation redirects must remain same-origin and explicitly marked as invitation returns.");

const status = section('if (action === "disable" || action === "enable")', '\n    return reply({ error: "Unknown action"');
assert.ok(status.includes('id === user.id') &&
  status.includes('target.user.app_metadata?.role === "admin"') &&
  status.includes('ban_duration: action === "disable" ? "876000h" : "none"'),
  "Account status changes must reject self and administrator targets and use an explicit action mapping.");
assert.ok(source.includes('return reply({ error: "Unknown action" }, 400)') &&
  source.includes('safeErrorCode(error)') &&
  source.includes('The administrator request could not be completed'),
  "Unknown actions must be rejected and unexpected provider errors must not be returned to clients.");

console.log("Administrator Edge Function operation boundary audit passed.");
