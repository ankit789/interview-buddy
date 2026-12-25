// Signs in and asserts that no hidden problem content (evaluator notes, scoping
// answers, solution ladders) is served in page HTML. Read-only: creates no session.
// Usage: node e2e/check-problem-leak.mjs [baseUrl]
import "./load-env.mjs";
import fs from "node:fs";
import { chromium } from "playwright";

const BASE = process.argv[2] || "http://127.0.0.1:4500";
const { IB_EMAIL: EMAIL, IB_PASSWORD: PASSWORD } = process.env;
if (!EMAIL || !PASSWORD) { console.error("Set IB_EMAIL and IB_PASSWORD env vars to run this script."); process.exit(1); }

const problems = JSON.parse(fs.readFileSync(new URL("../lib/problems.json", import.meta.url), "utf8"));
const HIDDEN_KEYS = ["referenceNotes", "followUps", "requirements", "clarifications", "solutionLadder", "verificationTrace"];

const browser = await chromium.launch();
let failed = false;
try {
  const page = await browser.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });

  for (const path of ["/", "/interview/new?problem=splitwise"]) {
    const res = await page.request.get(BASE + path);
    const html = await res.text();
    // Positive control: a login redirect or error page must not count as a pass.
    const hasContent = html.includes(problems.find((p) => p.id === "splitwise").title);
    const leaked = HIDDEN_KEYS.filter((k) => html.includes(`${k}\\":`) || html.includes(`"${k}":`));
    const ok = res.ok() && hasContent && leaked.length === 0;
    if (!ok) failed = true;
    console.log(`${ok ? "PASS" : "FAIL"} ${path} ${Math.round(html.length / 1024)}KB content=${hasContent} leaked=[${leaked}]`);
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
