# Plan: LLD & Machine Coding Expansion for Interview Buddy

Goal: make Interview Buddy a complete free alternative to CodeZym (~73 judged problems) and LLDCoding.com (~80 problems + concurrency track) for LLD / machine-coding interview prep — while keeping the thing they don't have: a conversational LLM interviewer and rubric-based design evaluation.

Two workstreams:
- **A. Question library expansion** — grow LLD from 10 → 75+ problems across 8 categories, each with starter skeletons and pattern metadata.
- **B. Machine coding & interview experience** — code execution with test cases, a heads-down "machine coding mode", stronger evaluation, and catalog/session UX.

Current state (verified in repo):
- `lib/problems.json` — 76 problems total, only 10 LLD. Shape: `id, title, description, statement, category, difficulty, companies, type, timeMinutes`.
- `lib/scenarios/lld.ts` — interviewer persona + 5-dimension rubric (R/C/O/A/E, 0–3 each).
- `components/interview/CodeEditorPanel.tsx` — CodeMirror, Java/TS/Python/C++; code is only **saved** (`app/api/interview/code/route.ts`), never executed.
- `app/api/interview/evaluate/route.ts` — injects `[CANDIDATE'S CODE]` into the evaluator transcript.
- Supabase tables with RLS: `user_settings, interview_sessions, interview_messages, interview_evaluations`.

---

## Workstream A — Question Library (10 → 75+ LLD problems)

### A1. Extend the `Problem` type (backward-compatible, all new fields optional)

```ts
export interface Problem {
  // ...existing fields unchanged...
  patterns?: string[];          // ["Strategy", "Observer"] — patterns the problem is designed to test
  starterCode?: Partial<Record<Language, string>>; // interface/skeleton pre-filled in editor
  referenceNotes?: string;      // key design decisions a strong candidate makes (fed to evaluator, never to candidate)
  followUps?: string[];         // interviewer escalation ladder ("Now make it thread-safe", "Add undo")
  requirements?: string[];      // explicit functional requirements shown after Requirements phase
  concurrency?: boolean;        // true → interviewer must probe thread-safety; judge runs stress tests
  testSpec?: string;            // path/key for judge test suite (Workstream B; absent = no judge)
}
```

`Language = "java" | "python" | "typescript" | "cpp"`. Existing 10 LLD problems get backfilled with `patterns`, `starterCode`, `followUps`, `referenceNotes`.

Files touched: `lib/types.ts`, `lib/problems.json`, `lib/problems.ts` (add `filterByPattern`), catalog UI (`components/problems/`) for pattern chips + concurrency badge.

### A2. The catalog — 75+ problems across 8 categories

Every problem below ships with: statement, explicit requirements, difficulty, time budget, patterns tested, company tags, follow-up ladder, reference notes, and Java + Python starter skeletons (TS/C++ skeletons for the Classics + Concurrency tiers first, rest incrementally).

Difficulty/time convention: Easy = 20–30 min, Medium = 30–45 min, Hard = 45–90 min (machine-coding length).

#### Category 1 — Classics / Foundations (12) `category: "Foundations"`
| # | Problem | Difficulty | Patterns | Notes |
|---|---------|-----------|----------|-------|
| 1 | Parking Lot ✅ exists | Medium | Strategy, Factory | Backfill skeleton + follow-ups (pricing strategies, multiple floors, EV slots) |
| 2 | Vending Machine ✅ | Easy | State | Follow-up: inventory refill, change-making |
| 3 | Elevator System ✅ | Medium | State, Strategy, Observer | Follow-up: N elevators, scheduling strategy |
| 4 | Library Management ✅ | Easy | — | Reservations, fines |
| 5 | ATM Machine ✅ | Medium | State, Chain of Responsibility | Cash dispensing denominations |
| 6 | LRU Cache ✅ | Medium | — | Follow-up: TTL, LFU, thread-safe (bridges to concurrency track) |
| 7 | Coffee/Beverage Machine | Easy | Decorator, Builder | Toppings as decorators |
| 8 | Traffic Signal Controller | Easy | State | Timed transitions |
| 9 | Stack Overflow / Q&A site | Medium | Observer | Votes, badges, reputation events |
| 10 | Logging Framework | Medium | Chain of Responsibility, Singleton, Strategy | Log levels, appenders, formatters — classic Atlassian/Flipkart |
| 11 | Notification Service | Medium | Strategy, Observer, Factory | Email/SMS/push, retry, rate cap per user |
| 12 | Pub-Sub / Event Bus (single-threaded) | Medium | Observer, Mediator | Topics, subscribe/unsubscribe, replay — upgrade path to concurrent version |

