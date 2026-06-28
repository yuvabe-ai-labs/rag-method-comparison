"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import VectorScatter from "./VectorScatter";
import KgSubgraph from "./KgSubgraph";
import RubricBars from "./RubricBars";
import type { StageState } from "./RunProgress";
import { METHODS, MAX_TOTAL } from "@/lib/display";
import type { ComparisonResult, MethodResult, ScatterData } from "@/lib/rag/types";

export type PartialAnswers = Partial<Record<"vector" | "graph" | "hybrid", string>>;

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

function AnswerBox({ answer, height = 280 }: { answer: string; height?: number }) {
  return (
    <ScrollArea className="kg-answer p-3" style={{ height }}>
      {answer || "(no answer)"}
    </ScrollArea>
  );
}

function Processing({ height = 280 }: { height?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-md border border-dashed border-border text-sm text-amber-400"
      style={{ height }}
    >
      <span className="animate-pulse">⏳ Processing…</span>
    </div>
  );
}

function TotalLabel({ total }: { total: number | null | undefined }) {
  const str = typeof total === "number" ? `${total} / ${MAX_TOTAL}` : "—";
  return <span className="text-2xl font-bold">{str}</span>;
}

// Fix 2 — deterministic retrieval recall: did this method actually fetch the
// gold bridge facts? Independent of the (possibly leaked) answer text.
function RecallLine({ recall }: { recall: NonNullable<MethodResult["recall"]> }) {
  const pct = Math.round(recall.recall * 100);
  const tone = pct >= 80 ? "text-emerald-400" : pct >= 50 ? "text-amber-400" : "text-rose-400";
  const tip = recall.missing.length
    ? `Missing facts:\n• ${recall.missing.join("\n• ")}`
    : "All gold facts retrieved";
  return (
    <p className={`text-xs font-medium ${tone}`} title={tip}>
      🎯 Retrieval recall: {recall.covered}/{recall.total} ({pct}%)
    </p>
  );
}

function MethodColumn({
  label,
  icon,
  color,
  isWinner,
  method,
  answer,
}: {
  label: string;
  icon: string;
  color: string;
  isWinner: boolean;
  method?: MethodResult;
  answer?: string;
}) {
  // Final answer (with scores) wins; otherwise the streamed partial answer;
  // otherwise the box is still being computed.
  const text = method?.answer || answer;

  return (
    <Card className="gap-3 p-4" style={{ borderTop: `3px solid ${color}` }}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">
          {icon} {label}
          {isWinner ? " 🏆" : ""}
        </span>
        {method ? <TotalLabel total={method.total} /> : null}
      </div>

      {method?.recall ? <RecallLine recall={method.recall} /> : null}

      <p className="text-sm font-semibold">Answer</p>
      {text ? <AnswerBox answer={text} /> : <Processing />}
    </Card>
  );
}

export default function ComparisonPanel({
  result,
  question,
  category,
  answers = {},
  scatter: partialScatter = null,
  graphPaths: partialGraphPaths = [],
  stages,
}: {
  result: ComparisonResult | null;
  question: string;
  category?: string;
  answers?: PartialAnswers;
  scatter?: ScatterData | null;
  graphPaths?: Record<string, unknown>[];
  stages?: StageState;
}) {
  const win = result ? winners(result) : new Set<string>();
  const m = result?.methods;
  const [, vLabel, vIcon, vColor] = METHODS[0];
  const [, gLabel, gIcon, gColor] = METHODS[1];
  const [, hLabel, hIcon, hColor] = METHODS[2];

  const heading = result?.question || question;
  const cat = result?.category || category;

  // Evidence may arrive (as its own stream event) before the final result.
  const scatter = result?.scatter ?? partialScatter;
  const graphPaths = m?.graph.raw_paths ?? partialGraphPaths;
  const hasScatter = Boolean(scatter && scatter.points?.length);
  const hasSubgraph = Boolean(graphPaths && graphPaths.length > 0);

  const judging = stages?.judge === "running";

  return (
    <div className="space-y-4">
      {cat && <Badge variant="secondary">{cat}</Badge>}
      {heading && <h2 className="text-xl font-semibold">{heading}</h2>}

      {result?.error && (
        <Alert variant="destructive">
          <AlertDescription>Run error: {result.error}</AlertDescription>
        </Alert>
      )}

      {/* Vector | Graph | Hybrid — answers */}
      <div className="grid gap-4 lg:grid-cols-3">
        <MethodColumn
          label={vLabel}
          icon={vIcon}
          color={vColor}
          isWinner={win.has("vector")}
          method={m?.vector}
          answer={answers.vector}
        />
        <MethodColumn
          label={gLabel}
          icon={gIcon}
          color={gColor}
          isWinner={win.has("graph")}
          method={m?.graph}
          answer={answers.graph}
        />
        <MethodColumn
          label={hLabel}
          icon={hIcon}
          color={hColor}
          isWinner={win.has("hybrid")}
          method={m?.hybrid}
          answer={answers.hybrid}
        />
      </div>

      {/* Visual evidence — its own row below the answers (Vector | Graph) */}
      {(hasScatter || hasSubgraph) && (
        <>
          <Separator />
          <p className="kg-micro">Visual Evidence</p>
          <div className="grid gap-4 lg:grid-cols-2">
            {hasScatter && (
              <Card className="gap-2 p-4" style={{ borderTop: `3px solid ${vColor}` }}>
                <p className="text-sm font-semibold">{vIcon} {vLabel} — Embedding Space</p>
                <VectorScatter data={scatter!} />
              </Card>
            )}
            {hasSubgraph && (
              <Card className="gap-2 p-4" style={{ borderTop: `3px solid ${gColor}` }}>
                <p className="text-sm font-semibold">{gIcon} {gLabel} — Knowledge Subgraph</p>
                <KgSubgraph paths={graphPaths!} />
              </Card>
            )}
          </div>
        </>
      )}

      {/* Verdict — below the evidence */}
      {result?.verdict && (
        <Alert>
          <AlertDescription>
            <span className="font-semibold">📜 Verdict</span> — {result.verdict}
          </AlertDescription>
        </Alert>
      )}

      {/* Evaluation — last, after all three methods */}
      {(result || judging) && (
        <>
          <Separator />
          <p className="kg-micro">Rubric Evaluation</p>
          <Card className="p-4">
            {result ? (
              <RubricBars result={result} />
            ) : (
              <p className="py-8 text-center text-sm text-amber-400">
                <span className="animate-pulse">⏳ Evaluating all three methods…</span>
              </p>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
