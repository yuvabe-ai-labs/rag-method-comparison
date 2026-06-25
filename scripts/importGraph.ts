// Import normalized GOT graph into Neo4j using the JS driver.
// Ported 1:1 from src/import_graph.py.
//
// Reads data/graph/normalized_nodes.json and normalized_edges.json.
// Credentials + database come from .env.local. Use --clear to wipe first.
//
//   npm run build:import
//   npm run build:import -- --clear

import fs from "fs";
import { loadEnvConfig } from "@next/env";
import { getDriver, neo4jDatabase } from "../src/lib/rag/neo4j";

loadEnvConfig(process.cwd());

const DEFAULT_NODES_FILE = "data/graph/normalized_nodes.json";
const DEFAULT_EDGES_FILE = "data/graph/normalized_edges.json";

const ALLOWED_RELATIONSHIP_TYPES = new Set([
  "MARRIED", "BETROTHED_TO", "PARENT_OF", "SIBLING_OF", "KILLED", "BETRAYED",
  "CONSPIRED_WITH", "RAISED", "ALLEGIANT_TO", "MEMBER_OF", "HOLDS_TITLE",
  "FRIENDS_WITH", "RULES", "LOCATED_AT",
]);

const NODE_BATCH_SIZE = 100;
const EDGE_BATCH_SIZE = 100;

type GraphNode = Record<string, unknown>;
type GraphEdge = Record<string, unknown> & { type?: string; source?: string; target?: string };

function readJson<T>(file: string): T {
  console.log(`Reading ${file}`);
  return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
}

// All writes go through executeQuery (default WRITE routing) against the configured db.
async function run(query: string, params: Record<string, unknown> = {}) {
  return getDriver().executeQuery(query, params, { database: neo4jDatabase() });
}

async function createConstraint(): Promise<void> {
  await run(
    "CREATE CONSTRAINT graph_node_id IF NOT EXISTS " +
      "FOR (n:GraphNode) REQUIRE n.id IS UNIQUE",
  );
  console.log("Constraint ensured: GraphNode.id is unique");
}

async function importNodes(nodes: GraphNode[]): Promise<void> {
  let total = 0;
  for (let start = 0; start < nodes.length; start += NODE_BATCH_SIZE) {
    const batch = nodes.slice(start, start + NODE_BATCH_SIZE);
    await run(
      `
      UNWIND $batch AS row
      MERGE (n:GraphNode {id: row.id})
      SET
        n.label       = row.label,
        n.types       = row.types,
        n.aliases     = row.aliases,
        n.category    = CASE row.category WHEN '' THEN null ELSE row.category END,
        n.description = row.description,
        n.search_text = row.search_text
      `,
      { batch },
    );
    total += batch.length;
    console.log(`Nodes: ${total} / ${nodes.length}`);
  }
}

async function importEdges(edges: GraphEdge[]): Promise<void> {
  // Relationship type cannot be a Cypher parameter, so group by type and build
  // one validated query per type to prevent injection.
  const byType = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    const relType = edge.type ?? "";
    if (!ALLOWED_RELATIONSHIP_TYPES.has(relType)) {
      console.warn(`Skipping unknown relationship type ${JSON.stringify(relType)}`);
      continue;
    }
    if (!byType.has(relType)) byType.set(relType, []);
    byType.get(relType)!.push(edge);
  }

  let total = 0;
  for (const [relType, relEdges] of byType) {
    const query = `
      UNWIND $batch AS row
      MATCH (source:GraphNode {id: row.source})
      MATCH (target:GraphNode {id: row.target})
      MERGE (source)-[r:${relType} {
          document_id:      row.document_id,
          chunk_id:         row.chunk_id,
          evidence_summary: row.evidence_summary
      }]->(target)
      SET
        r.confidence = row.confidence,
        r.certainty  = row.certainty,
        r.polarity   = row.polarity,
        r.severity   = row.severity,
        r.scope      = CASE row.scope WHEN '' THEN null ELSE row.scope END
    `;
    for (let start = 0; start < relEdges.length; start += EDGE_BATCH_SIZE) {
      await run(query, { batch: relEdges.slice(start, start + EDGE_BATCH_SIZE) });
    }
    total += relEdges.length;
    console.log(`  [${relType}] ${relEdges.length} edge(s)`);
  }
  console.log(`Total edges: ${total}`);
}

async function printSummary(): Promise<void> {
  const nodeRes = await run("MATCH (n:GraphNode) RETURN count(n) AS c");
  const edgeRes = await run("MATCH ()-[r]->() RETURN count(r) AS c");
  const nodeCount = nodeRes.records[0]?.get("c");
  const edgeCount = edgeRes.records[0]?.get("c");
  console.log("\nImport complete");
  console.log(`  Nodes : ${nodeCount}`);
  console.log(`  Edges : ${edgeCount}`);
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const opts = { nodesFile: DEFAULT_NODES_FILE, edgesFile: DEFAULT_EDGES_FILE, clear: false };
  for (let i = 0; i < args.length; i++) {
    const v = args[i + 1];
    if (args[i] === "--nodes-file") { opts.nodesFile = v; i++; }
    else if (args[i] === "--edges-file") { opts.edgesFile = v; i++; }
    else if (args[i] === "--clear") opts.clear = true;
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);

  if (!process.env.NEO4J_PASSWORD) throw new Error("NEO4J_PASSWORD is required in .env.local");

  console.log(`Connecting  uri=${process.env.NEO4J_URI || "bolt://localhost:7687"}  database=${neo4jDatabase()}`);
  const nodes = readJson<GraphNode[]>(opts.nodesFile);
  const edges = readJson<GraphEdge[]>(opts.edgesFile);

  await getDriver().getServerInfo();
  console.log("Connection OK");

  if (opts.clear) {
    await run("MATCH (n) DETACH DELETE n");
    console.log("Cleared existing graph");
  }

  await createConstraint();
  await importNodes(nodes);
  await importEdges(edges);
  await printSummary();
}

main()
  .then(async () => {
    await getDriver().close();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("\nError:", err instanceof Error ? err.message : err);
    try {
      await getDriver().close();
    } catch {
      // ignore close errors on failure path
    }
    process.exit(1);
  });