#### Category 2 — Games (10) `category: "Games"`
| # | Problem | Difficulty | Patterns |
|---|---------|-----------|----------|
| 13 | Chess ✅ exists | Medium–Hard | Factory, Strategy, Command (undo) |
| 14 | Tic-Tac-Toe (N×N, K-in-a-row) | Easy | Strategy | Machine-coding staple; O(1) win check follow-up |
| 15 | Snake & Ladder | Easy | Factory, Builder | Multiple dice, custom board |
| 16 | Snake Game (the arcade one) | Medium | — | Deque-based body, collision |
| 17 | Minesweeper | Medium | — | Flood fill, first-click safety |
| 18 | 2048 | Medium | — | Board transforms |
| 19 | Poker/Card Game engine (Blackjack) | Medium | State, Strategy | Deck, hand ranking |
| 20 | Scrabble / Word game scorer | Medium | — | Dictionary validation |
| 21 | Battleship | Medium | — | Two-player state isolation |
| 22 | Bowling Score Calculator | Easy | — | Classic TDD problem, great for judge tests |

#### Category 3 — Booking & Scheduling (9) `category: "Booking & Scheduling"`
| # | Problem | Difficulty | Patterns |
|---|---------|-----------|----------|
| 23 | Hotel Booking ✅ exists | Medium | Strategy | |
| 24 | Movie Ticket Booking (BookMyShow) | Medium–Hard | — | Seat locking → concurrency follow-up; Flipkart/Swiggy favorite |
| 25 | Meeting Room Scheduler | Medium | — | Interval conflicts, recurring meetings |
| 26 | Cab Booking (Uber/Ola LLD) | Hard | Strategy, Observer | Driver matching strategy, surge pricing |
| 27 | Airline Reservation | Medium | — | Seat maps, fare classes |
| 28 | Restaurant Table Reservation | Easy | — | |
| 29 | Doctor Appointment System | Easy | — | Slots, cancellation policy |
| 30 | Car Rental System | Medium | Factory, Strategy | CodeZym has this; vehicle hierarchy |
| 31 | Calendar (Google Calendar LLD) | Hard | Observer | Recurrence rules (RRULE subset), reminders |

#### Category 4 — E-commerce & Payments (9) `category: "Commerce & Payments"`
| # | Problem | Difficulty | Patterns |
|---|---------|-----------|----------|
| 32 | Food Delivery ✅ exists | Hard | | |
| 33 | Splitwise | Medium–Hard | Strategy | Equal/exact/percent splits, simplify debts — the single most-asked machine coding question in India |
| 34 | Shopping Cart + Discounts/Coupons | Medium | Strategy, Decorator, Chain of Responsibility | Stacking rules |
| 35 | Inventory Management | Medium | Observer | Reservations vs stock, low-stock alerts |
| 36 | Payment Gateway / Wallet | Medium–Hard | Strategy, State | Idempotency keys, txn state machine |
| 37 | Order Management state machine | Medium | State | Cancel/refund/return transitions |
| 38 | Flash Sale system (LLD slice) | Hard | — | Bounded stock, fairness → concurrency follow-up |
| 39 | Auction / Bidding System | Medium | Observer | Highest-bid notifications |
| 40 | Loyalty Points / Rewards Engine | Medium | Strategy, Rules | Earn/burn rules, expiry |

#### Category 5 — Concurrency Track (14) `category: "Concurrency"`, `concurrency: true`
This is LLDCoding's moat — replicate it. Java-first (locks, `java.util.concurrent`), Python variants with `threading`. All get judge stress tests in Workstream B.

