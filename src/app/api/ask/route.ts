import { askQuestion } from "@/lib/rag/vectorRag";
import { runGraphRag } from "@/lib/rag/graphRag";
import { runHybridFromResults } from "@/lib/rag/hybridRag";
import { evaluate } from "@/lib/rag/evaluator";
import { normalizeResult } from "@/lib/rag/normalize";
import { buildScatter } from "@/lib/rag/pca";
import { chunkKey } from "@/lib/rag/data";
import { checkEnv } from "@/lib/rag/env";
import { loadQuestions } from "@/lib/rag/questions";

export const runtime = "nodejs";
export const maxDuration = 300;

// Stream staged NDJSON events so the UI can reproduce the live progress box,
// then a final `result` event. Mirrors app.py:_run_live ordering.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const question = String(body?.question ?? "").trim();

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      try {
        if (!question) throw new Error("Question is required.");
        const { ready, missing } = checkEnv();
        if (!ready) throw new Error(`Missing env vars: ${missing.join(", ")}`);

        // Resolve the question's category (if it's one of the known questions).
        const cat = loadQuestions().find((q) => q.question === question)?.category ?? "";

        // Vector + Graph run in parallel (mirrors hybrid_rag.py's ThreadPoolExecutor).
        send({ type: "stage", stage: "vector", status: "running" });
        send({ type: "stage", stage: "graph", status: "running" });
        const vectorPromise = askQuestion(question).then((v) => {
          send({ type: "stage", stage: "vector", status: "done", count: (v.chunk_id || []).length });
          send({ type: "answer", method: "vector", answer: String(v.answer ?? "") });
          return v;
        });
        const graphPromise = runGraphRag(question).then((g) => {
          send({ type: "stage", stage: "graph", status: "done", count: (g.graph_paths || []).length });
          if (!g.error) send({ type: "answer", method: "graph", answer: String(g.answer ?? "") });
          return g;
        });
        const [vector, graph] = await Promise.all([vectorPromise, graphPromise]);
        if (graph.error) throw new Error(graph.error);

        send({ type: "stage", stage: "hybrid", status: "running" });
        const hybrid = await runHybridFromResults(question, vector, graph);
        send({ type: "stage", stage: "hybrid", status: "done" });
        send({ type: "answer", method: "hybrid", answer: String(hybrid.answer ?? "") });

        // Visual evidence is ready as soon as retrieval is done — surface it
        // right after the three answers and before the judge runs.
        const retrievedKeys = new Set<string>();
        const docs = vector.document_id || [];
        const chunks = vector.chunk_id || [];
        for (let i = 0; i < Math.min(docs.length, chunks.length); i++) {
          retrievedKeys.add(chunkKey(docs[i], chunks[i]));
        }
        const scatter = buildScatter(vector.query_embedding, retrievedKeys);
        send({ type: "evidence", scatter, graphPaths: graph.graph_paths ?? [] });

        send({ type: "stage", stage: "judge", status: "running" });
        const evaluation = await evaluate(question, vector, graph, hybrid);
        send({ type: "stage", stage: "judge", status: "done" });

        const result = normalizeResult(0, cat, question, vector, graph, hybrid, evaluation);
        result.scatter = scatter;

        send({ type: "result", result });
      } catch (err) {
        send({ type: "error", error: err instanceof Error ? err.message : String(err) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
