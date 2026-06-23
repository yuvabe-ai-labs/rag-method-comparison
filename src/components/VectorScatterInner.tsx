"use client";

import createPlotlyComponent from "react-plotly.js/factory";
import Plotly from "plotly.js-dist-min";
import type { Data, Layout } from "plotly.js";
import { DOC_COLORS, DEFAULT_DOC_COLOR, docLabel } from "@/lib/display";
import type { ScatterData } from "@/lib/rag/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Plot = createPlotlyComponent(Plotly as any);

export default function VectorScatterInner({ data }: { data: ScatterData }) {
  if (!data?.points?.length) {
    return <p className="text-xs text-muted-foreground">Chunk embeddings unavailable.</p>;
  }
  if (!data.query) {
    return <p className="text-xs text-muted-foreground">Query embedding unavailable for this result.</p>;
  }

  const traces: Data[] = [];

  // dashed lines from query star to each retrieved chunk (drawn first)
  const hits = data.points.filter((p) => p.retrieved);
  if (hits.length) {
    const lineX: (number | null)[] = [];
    const lineY: (number | null)[] = [];
    for (const p of hits) {
      lineX.push(data.query.x, p.x, null);
      lineY.push(data.query.y, p.y, null);
    }
    traces.push({
      x: lineX,
      y: lineY,
      mode: "lines",
      line: { dash: "dot", color: "#f59e0b", width: 1.5 },
      showlegend: false,
      hoverinfo: "skip",
      type: "scatter",
    });
  }

  // one trace per source document
  const docIds = [...new Set(data.points.map((p) => p.document_id))].sort();
  for (const docId of docIds) {
    const idx = data.points.filter((p) => p.document_id === docId);
    const color = DOC_COLORS[docId] ?? DEFAULT_DOC_COLOR;
    const label = docLabel(docId);
    traces.push({
      x: idx.map((p) => p.x),
      y: idx.map((p) => p.y),
      mode: "markers",
      name: label,
      type: "scatter",
      marker: {
        size: idx.map((p) => (p.retrieved ? 11 : 5)),
        color,
        opacity: 1,
        line: { color: "#e2e8f0", width: idx.map((p) => (p.retrieved ? 2 : 0)) },
      },
      text: idx.map((p) => `<b>${label}</b><br>${p.text}`),
      hovertemplate: "%{text}<extra></extra>",
    });
  }

  // query star
  traces.push({
    x: [data.query.x],
    y: [data.query.y],
    mode: "markers",
    type: "scatter",
    marker: { size: 18, symbol: "star", color: "#f59e0b", line: { color: "#000000", width: 1 } },
    name: "Query ★",
    hovertemplate: "Query<extra></extra>",
  });

  const layout: Partial<Layout> = {
    title: { text: "Embedding Space (PCA 2D)", font: { size: 13 } },
    height: 420,
    showlegend: true,
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(14,17,23,1)",
    font: { color: "#e6e8eb", size: 11 },
    xaxis: { showgrid: false, zeroline: false, showticklabels: false, title: { text: "PCA component 1", font: { size: 10, color: "#6b7280" } } },
    yaxis: { showgrid: false, zeroline: false, showticklabels: false, title: { text: "PCA component 2", font: { size: 10, color: "#6b7280" } } },
    margin: { l: 36, r: 8, t: 36, b: 36 },
    legend: { bgcolor: "rgba(14,17,23,0.8)", font: { size: 9 }, itemsizing: "constant" },
  };

  return (
    <Plot
      data={traces}
      layout={layout}
      config={{ displayModeBar: false, responsive: true }}
      style={{ width: "100%", height: "420px" }}
      useResizeHandler
    />
  );
}
