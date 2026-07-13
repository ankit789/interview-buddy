import { createClient } from "@/lib/supabase/server";
import { getProblemById } from "@/lib/problems";
import { runCode, judgeProvider, JudgeUnavailableError, type JudgeLanguage } from "@/lib/judge";
import { getHarness, parseJudgeOutput, type JudgeReport } from "@/lib/judge-tests";
import { checkRateLimit } from "@/lib/rate-limit";

// Executes candidate code, either alone ("smoke") or against the problem's
// hidden test harness ("judge"). Untrusted code + a metered backend, so this
// route is the strictest in the app: auth, session ownership, per-user rate
// limit, and size caps all gate before anything runs.

const MAX_CODE_LEN = 50_000;
const RUNS_PER_MINUTE = 10;
const JUDGE_LANGUAGES: JudgeLanguage[] = ["java", "python"];

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const { sessionId, code, language, mode } = await req.json();
  if (typeof sessionId !== "string" || typeof code !== "string") {
    return new Response("Bad request", { status: 400 });
  }
  if (code.length > MAX_CODE_LEN) return new Response("Code too large", { status: 413 });
  if (!JUDGE_LANGUAGES.includes(language)) {
    return Response.json(
      { error: `Run supports ${JUDGE_LANGUAGES.join(", ")} for now — switch language to execute.` },
      { status: 422 }
    );
  }

  const rate = await checkRateLimit({
    key: `run:${user.id}`,
    limit: RUNS_PER_MINUTE,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return Response.json(
      { error: `Rate limit: ${RUNS_PER_MINUTE} runs/minute. Try again shortly.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  // Ownership check doubles as problem lookup (RLS also enforces user_id).
  const { data: session } = await supabase
    .from("interview_sessions")
    .select("id, problem_id")
    .eq("id", sessionId)
    .eq("user_id", user.id)
    .single();
  if (!session) return new Response("Session not found", { status: 404 });

  const problem = getProblemById(session.problem_id);
  if (!problem) return new Response("Unknown problem", { status: 404 });

  const harness = mode === "judge" ? getHarness(problem.id, language) : undefined;
  if (mode === "judge" && !harness) {
    return Response.json(
      { error: `No test harness for "${problem.title}" in ${language}.` },
      { status: 422 }
    );
  }

  const lang = language as JudgeLanguage;
  const files = harness
    ? harness.buildFiles(code)
    : [{ name: lang === "java" ? "Main.java" : "main.py", content: code }];

  let result;
  try {
    result = await runCode({ language: lang, files, timeoutMs: harness?.timeoutMs });
  } catch (e) {
    if (e instanceof JudgeUnavailableError) {
      return Response.json(
        { error: `Code execution unavailable: ${e.message}` },
        { status: 503 }
      );
    }
    throw e;
  }

  let report: JudgeReport | null = null;
  if (harness && !result.compileError) {
    report = parseJudgeOutput(result.stdout);
  }

  // Persist for the evaluator ("[TEST RESULTS] …") and run history. Best-effort:
  // a missing code_runs table must not break the run itself.
  const { error: insertError } = await supabase.from("code_runs").insert({
    session_id: sessionId,
    user_id: user.id,
    mode: harness ? "judge" : "smoke",
    language: lang,
    exit_code: result.exitCode,
    timed_out: result.timedOut,
    compile_error: result.compileError,
    passed: report?.passed ?? null,
    failed: report?.failed ?? null,
    total: report?.total ?? null,
    cases: report?.cases ?? null,
  });
  if (insertError) console.warn("[run] code_runs insert failed:", insertError.message);

  return Response.json({
    mode: harness ? "judge" : "smoke",
    provider: judgeProvider(),
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    compileError: result.compileError,
    durationMs: result.durationMs,
    report,
  });
}
