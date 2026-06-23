// Shared display + rubric constants. Ported from frontend/constants.py.

// Rubric dimensions scored 0-2 by the judge (src/evaluator.py CATEGORIES),
// paired with a short human label for the UI.
export const RUBRIC_DIMS: ReadonlyArray<readonly [string, string]> = [
  ["relevance", "Relevance"],
  ["constraint_handling", "Constraint"],
  ["evidence_grounding", "Evidence"],
  ["reasoning_transparency", "Reasoning"],
  ["hallucination_resistance", "Hallucination"],
];

// (method key, display label, icon, accent color).
export const METHODS: ReadonlyArray<readonly [string, string, string, string]> = [
  ["vector", "Vector", "🔵", "#3B82F6"],
  ["graph", "Graph", "🟢", "#22C55E"],
  ["hybrid", "Hybrid", "🟣", "#A855F7"],
];

// method key -> rubric column prefix used in the evaluator output.
export const RUBRIC_PREFIX: Record<string, string> = {
  vector: "vector_rag",
  graph: "graph_rag",
  hybrid: "hybrid_rag",
};

export const MAX_TOTAL = RUBRIC_DIMS.length * 2; // 10
