/**
 * Validates lib/problems.json against the Problem contract and the authoring-v2
 * quality bar. Structural checks always run; `--compile` additionally
 * compile-checks Java/Python starter skeletons when javac/python3 exist.
 *
 *   npx tsx scripts/validate-problems.ts [--compile]
 *
 * Exit code 0 = clean, 1 = violations found.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import problemsData from "../lib/problems.json";
import type { Problem } from "../lib/types";

const problems = problemsData as Problem[];

const KNOWN_LANGUAGES = ["java", "python", "typescript", "cpp"] as const;
const KNOWN_CONCURRENCY = ["correctness", "coordination", "scarcity"] as const;
const KNOWN_DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
const KNOWN_TYPES = [
  "system_design",
  "lld",
  "behavioral",
  "sdet_test_design",
  "sdet_framework_design",
] as const;

const V2_FIELDS = [
  "patterns",
  "starterCode",
  "referenceNotes",
  "followUps",
  "requirements",
  "clarifications",
  "concurrencyTypes",
  "solutionLadder",
  "verificationTrace",
] as const;

const errors: string[] = [];
const warnings: string[] = [];

function err(id: string, msg: string) {
  errors.push(`[${id}] ${msg}`);
}
function warn(id: string, msg: string) {
  warnings.push(`[${id}] ${msg}`);
}

// --- Base contract (every problem) ---------------------------------------

const seen = new Set<string>();
for (const p of problems) {
  const id = p.id ?? "<missing id>";
  if (seen.has(id)) err(id, "duplicate id");
  seen.add(id);

  for (const field of ["id", "title", "description", "statement", "category"] as const) {
    if (typeof p[field] !== "string" || p[field].trim() === "")
      err(id, `missing or empty required field "${field}"`);
  }
  if (!KNOWN_DIFFICULTIES.includes(p.difficulty))
    err(id, `invalid difficulty "${p.difficulty}"`);
  if (!KNOWN_TYPES.includes(p.type)) err(id, `invalid type "${p.type}"`);
  if (!Array.isArray(p.companies)) err(id, "companies must be an array");
  if (typeof p.timeMinutes !== "number" || p.timeMinutes < 10 || p.timeMinutes > 120)
    err(id, `timeMinutes ${p.timeMinutes} outside sane range 10-120`);

  // Statements must stay underspecified: naming the classes or patterns in the
  // prompt destroys the Requirements and Class Design phases.
  if (p.type === "lld" && /\b(use the \w+ pattern|create a class called)\b/i.test(p.statement))
    err(id, "statement prescribes classes/patterns — statements must stay underspecified");
}

// --- Authoring-v2 quality bar (problems that opted in) --------------------

for (const p of problems) {
  const isV2 = V2_FIELDS.some((f) => p[f] !== undefined);
  if (!isV2) continue;
  const id = p.id;

  if (!p.requirements || p.requirements.length < 3)
    err(id, "v2 problem needs >= 3 explicit requirements");
  if (!p.clarifications || p.clarifications.length < 2)
    err(id, "v2 problem needs >= 2 hidden clarifications");
  p.clarifications?.forEach((c, i) => {
    if (!c.question?.trim() || !c.answer?.trim())
      err(id, `clarifications[${i}] needs non-empty question and answer`);
  });
  if (!p.referenceNotes?.trim()) err(id, "v2 problem needs referenceNotes");
  if (p.difficulty !== "Easy" && (!p.followUps || p.followUps.length < 2))
    err(id, "Medium/Hard v2 problem needs >= 2 followUps");
  if (p.type === "lld" && (!p.patterns || p.patterns.length === 0))
    warn(id, "LLD v2 problem has no patterns tags");

  if (p.starterCode) {
    const langs = Object.keys(p.starterCode);
    for (const l of langs)
      if (!KNOWN_LANGUAGES.includes(l as (typeof KNOWN_LANGUAGES)[number]))
        err(id, `unknown starterCode language "${l}"`);
    for (const required of ["java", "python"])
      if (!langs.includes(required)) err(id, `starterCode missing required language "${required}"`);
  } else if (p.type === "lld") {
    err(id, "LLD v2 problem needs starterCode (java + python minimum)");
  }

  p.concurrencyTypes?.forEach((t) => {
    if (!KNOWN_CONCURRENCY.includes(t)) err(id, `invalid concurrencyType "${t}"`);
  });
  if (
    p.concurrencyTypes?.length &&
    !/thread|lock|concurren|atomic|race|synchron/i.test(p.referenceNotes ?? "")
  )
    err(id, "concurrency problem's referenceNotes never mention thread-safety");

  if (p.solutionLadder) {
    for (const s of p.solutionLadder) {
      if (!["bad", "good", "great"].includes(s.level))
        err(id, `invalid solutionLadder level "${s.level}"`);
      if (!s.approach?.trim() || !s.tradeoff?.trim())
        err(id, "solutionLadder steps need approach and tradeoff");
    }
    if (!p.solutionLadder.some((s) => s.level !== "bad"))
      err(id, "solutionLadder needs at least one good/great step");
  }
}

// --- Optional compile check of starter skeletons ---------------------------

function toolExists(cmd: string, args: string[]): boolean {
  try {
    execFileSync(cmd, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

if (process.argv.includes("--compile")) {
  const hasJavac = toolExists("javac", ["-version"]);
  const hasPython = toolExists("python3", ["--version"]);
  if (!hasJavac) warn("compile", "javac not found — skipping Java skeleton checks");
  if (!hasPython) warn("compile", "python3 not found — skipping Python skeleton checks");

  const dir = mkdtempSync(join(tmpdir(), "ib-skeletons-"));
  try {
    for (const p of problems) {
      if (!p.starterCode) continue;
      if (hasJavac && p.starterCode.java) {
        const file = join(dir, "Main.java");
        // Skeletons are interface stubs, not full programs — wrap-free compile
        // with -proc:none; unresolved TODO bodies are fine, syntax errors are not.
        writeFileSync(file, p.starterCode.java);
        try {
          execFileSync("javac", ["-proc:none", "-d", dir, file], { stdio: "pipe" });
        } catch (e) {
          err(p.id, `Java skeleton does not compile:\n${(e as { stderr?: Buffer }).stderr?.toString().slice(0, 500)}`);
        }
      }
      if (hasPython && p.starterCode.python) {
        const file = join(dir, "skeleton.py");
        writeFileSync(file, p.starterCode.python);
        try {
          execFileSync("python3", ["-m", "py_compile", file], { stdio: "pipe" });
        } catch (e) {
          err(p.id, `Python skeleton does not compile:\n${(e as { stderr?: Buffer }).stderr?.toString().slice(0, 500)}`);
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// --- Report ---------------------------------------------------------------

const v2Count = problems.filter((p) => V2_FIELDS.some((f) => p[f] !== undefined)).length;
console.log(`${problems.length} problems (${v2Count} authored v2)`);
for (const w of warnings) console.log(`  warn  ${w}`);
for (const e of errors) console.log(`  ERROR ${e}`);
if (errors.length > 0) {
  console.log(`\n${errors.length} error(s).`);
  process.exit(1);
}
console.log("OK");
