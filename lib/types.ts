export type InterviewType =
  | "system_design"
  | "lld"
  | "behavioral"
  | "sdet_test_design"
  | "sdet_framework_design";
export type InterviewLevel = "mid" | "senior" | "staff";
export type Difficulty = "Easy" | "Medium" | "Hard";
export type SessionStatus = "active" | "completed";

export type Language = "java" | "python" | "typescript" | "cpp";

// Hello Interview's concurrency taxonomy: correctness = shared-state corruption
// (check-then-act, read-modify-write), coordination = handoff/waiting between
// threads (producer-consumer), scarcity = limited resources (pools, semaphores).
export type ConcurrencyType = "correctness" | "coordination" | "scarcity";

// A hidden scoping decision the interviewer reveals ONLY when the candidate asks.
// designImpact tells the evaluator what a strong candidate does with the answer
// (e.g. "standardized layouts → Screen demotes from class to string field").
export interface Clarification {
  question: string;
  answer: string;
  designImpact?: string;
}

// Bad/Good/Great ladder for the problem's crux decision. The evaluator scores
// where the candidate landed AND whether they articulated the trade-off.
export interface SolutionLadderStep {
  level: "bad" | "good" | "great";
  approach: string;
  tradeoff: string;
}

export interface Problem {
  id: string;
  title: string;
  description: string;
  statement: string;
  category: string;
  difficulty: Difficulty;
  companies: string[];
  type: InterviewType;
  timeMinutes: number;

  // --- Authoring v2 fields (all optional; problems without them behave as before) ---
  // Design patterns the problem is built to exercise, e.g. ["Strategy", "Observer"].
  patterns?: string[];
  // Interface/skeleton pre-filled into the code editor, keyed by language.
  starterCode?: Partial<Record<Language, string>>;
  // What a strong candidate does — entities, crux decisions, trade-offs.
  // Fed to the EVALUATOR only, never to the live interviewer or candidate.
  referenceNotes?: string;
  // Interviewer escalation ladder, easiest rung first. Depth walked is level-calibrated.
  followUps?: string[];
  // Explicit functional requirements the interviewer holds the candidate to.
  requirements?: string[];
  // Hidden scoping Q&A — see Clarification.
  clarifications?: Clarification[];
  // Present iff the problem has a concurrency dimension the interviewer must probe.
  concurrencyTypes?: ConcurrencyType[];
  // Bad/Good/Great ladder for the crux decision — evaluator + reference reveal.
  solutionLadder?: SolutionLadderStep[];
  // Worked trace of the reference solution through a concrete scenario
  // (including the race case when concurrencyTypes is set). Evaluator-only.
  verificationTrace?: string;
}

// Fields that must never be serialized to the browser: the interviewer's hidden
// answers and the evaluator's reference material. `never` makes passing a full
// Problem to a client component a compile error (a plain Pick would allow it).
type ServerOnlyProblemField =
  | "patterns"
  | "referenceNotes"
  | "followUps"
  | "requirements"
  | "clarifications"
  | "concurrencyTypes"
  | "solutionLadder"
  | "verificationTrace";

// Client-safe view for catalog and start screens.
export type ProblemSummary = Pick<
  Problem,
  "id" | "title" | "description" | "category" | "difficulty" | "companies" | "type" | "timeMinutes"
> & { [K in ServerOnlyProblemField]?: never };

// Client-safe view for the live interview: adds the editor skeletons.
export type SessionProblem = ProblemSummary & Pick<Problem, "starterCode">;

export interface InterviewSession {
  id: string;
  user_id: string;
  problem_id: string;
  interview_type: InterviewType;
  difficulty: Difficulty;
  target_level: InterviewLevel;
  status: SessionStatus;
  canvas_state: Record<string, unknown> | null;
  code_state: CodeState | null;
  created_at: string;
  completed_at: string | null;
}

export interface CodeState {
  code: string;
  language: string;
}

export interface InterviewMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  message_type: "chat" | "hint" | "diagram_feedback";
  created_at: string;
}

export type Verdict = "Not Ready" | "Borderline" | "Strong Hire";

export interface ReshadeScore {
  label: string;
  letter: string;
  score: number;
  max: number;
  evidence: string;
  gap: string;
}

export interface InterviewSignalsRecord {
  hintsTaken: number;
  fishingCount: number;
  contributionRatio: number;
  questionRatio: number;
  candidateMessages: number;
  maxPhaseReached: number;
  maxPhaseLabel: string;
  leakCount: number;
  capReason?: string | null;
}

export interface InterviewEvaluation {
  id: string;
  session_id: string;
  scores: ReshadeScore[];
  total: number;
  verdict: Verdict;
  covered: string[];
  missed: string[];
  stalled: string[];
  study_next: string[];
  feedback: string;
  signals: InterviewSignalsRecord | null;
  created_at: string;
}
