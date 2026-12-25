"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import { Loader2, Play, FlaskConical, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CodeState, Language } from "@/lib/types";

const RUNNABLE_LANGUAGES = ["java", "python"];

interface RunCase {
  name: string;
  status: "pass" | "fail";
  message: string;
  isStress: boolean;
}

interface RunResponse {
  mode: "smoke" | "judge";
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  compileError: string | null;
  durationMs: number;
  report: { cases: RunCase[]; passed: number; failed: number; total: number; harnessCrashed: boolean } | null;
  error?: string;
}

const LANGUAGES = [
  { id: "java", label: "Java" },
  { id: "typescript", label: "TypeScript" },
  { id: "python", label: "Python" },
  { id: "cpp", label: "C++" },
];

const GENERIC_STARTERS: Record<string, string> = {
  java: "// Design your classes and interfaces here.\n\n",
  typescript: "// Design your classes and interfaces here.\n\n",
  python: "# Design your classes here.\n\n",
  cpp: "// Design your classes here.\n\n",
};

const SAVE_DEBOUNCE_MS = 2000;

interface CodeEditorPanelProps {
  sessionId: string;
  initialCodeState: CodeState | null;
  // Per-problem interface skeletons (Problem.starterCode). Falls back to the
  // generic one-line starter for languages the problem doesn't provide.
  starterCode?: Partial<Record<Language, string>>;
  // Whether code execution is available at all (hides Run controls when not).
  canRun?: boolean;
  // Whether this problem has a hidden test harness (enables "Run Tests").
  hasJudge?: boolean;
}

