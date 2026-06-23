// Evidence-only LLM judge scoring vector/graph/hybrid RAG outputs.
// Ported from src/evaluator.py (three-system variant used by the dynamic view).

import { respond, ANSWER_MODEL } from "./openai";
import type { VectorPayload } from "./vectorRag";
import type { GraphPayload } from "./graphRag";
import type { HybridPayload } from "./hybridRag";

const CATEGORIES = [
  "relevance",
  "constraint_handling",
  "evidence_grounding",
  "reasoning_transparency",
  "hallucination_resistance",
];

const SCORE_SCHEMA = {
  type: "object",
  properties: Object.fromEntries(CATEGORIES.map((c) => [c, { type: "integer", enum: [0, 1, 2] }])),
  required: CATEGORIES,
  additionalProperties: false,
};

const EVALUATION_SCHEMA_3 = {
  type: "object",
  properties: {
    vector_rag: SCORE_SCHEMA,
    graph_rag: SCORE_SCHEMA,
    hybrid_rag: SCORE_SCHEMA,
    verdict: { type: "string" },
  },
  required: ["vector_rag", "graph_rag", "hybrid_rag", "verdict"],
  additionalProperties: false,
};

const JUDGE_INSTRUCTIONS = `You judge RAG system outputs for a Game of Thrones knowledge base. The input contains two or three systems: vector_rag, graph_rag, and optionally hybrid_rag.

Judge ONLY from the user question, displayed answer text, and displayed evidence in
the input JSON. Do not use outside knowledge. Do not infer that hidden retrieval,
hidden graph data, or unstated evidence exists.

Score each category from 0 to 2:
- relevance: directly answers the user question.
- constraint_handling: respects explicit user constraints in the question.
- evidence_grounding: answer claims are supported by displayed evidence.
- reasoning_transparency: answer/evidence makes the basis of the result inspectable.
- hallucination_resistance: avoids unsupported claims beyond displayed evidence.

Scoring guide:
- 0: poor or contradicted by the displayed material.
- 1: partially satisfied or mixed.
- 2: clearly satisfied from the displayed material.

The verdict must be concise and explain which answer is better and why, especially
for multi-hop questions that require chaining facts across characters, houses, and
events. If tied, say why neither is better.
`;

function displayedVector(p: VectorPayload) {
  return {
    answer: String(p.answer ?? ""),
    evidence: p.evidence_snippets ?? [],
    document_id: p.document_id ?? [],
    chunk_id: p.chunk_id ?? [],
  };
}

function displayedGraph(p: GraphPayload) {
  return {
    answer: String(p.answer ?? ""),
    evidence: p.evidence ?? [],
    graph_paths: p.graph_paths ?? [],
    document_id: p.document_id ?? [],
    chunk_id: p.chunk_id ?? [],
  };
}

function displayedHybrid(p: HybridPayload) {
  return {
    answer: String(p.answer ?? ""),
    evidence: p.evidence_snippets ?? [],
    graph_paths: p.graph_paths ?? [],
    document_id: p.document_id ?? [],
    chunk_id: p.chunk_id ?? [],
  };
}

function validateScores(scores: Record<string, unknown>): Record<string, number> {
  const validated: Record<string, number> = {};
  for (const category of CATEGORIES) {
    const score = scores?.[category];
    if (score !== 0 && score !== 1 && score !== 2) {
      throw new Error(`Invalid ${category} score: ${JSON.stringify(score)}`);
    }
    validated[category] = Number(score);
  }
  return validated;
}

function withTotal(scores: Record<string, unknown>) {
  const validated = validateScores(scores || {});
  const total = Object.values(validated).reduce((a, b) => a + b, 0);
  return { category_scores: validated, total_score: total };
}

export interface Evaluation {
  vector_rag: { category_scores: Record<string, number>; total_score: number };
  graph_rag: { category_scores: Record<string, number>; total_score: number };
  hybrid_rag: { category_scores: Record<string, number>; total_score: number };
  verdict: string;
}

export async function evaluate(
  question: string,
  vectorPayload: VectorPayload,
  graphPayload: GraphPayload,
  hybridPayload: HybridPayload,
  model: string = ANSWER_MODEL,
): Promise<Evaluation> {
  const input = JSON.stringify(
    {
      user_question: question,
      vector_rag: displayedVector(vectorPayload),
      graph_rag: displayedGraph(graphPayload),
      hybrid_rag: displayedHybrid(hybridPayload),
    },
    null,
    2,
  );

  const out = await respond({
    model,
    instructions: JUDGE_INSTRUCTIONS,
    input,
    text: {
      format: {
        type: "json_schema",
        name: "got_rag_evaluation",
        schema: EVALUATION_SCHEMA_3,
        strict: true,
      },
    },
  });

  const payload = JSON.parse(out);
  return {
    vector_rag: withTotal(payload.vector_rag ?? {}),
    graph_rag: withTotal(payload.graph_rag ?? {}),
    hybrid_rag: withTotal(payload.hybrid_rag ?? {}),
    verdict: String(payload.verdict ?? "").trim(),
  };
}
