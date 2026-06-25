// Batch evaluation runner: Vector RAG vs Graph RAG vs Hybrid for Game of Thrones.
// Ported from src/batch_eval.py.
//
// Reads questions from a text file (one per line, # = comment, optional
// "CATEGORY|QUESTION"), runs all three pipelines, judges each with the LLM
// evaluator, and writes one CSV row per question (flushed as it goes).
//
//   npm run build:eval                                   # uses default questions file
//   npm run build:eval -- data/evaluation/kg_advantage_questions.txt
//   npm run build:eval -- questions.txt --output-file results.csv --limit 5 --stop-on-error

import fs from "fs";
import path from "path";
import { loadEnvConfig } from "@next/env";
import { askQuestion, DEFAULT_TOP_K, DEFAULT_CANDIDATE_K, type VectorPayload } from "../src/lib/rag/vectorRag";
import { runGraphRag, DEFAULT_LIMIT as DEFAULT_GRAPH_LIMIT, type GraphPayload } from "../src/lib/rag/graphRag";
import { runHybridFromResults, DEFAULT_TOP_K as DEFAULT_HYBRID_TOP_K, type HybridPayload } from "../src/lib/rag/hybridRag";
import { evaluate, type Evaluation } from "../src/lib/rag/evaluator";
import { ANSWER_MODEL } from "../src/lib/rag/openai";
import { RUBRIC_DIMS } from "../src/lib/rag/constants";
import { checkEnv } from "../src/lib/rag/env";

loadEnvConfig(process.cwd());

const DEFAULT_QUESTIONS_FILE = "data/evaluation/kg_advantage_questions.txt";
const DEFAULT_OUTPUT_FILE = "data/evaluation/batch_results.csv";

// Rubric category keys, in the same order as evaluator CATEGORIES / batch_eval.py.
const CATEGORIES = RUBRIC_DIMS.map(([key]) => key);

type Dict = Record<string, unknown>;

// ─── question file parsing ───
function readQuestions(file: string, limit: number): [string, string][] {
  const questions: [string, string][] = [];
  for (const line of fs.readFileSync(file, "utf-8").split("\n")) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    let category = "";
    let question = raw;
    const pipe = raw.indexOf("|");
    if (pipe !== -1) {
      category = raw.slice(0, pipe).trim();
      question = raw.slice(pipe + 1).trim();
    }
    if (question) questions.push([category, question]);
    if (limit > 0 && questions.length >= limit) break;
  }
  return questions;
}

