import { spawn } from "node:child_process";

const audits = [
  "scripts/npm-lifecycle-script-audit.mjs",
  "scripts/npm-lockfile-integrity-audit.mjs",
  "scripts/github-actions-shell-context-audit.mjs",
  "scripts/github-actions-trust-boundary-audit.mjs",
  "scripts/github-actions-action-pinning-audit.mjs",
  "scripts/github-actions-job-permissions-audit.mjs",
  "scripts/github-actions-artifact-boundary-audit.mjs",
  "scripts/github-actions-package-cache-audit.mjs",
  "scripts/github-actions-ci-efficiency-audit.mjs",
  "scripts/github-actions-runtime-boundary-audit.mjs",
  "scripts/github-actions-concurrency-boundary-audit.mjs",
  "scripts/edge-function-outbound-fetch-audit.mjs",
  "scripts/edge-function-outbound-destination-audit.mjs",
  "scripts/edge-function-cors-boundary-audit.mjs",
  "scripts/edge-function-http-method-policy-audit.mjs",
  "scripts/edge-function-dependency-import-audit.mjs",
  "scripts/edge-function-gateway-jwt-config-audit.mjs",
  "scripts/edge-function-service-role-session-audit.mjs",
  "scripts/security-audit.mjs",
  "scripts/growth-log-html-escape-test.mjs",
  "scripts/journal-log-render-safety-audit.mjs",
  "scripts/journal-log-format-once-audit.mjs",
  "scripts/journal-brand-format-replacement-audit.mjs",
  "scripts/journal-line-filter-in-place-audit.mjs",
  "scripts/journal-usage-plant-count-reuse-audit.mjs",
  "scripts/journal-rainfall-single-pass-audit.mjs",
  "scripts/journal-rainfall-direct-iteration-audit.mjs",
  "scripts/tag-colour-lookup-cache-audit.mjs",
  "scripts/journal-nutrient-brand-format-cache-audit.mjs",
  "scripts/nutrient-brand-lookup-cache-audit.mjs",
  "scripts/nutrient-note-direct-iteration-audit.mjs",
  "scripts/plant-card-setup-label-single-pass-audit.mjs",
  "scripts/journal-sort-helper-reuse-audit.mjs",
  "scripts/journal-date-formatter-reuse-audit.mjs",
  "scripts/journal-medium-setup-single-pass-audit.mjs",
  "scripts/plant-library-single-pass-index-audit.mjs",
  "scripts/plant-library-filter-single-pass-audit.mjs",
  "scripts/plant-library-delete-id-index-single-pass-audit.mjs",
  "scripts/journal-location-setup-direct-format-audit.mjs",
  "scripts/overdue-feed-popup-direct-iteration-audit.mjs",
  "scripts/initial-medium-setup-normalize-once-audit.mjs",
  "scripts/plant-location-options-single-pass-audit.mjs",
  "scripts/journal-timeline-single-pass-preparation-audit.mjs",
  "scripts/journal-timeline-direct-iteration-audit.mjs",
  "scripts/journal-rainfall-static-lookups-audit.mjs",
  "scripts/journal-quick-entry-order-audit.mjs",
  "scripts/plant-search-journal-content-audit.mjs",
  "scripts/plant-search-normalize-once-audit.mjs",
  "scripts/plant-search-no-value-array-audit.mjs",
  "scripts/plant-search-normalizer-reuse-audit.mjs",
  "scripts/plant-search-empty-query-fast-path-audit.mjs",
  "scripts/plant-location-options-reuse-audit.mjs",
  "scripts/plant-location-equipment-settings-reuse-audit.mjs",
  "scripts/plant-location-plant-count-reuse-audit.mjs",
  "scripts/plant-location-view-reuse-audit.mjs",
  "scripts/plant-location-group-render-single-pass-audit.mjs",
  "scripts/plant-location-group-aggregation-audit.mjs",
  "scripts/plant-filter-reminder-direct-iteration-audit.mjs",
  "scripts/weekly-outdoor-weather-direct-iteration-audit.mjs",
  "scripts/weekly-weather-summary-single-pass-audit.mjs",
  "scripts/weekly-weather-dedupe-id-set-audit.mjs",
  "scripts/weekly-weather-location-index-audit.mjs",
  "scripts/weekly-rainfall-single-pass-total-audit.mjs",
  "scripts/weekly-rainfall-plant-selection-audit.mjs",
  "scripts/journal-pdf-equipment-grouping-audit.mjs",
  "scripts/journal-pdf-location-equipment-single-pass-audit.mjs",
  "scripts/plant-location-startup-single-pass-audit.mjs",
  "scripts/feed-reminder-date-direct-parsing-audit.mjs",
  "scripts/plant-setup-direct-membership-audit.mjs",
  "scripts/journal-pdf-setup-single-pass-audit.mjs",
  "scripts/plant-setup-form-single-pass-audit.mjs",
  "scripts/journal-photo-render-single-pass-audit.mjs",
  "scripts/nutrient-selection-single-pass-audit.mjs",
  "scripts/journal-tank-fill-direct-line-scan-audit.mjs",
  "scripts/cloud-plant-index-single-pass-audit.mjs",
  "scripts/compost-render-shared-preparation-audit.mjs",
  "scripts/journal-watering-can-line-single-pass-audit.mjs",
  "scripts/journal-usage-direct-iteration-audit.mjs",
  "scripts/plant-location-filter-membership-audit.mjs",
  "scripts/plant-location-membership-reuse-audit.mjs",
  "scripts/plant-location-order-single-pass-audit.mjs",
  "scripts/compost-year-reuse-audit.mjs",
  "scripts/compost-group-render-single-pass-audit.mjs",
  "scripts/plant-card-unused-location-details-audit.mjs",
  "scripts/plant-card-quantity-summary-reuse-audit.mjs",
  "scripts/plant-location-display-state-reuse-audit.mjs",
  "scripts/compost-archive-sort-key-reuse-audit.mjs",
  "scripts/plant-card-id-reuse-audit.mjs",
  "scripts/plant-search-no-results-audit.mjs",
  "scripts/reduced-motion-accessibility-audit.mjs",
  "scripts/keyboard-focus-accessibility-audit.mjs",
  "scripts/mobile-touch-target-accessibility-audit.mjs",
  "scripts/crop-icon-accessibility-audit.mjs",
  "scripts/crop-thumbnail-artwork-audit.mjs",
  "scripts/accent-theme-hover-selector-audit.mjs",
  "scripts/malformed-image-css-audit.mjs",
  "scripts/white-page-canvas-audit.mjs",
  "scripts/plant-card-location-render-safety-audit.mjs",
  "scripts/plant-card-feed-reminder-render-audit.mjs",
  "scripts/plant-filter-feed-reminder-single-pass-audit.mjs",
  "scripts/cloud-journal-log-index-by-plant-audit.mjs",
  "scripts/cloud-plant-local-cache-index-reuse-audit.mjs",
  "scripts/cloud-plant-merge-single-pass-audit.mjs",
  "scripts/plant-form-edit-record-reuse-audit.mjs",
  "scripts/supabase-sdk-inflight-load-audit.mjs",
  "scripts/plant-autocomplete-library-reuse-audit.mjs",
  "scripts/optional-advanced-tools-discovery-audit.mjs",
  "scripts/qr-nfc-payload-boundary-audit.mjs",
  "scripts/auth-overlay-dom-boundary-audit.mjs",
  "scripts/auth-event-delegation-boundary-audit.mjs",
  "scripts/profile-username-update-boundary-audit.mjs",
  "scripts/sign-in-email-change-request-boundary-audit.mjs",
  "scripts/settings-event-delegation-boundary-audit.mjs",
  "scripts/admin-account-action-boundary-audit.mjs",
  "scripts/admin-users-edge-operation-boundary-audit.mjs",
  "scripts/admin-users-auth-pagination-boundary-audit.mjs",
  "scripts/admin-session-account-state-boundary-audit.mjs",
  "scripts/welcome-feedback-email-boundary-audit.mjs",
  "scripts/welcome-email-one-time-delivery-audit.mjs",
  "scripts/scheduled-feed-reminder-data-boundary-audit.mjs",
  "scripts/outdoor-weather-auth-boundary-audit.mjs",
  "scripts/overdue-feed-reminder-dom-boundary-audit.mjs",
  "scripts/scanner-ui-dom-boundary-audit.mjs",
  "scripts/plant-autocomplete-dom-boundary-audit.mjs",
  "scripts/plant-photo-dom-render-audit.mjs",
  "scripts/plant-photo-thumbnail-consistency-audit.mjs",
  "scripts/plant-card-photo-loading-audit.mjs",
  "scripts/dom-data-driven-location-controls-audit.mjs",
  "scripts/dom-location-selects-and-tabs-audit.mjs",
  "scripts/admin-user-list-dom-render-audit.mjs",
  "scripts/growing-location-settings-dom-audit.mjs",
  "scripts/growing-location-cloud-name-single-pass-audit.mjs",
  "scripts/compost-year-filter-dom-audit.mjs",
  "scripts/compost-feed-reminder-deactivation-audit.mjs",
  "scripts/compost-reminders-direct-collection-audit.mjs",
  "scripts/location-group-count-and-card-render-single-pass-audit.mjs",
  "scripts/journal-log-edit-unique-match-single-pass-audit.mjs",
  "scripts/journal-volume-detail-line-single-pass-audit.mjs",
  "scripts/journal-fed-line-prune-single-pass-audit.mjs",
  "scripts/nutrient-restore-line-header-single-pass-audit.mjs",
  "scripts/nutrient-selection-parse-lines-single-pass-audit.mjs",
  "scripts/nutrient-merge-product-index-audit.mjs",
  "scripts/nutrient-checkbox-product-index-reuse-audit.mjs",
  "scripts/personal-plant-library-dom-render-audit.mjs",
  "scripts/personal-plant-library-migration-set-audit.mjs",
  "scripts/journal-photo-preview-dom-audit.mjs",
  "scripts/multisow-container-dom-render-audit.mjs",
  "scripts/multisow-container-fragment-render-audit.mjs",
  "scripts/multisow-container-state-restore-audit.mjs",
  "scripts/nutrient-catalog-dom-render-audit.mjs",
  "scripts/nutrient-restoration-index-reuse-audit.mjs",
  "scripts/nutrient-edit-restoration-index-audit.mjs",
  "scripts/nutrient-edit-parsed-state-reuse-audit.mjs",
  "scripts/location-added-confirmation-dom-audit.mjs",
  "scripts/pdf-popup-opener-isolation-audit.mjs",
  "scripts/auth-log-redaction-audit.mjs",
  "scripts/edge-function-log-redaction-audit.mjs",
  "scripts/service-worker-cache-policy-test.mjs",
  "scripts/github-actions-supply-chain-permissions-audit.mjs",
  "scripts/browser-auth-session-storage-boundary-audit.mjs",
  "scripts/journal-photo-storage-policy-reconciliation-audit.mjs",
  "scripts/weekly-outdoor-weather-data-boundary-audit.mjs",
  "scripts/weekly-weather-processing-boundary-audit.mjs",
  "scripts/weekly-weather-location-count-direct-loop-audit.mjs",
  "scripts/weekly-weather-direct-location-validation-audit.mjs",
  "scripts/weekly-weather-plant-location-index-audit.mjs",
  "scripts/picker-handler-audit.mjs",
  "scripts/response-headers-audit.mjs",
  "scripts/rate-limit-migration-audit.mjs",
  "scripts/rate-limit-cleanup-audit.mjs",
  "scripts/rate-limit-cleanup-sampling-audit.mjs",
  "scripts/scheduled-edge-rate-limit-cleanup-audit.mjs",
  "scripts/cron-auth-audit.mjs",
  "scripts/upstream-json-response-audit.mjs",
  "scripts/request-body-timeout-audit.mjs",
  "scripts/password-reset-enumeration-audit.mjs",
  "scripts/feedback-response-size-audit.mjs",
  "scripts/username-login-enumeration-audit.mjs",
  "scripts/auth-redirect-origin-boundary-audit.mjs",
  "scripts/feed-reminder-cron-secret-audit.mjs",
  "scripts/feed-reminder-delivery-claim-audit.mjs",
  "scripts/scheduled-cron-security-audit.mjs",
  "scripts/edge-function-gateway-auth-audit.mjs",
  "scripts/edge-function-gateway-config-completeness-audit.mjs",
  "scripts/database-bootstrap-rls-audit.mjs",
  "scripts/account-deletion-storage-audit.mjs",
  "scripts/admin-storage-folder-traversal-boundary-audit.mjs",
  "scripts/admin-storage-pagination-bounds-audit.mjs",
  "scripts/pg-net-response-archive-retention-audit.mjs",
  "scripts/pg-cron-run-history-retention-audit.mjs",
  "scripts/bounded-retention-cron-reconciliation-audit.mjs",
  "scripts/migration-source-integrity-audit.mjs",
  "scripts/migration-replay-boundary-audit.mjs",
  "scripts/client-log-redaction-audit.mjs",
  "scripts/auth-session-race-audit.mjs",
  "scripts/postgres-security-definer-audit.mjs",
  "scripts/postgres-cron-private-data-boundary-audit.mjs",
  "scripts/garden-rls-journal-storage-boundary-audit.mjs",
  "scripts/feed-reminder-rls-session-guard-audit.mjs",
  "scripts/journal-photo-signed-url-lifecycle-audit.mjs",
  "scripts/journal-photo-cache-prune-single-pass-audit.mjs",
  "scripts/journal-photo-cache-account-clear-audit.mjs",
  "scripts/garden-backup-export-audit.mjs",
  "scripts/automatic-garden-backup-audit.mjs",
  "scripts/cloud-garden-restore-audit.mjs",
  "scripts/offline-account-cache-isolation-audit.mjs",
  "scripts/auth-event-private-photo-cache-cleanup-audit.mjs",
  "scripts/security-audit-runner-inventory-audit.mjs",
  "scripts/security-audit-runner-env-boundary-audit.mjs",
  "scripts/security-audit-runner-resource-boundary-audit.mjs",
  "scripts/github-actions-pwa-icon-automation-boundary-audit.mjs",
  "scripts/codeql-manual-dispatch-boundary-audit.mjs",
  "scripts/github-actions-manual-dispatch-privilege-boundary-audit.mjs",
  "scripts/github-actions-token-exposure-audit.mjs",
  "scripts/github-actions-secret-exposure-audit.mjs",
  "scripts/github-actions-job-timeout-audit.mjs",
  "scripts/github-actions-trigger-boundary-audit.mjs",
  "scripts/github-actions-job-dependency-graph-audit.mjs",
  "scripts/github-actions-fail-open-tolerance-audit.mjs",
  "scripts/github-actions-explicit-shell-audit.mjs",
  "scripts/github-actions-shell-expression-audit.mjs",
  "scripts/github-actions-checkout-credential-persistence-audit.mjs",
  "scripts/github-actions-runner-isolation-audit.mjs",
  "scripts/codeql-analysis-configuration-audit.mjs",
  "scripts/public-schema-default-privileges-audit.mjs"
];

