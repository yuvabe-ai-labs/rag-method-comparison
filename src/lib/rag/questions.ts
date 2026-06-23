import fs from "fs";
import path from "path";
import type { QuestionItem } from "./types";

// Parse data/evaluation/kg_advantage_questions.txt into (category, question)
// pairs. Ported from frontend/loaders.py:load_questions.
export function loadQuestions(): QuestionItem[] {
  const p = path.join(process.cwd(), "data", "evaluation", "kg_advantage_questions.txt");
  if (!fs.existsSync(p)) return [];
  const pairs: QuestionItem[] = [];
  for (const line of fs.readFileSync(p, "utf-8").split("\n")) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    let category = "";
    let question = raw;
    if (raw.includes("|")) {
      const idx = raw.indexOf("|");
      category = raw.slice(0, idx).trim();
      question = raw.slice(idx + 1).trim();
    }
    if (question) pairs.push({ category, question });
  }
  return pairs;
}
