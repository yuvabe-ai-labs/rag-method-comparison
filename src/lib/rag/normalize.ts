// Assemble the shared `result` shape consumed by the frontend.
// Ported from frontend/pipelines.py:normalize_result + loaders.py:normalize_paths.

import { RUBRIC_DIMS, RUBRIC_PREFIX, METHODS } from "./constants";
import { computeRecall } from "./goldChunks";
import type { VectorPayload } from "./vectorRag";
import type { GraphPayload } from "./graphRag";
import type { HybridPayload } from "./hybridRag";
import type { Evaluation } from "./evaluator";
import type { ComparisonResult, MethodResult } from "./types";

interface EvidenceItem {
  document_id?: unknown;
  chunk_id?: unknown;
  snippet?: unknown;
  evidence_summary?: unknown;
}

function evidenceList(items: EvidenceItem[] | undefined): { document_id: string; chunk_id: string; snippet: string }[] {
  return (items || []).map((item) => ({
    document_id: String(item.document_id ?? ""),
    chunk_id: String(item.chunk_id ?? ""),
    snippet: String(item.snippet ?? item.evidence_summary ?? ""),
  }));
}

// Flatten graph-path dicts into {source, rel, target} for display.
export function normalizePaths(rawPaths: unknown[]): { source: string; rel: string; target: string }[] {
  const out: { source: string; rel: string; target: string }[] = [];
  for (const p of rawPaths || []) {
    if (!p || typeof p !== "object") continue;
    const path = p as Record<string, unknown>;
    const source = path.source;
    const target = path.target;
    const srcLabel = source && typeof source === "object" ? String((source as Record<string, unknown>).label ?? "") : String(source ?? "");
    const tgtLabel = target && typeof target === "object" ? String((target as Record<string, unknown>).label ?? "") : String(target ?? "");
    const rel = String(path.relationship ?? path.type ?? "");
    if (srcLabel || tgtLabel) out.push({ source: srcLabel, rel, target: tgtLabel });
  }
  return out;
}

export function normalizeResult(
  index: number,
  category: string,
  question: string,
  vectorPayload: VectorPayload,
  graphPayload: GraphPayload,
  hybridPayload: HybridPayload,
  evaluation: Evaluation,
): ComparisonResult {
  const methods: Record<string, MethodResult> = {};

  methods.vector = {
    answer: String(vectorPayload.answer ?? ""),
    evidence: evidenceList(vectorPayload.evidence_snippets as EvidenceItem[]),
    evidence_text: "",
    document_ids: vectorPayload.document_id ?? [],
    chunk_ids: vectorPayload.chunk_id ?? [],
    graph_paths: [],
    raw_paths: [],
    query_embedding: vectorPayload.query_embedding ?? null,
  };

  methods.graph = {
    answer: String(graphPayload.answer ?? ""),
    evidence: evidenceList(graphPayload.evidence as EvidenceItem[]),
    evidence_text: "",
    document_ids: graphPayload.document_id ?? [],
    chunk_ids: graphPayload.chunk_id ?? [],
    graph_paths: normalizePaths(graphPayload.graph_paths ?? []),
    raw_paths: (graphPayload.graph_paths ?? []) as unknown as Record<string, unknown>[],
    query_embedding: null,
  };

  methods.hybrid = {
    answer: String(hybridPayload.answer ?? ""),
    evidence: evidenceList(hybridPayload.evidence_snippets as EvidenceItem[]),
    evidence_text: "",
    document_ids: hybridPayload.document_id ?? [],
    chunk_ids: hybridPayload.chunk_id ?? [],
    graph_paths: normalizePaths(hybridPayload.graph_paths ?? []),
  };

  const evalRecord = evaluation as unknown as Record<string, { category_scores: Record<string, number>; total_score: number }>;
  for (const [key] of METHODS) {
    const block = evalRecord[RUBRIC_PREFIX[key]] ?? { category_scores: {}, total_score: null };
    const scores: Record<string, number | null> = {};
    for (const [dim] of RUBRIC_DIMS) {
      scores[dim] = block.category_scores?.[dim] ?? null;
    }
    methods[key].scores = scores;
    methods[key].total = block.total_score ?? null;
    methods[key].recall = computeRecall(question, methods[key].chunk_ids);
  }

  return {
    index,
    category,
    question,
    verdict: String(evaluation.verdict ?? ""),
    error: "",
    methods: {
      vector: methods.vector,
      graph: methods.graph,
      hybrid: methods.hybrid,
    },
  };
}