const auditEnvironment = Object.fromEntries(
  ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "WINDIR"]
    .filter((key) => typeof process.env[key] === "string")
    .map((key) => [key, process.env[key]])
);

const concurrency = 4;
const results = new Array(audits.length);
let nextIndex = 0;

const auditTimeoutMs = 120_000;
const maxOutputBytes = 1024 * 1024;

function runAudit(script) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [script], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
      env: auditEnvironment
    });
    let stdout = "";
    let stderr = "";
    let capturedBytes = 0;
    let failureReason = "";
    let settled = false;
    const timeout = setTimeout(() => {
      failureReason = "Audit exceeded the " + auditTimeoutMs + " ms execution limit.";
      child.kill("SIGKILL");
    }, auditTimeoutMs);

    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    }

    function capture(stream, chunk) {
      if (failureReason) return;
      const chunkBytes = Buffer.byteLength(chunk, "utf8");
      if (capturedBytes + chunkBytes > maxOutputBytes) {
        failureReason = "Audit output exceeded the " + maxOutputBytes + " byte capture limit.";
        child.kill("SIGKILL");
        return;
      }
      capturedBytes += chunkBytes;
      if (stream === "stdout") stdout += chunk;
      else stderr += chunk;
    }

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => capture("stdout", chunk));
    child.stderr.on("data", chunk => capture("stderr", chunk));
    child.on("error", error => finish({
      script, code: 1, stdout, stderr: stderr + error.message
    }));
    child.on("close", code => finish({
      script,
      code: failureReason ? 1 : (code ?? 1),
      stdout,
      stderr: failureReason ? stderr + failureReason + "\\n" : stderr
    }));
  });
}

async function worker() {
  while (true) {
    const index = nextIndex++;
    if (index >= audits.length) return;
    results[index] = await runAudit(audits[index]);
  }
}

console.log("Running " + audits.length + " independent security audits with up to " + concurrency + " concurrent processes.");
await Promise.all(Array.from({ length: concurrency }, () => worker()));

let failures = 0;
for (const result of results) {
  console.log();
  console.log("--- " + result.script + " (" + (result.code === 0 ? "PASS" : "FAIL") + ") ---");
  if (result.stdout.trim()) process.stdout.write(result.stdout.endsWith(String.fromCharCode(10)) ? result.stdout : result.stdout + String.fromCharCode(10));
  if (result.stderr.trim()) process.stderr.write(result.stderr.endsWith(String.fromCharCode(10)) ? result.stderr : result.stderr + String.fromCharCode(10));
  if (result.code !== 0) failures++;
}

console.log();
console.log("Security audit batch: " + (audits.length - failures) + "/" + audits.length + " passed.");
if (failures) {
  console.error(failures + " security audit(s) failed.");
  process.exitCode = 1;
} else {
  console.log("All security audits passed.");
}
