// Client-safe display constants (no server imports).

export const RUBRIC_DIMS: ReadonlyArray<readonly [string, string]> = [
  ["relevance", "Relevance"],
  ["constraint_handling", "Constraint"],
  ["evidence_grounding", "Evidence"],
  ["reasoning_transparency", "Reasoning"],
  ["hallucination_resistance", "Hallucination"],
];

export const METHODS: ReadonlyArray<readonly [string, string, string, string]> = [
  ["vector", "Vector", "🔵", "#3B82F6"],
  ["graph", "Graph", "🟢", "#22C55E"],
  ["hybrid", "Hybrid", "🟣", "#A855F7"],
];

export const MAX_TOTAL = RUBRIC_DIMS.length * 2; // 10
export const MAX_PATHS_SHOWN = 10;

// Entity-type node colors (frontend/viz.py NODE_COLORS).
export const NODE_COLORS: Record<string, string> = {
  Character: "#7dd3fc",
  House: "#fbbf24",
  Place: "#34d399",
  Title: "#c084fc",
  Event: "#f472b6",
};
export const DEFAULT_NODE_COLOR = "#9aa3b2";

// One color per source document (frontend/viz.py DOC_COLORS).
export const DOC_COLORS: Record<string, string> = {
  "01-stark-house": "#7dd3fc",
  "02-lannister-house": "#fbbf24",
  "03-targaryen-and-jon": "#c084fc",
  "04-betrayals-and-allegiances": "#34d399",
  "05-baratheon-and-roberts-rebellion": "#f472b6",
  "06-nights-watch-and-the-wall": "#94a3b8",
  "07-war-of-five-kings": "#fb923c",
  "08-great-houses-marriages-and-politics": "#a3e635",
  "09-stark-extended-family": "#38bdf8",
  "10-targaryen-full-lineage": "#e879f9",
  "11-betrayal-chains": "#f87171",
  "12-nights-watch-hierarchy": "#4ade80",
  "13-political-marriage-network": "#facc15",
};
export const DEFAULT_DOC_COLOR = "#9aa3b2";

export function docLabel(docId: string): string {
  const parts = docId.split("-");
  const name = parts.length > 1 ? parts.slice(1).join("-") : docId;
  return name
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
