import { NextResponse } from "next/server";
import { loadQuestions } from "@/lib/rag/questions";
import { checkEnv } from "@/lib/rag/env";

export const runtime = "nodejs";

export async function GET() {
  const questions = loadQuestions();
  const { ready, missing } = checkEnv();
  return NextResponse.json({ questions, ready, missing });
}
