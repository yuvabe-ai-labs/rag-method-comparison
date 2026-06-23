// Mirrors frontend/pipelines.py:check_env — which keys the live pipeline needs.
const REQUIRED = ["OPENAI_API_KEY", "NEO4J_URI", "NEO4J_USERNAME", "NEO4J_PASSWORD"];

export function checkEnv(): { ready: boolean; missing: string[] } {
  const missing = REQUIRED.filter((v) => !process.env[v]);
  return { ready: missing.length === 0, missing };
}