// ─── cell formatters (mirror batch_eval.py) ───
function compactJson(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function evidenceText(items: Dict[] | undefined): string {
  return (items || [])
    .map((item) => {
      const doc = String(item.document_id ?? "");
      const chunk = String(item.chunk_id ?? "");
      const summary = String(item.evidence_summary ?? item.snippet ?? item.evidence ?? "");
      return `${doc} | ${chunk} | ${summary}`;
    })
    .join("\n");
}

function nodeLabel(n: unknown): string {
  return n && typeof n === "object" ? String((n as Dict).label ?? "") : "";
}

function graphPathsText(paths: Dict[] | undefined): string {
  return (paths || [])
    .map((p) => {
      const rel = String(p.relationship ?? p.type ?? "");
      return `${nodeLabel(p.source)} -[${rel}]-> ${nodeLabel(p.target)}`;
    })
    .join("\n");
}

function rubricColumns(prefix: string, evaluation: Dict): Dict {
  const payload = evaluation[prefix] as { total_score: number; category_scores: Record<string, number> };
  const row: Dict = { [`${prefix}_total`]: payload.total_score };
  for (const category of CATEGORIES) row[`${prefix}_${category}`] = payload.category_scores[category];
  return row;
}

interface RowArgs {
  index: number;
  question: string;
  category: string;
  vector: Partial<VectorPayload>;
  graph: Partial<GraphPayload>;
  hybrid: Partial<HybridPayload>;
  evaluation: Partial<Evaluation>;
  error?: string;
}

function buildRow({ index, question, category, vector, graph, hybrid, evaluation, error = "" }: RowArgs): Dict {
  const row: Dict = {
    index,
    category,
    question,
    vector_answer: vector.answer ?? "",
    vector_document_ids: compactJson(vector.document_id ?? []),
    vector_chunk_ids: compactJson(vector.chunk_id ?? []),
    vector_evidence: evidenceText(vector.evidence_snippets as Dict[] | undefined),
    vector_retrieved_chunks: compactJson(vector.retrieved_chunks ?? []),
    graph_answer: graph.answer ?? "",
    graph_document_ids: compactJson(graph.document_id ?? []),
    graph_chunk_ids: compactJson(graph.chunk_id ?? []),
    graph_evidence: evidenceText(graph.evidence as Dict[] | undefined),
    graph_paths: graphPathsText(graph.graph_paths as Dict[] | undefined),
    graph_paths_json: compactJson(graph.graph_paths ?? []),
    hybrid_answer: hybrid.answer ?? "",
    hybrid_document_ids: compactJson(hybrid.document_id ?? []),
    hybrid_chunk_ids: compactJson(hybrid.chunk_id ?? []),
    hybrid_evidence: evidenceText(hybrid.evidence_snippets as Dict[] | undefined),
    verdict: evaluation.verdict ?? "",
    error,
  };
  for (const prefix of ["vector_rag", "graph_rag", "hybrid_rag"] as const) {
    if (evaluation && (evaluation as Dict)[prefix]) Object.assign(row, rubricColumns(prefix, evaluation as Dict));
  }
  return row;
}

// ─── CSV schema + writer ───
function fieldnames(): string[] {
  const leading = [
    "index", "category", "question",
    "vector_answer", "graph_answer", "hybrid_answer",
    "vector_rag_total", "graph_rag_total", "hybrid_rag_total",
    "verdict", "error",
  ];
  const detail = [
    "vector_document_ids", "vector_chunk_ids", "vector_evidence", "vector_retrieved_chunks",
    "graph_document_ids", "graph_chunk_ids", "graph_evidence", "graph_paths", "graph_paths_json",
    "hybrid_document_ids", "hybrid_chunk_ids", "hybrid_evidence",
  ];
  const rubric: string[] = [];
  for (const p of ["vector_rag", "graph_rag", "hybrid_rag"]) for (const c of CATEGORIES) rubric.push(`${p}_${c}`);
  return [...leading, ...detail, ...rubric];
}

function singleLine(value: unknown): string {
  if (typeof value !== "string") return value === undefined || value === null ? "" : String(value);
  return value.split(/\s+/).filter(Boolean).join(" ");
}

// RFC-4180 escaping: quote fields containing comma, quote, CR or LF.
function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function csvLine(cols: string[], row: Dict): string {
  return cols.map((c) => csvCell(singleLine(row[c]))).join(",") + "\r\n";
}

interface Opts {
  questionsFile: string;
  outputFile: string;
  limit: number;
  topK: number;
  candidateK: number;
  vectorModel: string;
  graphModel: string;
  hybridModel: string;
  hybridTopK: number;
  judgeModel: string;
  graphLimit: number;
  stopOnError: boolean;
}

function parseArgs(argv: string[]): Opts {
  const args = argv.slice(2);
  const opts: Opts = {
    questionsFile: DEFAULT_QUESTIONS_FILE,
    outputFile: DEFAULT_OUTPUT_FILE,
    limit: 0,
    topK: DEFAULT_TOP_K,
    candidateK: DEFAULT_CANDIDATE_K,
    vectorModel: ANSWER_MODEL,
    graphModel: ANSWER_MODEL,
    hybridModel: ANSWER_MODEL,
    hybridTopK: DEFAULT_HYBRID_TOP_K,
    judgeModel: ANSWER_MODEL,
    graphLimit: DEFAULT_GRAPH_LIMIT,
    stopOnError: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const v = args[i + 1];
    switch (a) {
      case "--output-file": opts.outputFile = v; i++; break;
      case "--limit": opts.limit = Number(v); i++; break;
      case "--top-k": opts.topK = Number(v); i++; break;
      case "--candidate-k": opts.candidateK = Number(v); i++; break;
      case "--vector-model": opts.vectorModel = v; i++; break;
      case "--graph-model": opts.graphModel = v; i++; break;
      case "--hybrid-model": opts.hybridModel = v; i++; break;
      case "--hybrid-top-k": opts.hybridTopK = Number(v); i++; break;
      case "--judge-model": opts.judgeModel = v; i++; break;
      case "--graph-limit": opts.graphLimit = Number(v); i++; break;
      case "--stop-on-error": opts.stopOnError = true; break;
      default:
        if (!a.startsWith("--")) opts.questionsFile = a; // positional questions file
    }
  }
  return opts;
}

function describeError(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

async function main() {
  const opts = parseArgs(process.argv);

  const { ready, missing } = checkEnv();
  if (!ready) throw new Error(`Missing env vars: ${missing.join(", ")} (check .env.local)`);

  const questions = readQuestions(opts.questionsFile, opts.limit);
  if (questions.length === 0) throw new Error(`No questions found in ${opts.questionsFile}`);

  const cols = fieldnames();
  fs.mkdirSync(path.dirname(opts.outputFile), { recursive: true });
  // utf-8 BOM (matches Python's utf-8-sig) + header.
  const fd = fs.openSync(opts.outputFile, "w");
  fs.writeSync(fd, "﻿" + cols.join(",") + "\r\n");

  let rowsWritten = 0;

  try {
    for (let i = 0; i < questions.length; i++) {
      const [category, question] = questions[i];
      const index = i + 1;
      console.log(`[${index}/${questions.length}] [${category}] ${question}`);

      let vector: VectorPayload | undefined;
      let graph: GraphPayload | undefined;
      let hybrid: HybridPayload | undefined;
      let evaluation: Evaluation | undefined;
      const errors: string[] = [];

      // Vector + Graph run in parallel (mirrors /api/ask); collect either failure.
      const [vRes, gRes] = await Promise.allSettled([
        askQuestion(question, opts.topK, opts.candidateK, opts.vectorModel),
        runGraphRag(question, opts.graphModel, opts.graphLimit),
      ]);
      if (vRes.status === "fulfilled") vector = vRes.value;
      else { errors.push(describeError(vRes.reason)); if (opts.stopOnError) throw vRes.reason; }
      if (gRes.status === "fulfilled") graph = gRes.value;
      else { errors.push(describeError(gRes.reason)); if (opts.stopOnError) throw gRes.reason; }
      // runGraphRag returns a graceful failureResult (with .error) instead of throwing.
      if (graph?.error) errors.push(graph.error);

      if (errors.length > 0 || !vector || !graph) {
        const row = buildRow({
          index, question, category,
          vector: vector ?? {}, graph: graph ?? {}, hybrid: {}, evaluation: {},
          error: errors.join("; "),
        });
        fs.writeSync(fd, csvLine(cols, row));
        rowsWritten++;
        continue;
      }

      try {
        hybrid = await runHybridFromResults(question, vector, graph, opts.hybridTopK, opts.hybridModel);
      } catch (e) {
        if (opts.stopOnError) throw e;
      }

      let row: Dict;
      try {
        evaluation = await evaluate(question, vector, graph, hybrid as HybridPayload, opts.judgeModel);
        row = buildRow({ index, question, category, vector, graph, hybrid: hybrid ?? {}, evaluation });
      } catch (e) {
        if (opts.stopOnError) throw e;
        row = buildRow({
          index, question, category, vector, graph, hybrid: hybrid ?? {}, evaluation: {},
          error: describeError(e),
        });
      }

      fs.writeSync(fd, csvLine(cols, row));
      rowsWritten++;
    }
  } finally {
    fs.closeSync(fd);
  }

  console.log(`\nWrote ${rowsWritten} rows to ${opts.outputFile}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nError:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
