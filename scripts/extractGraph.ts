// Extract a GOT knowledge graph from chunk JSONL using OpenAI structured output.
// Ported 1:1 from src/extract_graph.py.
//
// One Responses API call per chunk, strict json_schema. Every edge carries
// document_id + chunk_id so it can always be traced back to source text.
//
//   npm run build:extract
//   npm run build:extract -- --limit 5      # smoke test

import fs from "fs";
import path from "path";
import { loadEnvConfig } from "@next/env";
import { respond, ANSWER_MODEL } from "../src/lib/rag/openai";
import { EXTRACTION_SCHEMA, SYSTEM_PROMPT } from "../src/lib/rag/graphSchema";
import type { ChunkRecord } from "../src/lib/rag/types";

loadEnvConfig(process.cwd());

const DEFAULT_INPUT_FILE = "data/chunks/chunks.jsonl";
const DEFAULT_OUTPUT_FILE = "data/graph/raw_graph.jsonl";

interface RawGraphRecord {
  document_id: string;
  chunk_id: string;
  nodes: unknown[];
  relationships: unknown[];
}

function readJsonl(file: string): ChunkRecord[] {
  console.log(`Reading chunks from ${file}`);
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as ChunkRecord);
}

function writeJsonl(records: RawGraphRecord[], outputFile: string): void {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf-8");
}

function buildUserPrompt(chunk: ChunkRecord): string {
  return (
    "Extract graph facts from this one chunk only.\n" +
    `document_id: ${chunk.document_id ?? ""}\n` +
    `chunk_id: ${chunk.chunk_id ?? ""}\n` +
    `text:\n${chunk.text ?? ""}`
  );
}

async function extractGraphForChunk(model: string, chunk: ChunkRecord): Promise<RawGraphRecord> {
  const output = await respond({
    model,
    instructions: SYSTEM_PROMPT,
    input: buildUserPrompt(chunk),
    text: {
      format: {
        type: "json_schema",
        name: "got_chunk_extraction",
        schema: EXTRACTION_SCHEMA,
        strict: true,
      },
    },
  });
  const graph = JSON.parse(output);
  return {
    document_id: chunk.document_id ?? "",
    chunk_id: chunk.chunk_id ?? "",
    nodes: graph.nodes ?? [],
    relationships: graph.relationships ?? [],
  };
}

interface Opts {
  inputFile: string;
  outputFile: string;
  model: string;
  limit: number | null;
}

function parseArgs(argv: string[]): Opts {
  const args = argv.slice(2);
  const opts: Opts = {
    inputFile: DEFAULT_INPUT_FILE,
    outputFile: DEFAULT_OUTPUT_FILE,
    model: ANSWER_MODEL,
    limit: null,
  };
  for (let i = 0; i < args.length; i++) {
    const v = args[i + 1];
    switch (args[i]) {
      case "--input-file": opts.inputFile = v; i++; break;
      case "--output-file": opts.outputFile = v; i++; break;
      case "--model": opts.model = v; i++; break;
      case "--limit": opts.limit = Number(v); i++; break;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required for graph extraction.");

  let chunks = readJsonl(opts.inputFile);
  if (opts.limit !== null) chunks = chunks.slice(0, opts.limit);

  const records: RawGraphRecord[] = [];
  for (let i = 0; i < chunks.length; i++) {
    console.log(`Processing chunk ${i + 1}/${chunks.length}: ${chunks[i].chunk_id}`);
    records.push(await extractGraphForChunk(opts.model, chunks[i]));
  }

  writeJsonl(records, opts.outputFile);
  console.log(`Wrote ${records.length} record(s) to ${opts.outputFile}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nError:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
