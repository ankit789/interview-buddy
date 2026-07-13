import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Code-execution abstraction. Providers are swappable because hosting is the
// unstable part of this subsystem (the public Piston API went whitelist-only
// on 2026-02-15, killing the original zero-infra plan):
//   - "piston": any Piston instance via PISTON_URL (self-hosted or whitelisted),
//     optional PISTON_API_KEY sent as Authorization.
//   - "local": runs javac/java/python3 on THIS machine. Development only —
//     it executes untrusted code with no sandbox, so it refuses to start
//     outside NODE_ENV=development unless JUDGE_ALLOW_LOCAL=1 is set.
// Selection: JUDGE_PROVIDER env override, else piston when PISTON_URL is set,
// else local in dev.
// ---------------------------------------------------------------------------

export type JudgeLanguage = "java" | "python";

export interface JudgeFile {
  name: string;
  content: string;
}

export interface RunRequest {
  language: JudgeLanguage;
  files: JudgeFile[]; // files[0] is the entry point
  stdin?: string;
  timeoutMs?: number;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  compileError: string | null;
  durationMs: number;
  provider: string;
}

export class JudgeUnavailableError extends Error {}

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_CHARS = 64_000;

// Piston language/version pins. Keep in sync with the target instance
// (`GET /api/v2/runtimes`); an unpinned version string breaks silently.
const PISTON_RUNTIMES: Record<JudgeLanguage, { language: string; version: string }> = {
  java: { language: "java", version: process.env.PISTON_JAVA_VERSION ?? "15.0.2" },
  python: { language: "python", version: process.env.PISTON_PYTHON_VERSION ?? "3.10.0" },
};

function clip(s: string): string {
  return s.length > MAX_OUTPUT_CHARS ? s.slice(0, MAX_OUTPUT_CHARS) + "\n…[output truncated]" : s;
}

// --- Piston adapter --------------------------------------------------------

async function runPiston(req: RunRequest, baseUrl: string): Promise<RunResult> {
  const runtime = PISTON_RUNTIMES[req.language];
  const started = Date.now();
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v2/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.PISTON_API_KEY ? { Authorization: process.env.PISTON_API_KEY } : {}),
    },
    body: JSON.stringify({
      language: runtime.language,
      version: runtime.version,
      files: req.files,
      stdin: req.stdin ?? "",
      compile_timeout: req.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      run_timeout: req.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    }),
  });
  if (!res.ok) {
    throw new JudgeUnavailableError(`Piston ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const body = (await res.json()) as {
    compile?: { code: number | null; stderr: string; output: string };
    run?: { code: number | null; stdout: string; stderr: string; signal: string | null };
  };
  const compileFailed = body.compile != null && body.compile.code !== 0 && body.compile.code !== null;
  return {
    stdout: clip(body.run?.stdout ?? ""),
    stderr: clip(body.run?.stderr ?? ""),
    exitCode: body.run?.code ?? null,
    timedOut: body.run?.signal === "SIGKILL",
    compileError: compileFailed ? clip(body.compile!.stderr || body.compile!.output) : null,
    durationMs: Date.now() - started,
    provider: "piston",
  };
}

// --- Local adapter (development only) ---------------------------------------

function exec(
  cmd: string,
  args: string[],
  opts: { cwd: string; timeoutMs: number; stdin?: string }
): Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = execFile(
      cmd,
      args,
      { cwd: opts.cwd, timeout: opts.timeoutMs, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const err = error as (Error & { code?: number | string; killed?: boolean }) | null;
        resolve({
          stdout: String(stdout),
          stderr: String(stderr),
          code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
          timedOut: Boolean(err?.killed),
        });
      }
    );
    if (opts.stdin) child.stdin?.write(opts.stdin);
    child.stdin?.end();
  });
}

async function runLocal(req: RunRequest): Promise<RunResult> {
  if (process.env.NODE_ENV !== "development" && process.env.JUDGE_ALLOW_LOCAL !== "1") {
    throw new JudgeUnavailableError("Local judge is development-only (unsandboxed)");
  }
  const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const dir = await mkdtemp(join(tmpdir(), "judge-"));
  const started = Date.now();
  try {
    for (const f of req.files) await writeFile(join(dir, f.name), f.content);
    const entry = req.files[0].name;

    if (req.language === "java") {
      const compile = await exec("javac", req.files.map((f) => f.name), { cwd: dir, timeoutMs });
      if (compile.code !== 0) {
        return {
          stdout: "", stderr: "", exitCode: null, timedOut: compile.timedOut,
          compileError: clip(compile.stderr), durationMs: Date.now() - started, provider: "local",
        };
      }
      const main = entry.replace(/\.java$/, "");
      const run = await exec("java", [main], { cwd: dir, timeoutMs, stdin: req.stdin });
      return {
        stdout: clip(run.stdout), stderr: clip(run.stderr), exitCode: run.code,
        timedOut: run.timedOut, compileError: null, durationMs: Date.now() - started, provider: "local",
      };
    }

    const run = await exec("python3", [entry], { cwd: dir, timeoutMs, stdin: req.stdin });
    // Python surfaces syntax errors at runtime; treat a SyntaxError traceback as a compile error.
    const isSyntax = run.code !== 0 && /SyntaxError|IndentationError/.test(run.stderr);
    return {
      stdout: clip(run.stdout), stderr: isSyntax ? "" : clip(run.stderr), exitCode: run.code,
      timedOut: run.timedOut, compileError: isSyntax ? clip(run.stderr) : null,
      durationMs: Date.now() - started, provider: "local",
    };
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// --- Provider selection ------------------------------------------------------

export function judgeProvider(): "piston" | "local" | null {
  const forced = process.env.JUDGE_PROVIDER;
  if (forced === "piston" || forced === "local") return forced;
  if (process.env.PISTON_URL) return "piston";
  if (process.env.NODE_ENV === "development") return "local";
  return null;
}

export async function runCode(req: RunRequest): Promise<RunResult> {
  const provider = judgeProvider();
  if (provider === "piston") return runPiston(req, process.env.PISTON_URL ?? "https://emkc.org");
  if (provider === "local") return runLocal(req);
  throw new JudgeUnavailableError("No judge provider configured (set PISTON_URL)");
}
