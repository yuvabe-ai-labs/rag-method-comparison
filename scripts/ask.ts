// CLI: run one question through one retrieval method.
//
//   npm run ask -- "Who killed Ned Stark?" --method graph
//
// --method one of: vector | graph | hybrid | all   (default: vector)
// hybrid/all run vector + graph first since hybrid merges both.

import { loadEnvConfig } from "@next/env";
import { askQuestion } from "../src/lib/rag/vectorRag";
import { runGraphRag } from "../src/lib/rag/graphRag";
import { runHybridFromResults } from "../src/lib/rag/hybridRag";
import { checkEnv } from "../src/lib/rag/env";

// Load .env.local exactly the way `next dev` does.
loadEnvConfig(process.cwd());

type Method = "vector" | "graph" | "hybrid" | "all";

function parseArgs(argv: string[]): { question: string; method: Method } {
  const args = argv.slice(2);
  let method: Method = "vector";
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--method" || args[i] === "-m") {
      method = args[++i] as Method;
    } else {
      rest.push(args[i]);
    }
  }
  return { question: rest.join(" ").trim(), method };
}

async function main() {
  const { question, method } = parseArgs(process.argv);
  if (!question) {
    console.error('Usage: npm run ask -- "<question>" --method <vector|graph|hybrid|all>');
    process.exit(1);
  }
  if (!["vector", "graph", "hybrid", "all"].includes(method)) {
    console.error(`Unknown method "${method}". Use vector | graph | hybrid | all.`);
    process.exit(1);
  }

  const { ready, missing } = checkEnv();
  if (!ready) {
    console.error(`Missing env vars: ${missing.join(", ")} (check .env.local)`);
    process.exit(1);
  }

  const banner = (label: string) => console.log(`\n=== ${label.toUpperCase()} ===`);

  if (method === "vector") {
    const v = await askQuestion(question);
    banner("vector");
    console.log(v.answer);
  } else if (method === "graph") {
    const g = await runGraphRag(question);
    if (g.error) throw new Error(g.error);
    banner("graph");
    console.log(g.answer);
  } else {
    // hybrid + all both need vector and graph first.
    const [v, g] = await Promise.all([askQuestion(question), runGraphRag(question)]);
    if (g.error) throw new Error(g.error);
    const h = await runHybridFromResults(question, v, g);
    if (method === "all") {
      banner("vector");
      console.log(v.answer);
      banner("graph");
      console.log(g.answer);
    }
    banner("hybrid");
    console.log(h.answer);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\nError:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
