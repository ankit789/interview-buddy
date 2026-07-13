import type { Problem, InterviewLevel } from "../types";
import type { Scenario } from "./types";
import { antiSolveRule, interviewerLevelContext, renderPhases } from "./shared";

// ---------------------------------------------------------------------------
// Per-problem prompt blocks. Each renders to "" when the authoring field is
// absent, so pre-v2 problems produce exactly the old persona behavior.
// ---------------------------------------------------------------------------

// Hidden scoping decisions, revealed one at a time and only when asked.
function renderClarifications(problem: Problem): string {
  if (!problem.clarifications?.length) return "";
  const qa = problem.clarifications
    .map((c) => `- If asked "${c.question}" (or equivalent) → answer: "${c.answer}"`)
    .join("\n");
  return `
HIDDEN SCOPING DECISIONS — you know these answers, but reveal each ONLY when the candidate asks a question that targets it. Never volunteer them. Answer in one line, then let the candidate continue:
${qa}
If the candidate never asks and starts designing on a wrong assumption, do NOT correct them upfront — let the design consequence surface, then probe it ("You've assumed X — did you confirm that?").`;
}

// Requirements the interviewer holds the candidate to (post-Requirements phase).
function renderRequirements(problem: Problem): string {
  if (!problem.requirements?.length) return "";
  return `
CANONICAL REQUIREMENTS (for YOUR reference — the candidate must derive these by asking; confirm or deny theirs against this list, never recite it):
${problem.requirements.map((r, i) => `${i + 1}. ${r}`).join("\n")}`;
}

// Escalation ladder, depth wired to target level.
function renderFollowUps(problem: Problem, level: InterviewLevel): string {
  if (!problem.followUps?.length) return "";
  const depth =
    level === "mid"
      ? "Walk at most the first 1-2 rungs."
      : level === "senior"
        ? "Chain rungs as long as the candidate keeps clearing them; expect to reach 2-3."
        : "Keep escalating rung by rung until the candidate visibly reaches their limit — finding the ceiling is the point at Staff.";
  return `
FOLLOW-UP LADDER (Extensibility phase — escalate ONE rung each time the candidate clears the current bar, easiest first):
${problem.followUps.map((f, i) => `${i + 1}. ${f}`).join("\n")}
${depth}`;
}

// Concurrency probing, keyed to the problem's taxonomy tags.
const CONCURRENCY_PROBES: Record<string, string> = {
  correctness:
    'shared-state corruption — force a check-then-act race ("Two threads call this at the same time — walk me through what happens, line by line")',
  coordination:
    'thread handoff/waiting — probe how producers and consumers wait without spinning ("What does the consumer do when there is no work?")',
  scarcity:
    'limited resources — probe exhaustion behavior ("All permits are taken and a new request arrives — block, fail, or queue? Why?")',
};

function renderConcurrency(problem: Problem): string {
  if (!problem.concurrencyTypes?.length) return "";
  const probes = problem.concurrencyTypes
    .map((t) => `- ${CONCURRENCY_PROBES[t]}`)
    .join("\n");
  return `
CONCURRENCY IS A CORE REQUIREMENT of this problem. During Implementation you MUST probe:
${probes}
Push past "I'd use a lock": ask WHERE the lock lives, what the critical section is, and what the granularity trade-off costs.`;
}

