// Build and inspect a local vector embedding store over GOT chunks.
// Ported 1:1 from src/vector_index.py.
//
// Embeds title + text for each chunk using text-embedding-3-small.
// Output is a flat JSON file at data/vector/chunk_embeddings.json.
//
//   npm run build:vector            # = index
//   npm run build:vector -- index
//   npm run build:vector -- show

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { loadEnvConfig } from "@next/env";
import { embedTexts, EMBEDDING_MODEL } from "../src/lib/rag/openai";
import type { StoredChunk, VectorStore, ChunkRecord } from "../src/lib/rag/types";

loadEnvConfig(process.cwd());

const DEFAULT_CHUNKS_FILE = "data/chunks/chunks.jsonl";
const DEFAULT_STORE_FILE = "data/vector/chunk_embeddings.json";

function readJsonl(file: string): ChunkRecord[] {
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as ChunkRecord);
}

function compact(text: string): string {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

function sha1(text: string): string {
  return crypto.createHash("sha1").update(text).digest("hex");
}

async function buildStore(chunksFile: string, storeFile: string, model: string): Promise<void> {
  const chunks = readJsonl(chunksFile).filter((c) => (c.text ?? "").trim());
  // Embedding title + text gives better semantic coverage when titles name key entities.
  const inputs = chunks.map((c) => compact(`${c.title ?? ""}\n${c.text}`));

  console.log(`Embedding ${inputs.length} chunk(s) with ${model} ...`);
  const embeddings = await embedTexts(inputs, model);

  const records: StoredChunk[] = chunks.map((c, i) => ({
    document_id: c.document_id ?? "",
    chunk_id: c.chunk_id ?? "",
    title: c.title ?? "",
    text: c.text,
    text_hash: sha1(compact(c.text)),
    embedding: embeddings[i],
  }));

  const store: VectorStore = { embedding_model: model, chunks: records };
  fs.mkdirSync(path.dirname(storeFile), { recursive: true });
  fs.writeFileSync(storeFile, JSON.stringify(store) + "\n", "utf-8");
  console.log(`Wrote ${records.length} embedding(s) to ${storeFile}`);
}

function showStore(storeFile: string): void {
  const store = JSON.parse(fs.readFileSync(storeFile, "utf-8")) as VectorStore;
  const chunks = store.chunks ?? [];
  console.log(`Embedding model : ${store.embedding_model ?? "unknown"}`);
  console.log(`Total chunks    : ${chunks.length}`);
  console.log();
  chunks.forEach((chunk, i) => {
    const vec = chunk.embedding ?? [];
    const idx = String(i + 1).padStart(2, "0");
    console.log(`[${idx}] ${chunk.chunk_id}  dim=${vec.length}  text=${JSON.stringify(chunk.text.slice(0, 80))}...`);
  });
}

interface Opts {
  command: "index" | "show";
  chunksFile: string;
  storeFile: string;
  model: string;
}

function parseArgs(argv: string[]): Opts {
  const args = argv.slice(2);
  const opts: Opts = {
    command: "index",
    chunksFile: DEFAULT_CHUNKS_FILE,
    storeFile: DEFAULT_STORE_FILE,
    model: EMBEDDING_MODEL,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const v = args[i + 1];
    if (a === "index" || a === "show") opts.command = a;
    else if (a === "--chunks-file") { opts.chunksFile = v; i++; }
    else if (a === "--store-file") { opts.storeFile = v; i++; }
    else if (a === "--embedding-model") { opts.model = v; i++; }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);

  if (opts.command === "show") {
    showStore(opts.storeFile);
    return;
  }

  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required.");
  await buildStore(opts.chunksFile, opts.storeFile, opts.model);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nError:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
