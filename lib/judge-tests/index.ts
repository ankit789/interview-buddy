import type { JudgeFile, JudgeLanguage } from "../judge";
import { boundedBlockingQueueHarness } from "./bounded-blocking-queue";

// ---------------------------------------------------------------------------
// Test harnesses: per problem + language, a builder that combines the
// candidate's code with hidden tests into runnable files. Harnesses report
// over a line protocol on stdout, which keeps them provider-agnostic:
//   TEST <name> PASS
//   TEST <name> FAIL <message>
// A "stress" prefix in the name marks probabilistic concurrency cases —
// the UI/evaluator treat a stress failure as a warning, not a hard fail.
// ---------------------------------------------------------------------------

export interface TestCaseResult {
  name: string;
  status: "pass" | "fail";
  message: string;
  isStress: boolean;
}

export interface JudgeReport {
  cases: TestCaseResult[];
  passed: number;
  failed: number;
  total: number;
  // True when the run produced no parseable results (crash before/without tests).
  harnessCrashed: boolean;
}

export interface TestHarness {
  problemId: string;
  language: JudgeLanguage;
  timeoutMs: number;
  // Builds the file set to execute; files[0] is the entry point.
  buildFiles: (candidateCode: string) => JudgeFile[];
}

const harnesses: TestHarness[] = [...boundedBlockingQueueHarness];

export function getHarness(problemId: string, language: string): TestHarness | undefined {
  return harnesses.find((h) => h.problemId === problemId && h.language === language);
}

export function problemHasHarness(problemId: string): boolean {
  return harnesses.some((h) => h.problemId === problemId);
}

export function parseJudgeOutput(stdout: string): JudgeReport {
  const cases: TestCaseResult[] = [];
  for (const line of stdout.split("\n")) {
    const m = line.match(/^TEST (\S+) (PASS|FAIL)\s*(.*)$/);
    if (!m) continue;
    cases.push({
      name: m[1],
      status: m[2] === "PASS" ? "pass" : "fail",
      message: m[3].trim(),
      isStress: m[1].startsWith("stress"),
    });
  }
  const passed = cases.filter((c) => c.status === "pass").length;
  return {
    cases,
    passed,
    failed: cases.length - passed,
    total: cases.length,
    harnessCrashed: cases.length === 0,
  };
}

// Java merge helper: single-file providers need the candidate class and the
// harness Main in one compilation unit, so imports are hoisted and deduped and
// `public` is stripped from the candidate's top-level classes (one public
// class per file rule). Skeletons are authored with package-private classes,
// so the strip is a safety net, not the expected path.
export function mergeJavaSources(candidateCode: string, harnessCode: string): string {
  const IMPORT_RE = /^import\s+[^;]+;\s*$/gm;
  const imports = new Set<string>();
  for (const src of [candidateCode, harnessCode]) {
    for (const m of src.match(IMPORT_RE) ?? []) imports.add(m.trim());
  }
  const stripBody = (src: string) =>
    src
      .replace(IMPORT_RE, "")
      .replace(/^\s*package\s+[^;]+;\s*$/gm, "")
      .replace(/^(\s*)public\s+(class|interface|enum|record)\s/gm, "$1$2 ");
  return `${[...imports].sort().join("\n")}\n\n${stripBody(candidateCode)}\n\n${stripBody(harnessCode)}\n`;
}