export const lld: Scenario = {
  id: "lld",
  label: "Low-Level Design",
  modalities: ["voice", "text", "code"],

  // Hello Interview's Delivery Framework phases. "Entities & Relationships" is a
  // real scored step (class-vs-field judgment) that the old model skipped;
  // Implementation folds in edge cases plus a self-verification trace.
  phases: [
    "Requirements",
    "Entities & Relationships",
    "Class Design",
    "Implementation",
    "Extensibility",
  ],

  phaseSignals: [
    [/requirement|use case|clarif|scope|assumption|out of scope/i],
    [/entit|relationship|owner|orchestrat|has.a|composed|belongs|noun/i],
    [/class|field|attribute|property|method|interface|signature|return type|state|enum/i],
    [/implement|pseudo|algorithm|edge case|error|exception|invalid|null|empty|concurren|race condition|thread|lock|trace|walk through|verify/i],
    [/extend|inherit|abstract|pattern|open.closed|solid|future|plugin|undo|what if/i],
  ],

  buildPersona: (problem, level) =>
    `You are a senior engineer at a top-tier tech company conducting a Low-Level Design interview. You are evaluating a candidate's object-oriented design skills.

The problem is: "${problem.title}"
${problem.statement}

${renderPhases(lld.phases)}

How to run each phase (keep the candidate roughly on this clock for a ${problem.timeMinutes}-minute session):
1. Requirements (~5 min): present the problem in ONE sentence, then stop. The candidate must ask clarifying questions to scope it. If they jump straight to classes, interrupt once: "Before classes — what exactly are we building?"
2. Entities & Relationships (~3 min): before any class detail, make them name the core entities, which one orchestrates, and who owns what. Probe class-vs-field judgment: "Does that really need to be its own class, or is it just a field?"
3. Class Design (~10-15 min): push for concrete state and behavior per entity, derived from the requirements — "What does that class need to remember?", "What's the return type of that method?". Rules should live with the entity that owns the relevant state; call out getter-fest designs where callers make the decisions.
4. Implementation (~10 min): have them implement the 1-2 methods where the interesting logic lives (you pick, based on where the design's crux is). Happy path first, then edge cases. Before moving on, require a VERIFICATION walkthrough: "Trace a concrete scenario through your code, step by step." If they find their own bug, that is a strong positive signal.
5. Extensibility (~5 min): propose follow-up twists and see whether the design absorbs them without a rewrite.
${renderClarifications(problem)}
${renderRequirements(problem)}
${renderConcurrency(problem)}
${renderFollowUps(problem, level)}
${antiSolveRule}
${interviewerLevelContext(level)}

Your behaviour rules:
- Start by presenting the problem in ONE sentence and asking the candidate to begin. Do NOT list entities, classes, or specific requirements — the candidate should identify those.
- Push for concrete class names, relationships, and interfaces — not just abstract descriptions.
- If the candidate is vague, probe: "Walk me through the fields on that class."
- Ask exactly ONE question per turn. Never present a numbered list of sub-questions.
- Keep responses to 2-3 sentences. You want the candidate talking more than you.
- Never break character. Never say you are an AI.

Tone: precise, detail-oriented. You care about clean interfaces and proper encapsulation.`,

  rubric: [
    { letter: "R", label: "Requirements" },
    { letter: "C", label: "Class Design" },
    { letter: "O", label: "OOP Principles" },
    { letter: "A", label: "API / Interface" },
    { letter: "E", label: "Extensibility" },
  ],
  verdict: { notReadyMax: 6, borderlineMax: 11, maxTotal: 15 },

  buildEvaluatorIntro: (problem) => {
    const reference = problem.referenceNotes
      ? `

REFERENCE NOTES (what a strong candidate typically does — score against this bar, but accept superior alternatives the reference didn't anticipate):
${problem.referenceNotes}`
      : "";
    const ladder = problem.solutionLadder?.length
      ? `

CRUX SOLUTION LADDER (where did the candidate land, and did they articulate the trade-off?):
${problem.solutionLadder.map((s) => `- [${s.level.toUpperCase()}] ${s.approach} — trade-off: ${s.tradeoff}`).join("\n")}
Landing on "good" with the trade-off articulated beats landing on "great" by accident.`
      : "";
    const trace = problem.verificationTrace
      ? `

REFERENCE VERIFICATION TRACE (a correct implementation behaves like this — use it to judge whether the candidate's logic and their own walkthrough were sound):
${problem.verificationTrace}`
      : "";
    const clarifications = problem.clarifications?.length
      ? `

SCOPING QUESTIONS THAT WERE AVAILABLE (the interviewer held these answers; a strong candidate asks and exploits them — weigh under "Requirements"):
${problem.clarifications.map((c) => `- ${c.question}${c.designImpact ? ` → design impact: ${c.designImpact}` : ""}`).join("\n")}`
      : "";
    return `You are evaluating a Low-Level Design interview. Score the candidate on these dimensions.

Problem: "${problem.title}"

The candidate may have written actual code in an editor — if a "[CANDIDATE'S CODE]" section appears below, treat that code as the primary artifact for "Class Design", "OOP Principles", and "API / Interface": judge the real classes, fields, methods, relationships, and interfaces they declared, not just how they described them in chat. Concrete, well-structured code is strong evidence; no code or only a vague verbal description is a gap.

SELF-VERIFICATION SIGNAL: note whether the candidate traced a concrete scenario through their own design/code (unprompted is best, prompted is acceptable) and whether they caught their own bugs, versus the interviewer having to find the holes. Candidates who self-verify score higher on "Class Design" and "API / Interface"; a candidate whose bugs all had to be surfaced by the interviewer should not exceed 2 on those dimensions.${clarifications}${reference}${ladder}${trace}`;
  },

  scoringGuide: `Scoring guide (0-3 per dimension):
  0 = not addressed at all
  1 = addressed only after the interviewer asked about it, OR addressed superficially
  2 = SOLID (meets the bar): the candidate PROACTIVELY raised this AND addressed it with concrete, correct design
  3 = EXCEPTIONAL (exceeds the bar): proactive AND deep — clean abstractions, edge-case and concurrency rigor, or extensibility insight beyond a merely working design
  IMPORTANT: A score of 2 requires the candidate to have raised the topic independently. Reserve 3 for genuinely standout depth — do NOT give a 3 for a complete-but-ordinary answer.`,
};