| # | Problem | Difficulty | Core concept |
|---|---------|-----------|--------------|
| 41 | Thread-safe Rate Limiter (token bucket, sliding window) | Medium–Hard | Atomic state, time |
| 42 | Bounded Blocking Queue | Medium | Condition variables — the canonical warm-up |
| 43 | Thread-safe LRU Cache | Hard | Lock granularity vs `synchronized` |
| 44 | Connection Pool | Medium | Resource lifecycle, timeout on acquire |
| 45 | Producer-Consumer with multiple priorities | Medium | Coordination |
| 46 | Read-Write Lock from primitives | Hard | Writer starvation |
| 47 | Semaphore-based Print-in-Order / FizzBuzz multithreaded | Easy | LeetCode-concurrency style, good on-ramp |
| 48 | In-memory Job Scheduler (delay, recurring, cron-lite) | Hard | DelayQueue / heap + worker pool — CodeZym has this |
| 49 | Concurrent Pub-Sub / Message Broker (mini-Kafka) | Hard | Per-topic ordering, consumer offsets — CodeZym flagship |
| 50 | Thread-safe HashMap (striped locks) | Hard | Sharding |
| 51 | Distributed-ish Locker: Vending of unique IDs / ticket dispenser | Easy | CAS |
| 52 | Web Crawler (bounded workers, politeness delay) | Hard | Work queue, dedupe, shutdown |
| 53 | Token-based Elevator dispatch (concurrent requests) | Hard | Upgrade of #3 |
| 54 | Async Task Executor with futures + retry | Hard | Composition, failure handling |

#### Category 6 — Infra Components / "Build X from scratch" (9) `category: "Infra Components"`
| # | Problem | Difficulty | Notes |
|---|---------|-----------|-------|
| 55 | In-memory Key-Value Store with TTL + transactions | Medium–Hard | begin/commit/rollback — classic |
| 56 | In-memory File System | Medium–Hard | mkdir/addFile/ls — LeetCode 588 extended |
| 57 | Hit Counter / Sliding-window metrics | Easy–Medium | CodeZym has this |
| 58 | Consistent Hashing ring | Medium | addNode/removeNode/getNode |
| 59 | Bloom Filter + configurable hashing | Easy | |
| 60 | Text Editor (insert/delete/cursor/undo-redo) | Hard | Command pattern; CodeZym flagship |
| 61 | Version Control (mini-git: commit, branch, checkout) | Hard | DAG |
| 62 | Search Autocomplete (Trie + top-K) | Medium | |
| 63 | Task/Container Orchestrator (mini-K8s scheduler) | Hard | CodeZym has this; bin-packing strategy |

#### Category 7 — Real-world Apps (8) `category: "Real-world Systems"`
| # | Problem | Difficulty | Patterns |
|---|---------|-----------|----------|
| 64 | Social Network ✅ exists | Hard | |
| 65 | Chat App (WhatsApp LLD: groups, delivery/read receipts) | Hard | Observer |
| 66 | Ride Matching for delivery riders (Swiggy/Zomato dispatch) | Hard | Strategy |
| 67 | Stock Trading / Order Matching Engine | Hard | Price-time priority book — CodeZym has this |
| 68 | URL Shortener (LLD version: encoding, collision, in-memory) | Easy | Distinct from existing system-design variant |
| 69 | Feature Flag / Experimentation SDK | Medium | Strategy | Targeting rules, % rollout |
| 70 | Digital Wallet with ledger (double-entry) | Medium–Hard | Immutable ledger entries |
| 71 | Multi-floor Smart Parking with IoT events | Medium | Observer | Event-driven upgrade of #1 |

#### Category 8 — API/Contract Design Drills (5) `category: "API Design"` (short 20-min drills)
| # | Problem |
|---|---------|
| 72 | Design the interfaces for a plugin system (payment providers) |
| 73 | Design a fluent Builder API for SQL query construction |
| 74 | Design an idempotent REST API contract for order creation |
| 75 | Design exception hierarchy + error contract for an SDK |
| 76 | Design a pagination/cursor library interface |

**Total: 76 LLD problems** (10 existing + 66 new). Company tags to distribute: Flipkart, Uber, Swiggy, Zomato, Amazon, Atlassian, Google, Razorpay, Zepto, Meesho, PhonePe, Cred, Rippling, Salesforce.

### A3. Authoring pipeline (how to actually produce 66 problems without quality drift)

