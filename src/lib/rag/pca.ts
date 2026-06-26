// Server-side PCA for the embedding scatter (replaces sklearn in frontend/viz.py).
// The PCA basis depends only on the static chunk embeddings, so fit + project
// every chunk once and cache; per request just project the query embedding into
// the same basis. Raw embeddings never leave the server.

import { PCA } from "ml-pca";
import { getVectorStore } from "./data";
import { chunkKey } from "./data";
import type { ScatterData, ScatterPoint } from "./types";

interface PcaCache {
  pca: PCA;
  coords: number[][];
  docIds: string[];
  chunkIds: string[];
  texts: string[];
}

let cache: PcaCache | null = null;

function getPca(): PcaCache {
  if (!cache) {
    const chunks = getVectorStore().chunks;
    const embeddings = chunks.map((c) => c.embedding);
    const pca = new PCA(embeddings);
    const coords = pca.predict(embeddings, { nComponents: 2 }).to2DArray();
    cache = {
      pca,
      coords,
      docIds: chunks.map((c) => c.document_id),
      chunkIds: chunks.map((c) => c.chunk_id),
      texts: chunks.map((c) => c.text.slice(0, 120).replace(/\n/g, " ") + "…"),
    };
  }
  return cache;
}

export function buildScatter(
  queryEmbedding: number[] | null | undefined,
  retrievedKeys: Set<string>,
): ScatterData {
  const { pca, coords, docIds, chunkIds, texts } = getPca();
  // Only ship the chunks actually retrieved for this query (plus the query
  // itself below). The PCA basis is still fit on the full corpus so the
  // retrieved points keep meaningful relative positions.
  const points: ScatterPoint[] = coords
    .map((xy, i) => ({
      x: xy[0],
      y: xy[1],
      document_id: docIds[i],
      text: texts[i],
      retrieved: retrievedKeys.has(chunkKey(docIds[i], chunkIds[i])),
    }))
    .filter((p) => p.retrieved);

  let query: { x: number; y: number } | null = null;
  if (queryEmbedding && queryEmbedding.length) {
    const q = pca.predict([queryEmbedding], { nComponents: 2 }).to2DArray()[0];
    query = { x: q[0], y: q[1] };
  }

  return { points, query };
}