export function CodeEditorPanel({
  sessionId,
  initialCodeState,
  starterCode,
  canRun = false,
  hasJudge = false,
}: CodeEditorPanelProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const viewRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const langCompartmentRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const langFactoriesRef = useRef<Record<string, () => any>>({});
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [language, setLanguage] = useState(initialCodeState?.language ?? "java");
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">("saved");
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState<false | "smoke" | "judge">(false);
  const [runResult, setRunResult] = useState<RunResponse | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  // Keep the latest language readable from the editor's update listener without
  // re-creating the editor.
  const languageRef = useRef(language);
  languageRef.current = language;

  const starterFor = useCallback(
    (lang: string) => starterCode?.[lang as Language] ?? GENERIC_STARTERS[lang] ?? "",
    [starterCode]
  );

  // "Pristine" = the buffer still holds an untouched starter (any language's) or is
  // empty. Only then may a language switch replace the document — user-written code
  // is never discarded.
  const isPristine = useCallback(
    (doc: string) => {
      if (doc.trim() === "") return true;
      return LANGUAGES.some(
        (l) => doc === starterFor(l.id) || doc === GENERIC_STARTERS[l.id]
      );
    },
    [starterFor]
  );

  const save = useCallback(
    (code: string, lang: string) => {
      setSaveStatus("saving");
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(async () => {
        try {
          const res = await fetch("/api/interview/code", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId, code, language: lang }),
          });
          // fetch only rejects on network failure, so an HTTP 4xx/5xx must be
          // checked explicitly — otherwise the UI would falsely report "saved".
          setSaveStatus(res.ok ? "saved" : "error");
        } catch {
          setSaveStatus("error");
        }
      }, SAVE_DEBOUNCE_MS);
    },
    [sessionId]
  );

  const runningRef = useRef<false | "smoke" | "judge">(false);
  const run = useCallback(
    async (mode: "smoke" | "judge") => {
      const view = viewRef.current;
      if (!canRun || !view || runningRef.current) return;
      const lang = languageRef.current;
      if (!RUNNABLE_LANGUAGES.includes(lang)) {
        setRunError("Execution supports Java and Python — switch language to run.");
        return;
      }
      runningRef.current = mode;
      setRunning(mode);
      setRunError(null);
      try {
        const res = await fetch("/api/interview/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, code: view.state.doc.toString(), language: lang, mode }),
        });
        const body = (await res.json().catch(() => null)) as RunResponse | null;
        if (!res.ok || !body) {
          setRunError(body?.error ?? `Run failed (${res.status})`);
          return;
        }
        setRunResult(body);
      } catch {
        setRunError("Run failed — network error.");
      } finally {
        runningRef.current = false;
        setRunning(false);
      }
    },
    [sessionId, canRun]
  );
  // Latest run() reachable from the editor's keydown extension without re-mounting.
  const runRef = useRef(run);
  runRef.current = run;
  const hasJudgeRef = useRef(hasJudge);
  hasJudgeRef.current = hasJudge;

  const langExtension = useCallback((lang: string) => {
    const make = langFactoriesRef.current[lang] ?? langFactoriesRef.current.typescript;
    return make();
  }, []);

  // Mount the CodeMirror editor once (dynamic import keeps it out of SSR).
  useEffect(() => {
    let destroyed = false;
    (async () => {
      const [{ EditorView }, { EditorState, Compartment }, basic, jsMod, javaMod, pyMod, cppMod, dark] =
        await Promise.all([
          import("@codemirror/view"),
          import("@codemirror/state"),
          import("codemirror"),
          import("@codemirror/lang-javascript"),
          import("@codemirror/lang-java"),
          import("@codemirror/lang-python"),
          import("@codemirror/lang-cpp"),
          import("@codemirror/theme-one-dark"),
        ]);
      if (destroyed || !hostRef.current) return;

      langFactoriesRef.current = {
        typescript: () => jsMod.javascript({ typescript: true }),
        java: () => javaMod.java(),
        python: () => pyMod.python(),
        cpp: () => cppMod.cpp(),
      };

      const compartment = new Compartment();
      langCompartmentRef.current = compartment;

      // The app is dark-first: dark unless an explicit `html.light` opt-in.
      // (Previously checked a `.dark` class that the app never sets, so an
      // OS-light user wrongly got a light editor inside the dark app.)
      const isDark = !document.documentElement.classList.contains("light");

      const initialDoc = initialCodeState?.code ?? starterFor(languageRef.current);

      const extensions = [
        basic.basicSetup,
        compartment.of(langExtension(languageRef.current)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) save(u.state.doc.toString(), languageRef.current);
        }),
        // Cmd/Ctrl+Enter: run tests when a harness exists, otherwise smoke-run.
        EditorView.domEventHandlers({
          keydown: (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              runRef.current(hasJudgeRef.current ? "judge" : "smoke");
              return true;
            }
            return false;
          },
        }),
        EditorView.theme({
          "&": { height: "100%", fontSize: "13px" },
          ".cm-scroller": { fontFamily: "var(--font-mono, ui-monospace, monospace)" },
          "&.cm-focused": { outline: "none" },
        }),
        EditorView.lineWrapping,
      ];
      if (isDark) extensions.push(dark.oneDark);

      viewRef.current = new EditorView({
        state: EditorState.create({ doc: initialDoc, extensions }),
        parent: hostRef.current,
      });
      setReady(true);
    })();

    return () => {
      destroyed = true;
      viewRef.current?.destroy();
      viewRef.current = null;
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
    // Mount-once: deliberately not re-running on prop/callback identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onLanguageChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const lang = e.target.value;
    setLanguage(lang);
    languageRef.current = lang;
    const view = viewRef.current;
    const compartment = langCompartmentRef.current;
    if (view && compartment) {
      view.dispatch({ effects: compartment.reconfigure(langExtension(lang)) });
      // Swap in the new language's skeleton only while the buffer is pristine;
      // once the candidate has typed anything, switching only changes highlighting.
      const doc = view.state.doc.toString();
      if (isPristine(doc)) {
        const next = starterFor(lang);
        view.dispatch({ changes: { from: 0, to: doc.length, insert: next } });
        save(next, lang);
      } else {
        save(doc, lang);
      }
    }
  }

  return (
    <div className="flex flex-col h-full w-full">
      <div className="flex-1 relative min-h-0">
        <div ref={hostRef} className="absolute inset-0 overflow-auto" />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading editor…
          </div>
        )}
      </div>

      {(runResult || runError) && (
        <div className="shrink-0 border-t border-border bg-background max-h-[40%] overflow-y-auto">
          <div className="flex items-center justify-between px-3 py-1.5 sticky top-0 bg-background border-b border-border/50">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              {runError
                ? "run error"
                : runResult?.report
                  ? `tests · ${runResult.report.passed}/${runResult.report.total} passed · ${Math.round((runResult?.durationMs ?? 0) / 1000)}s`
                  : `output · exit ${runResult?.exitCode ?? "?"} · ${Math.round((runResult?.durationMs ?? 0) / 1000)}s`}
            </span>
            <button
              onClick={() => {
                setRunResult(null);
                setRunError(null);
              }}
              className="text-muted-foreground/60 hover:text-foreground transition-colors"
              aria-label="Close results"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="px-3 py-2 space-y-2">
            {runError && <p className="text-xs text-red-400">{runError}</p>}
            {runResult?.timedOut && (
              <p className="text-xs text-amber-400">
                Timed out — likely a deadlock or an infinite loop.
              </p>
            )}
            {runResult?.compileError && (
              <pre className="text-[11px] text-red-400 whitespace-pre-wrap font-mono">
                {runResult.compileError}
              </pre>
            )}
            {runResult?.report &&
              (runResult.report.harnessCrashed ? (
                <p className="text-xs text-amber-400">
                  No test results produced — the program crashed before reporting.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {runResult.report.cases.map((c) => (
                    <li key={c.name} className="text-[11px] font-mono flex gap-1.5 items-baseline">
                      <span className={c.status === "pass" ? "text-emerald-400" : c.isStress ? "text-amber-400" : "text-red-400"}>
                        {c.status === "pass" ? "✓" : "✗"}
                      </span>
                      <span className="text-foreground/90">{c.name}</span>
                      {c.status === "fail" && (
                        <span className="text-muted-foreground">
                          — {c.message}
                          {c.isStress ? " (stress: probabilistic)" : ""}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ))}
            {runResult && !runResult.compileError && runResult.mode === "smoke" && (
              <pre className="text-[11px] text-foreground/80 whitespace-pre-wrap font-mono">
                {runResult.stdout || "(no output)"}
              </pre>
            )}
            {runResult && !runResult.compileError && runResult.stderr && (
              <pre className="text-[11px] text-red-400/80 whitespace-pre-wrap font-mono">{runResult.stderr}</pre>
            )}
          </div>
        </div>
      )}

      <div className="shrink-0 border-t border-border px-3 py-2 flex items-center justify-between bg-background">
        <div className="flex items-center gap-2">
          {canRun && (
            <button
              onClick={() => run("smoke")}
              disabled={!!running || !ready}
              className="flex items-center gap-1 text-xs px-2 py-1 rounded border border-border text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors disabled:opacity-50"
              title="Run your code as-is (needs its own main/entry point)"
            >
              {running === "smoke" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
              Run
            </button>
          )}
          {canRun && hasJudge && (
            <button
              onClick={() => run("judge")}
              disabled={!!running || !ready}
              className="flex items-center gap-1 text-xs px-2 py-1 rounded border border-primary/40 text-primary hover:border-primary transition-colors disabled:opacity-50"
              title="Run against this problem's hidden test suite (⌘↵)"
            >
              {running === "judge" ? <Loader2 className="w-3 h-3 animate-spin" /> : <FlaskConical className="w-3 h-3" />}
              Run Tests
            </button>
          )}
          <span
            className={cn(
              "font-mono text-[10px]",
              saveStatus === "error" ? "text-red-400" : "text-muted-foreground/50"
            )}
          >
            {saveStatus === "saved" ? "code saved" : saveStatus === "saving" ? "saving…" : "save failed"}
          </span>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="font-mono text-[10px] uppercase tracking-wider">lang</span>
          <select
            value={language}
            onChange={onLanguageChange}
            className="text-xs bg-card border border-border rounded px-2 py-1 text-foreground focus:outline-none focus:border-primary/50 transition-colors"
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
