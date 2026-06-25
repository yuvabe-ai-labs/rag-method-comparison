// Normalize chunk-level GOT raw graph records into clean JSON files.
// Ported 1:1 from src/normalize_graph.py.
//
// Merges duplicate nodes across chunks, computes search_text, corrects
// relationship directions, and filters out any edge missing evidence anchors.
//
//   npm run build:normalize

import fs from "fs";
import path from "path";
import {
  ENTITY_TYPES,
  RELATIONSHIP_TYPES,
  CONFIDENCE_VALUES,
  CERTAINTY_VALUES,
  POLARITY_VALUES,
  SEVERITY_VALUES,
} from "../src/lib/rag/graphSchema";

const DEFAULT_INPUT_FILE = "data/graph/raw_graph.jsonl";
const DEFAULT_OUTPUT_DIR = "data/graph";

const ALLOWED_TYPES = new Set<string>(ENTITY_TYPES);
const ALLOWED_RELATIONSHIPS = new Set<string>(RELATIONSHIP_TYPES);

// For direction correction.
const CHARACTER_TO_HOUSE_RELS = new Set(["ALLEGIANT_TO", "MEMBER_OF"]);
const HOUSE_TO_PLACE_RELS = new Set(["RULES"]);

interface NormNode {
  id: string;
  label: string;
  types: string[];
  aliases: string[];
  category: string;
  description: string;
  search_text: string;
}

interface NormEdge {
  source: string;
  target: string;
  type: string;
  document_id: string;
  chunk_id: string;
  evidence_summary: string;
  confidence: string;
  certainty: string;
  polarity: string;
  severity: string;
  scope: string;
}

type RawRecord = {
  document_id?: unknown;
  chunk_id?: unknown;
  nodes?: Record<string, unknown>[];
  relationships?: Record<string, unknown>[];
};

function readJsonl(file: string): RawRecord[] {
  console.log(`Reading raw graph from ${file}`);
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as RawRecord);
}

function writeJson(payload: unknown, file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", "utf-8");
}

function normalizeId(value: unknown): string {
  const text = String(value ?? "").trim().toLowerCase();
  return text.replace(/[^a-z0-9]+/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
}

function cleanText(value: unknown): string {
  return String(value ?? "").trim();
}

function appendUnique(list: string[], value: unknown): void {
  const item = cleanText(value);
  if (item && !list.includes(item)) list.push(item);
}

function listValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(cleanText).filter(Boolean);
  const v = cleanText(value);
  return v ? [v] : [];
}

function enumValue(value: unknown, allowed: readonly string[], fallback: string): string {
  const item = cleanText(value).toLowerCase();
  return allowed.includes(item) ? item : fallback;
}

function searchText(node: NormNode): string {
  return [node.label, ...node.aliases, node.description].filter(Boolean).join(" ");
}

function mergeNode(existing: NormNode, raw: Record<string, unknown>): void {
  if (!existing.label) existing.label = cleanText(raw.label);
  if (!existing.category) existing.category = cleanText(raw.category);
  // Keep the longer description as it is likely more informative.
  if (cleanText(raw.description).length > existing.description.length) {
    existing.description = cleanText(raw.description);
  }
  for (const nodeType of listValues(raw.types)) {
    if (ALLOWED_TYPES.has(nodeType)) appendUnique(existing.types, nodeType);
  }
  for (const alias of listValues(raw.aliases)) appendUnique(existing.aliases, alias);
}

function buildRelationship(raw: Record<string, unknown>, record: RawRecord): NormEdge {
  return {
    source: normalizeId(raw.source),
    target: normalizeId(raw.target),
    type: cleanText(raw.type),
    document_id: cleanText(record.document_id),
    chunk_id: cleanText(record.chunk_id),
    evidence_summary: cleanText(raw.evidence_summary),
    confidence: enumValue(raw.confidence, CONFIDENCE_VALUES, "low"),
    certainty: enumValue(raw.certainty, CERTAINTY_VALUES, "is"),
    polarity: enumValue(raw.polarity, POLARITY_VALUES, "neutral"),
    severity: enumValue(raw.severity, SEVERITY_VALUES, "not_stated"),
    scope: cleanText(raw.scope),
  };
}

/** Flip relationships whose direction was emitted backwards by the LLM. */
function correctDirection(rel: NormEdge, nodesById: Map<string, NormNode>): void {
  const relType = rel.type;
  const srcTypes = new Set(nodesById.get(rel.source)?.types ?? []);
  const tgtTypes = new Set(nodesById.get(rel.target)?.types ?? []);
  const flip = () => { [rel.source, rel.target] = [rel.target, rel.source]; };

  // ALLEGIANT_TO / MEMBER_OF must be Character → House.
  if (CHARACTER_TO_HOUSE_RELS.has(relType)) {
    if (srcTypes.has("House") && tgtTypes.has("Character")) flip();
  }
  // RULES must be House → Place.
  if (HOUSE_TO_PLACE_RELS.has(relType)) {
    if (srcTypes.has("Place") && tgtTypes.has("House")) flip();
  }
  // HOLDS_TITLE must be Character → Title.
  if (relType === "HOLDS_TITLE") {
    if (srcTypes.has("Title") && tgtTypes.has("Character")) flip();
  }
  // KILLED / BETRAYED / RAISED / PARENT_OF: trust the LLM (both ends Character).
}

function collectGraph(records: RawRecord[]): { nodes: NormNode[]; edges: NormEdge[] } {
  const nodesById = new Map<string, NormNode>();
  const relationships: NormEdge[] = [];

  for (const record of records) {
    for (const rawNode of record.nodes ?? []) {
      const nodeId = normalizeId(rawNode.id);
      if (!nodeId) continue;
      let node = nodesById.get(nodeId);
      if (!node) {
        node = { id: nodeId, label: "", types: [], aliases: [], category: "", description: "", search_text: "" };
        nodesById.set(nodeId, node);
      }
      mergeNode(node, rawNode);
    }

    for (const rawRel of record.relationships ?? []) {
      const rel = buildRelationship(rawRel, record);
      if (ALLOWED_RELATIONSHIPS.has(rel.type)) relationships.push(rel);
    }
  }

  const nodes = [...nodesById.keys()].sort().map((id) => nodesById.get(id)!);
  for (const node of nodes) node.search_text = searchText(node);

  const nodeIds = new Set(nodesById.keys());
  for (const rel of relationships) correctDirection(rel, nodesById);

  // Only keep edges that are fully anchored (both endpoints exist + evidence).
  const edges = relationships.filter(
    (rel) =>
      nodeIds.has(rel.source) &&
      nodeIds.has(rel.target) &&
      rel.document_id &&
      rel.chunk_id &&
      rel.evidence_summary,
  );
  return { nodes, edges };
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const opts = { inputFile: DEFAULT_INPUT_FILE, outputDir: DEFAULT_OUTPUT_DIR };
  for (let i = 0; i < args.length; i++) {
    const v = args[i + 1];
    if (args[i] === "--input-file") { opts.inputFile = v; i++; }
    else if (args[i] === "--output-dir") { opts.outputDir = v; i++; }
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv);
  const { nodes, edges } = collectGraph(readJsonl(opts.inputFile));
  writeJson(nodes, path.join(opts.outputDir, "normalized_nodes.json"));
  writeJson(edges, path.join(opts.outputDir, "normalized_edges.json"));
  console.log(`Wrote ${nodes.length} node(s)`);
  console.log(`Wrote ${edges.length} edge(s)`);
}

main();
