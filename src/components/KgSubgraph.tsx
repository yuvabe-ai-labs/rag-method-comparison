"use client";

import dynamic from "next/dynamic";

const Inner = dynamic(() => import("./KgSubgraphInner"), {
  ssr: false,
  loading: () => <p className="text-xs text-muted-foreground">Loading subgraph…</p>,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function KgSubgraph({ paths }: { paths: any[] }) {
  return <Inner paths={paths} />;
}
