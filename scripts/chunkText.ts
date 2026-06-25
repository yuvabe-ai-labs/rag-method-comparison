// Chunk Game of Thrones passage txt files into JSONL records.
// Ported 1:1 from src/chunk_text.py.
//
// Sentence-aware chunking with character overlap so short paragraphs retain
// context across chunk boundaries.
//
//   npm run build:chunks
//   npm run build:chunks -- --input-dir passages --chunk-size 150 --overlap 40

import fs from "fs";
import path from "path";

const DEFAULT_INPUT_DIR = "passages";
const DEFAULT_OUTPUT_FILE = "data/chunks/chunks.jsonl";
const DEFAULT_CHUNK_SIZE = 150;
const DEFAULT_OVERLAP = 40;

interface ChunkOut {
  document_id: string;
  chunk_id: string;
  title: string;
  text: string;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Split text into sentence-aligned chunks with character-level overlap. */
function chunkTextWithOverlap(raw: string, chunkSize: number, overlap: number): string[] {
  const text = normalizeText(raw);
  if (!text) return [];

  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return [];

  const chunks: string[] = [];
  let start = 0;

  while (start < sentences.length) {
    // Greedily fill up to chunkSize characters.
    let end = start;
    let length = 0;
    while (end < sentences.length) {
      const sep = end > start ? 1 : 0;
      const addition = sep + sentences[end].length;
      if (length + addition > chunkSize && end > start) break;
      length += addition;
      end += 1;
    }

    chunks.push(sentences.slice(start, end).join(" "));

    if (end >= sentences.length) break;

    // Walk back from 'end' to find where the overlap region starts so
    // consecutive chunks share ~overlap chars.
    let backChars = 0;
    let nextStart = end;
    for (let k = end - 1; k > start; k--) {
      backChars += sentences[k].length + 1;
      if (backChars >= overlap) {
        nextStart = k;
        break;
      }
    }

    // Always advance by at least one sentence to prevent infinite loops.
    start = Math.max(start + 1, nextStart);
  }

  return chunks.filter(Boolean);
}

function documentIdFor(file: string): string {
  return path.basename(file, path.extname(file));
}

/** Human-readable title derived from the filename stem. */
function titleFor(documentId: string): string {
  const name = documentId.replace(/^\d+-/, "");
  return name
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function buildChunkRecords(txtPaths: string[], chunkSize: number, overlap: number): ChunkOut[] {
  const records: ChunkOut[] = [];
  for (const p of txtPaths) {
    const documentId = documentIdFor(p);
    const title = titleFor(documentId);
    const text = fs.readFileSync(p, "utf-8");
    const textChunks = chunkTextWithOverlap(text, chunkSize, overlap);
    console.log(`document_id=${documentId}  title=${JSON.stringify(title)}  chunks=${textChunks.length}`);
    textChunks.forEach((chunkText, i) => {
      const idx = String(i + 1).padStart(4, "0");
      records.push({ document_id: documentId, chunk_id: `${documentId}_${idx}`, title, text: chunkText });
    });
  }
  return records;
}

function writeJsonl(records: ChunkOut[], outputFile: string): void {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  const body = records.map((r) => JSON.stringify(r)).join("\n");
  fs.writeFileSync(outputFile, records.length ? body + "\n" : "", "utf-8");
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const opts = {
    inputDir: DEFAULT_INPUT_DIR,
    outputFile: DEFAULT_OUTPUT_FILE,
    chunkSize: DEFAULT_CHUNK_SIZE,
    overlap: DEFAULT_OVERLAP,
  };
  for (let i = 0; i < args.length; i++) {
    const v = args[i + 1];
    switch (args[i]) {
      case "--input-dir": opts.inputDir = v; i++; break;
      case "--output-file": opts.outputFile = v; i++; break;
      case "--chunk-size": opts.chunkSize = Number(v); i++; break;
      case "--overlap": opts.overlap = Number(v); i++; break;
    }
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv);
  const dir = path.resolve(process.cwd(), opts.inputDir);
  const txtPaths = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith(".txt")).sort().map((f) => path.join(dir, f))
    : [];

  if (txtPaths.length === 0) {
    console.warn(`No *.txt files found in ${opts.inputDir}`);
    writeJsonl([], opts.outputFile);
    return;
  }

  const records = buildChunkRecords(txtPaths, opts.chunkSize, opts.overlap);
  writeJsonl(records, opts.outputFile);
  console.log(`Wrote ${records.length} chunk(s) to ${opts.outputFile}`);
}

main();
