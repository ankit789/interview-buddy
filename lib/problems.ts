import type {
  Problem,
  ProblemSummary,
  SessionProblem,
  InterviewType,
  Difficulty,
} from "./types";
import problemsData from "./problems.json";

const problems = problemsData as Problem[];

export function getAllProblems(): Problem[] {
  return problems;
}

// Allowlist projections: anything handed to a client component must go through
// one of these, so newly added Problem fields stay server-side by default.
export function toProblemSummary(p: Problem): ProblemSummary {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    category: p.category,
    difficulty: p.difficulty,
    companies: p.companies,
    type: p.type,
    timeMinutes: p.timeMinutes,
  };
}

export function toSessionProblem(p: Problem): SessionProblem {
  return { ...toProblemSummary(p), starterCode: p.starterCode };
}

export function getProblemsByType(type: InterviewType): Problem[] {
  return problems.filter((p) => p.type === type);
}

export function getProblemById(id: string): Problem | undefined {
  return problems.find((p) => p.id === id);
}

export function filterProblems({
  type,
  difficulty,
  company,
  query,
}: {
  type?: InterviewType;
  difficulty?: Difficulty;
  company?: string;
  query?: string;
}): Problem[] {
  return problems.filter((p) => {
    if (type && p.type !== type) return false;
    if (difficulty && p.difficulty !== difficulty) return false;
    if (company && !p.companies.includes(company)) return false;
    if (query) {
      const q = query.toLowerCase();
      if (
        !p.title.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q)
      )
        return false;
    }
    return true;
  });
}

export function getProblemsByPattern(pattern: string): Problem[] {
  return problems.filter((p) => p.patterns?.includes(pattern));
}

export function getAllPatterns(): string[] {
  const set = new Set<string>();
  problems.forEach((p) => p.patterns?.forEach((pat) => set.add(pat)));
  return Array.from(set).sort();
}

export function getAllCompanies(): string[] {
  const set = new Set<string>();
  problems.forEach((p) => p.companies.forEach((c) => set.add(c)));
  return Array.from(set).sort();
}
