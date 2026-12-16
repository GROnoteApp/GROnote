import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function inspectCodeQLWorkflow(source) {
  const issues = [];
  const lines = source.split("\n");
  const actionLines = [];
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^\s*-\s*uses:\s*([^\s#]+)/);
    if (!match) continue;
    if (/^github\/codeql-action\/(?:init|analyze)@/i.test(match[1])) {
      actionLines.push({ line: index + 1, reference: match[1], kind: match[1].split("/").pop().split("@")[0] });
    }
  }
  const init = actionLines.filter(item => item.kind === "init");
  const analyze = actionLines.filter(item => item.kind === "analyze");
  if (init.length !== 1) issues.push("must contain exactly one github/codeql-action/init step.");
  if (analyze.length !== 1) issues.push("must contain exactly one github/codeql-action/analyze step.");
  if (init.length === 1 && analyze.length === 1) {
    if (init[0].line >= analyze[0].line) issues.push("CodeQL initialization must precede analysis.");
    const initSha = init[0].reference.match(/@([a-f0-9]{40})$/i)?.[1];
    const analyzeSha = analyze[0].reference.match(/@([a-f0-9]{40})$/i)?.[1];
    if (!initSha || !analyzeSha || initSha !== analyzeSha) {
      issues.push("CodeQL init and analyze must use the same immutable 40-character commit SHA.");
    }
  }
  const initIndex = init.length === 1 ? lines.findIndex(line => line.includes(init[0].reference)) : -1;
  const analyzeIndex = analyze.length === 1 ? lines.findIndex(line => line.includes(analyze[0].reference)) : -1;
  const initBlock = initIndex < 0 ? "" : lines.slice(initIndex + 1, analyzeIndex < 0 ? undefined : analyzeIndex).join("\n");
  const analyzeBlock = analyzeIndex < 0 ? "" : lines.slice(analyzeIndex + 1).join("\n");
  if (!/^\s+languages:\s*javascript-typescript\s*$/m.test(initBlock)) {
    issues.push("CodeQL must explicitly analyze javascript-typescript.");
  }
  if (!/^\s+queries:\s*security-extended\s*$/m.test(initBlock)) {
    issues.push("CodeQL must retain the security-extended query suite.");
  }
  if (!/^\s+upload:\s*\$\{\{\s*github\.event_name\s*!=\s*'pull_request'\s*\|\|\s*github\.event\.pull_request\.head\.repo\.full_name\s*==\s*github\.repository\s*\}\}\s*$/m.test(analyzeBlock)) {
    issues.push("SARIF upload must be disabled for fork pull requests and retained for trusted events.");
  }
  return issues;
}

const shaA = "a".repeat(40);
const shaB = "b".repeat(40);
const safe = [
  "jobs:",
  "  analyze:",
  "    steps:",
  "      - name: Initialize CodeQL",
  "        uses: github/codeql-action/init@" + shaA,
  "        with:",
  "          languages: javascript-typescript",
  "          queries: security-extended",
  "      - name: Perform CodeQL analysis",
  "        uses: github/codeql-action/analyze@" + shaA,
  "        with:",
  "          upload: " + "$" + "{{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}"
].join("\n");
const fixtures = [
  { source: safe, valid: true },
  { source: safe.replace("queries: security-extended", "queries: security-and-quality"), valid: false },
  { source: safe.replace("languages: javascript-typescript", "languages: javascript"), valid: false },
  { source: safe.replace("analyze@" + shaA, "analyze@" + shaB), valid: false },
  { source: safe.replace("upload: " + "$" + "{{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}", "upload: true"), valid: false },
  { source: safe.replace("      - name: Initialize CodeQL", "      - name: Perform CodeQL analysis").replace("      - name: Perform CodeQL analysis\n        uses: github/codeql-action/analyze@" + shaA, "      - name: Initialize CodeQL\n        uses: github/codeql-action/init@" + shaA), valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectCodeQLWorkflow(fixture.source).length === 0, fixture.valid,
    "CodeQL configuration security fixture failed.");
}

const path = ".github/workflows/codeql.yml";
const source = readFileSync(path, "utf8");
const issues = inspectCodeQLWorkflow(source);
assert.deepEqual(issues, [], "CodeQL analysis configuration violations found:\n" + issues.join("\n"));
console.log("CodeQL analysis configuration audit passed (immutable matching init/analyze versions, JavaScript/TypeScript, security-extended queries, fork-safe SARIF upload).");
