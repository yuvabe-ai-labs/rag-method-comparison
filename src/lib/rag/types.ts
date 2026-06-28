// Shared types for the RAG pipeline.

import type { RecallResult } from "./goldChunks";

export interface StoredChunk {
  document_id: string;
  chunk_id: string;
  title: string;
  text: string;
  text_hash?: string;
  embedding: number[];
}

export interface VectorStore {
  embedding_model: string;
  chunks: StoredChunk[];
}

export interface ChunkRecord {
  document_id: string;
  chunk_id: string;
  title?: string;
  text: string;
}

export interface GraphNodeMeta {
  id: string;
  label?: string;
  types?: string[];
  aliases?: string[];
  category?: string;
  description?: string;
  search_text?: string;
}

export interface EvidenceSnippet {
  document_id: string;
  chunk_id: string;
  snippet: string;
  source?: string;
  matched_terms?: string[];
}

// Normalized per-method shape consumed by the frontend.
export interface MethodResult {
  answer: string;
  evidence: { document_id: string; chunk_id: string; snippet: string }[];
  evidence_text: string;
  document_ids: string[];
  chunk_ids: string[];
  graph_paths: { source: string; rel: string; target: string }[];
  raw_paths?: Record<string, unknown>[];
  query_embedding?: number[] | null;
  scores?: Record<string, number | null>;
  total?: number | null;
  // Fix 2 — retrieval recall vs the question's gold fact-groups (null if the
  // question has no gold labels). Deterministic; ignores the answer text.
  recall?: RecallResult | null;
}

export interface ComparisonResult {
  index: number;
  category: string;
  question: string;
  verdict: string;
  error: string;
  methods: {
    vector: MethodResult;
    graph: MethodResult;
    hybrid: MethodResult;
  };
  // PCA scatter payload (computed server-side; no raw embeddings shipped).
  scatter?: ScatterData | null;
}

export interface ScatterPoint {
  x: number;
  y: number;
  document_id: string;
  text: string;
  retrieved: boolean;
}

export interface ScatterData {
  points: ScatterPoint[];
  query: { x: number; y: number } | null;
}

export interface QuestionItem {
  category: string;
  question: string;
}
