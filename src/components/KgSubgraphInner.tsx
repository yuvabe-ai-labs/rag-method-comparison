"use client";

import { useEffect, useRef } from "react";
import { Network, DataSet } from "vis-network/standalone";
import { NODE_COLORS, DEFAULT_NODE_COLOR } from "@/lib/display";

interface NodeRef {
  id?: string;
  label?: string;
  types?: string[];
}

interface RawPath {
  source?: NodeRef;
  target?: NodeRef;
  intermediate?: NodeRef;
  far?: NodeRef;
  relationship?: string;
  second_relationship?: string;
  evidence_summary?: string;
  second_evidence_summary?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type VisNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type VisEdge = any;

export default function KgSubgraphInner({ paths, maxPaths = 40 }: { paths: RawPath[]; maxPaths?: number }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current || !paths?.length) return;

    const nodes = new DataSet<VisNode>([]);
    const edges = new DataSet<VisEdge>([]);
    const nodeSeen = new Set<string>();
    const edgeSeen = new Set<string>();

    const addNode = (ref?: NodeRef) => {
      const id = ref?.id ? String(ref.id) : "";
      if (!id || nodeSeen.has(id)) return;
      nodeSeen.add(id);
      const ntype = (ref?.types && ref.types[0]) || "";
      const color = NODE_COLORS[ntype] ?? DEFAULT_NODE_COLOR;
      nodes.add({
        id,
        label: ref?.label || id,
        shape: "dot",
        color: { background: color, border: color, highlight: { background: color, border: "#fbbf24" } },
        size: 13,
        font: { color: "#e6e8eb", size: 11 },
      });
    };

    const addEdge = (src?: string, tgt?: string, rel?: string, title?: string) => {
      if (!src || !tgt) return;
      const key = `${src}|${tgt}|${rel}`;
      if (edgeSeen.has(key)) return;
      edgeSeen.add(key);
      edges.add({ from: src, to: tgt, label: rel || "", title: title || rel || "" });
    };

    for (const path of paths.slice(0, maxPaths)) {
      const srcId = path.source?.id ? String(path.source.id) : "";
      const tgtId = path.target?.id ? String(path.target.id) : "";
      const midId = path.intermediate?.id ? String(path.intermediate.id) : "";
      const farId = path.far?.id ? String(path.far.id) : "";

      const rel = String(path.relationship ?? "");
      const secondRel = String(path.second_relationship ?? "");
      const summary = String(path.evidence_summary ?? "");

      addNode(path.source);
      addNode(path.target);
      addEdge(srcId, tgtId, rel, summary);

      if (midId) {
        addNode(path.intermediate);
        addEdge(tgtId, midId, secondRel, path.second_evidence_summary);
      }
      if (farId) {
        addNode(path.far);
        const via = midId || tgtId;
        addEdge(via, farId, secondRel);
      }
    }

    const network = new Network(
      containerRef.current,
      { nodes, edges },
      {
        physics: {
          solver: "forceAtlas2Based",
          forceAtlas2Based: { gravitationalConstant: -60, springLength: 120 },
          stabilization: { iterations: 150 },
        },
        edges: {
          arrows: { to: { enabled: true, scaleFactor: 0.55 } },
          color: { color: "#4a5568", highlight: "#fbbf24" },
          font: { size: 11, color: "#ffffff", align: "middle", background: "#1e293b", strokeWidth: 3, strokeColor: "#0e1117" },
          smooth: { enabled: true, type: "continuous", roundness: 0.5 },
        },
        nodes: { shape: "dot", size: 13, borderWidth: 1, font: { size: 11, color: "#e6e8eb" } },
        interaction: { hover: true },
      },
    );

    return () => network.destroy();
  }, [paths, maxPaths]);

  if (!paths?.length) {
    return <p className="text-xs text-muted-foreground">No graph paths retrieved for this question.</p>;
  }

  return <div ref={containerRef} style={{ height: "420px", width: "100%", background: "#0e1117", borderRadius: 6 }} />;
}
