"use client";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import type { QuestionItem } from "@/lib/rag/types";

interface SidebarProps {
  questions: QuestionItem[];
  onPick: (question: string) => void;
}

// Questions where Vector RAG outperforms Graph RAG: the answer is a textual
// attribute, numerical fact, or prose detail in a single passage — not an edge.
const VECTOR_ADVANTAGE_QUESTIONS = [
  "How tall is the Wall and what was it originally built to defend against?",
  "What is House Baratheon's sigil and what are their words?",
  "At which specific tournament did Rhaegar Targaryen take Lyanna Stark?",
  "What vows does a man take when he joins the Night's Watch?",
];

export default function Sidebar({ questions, onPick }: SidebarProps) {
  const categories = [...new Set(questions.map((q) => q.category).filter(Boolean))].sort();

  return (
    <aside className="fixed left-0 top-0 z-40 hidden h-screen w-[22rem] overflow-y-auto border-r border-border bg-[#111520] px-3 py-5 md:block">
      <p className="kg-micro mb-3 px-1">Categories</p>
      <Accordion className="w-full">
        {categories.map((cat) => {
          const catQs = questions.filter((q) => q.category === cat);
          return (
            <AccordionItem key={cat} value={cat} className="border-b-0">
              <AccordionTrigger className="rounded px-2 py-2 text-sm font-semibold text-muted-foreground hover:bg-accent hover:no-underline">
                {cat}
              </AccordionTrigger>
              <AccordionContent className="pb-1">
                <div className="flex flex-col">
                  {catQs.map((q, i) => (
                    <button
                      key={i}
                      onClick={() => onPick(q.question)}
                      className="rounded px-2.5 py-2 text-left text-sm leading-relaxed text-[#8fa0b8] transition-colors hover:bg-accent hover:text-foreground"
                    >
                      {q.question}
                    </button>
                  ))}
                </div>
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>

      <p className="kg-micro mb-3 mt-6 px-1">Vector Advantage Questions</p>
      <div className="flex flex-col">
        {VECTOR_ADVANTAGE_QUESTIONS.map((q, i) => (
          <button
            key={i}
            onClick={() => onPick(q)}
            className="rounded px-2.5 py-2 text-left text-sm leading-relaxed text-[#8fa0b8] transition-colors hover:bg-accent hover:text-foreground"
          >
            {q}
          </button>
        ))}
      </div>
    </aside>
  );
}
