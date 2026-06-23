"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import VectorScatter from "./VectorScatter";
import KgSubgraph from "./KgSubgraph";
import { METHODS, RUBRIC_DIMS, MAX_TOTAL } from "@/lib/display";
import type { ComparisonResult, MethodResult } from "@/lib/rag/types";

function winners(result: ComparisonResult): Set<string> {
  const totals: Record<string, number | null | undefined> = {
    vector: result.methods.vector.total,
    graph: result.methods.graph.total,
    hybrid: result.methods.hybrid.total,
  };
  const valued = Object.entries(totals).filter(([, v]) => typeof v === "number") as [string, number][];
  if (!valued.length) return new Set();
  const top = Math.max(...valued.map(([, v]) => v));
  return new Set(valued.filter(([, v]) => v === top).map(([k]) => k));
}

function Rubric({ method }: { method: MethodResult }) {
  return (
    <div className="space-y-2">
      {RUBRIC_DIMS.map(([dim, label]) => {
        const score = method.scores?.[dim];
        const pct = ((score ?? 0) / 2) * 100;
        return (
          <div key={dim}>
            <div className="mb-1 flex items-center justify-between text-[0.74rem] text-muted-foreground">
              <span>{label}</span>
              <span>{score == null ? "—" : `${score}/2`}</span>
            </div>
            <Progress value={pct} className="h-1.5" />
          </div>
        );
      })}
    </div>
  );
}

function AnswerBox({ answer, height = 320 }: { answer: string; height?: number }) {
  return (
    <ScrollArea className="kg-answer p-3" style={{ height }}>
      {answer || "(no answer)"}
    </ScrollArea>
  );
}

function TotalLabel({ total }: { total: number | null | undefined }) {
  const str = typeof total === "number" ? `${total} / ${MAX_TOTAL}` : "—";
  return <span className="text-2xl font-bold">{str}</span>;
}

function MethodCard({
  method,
  label,
  icon,
  color,
  isWinner,
}: {
  method: MethodResult;
  label: string;
  icon: string;
  color: string;
  isWinner: boolean;
}) {
  return (
    <Card className="gap-3 p-4" style={{ borderTop: `3px solid ${color}` }}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">
          {icon} {label}
          {isWinner ? " 🏆" : ""}
        </span>
        <TotalLabel total={method.total} />
      </div>
      <p className="text-sm font-semibold">Answer</p>
      <AnswerBox answer={method.answer} />
      <p className="text-sm font-semibold">Rubric</p>
      <Rubric method={method} />
    </Card>
  );
}

export default function ComparisonPanel({ result }: { result: ComparisonResult }) {
  const win = winners(result);
  const m = result.methods;
  const [, vLabel, vIcon, vColor] = METHODS[0];
  const [, gLabel, gIcon, gColor] = METHODS[1];
  const [, hLabel, hIcon, hColor] = METHODS[2];

  const hasScatter = Boolean(result.scatter && result.scatter.points?.length);
  const hasSubgraph = Boolean(m.graph.raw_paths && m.graph.raw_paths.length > 0);

  return (
    <div className="space-y-4">
      {result.category && <Badge variant="secondary">{result.category}</Badge>}
      <h2 className="text-xl font-semibold">{result.question}</h2>

      {result.error && (
        <Alert variant="destructive">
          <AlertDescription>Run error: {result.error}</AlertDescription>
        </Alert>
      )}

      {result.verdict && (
        <Alert>
          <AlertDescription>
            <span className="font-semibold">📜 Verdict</span> — {result.verdict}
          </AlertDescription>
        </Alert>
      )}

      {/* Vector | Graph | Hybrid */}
      <div className="grid gap-4 lg:grid-cols-3">
        <MethodCard method={m.vector} label={vLabel} icon={vIcon} color={vColor} isWinner={win.has("vector")} />
        <MethodCard method={m.graph} label={gLabel} icon={gIcon} color={gColor} isWinner={win.has("graph")} />
        <MethodCard method={m.hybrid} label={hLabel} icon={hIcon} color={hColor} isWinner={win.has("hybrid")} />
      </div>

      {/* Evidence visualizations, below all three columns */}
      {(hasScatter || hasSubgraph) && (
        <>
          <Separator />
          <p className="kg-micro">Evidence Visualizations</p>
          <div className="grid gap-4 lg:grid-cols-2">
            {hasScatter && (
              <Card className="gap-2 p-4" style={{ borderTop: `3px solid ${vColor}` }}>
                <p className="text-sm font-semibold">🔵 Vector — Embedding Space</p>
                <VectorScatter data={result.scatter!} />
              </Card>
            )}
            {hasSubgraph && (
              <Card className="gap-2 p-4" style={{ borderTop: `3px solid ${gColor}` }}>
                <p className="text-sm font-semibold">🟢 Graph — Knowledge Subgraph</p>
                <KgSubgraph paths={m.graph.raw_paths!} />
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}
