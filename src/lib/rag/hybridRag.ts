// Hybrid RAG — merges precomputed Vector + Graph evidence and synthesizes one
// answer. Ported from src/hybrid_rag.py:run_hybrid_from_results (the path the
// dynamic view uses, reusing already-computed vector + graph payloads).

import { respond, ANSWER_MODEL } from "./openai";
import { getChunksMap, chunkKey } from "./data";
import { contextForAnswer, evidenceSnippet, classifyQuestion } from "./vectorRag";
import type { VectorPayload } from "./vectorRag";
import type { GraphPayload, GraphPath } from "./graphRag";
import type { EvidenceSnippet, ChunkRecord } from "./types";

export const DEFAULT_TOP_K = 12;
const GRAPH_SCORE_CAP = 30.0;
const VECTOR_WEIGHT = 0.6;
const GRAPH_WEIGHT = 0.4;
const OVERLAP_BOOST = 0.1;

const HYBRID_INSTRUCTIONS = `You are answering from two sources of evidence:
1. Text passages retrieved by semantic vector search
2. Knowledge-graph relationship paths from a structured entity graph

Use both to give a precise, well-supported answer. When graph evidence reveals
structural relationships (who killed whom, family ties, allegiances), reference those
directly. When text passages add narrative context or detail, incorporate them too.
Answer only from the evidence provided — do not use outside knowledge.
If the evidence is insufficient, say so clearly.`;

interface MergedChunk {
  document_id: string;
  chunk_id: string;
  title: string;
  text: string;
  combined_score: number;
  rerank_score: number;
  graph_score: number;
  source: string;
  score: number;
  matched_terms: string[];
}

function buildPathScoreMap(graphPaths: GraphPath[]): Map<string, number> {
  const scoreMap = new Map<string, number>();
  for (const path of graphPaths) {
    for (const [didKey, cidKey] of [["document_id", "chunk_id"], ["second_document_id", "second_chunk_id"]] as const) {
      const doc = String((path as unknown as Record<string, unknown>)[didKey] ?? "");
      const cid = String((path as unknown as Record<string, unknown>)[cidKey] ?? "");
      if (!doc || !cid) continue;
      const key = chunkKey(doc, cid);
      const norm = Math.min(Number(path.score ?? 0) / GRAPH_SCORE_CAP, 1.0);
      scoreMap.set(key, Math.max(scoreMap.get(key) ?? 0, norm));
    }
  }
  return scoreMap;
}

function mergeChunks(
  vectorChunks: Record<string, unknown>[],
  pathScoreMap: Map<string, number>,
  allGraphChunks: Map<string, ChunkRecord>,
  topK: number,
): MergedChunk[] {
  const merged = new Map<string, MergedChunk>();

  for (const chunk of vectorChunks) {
    const doc = String(chunk.document_id);
    const cid = String(chunk.chunk_id);
    const key = chunkKey(doc, cid);
    const vecScore = Number((chunk.rerank_score as number) ?? (chunk.score as number) ?? 0);
    const graphScore = pathScoreMap.get(key) ?? 0;

    let combined: number;
    let source: string;
    if (graphScore > 0) {
      combined = VECTOR_WEIGHT * vecScore + (GRAPH_WEIGHT - OVERLAP_BOOST) * graphScore + OVERLAP_BOOST;
      source = "both";
    } else {
      combined = VECTOR_WEIGHT * vecScore;
      source = "vector";
    }

    merged.set(key, {
      document_id: doc,
      chunk_id: cid,
      title: String(chunk.title ?? ""),
      text: String(chunk.text ?? ""),
      combined_score: round6(combined),
      rerank_score: round6(vecScore),
      graph_score: round6(graphScore),
      source,
      score: round6(combined),
      matched_terms: (chunk.matched_terms as string[]) ?? [],
    });
  }

  for (const [key, graphScore] of pathScoreMap.entries()) {
    if (merged.has(key)) continue;
    const raw = allGraphChunks.get(key);
    if (!raw) continue;
    const [doc, cid] = key.split(" ");
    const combined = GRAPH_WEIGHT * graphScore;
    merged.set(key, {
      document_id: doc,
      chunk_id: cid,
      title: raw.title ?? "",
      text: raw.text ?? "",
      combined_score: round6(combined),
      rerank_score: 0,
      graph_score: round6(graphScore),
      source: "graph",
      score: round6(combined),
      matched_terms: [],
    });
  }

  return [...merged.values()].sort((a, b) => b.combined_score - a.combined_score).slice(0, topK);
}

function round6(n: number): number {
  return Number(n.toFixed(6));
}

async function synthesizeAnswer(
  question: string,
  mergedChunks: MergedChunk[],
  graphPaths: GraphPath[],
  model: string,
): Promise<string> {
  const pathSummaries = graphPaths.slice(0, 20).map((p) => ({
    path: p.path ?? "",
    evidence: p.evidence_summary ?? "",
    confidence: p.confidence ?? "",
  }));
  const chunkContext = contextForAnswer(mergedChunks);
  const graphContext = JSON.stringify(pathSummaries, null, 2);
  return respond({
    model,
    instructions: HYBRID_INSTRUCTIONS,
    input:
      `Question:\n${question}\n\n` +
      `=== Graph Relationship Paths ===\n${graphContext}\n\n` +
      `=== Text Passages ===\n${chunkContext}`,
  });
}

export interface HybridPayload {
  strategy: string;
  answer: string;
  retrieved_chunks: MergedChunk[];
  graph_paths: GraphPath[];
  evidence_snippets: EvidenceSnippet[];
  document_id: string[];
  chunk_id: string[];
}

export async function runHybridFromResults(
  question: string,
  vectorResult: VectorPayload,
  graphResult: GraphPayload,
  topK: number = DEFAULT_TOP_K,
  model: string = ANSWER_MODEL,
): Promise<HybridPayload> {
  const pathScoreMap = buildPathScoreMap(graphResult.graph_paths ?? []);
  const allGraphChunks = getChunksMap();
  const mergedChunks = mergeChunks(vectorResult.retrieved_chunks ?? [], pathScoreMap, allGraphChunks, topK);

  const graphPaths = graphResult.graph_paths ?? [];
  const answer = await synthesizeAnswer(question, mergedChunks, graphPaths, model);

  const docIds = [...new Set(mergedChunks.map((c) => c.document_id))];
  const chunkIds = [...new Set(mergedChunks.map((c) => c.chunk_id))];
  const snippets: EvidenceSnippet[] = mergedChunks.map((c) => ({
    document_id: c.document_id,
    chunk_id: c.chunk_id,
    snippet: evidenceSnippet(c.text, question),
    source: c.source,
    matched_terms: c.matched_terms ?? [],
  }));

  // Touch classifyQuestion so the question profile path matches the Python flow.
  classifyQuestion(question);

  return {
    strategy: "hybrid",
    answer,
    retrieved_chunks: mergedChunks,
    graph_paths: graphPaths,
    evidence_snippets: snippets,
    document_id: docIds,
    chunk_id: chunkIds,
  };
}