1. **Author a golden template** — pick Splitwise (#33), write it end-to-end by hand: statement, requirements, follow-up ladder (4 levels), reference notes, Java+Python skeletons, judge test spec. This is the quality bar.
2. **Batch-generate with LLM assistance, human-review each**: generate 8–12 problems per batch (one category per batch), review skeletons compile (`javac`/`python -m py_compile` in CI script), tune statements to be *underspecified on purpose* (candidate must ask clarifying questions — that's what the Requirements rubric dimension scores).
3. **Validation script** `scripts/validate-problems.ts`: unique ids, required fields, skeleton compiles per language, `followUps.length >= 2` for Medium+, every `concurrency: true` problem mentions thread-safety in referenceNotes.
4. **Statement style rules**: 1-paragraph context → explicit "Your task" → 4–6 core requirements → "We'll add requirements as we go" (enables follow-up ladder). Never list class names or patterns in the statement.
5. Order of authoring (value-first): Concurrency track → Commerce (Splitwise!) → Games → Booking → Infra → Real-world → API drills → backfill existing 10.

---

## Workstream B — Machine Coding & Interview Experience

### B1. Starter skeletons in the editor (small, do first)

- `CodeEditorPanel` pre-fills `problem.starterCode[language]` when session starts and on language switch (confirm before discarding edits).
- Skeleton = interface/abstract class + method stubs + a `main`/`if __name__` smoke block. E.g. parking lot: `interface ParkingLot { Ticket park(Vehicle v); Receipt unpark(Ticket t); ... }`.
- Interviewer prompt gains: "The candidate has a starter interface; hold them to implementing it, but let them extend it."

### B2. Code execution + judge (the core new subsystem)

**Decision: use [Judge0](https://judge0.com) (self-hosted via Docker on a small VM, or RapidAPI free tier to start) rather than building sandboxing.** Alternative if avoiding infra: Piston API (free, public). Abstract behind `lib/judge.ts` so the backend is swappable.

Components:
1. `lib/judge.ts` — `runCode({language, files, stdin, timeoutMs}) → {stdout, stderr, exitCode, timedOut}` with provider adapters (Judge0, Piston).
2. `app/api/interview/run/route.ts` — auth'd route: takes sessionId + code, runs **candidate code alone** (smoke run) or **candidate code + hidden test harness** (judge run). Rate-limit per user (e.g. 10 runs/min). Persist last N results.
3. **Test harness model** (this is what makes LLD judgeable, per CodeZym): each `testSpec` problem ships a per-language harness file that instantiates the candidate's class via the fixed skeleton interface and asserts behavior. Store harnesses in `lib/judge-tests/<problemId>/<language>/`. Results: `{passed, failed, total, cases: [{name, status, message}]}`.
4. **Concurrency stress tests**: harness spins N threads hammering the class, asserts invariants (no lost updates, no over-issue of permits, queue never exceeds bound). Run 3× to reduce flakiness; any failure = fail.
5. **UI**: Run button + test results panel under the editor (pass/fail per case, stdout tab). Keyboard: Cmd+Enter.
6. **Schema**: add `run_results jsonb` to `interview_sessions` (or a new `code_runs` table with RLS if history matters — recommended: new table, keeps sessions lean).
7. **Evaluator integration**: `evaluate/route.ts` appends `[TEST RESULTS] 14/16 passed; failed: concurrent_park_no_double_allocation, ...`. Scoring guide addition: "Failing correctness tests caps Class Design at 1 unless the design discussion was exceptional."

Rollout: harnesses for Concurrency track (14) + Foundations (12) first — these have crisp assertable behavior. Games/booking follow. API-design drills never get a judge (design-only).

### B3. Machine Coding Mode (heads-down, 90 min)

New session mode alongside conversational interview, selected at session start:
- **Phase 1 — Clarification (10 min)**: candidate asks questions in chat; interviewer answers from `requirements` + `referenceNotes` but volunteers nothing.
- **Phase 2 — Silent build (60–75 min)**: chat locked (or interviewer responds only to direct questions, CodeZym-style). Timer prominent. Autosave + run/judge available.
- **Phase 3 — Defense (10 min)**: interviewer reads final code + test results, asks 3–4 pointed questions ("Why a list here?", "What breaks with two threads?").
- Evaluation weights shift: code artifact + tests dominate; add a "Working Code" rubric dimension (0–3) for this mode.
- Implementation: `mode: "interview" | "machine_coding"` on session; `lld.ts` grows a second persona builder; PhaseBar shows the 3 phases; `message` route enforces phase rules server-side.

### B4. Interview experience upgrades (conversational mode)

1. **Follow-up ladder**: interviewer prompt receives `problem.followUps`; instructed to escalate one rung each time the candidate clears the current bar. Ends sessions feeling "as deep as you can go" like real interviews.
2. **Reference-aware evaluation**: pass `referenceNotes` to the evaluator only — "a strong candidate typically does X/Y/Z; score against this bar, but accept superior alternatives."
3. **Post-session reference solution reveal**: after evaluation, show a model solution (class diagram described in text + code) with a diff-style "what you did vs the reference" section generated by the LLM. New `api/interview/reference` route; cache per problem.
4. **Pattern feedback**: evaluator names the pattern(s) the problem targeted and whether the candidate used/needed them ("You hand-rolled if/else pricing; Strategy would have scored higher on Extensibility").
5. **Concurrency probing**: when `concurrency: true`, the interviewer must (prompt-enforced) ask at least one "now make it thread-safe" question and probe lock granularity.
6. **Mid-session code awareness**: `message` route already injects code state; add lightweight instruction "if the candidate's code contradicts what they said, call it out."
7. **Resume/pause sessions** (if not present): machine coding at 90 min needs pause safety — verify autosave cadence, add beforeunload guard.

### B5. Catalog & dashboard UX

- Catalog: pattern filter chips, concurrency badge, "has judge" badge, sort by category; LLD landing section mirrors the 8 categories as a learning path (Foundations → Games → ... → Concurrency).
- **Roadmaps**: "7-day LLD plan" and "14-day machine coding plan" pages that sequence specific problems (CodeZym's roadmap is a big acquisition page — same idea).
- Dashboard: per-pattern mastery (aggregate rubric scores across problems tagged with each pattern), tests-passed trend, category coverage map.

---

## Workstream C — Refinements from Hello Interview review (2026-07-13)

Reviewed Hello Interview's premium LLD course (Delivery Framework, Concurrency module, problem breakdowns for Movie Ticket Booking et al., and their content-vote board). Their moat is **pedagogy structure**, not problem count (only 9 breakdowns). The refinements below fold their strengths into workstreams A/B.

### C1. Interview flow: adopt the 5-phase Delivery Framework

HI teaches a timed structure that real interviewers recognize. Our LLD interviewer should pace sessions through the same phases, with the PhaseBar reflecting them:

1. **Requirements** (~5 min) — candidate must ask clarifying questions; interviewer answers from hidden scoping decisions (see C2) and volunteers nothing.
2. **Entities & Relationships** (~3 min) — NEW explicit phase we currently skip. Candidate names entities + ownership arrows before any class detail. HI's key teachable: "maintains changing state or enforces rules → class; just information → field" (e.g., Seat and Screen demoted to strings in their BookMyShow breakdown).
3. **Class Design** (~10–15 min) — state + behavior derived per entity from requirements ("Requirement → what this class must track").
4. **Implementation** (~10 min) — happy path, then edge cases, then a **verification walkthrough**: candidate traces a concrete scenario through their own code. HI notes many interviewers explicitly score verification — add it as a scored signal in our evaluator (did the candidate self-verify, or did the interviewer have to find bugs?).
5. **Extensibility** (~5 min) — interviewer-led follow-ups, **calibrated to target level**: mid = 1–2 follow-ups, senior = several chained, staff = keep escalating until failure. Wire `followUps` ladder depth to the session's `target_level`.

Prompt changes in `lib/scenarios/lld.ts`; phase enforcement in the `message` route (same mechanism B3 needs anyway).

### C2. Problem authoring template upgrades (extends A1)

HI's breakdown anatomy reveals fields our `Problem` type is missing:

```ts
clarifications?: { question: string; answer: string; designImpact?: string }[];
  // Hidden scoping Q&A the interviewer reveals ONLY when asked (e.g., "Can we
  // standardize seat layouts?" → "Yes" → eliminates the Screen entity).
  // Rewards the Requirements phase concretely; designImpact feeds the evaluator.
concurrencyType?: ("correctness" | "coordination" | "scarcity")[];
  // Replaces bare `concurrency: boolean`. HI's taxonomy: correctness = shared
  // state corruption (check-then-act), coordination = handoff/waiting
  // (producer-consumer), scarcity = limited resources (pools, semaphores).
  // Drives which probe the interviewer asks and which stress harness runs.
solutionLadder?: { level: "bad" | "good" | "great"; approach: string; tradeoff: string }[];
  // HI's Bad/Good/Great pattern for the crux decision (e.g., no-sync → 
  // per-showtime synchronized → per-seat locks). Evaluator scores where the
  // candidate landed AND whether they articulated the trade-off; reference
  // reveal (B4.3) renders the full ladder.
verificationTrace?: string;
  // A worked test-case trace (incl. the concurrent race case) for the
  // reference solution — powers both the evaluator and the post-session reveal.
```

Entity-modeling reasoning (what's a class vs a demoted field, who orchestrates) goes into `referenceNotes` as a required authoring section.

### C3. Catalog reprioritization from HI's vote board (real demand data)

Top community votes: Notification Service (1,605), Splitwise (1,320), Job Scheduler (1,147), LRU Cache (957), lock-free concurrency (731), Message Queue (621), Uber (473), Document Versioning (445), Google Docs concurrency (420), Blob Storage (382), Meeting Room Scheduler (345), Circuit Breaker (166).

Actions:
- **Elevate within P1**: Notification Service (#11) is the single most-demanded LLD problem — promote it to a flagship problem with full C2 treatment, alongside Splitwise (golden template choice confirmed by vote #2) and Job Scheduler (#48).
- **Add problems missing from our catalog** (~8 new, → ~84 total):
  | Problem | Category | Why |
  |---|---|---|
  | Amazon Locker | Booking & Scheduling | HI flagship breakdown; assignment + expiry + sizing |
  | Connect Four | Games | HI's canonical teaching problem (generalizes tic-tac-toe) |
  | Document Versioning System | Infra Components | 445 votes; diff/snapshot trade-off |
  | Collaborative Editor (Google-Docs-lite) | Concurrency | 420 votes; ties into our live-collaborator ambitions |
  | Blob Storage (LLD slice) | Infra Components | 382 votes |
  | Circuit Breaker | Concurrency | 166 votes; state machine + atomics — and we'll have built one for real in our own provider layer |
  | Bank Account / Ledger-lite | Commerce & Payments | 275 votes; merge into #70 wallet or standalone easy |
  | Pipeline Config Parser (YAML job runner) | Infra Components | 113 votes; parsing + DAG + worker pool |
- **Board-game framework note**: 92 votes asked for a *framework* for board games — our Games category authoring should share a common skeleton shape (Board/Player/Rules/Game orchestrator) so the catalog itself teaches the meta-pattern.

### C4. Reference reveal format (refines B4.3)

Generate the post-session reference in HI's breakdown shape, not a code dump: clarifying Q&A → final requirements + out-of-scope → entity table (class vs field, with reasoning) → per-class "Requirement → State/Behavior" tables → crux implementation with the Bad/Good/Great ladder → verification trace. This is the single highest-leverage differentiator: HI charges for 9 of these; we can generate a personalized one per session ("what you did vs. the reference") for all 84 problems.

### C5. Explicitly not copying

- **Fundamentals course content** (design principles / OOP / patterns articles) — commodity content, zero product edge; our edge is the interactive interviewer + judge.
- **Video walkthroughs** — wrong medium for us.
- **UML** — HI is right that it's dead; our canvas + class-notation approach already matches their guidance.

---

## Phasing & effort

| Phase | Scope | Est. effort |
|-------|-------|-------------|
| **P1** | A1+C2 type changes + validation script + golden templates (Splitwise + Notification Service) + Concurrency track (14) & Commerce (9) authored with skeletons; B1 skeleton pre-fill; B4.1–.2 (follow-ups, reference-aware eval); C1 five-phase interviewer flow | ~1 week of sessions |
| **P2** | B2 judge (lib/judge.ts + run route + UI + harnesses for Concurrency+Foundations); Games (10) + Booking (9) authored | ~1–2 weeks |
| **P3** | B3 machine coding mode; Infra (9+3 from C3) + Real-world (8) + API drills (5) authored; B4.3–.5 with C4 breakdown-style reference reveal | ~1 week |
| **P4** | B5 catalog/dashboard/roadmaps; harnesses for remaining categories; backfill existing 10 problems; polish | ~1 week |

Ship value at every phase boundary: P1 alone (40+ problems, skeletons, better interviewer) already surpasses the paid platforms' problem breadth for a conversational format.

## Risks / decisions to make early

1. **Judge hosting**: Piston public API = zero infra but rate-limited and no Java version pinning; self-hosted Judge0 = ~$5/mo VM + maintenance. Recommend: start Piston, abstract behind `lib/judge.ts`, migrate if flaky. Decide in P2.
2. **Concurrency test flakiness**: multi-threaded assertions are inherently probabilistic; mitigate with high iteration counts, generous timeouts, 3× reruns, and marking these cases "stress" (a stress failure warns rather than hard-fails the score).
3. **LLM-generated problem quality**: mandatory human review per problem + compile-check CI; never bulk-merge unreviewed batches.
4. **Skeleton ↔ harness contract drift**: harness imports the same interface file the skeleton embeds — single source of truth per problem, generated into both.
5. **C++/TS parity**: don't block on 4-language parity; Java+Python first (matches CodeZym), add others per problem lazily.
