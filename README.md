# KG-ADVANTAGE — Next.js (full TypeScript)

A single Next.js app (frontend **and** backend) that compares **Vector RAG**,
**Knowledge Graph RAG**, and **Hybrid RAG** on a Game of Thrones knowledge base,
scoring all three live with an LLM judge.

This is a full TypeScript port of the original Python + Streamlit project
(`../Graph-vs-Vector`). No Python is required — the entire RAG pipeline runs in
Next.js route handlers.

## What it does (Dynamic view)

Pick a question from the sidebar (or type one) and click **▶ Generate**. The app
streams staged progress while it runs, in order:

1. **Vector RAG** — OpenAI embeddings over a local JSON store, query expansion,
   hybrid (embedding + lexical + GOT-cue) reranking, answer synthesis.
2. **Graph RAG** — deterministic Cypher templates against Neo4j (one-hop,
   member-expansion, two-hop conflict/family, allegiance sweep), ranked in TS,
   answered from the evidence pack.
3. **Hybrid RAG** — merges the vector + graph evidence pools and synthesizes one
   answer.
4. **Judge** — an evidence-only LLM judge scores each method on a 5-dimension
   rubric (0–2 each) and writes a verdict.

It then shows a side-by-side comparison with rubric bars, totals, a trophy on the
winner, a **PCA embedding scatter** (Plotly), and a **force-directed knowledge
subgraph** (vis-network).

## Setup

```bash
npm install
cp .env.local.example .env.local   # then fill in your keys
npm run dev                        # http://localhost:3000
```

### Required environment (`.env.local`)

| Key                                             | Purpose                             |
| ----------------------------------------------- | ----------------------------------- |
| `OPENAI_API_KEY`                                | embeddings, answer synthesis, judge |
| `OPENAI_MODEL`                                  | optional, defaults to `gpt-4o-mini` |
| `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` | graph database                      |
| `NEO4J_DB_NAME`                                 | optional, defaults to `neo4j`       |

Neo4j must be running with the graph imported (`:GraphNode` nodes + the GOT
relationships). The data files used for retrieval live in `data/` (copied from
the original project): the vector store, source chunks, and normalized graph
nodes.

If credentials are missing the UI still loads and the question list works; the
**Generate** button is disabled with a warning.

## Architecture

```
src/
  app/
    page.tsx              dynamic comparison UI (client)
    layout.tsx            dark theme
    api/
      questions/route.ts  GET question list + env readiness
      ask/route.ts        POST streaming pipeline (NDJSON stage events + result)
  lib/
    rag/                  backend (Node runtime) — ports of ../Graph-vs-Vector/src
      vectorRag.ts        <- vector_rag.py
      graphRag.ts         <- graph_rag.py (Cypher + intent + ranking)
      hybridRag.ts        <- hybrid_rag.py (run_hybrid_from_results)
      evaluator.ts        <- evaluator.py (json_schema judge)
      pca.ts              PCA scatter (replaces sklearn; ml-pca)
      normalize.ts        shared result shape (<- pipelines.py/loaders.py)
      data.ts, openai.ts, neo4j.ts, questions.ts, env.ts, constants.ts, types.ts
  components/             Sidebar, ComparisonPanel, RunProgress, VectorScatter, KgSubgraph
  lib/display.ts          client-safe colors / labels / rubric constants
```

Built with Next.js (App Router) + React + Tailwind + shadcn/ui, the OpenAI JS SDK
(Responses API), `neo4j-driver`, `ml-pca`, `react-plotly.js`, and `vis-network`.
