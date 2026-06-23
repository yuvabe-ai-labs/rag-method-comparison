// Evidence-pack GraphRAG over the Game of Thrones knowledge graph.
// Ported 1:1 from src/graph_rag.py. The LLM extracts intent only; retrieval is
// deterministic Cypher; Python (here TS) ranks; the LLM synthesizes the answer.

import neo4j from "neo4j-driver";
import { queryRows } from "./neo4j";
import { respond, ANSWER_MODEL } from "./openai";
import { getChunksMap, chunkKey } from "./data";
import type { ChunkRecord } from "./types";

export const DEFAULT_LIMIT = 50;

const SEED_LIMIT = 60;
const ONE_HOP_LIMIT = 200;
const MEMBER_EXPANSION_LIMIT = 150;
const TWO_HOP_LIMIT = 200;
const ALLEGIANCE_LIMIT = 150;
const FINAL_PATH_LIMIT = 100;
const FINAL_CHUNK_LIMIT = 25;
const TWO_HOP_FAMILY_LIMIT = 200;

const CHARACTER_TYPES = ["Character"];
const HOUSE_TYPES = ["House"];

const CONFLICT_RELS = ["KILLED", "BETRAYED", "CONSPIRED_WITH"];
const FAMILY_RELS = ["PARENT_OF", "SIBLING_OF", "MARRIED", "BETROTHED_TO", "RAISED"];
const POSITIVE_REL_HINTS = new Set([
  "MARRIED", "BETROTHED_TO", "FRIENDS_WITH", "ALLEGIANT_TO", "MEMBER_OF",
  "HOLDS_TITLE", "RULES", "LOCATED_AT", "RAISED",
]);
const NEGATIVE_REL_HINTS = new Set(["KILLED", "BETRAYED", "CONSPIRED_WITH"]);
const STRUCTURAL_REL_HINTS = new Set(["PARENT_OF", "SIBLING_OF"]);

const STOP_TERMS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "did", "do",
  "does", "for", "from", "has", "have", "how", "i", "in", "is", "it", "of",
  "or", "that", "these", "this", "to", "was", "what", "which", "who", "why",
  "with", "were", "their", "the",
]);

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  ned: ["eddard stark", "lord stark", "stark"],
  eddard: ["ned stark", "lord stark", "stark"],
  jon: ["jon snow", "snow", "aegon targaryen"],
  cersei: ["queen cersei", "lannister"],
  tywin: ["lord tywin", "lannister"],
  daenerys: ["dany", "khaleesi", "targaryen", "stormborn"],
  dany: ["daenerys targaryen", "khaleesi", "targaryen"],
  robb: ["robb stark", "king in the north", "stark"],
  catelyn: ["lady stark", "tully", "cat"],
  sansa: ["sansa stark", "stark"],
  arya: ["arya stark", "stark"],
  bran: ["brandon stark", "stark"],
  jaime: ["kingslayer", "lannister"],
  jamie: ["kingslayer", "lannister"],
  tyrion: ["imp", "lannister"],
  joffrey: ["king joffrey", "baratheon", "lannister"],
  rickard: ["rickard stark", "stark"],
  lyanna: ["lyanna stark", "stark"],
  benjen: ["benjen stark", "first ranger", "stark"],
  hoster: ["hoster tully", "tully", "riverrun"],
  lysa: ["lysa tully", "lysa arryn", "tully", "arryn"],
  edmure: ["edmure tully", "tully", "riverrun"],
  rhaella: ["rhaella targaryen", "targaryen"],
  rhaegar: ["rhaegar targaryen", "prince of dragonstone", "targaryen"],
  viserys: ["viserys targaryen", "targaryen"],
  elia: ["elia martell", "princess of dragonstone", "martell"],
  oberyn: ["red viper", "oberyn martell", "martell"],
  margaery: ["margaery tyrell", "tyrell"],
  tommen: ["tommen baratheon", "baratheon"],
  renly: ["renly baratheon", "baratheon"],
  mormont: ["jeor mormont", "old bear", "lord commander"],
  jeor: ["jeor mormont", "lord commander", "old bear"],
  alliser: ["alliser thorne", "master at arms", "thorne"],
  thorne: ["alliser thorne", "master at arms"],
  janos: ["janos slynt", "slynt", "city watch"],
  slynt: ["janos slynt", "city watch"],
  littlefinger: ["petyr baelish", "lord baelish"],
  petyr: ["petyr baelish", "littlefinger", "lord baelish"],
  baelish: ["petyr baelish", "littlefinger"],
  walder: ["walder frey", "frey", "twins"],
  roose: ["roose bolton", "bolton"],
  lannister: ["house lannister", "casterly rock", "westerlands"],
  stark: ["house stark", "winterfell", "north"],
  targaryen: ["house targaryen", "dragonstone"],
  baratheon: ["house baratheon", "storm's end", "dragonstone"],
  tully: ["house tully", "riverrun", "riverlands"],
  arryn: ["house arryn", "eyrie", "vale", "vale of arryn"],
  martell: ["house martell", "dorne", "sunspear"],
  tyrell: ["house tyrell", "highgarden", "reach"],
  frey: ["house frey", "twins", "crossing"],
  bolton: ["house bolton", "dreadfort", "north"],
  greyjoy: ["house greyjoy", "pyke", "iron islands"],
  winterfell: ["house stark", "stark", "north"],
  eyrie: ["house arryn", "arryn", "vale"],
  dragonstone: ["house targaryen", "targaryen"],
  riverrun: ["house tully", "tully", "riverlands"],
  killed: ["murder", "death", "slain", "executed", "died"],
  betrayed: ["traitor", "betrayal", "turncloak", "treachery"],
  married: ["wife", "husband", "wedding", "spouse", "wed"],
  betrothed: ["betrothal", "promised", "engaged", "betroth"],
  conspired: ["conspiracy", "plotted", "planned", "schemed", "orchestrated"],
  allegiance: ["loyal", "sworn", "banner", "vassal"],
  member: ["member of", "belonging to"],
  rules: ["lord of", "controls", "governs"],
  grandfather: ["parent of", "father of", "ancestor"],
  grandmother: ["parent of", "mother of", "ancestor"],
  uncle: ["sibling of", "brother of", "family"],
  aunt: ["sibling of", "sister of", "family"],
  ward: ["raised", "fostered", "wardship"],
  fostered: ["raised", "ward"],
  hierarchy: ["rank", "command", "order", "structure"],
  commander: ["lord commander", "mormont", "jon snow"],
  ranger: ["first ranger", "benjen stark", "rangers"],
  steward: ["jon snow", "samwell tarly", "stewards"],
  "night's watch": ["nights watch", "the watch", "castle black", "wall"],
};

const PHRASES = [
  "house stark", "house lannister", "house targaryen", "house baratheon",
  "house tully", "house arryn", "house martell", "house tyrell",
  "house greyjoy", "house bolton", "house frey",
  "king in the north", "iron throne", "red wedding",
  "night's watch", "nights watch", "lord commander", "first ranger",
  "hand of the king", "tower of joy", "vale of arryn",
  "red viper", "mad king", "war of five kings",
  "petyr baelish", "jeor mormont", "alliser thorne",
  "rickard stark", "lyanna stark", "rhaella targaryen",
  "elia martell", "oberyn martell", "margaery tyrell",
];

const DEFAULT_INTENT = {
  character_terms: [] as string[],
  house_terms: [] as string[],
  place_terms: [] as string[],
  conflict_terms: [] as string[],
  alliance_terms: [] as string[],
  focus_entities: [] as string[],
  question_type: "relationship",
};

const INTENT_INSTRUCTIONS = `Extract retrieval intent for a Game of Thrones question.

Return JSON only with this exact shape:
{
  "character_terms": [],
  "house_terms": [],
  "place_terms": [],
  "conflict_terms": [],
  "alliance_terms": [],
  "focus_entities": [],
  "question_type": "relationship | conflict | conspiracy | allegiance | family | hierarchy | explanation | comparison"
}

Rules:
- Include name variations so retrieval can match aliases:
    "Ned" -> ["ned stark", "eddard stark", "lord stark"]
    "Jon" -> ["jon snow", "snow", "aegon targaryen"]
    "Dany" -> ["daenerys", "targaryen", "khaleesi", "stormborn"]
    "Littlefinger" -> ["petyr baelish", "lord baelish"]
    "Benjen" -> ["benjen stark", "first ranger"]
    "Lysa" -> ["lysa tully", "lysa arryn"]
    "Rickard" -> ["rickard stark"]
    "Mormont" -> ["jeor mormont", "lord commander", "old bear"]
- For house names include the full form: "Stark" -> ["stark", "house stark"]
- conflict_terms: kill, betray, murder, war, battle, death, revenge, traitor, conspired, conspiracy, plotted, schemed, orchestrated
- alliance_terms: allegiance, member, married, betrothed, betrothal, sworn, loyal, banner, friend, raised, ward, fostered
- place_terms: places and regions mentioned in the question
- focus_entities: titles, events, ranks, or any other key entities (e.g. "lord commander", "first ranger", "hand of the king")
- question_type:
    "explanation"  for why/how questions
    "conflict"     for who killed/betrayed/fought
    "conspiracy"   for who planned/conspired/schemed together (Red Wedding, Jon Arryn's death, etc.)
    "allegiance"   for loyalty/membership/sworn service
    "family"       for parent/sibling/married/betrothed/ancestor/grandparent/uncle/aunt/cousin
    "hierarchy"    for rank/command structure/who served under whom/organizational order (Night's Watch, Kingsguard)
    "comparison"   for compare/vs/difference between two entities
    "relationship" as general fallback
`;

const ANSWER_INSTRUCTIONS = `Answer the user's Game of Thrones question using only the supplied evidence pack.

You have NO prior knowledge of this domain. Answer strictly and only from the retrieved context provided. If the context does not contain enough information, say "I cannot answer from the provided context."

Do not use outside GOT lore. Use only evidence in the retrieved paths and chunks.

Important reasoning rules:
- Treat one-hop, member-expansion, two-hop conflict, and two-hop family paths as valid evidence.
- If the question asks "why" or "how", explain the chain using the retrieved paths step by step.
- If a direct edge is missing between two entities, say so and use related paths instead.
- For conflict questions: highlight KILLED and BETRAYED paths and their evidence summaries.
- For conspiracy questions: highlight CONSPIRED_WITH paths and trace who planned what with whom.
- For family/ancestry questions: highlight PARENT_OF, SIBLING_OF, MARRIED, BETROTHED_TO, RAISED paths;
  chain them to answer grandparent, uncle/aunt, or marriage-chain questions.
- For hierarchy/rank questions: highlight MEMBER_OF, HOLDS_TITLE paths; order them by rank (Lord Commander > First Ranger > Steward/Ranger/Builder).
- For allegiance questions: highlight ALLEGIANT_TO, MEMBER_OF, RULES paths.
- For comparisons: compare evidence for each entity side by side.
- Always show relationship paths in plain English: source -> RELATIONSHIP -> target.

Keep the answer concise and evidence-grounded.
`;

const NODE_TEXT = `
toLower(
  coalesce(node.id, '') + ' ' +
  coalesce(node.label, '') + ' ' +
  coalesce(node.category, '') + ' ' +
  coalesce(node.description, '') + ' ' +
  coalesce(node.search_text, '') + ' ' +
  reduce(alias_text = '', alias IN coalesce(node.aliases, []) | alias_text + ' ' + alias) + ' ' +
  reduce(type_text = '', node_type IN coalesce(node.types, []) | type_text + ' ' + node_type)
)
`;

const SEED_QUERY = `
MATCH (node:GraphNode)
WITH node, ${NODE_TEXT} AS node_text
WITH node, node_text,
     [term IN $terms WHERE node_text CONTAINS term] AS term_matches,
     any(t IN coalesce(node.types, []) WHERE t IN $character_types) AS is_character,
     any(t IN coalesce(node.types, []) WHERE t IN $house_types) AS is_house
WHERE size(term_matches) > 0
RETURN node.id AS id,
       node.label AS label,
       node.types AS types,
       node.aliases AS aliases,
       node.category AS category,
       node.description AS description,
       node.search_text AS search_text,
       is_character AS is_character,
       is_house AS is_house,
       size(term_matches) AS lexical_score
ORDER BY lexical_score DESC, is_character DESC, is_house DESC,
         size(coalesce(node.label, '')), node.label
LIMIT $limit
`;

const ONE_HOP_QUERY = `
UNWIND range(0, size($seed_ids) - 1) AS seed_rank
WITH $seed_ids[seed_rank] AS seed_id, seed_rank
MATCH (seed:GraphNode {id: seed_id})-[rel]-(neighbor:GraphNode)
RETURN 'one_hop' AS retrieval_pattern,
       seed_rank AS seed_rank,
       seed.id AS seed_id, seed.label AS seed_label, seed.types AS seed_types, seed.category AS seed_category,
       startNode(rel).id AS source_id, startNode(rel).label AS source_label,
       startNode(rel).types AS source_types, startNode(rel).category AS source_category,
       type(rel) AS relationship_type,
       endNode(rel).id AS target_id, endNode(rel).label AS target_label,
       endNode(rel).types AS target_types, endNode(rel).category AS target_category,
       NULL AS mid_id, NULL AS mid_label, NULL AS mid_types, NULL AS mid_category,
       NULL AS second_relationship_type, NULL AS far_id, NULL AS far_label,
       NULL AS far_types, NULL AS far_category,
       rel.document_id AS document_id, rel.chunk_id AS chunk_id,
       rel.evidence_summary AS evidence_summary,
       NULL AS second_document_id, NULL AS second_chunk_id, NULL AS second_evidence_summary,
       rel.confidence AS confidence, rel.certainty AS certainty, rel.polarity AS polarity,
       rel.severity AS severity, rel.scope AS scope
ORDER BY seed_rank, seed.label, relationship_type, neighbor.label
LIMIT $limit
`;

const MEMBER_EXPANSION_QUERY = `
UNWIND range(0, size($seed_ids) - 1) AS seed_rank
WITH $seed_ids[seed_rank] AS seed_id, seed_rank
MATCH (seed:GraphNode {id: seed_id})
WHERE any(t IN coalesce(seed.types, []) WHERE t IN $house_types)
MATCH (member:GraphNode)-[member_rel]->(seed)
WHERE type(member_rel) IN ['MEMBER_OF', 'ALLEGIANT_TO']
  AND any(t IN coalesce(member.types, []) WHERE t IN $character_types)
MATCH (member)-[rel]-(neighbor:GraphNode)
WHERE NOT type(rel) IN ['MEMBER_OF', 'ALLEGIANT_TO']
RETURN 'member_expansion' AS retrieval_pattern,
       seed_rank AS seed_rank,
       seed.id AS seed_id, seed.label AS seed_label, seed.types AS seed_types, seed.category AS seed_category,
       member.id AS source_id, member.label AS source_label,
       member.types AS source_types, member.category AS source_category,
       type(rel) AS relationship_type,
       CASE WHEN startNode(rel).id = member.id THEN endNode(rel).id ELSE startNode(rel).id END AS target_id,
       CASE WHEN startNode(rel).id = member.id THEN endNode(rel).label ELSE startNode(rel).label END AS target_label,
       CASE WHEN startNode(rel).id = member.id THEN endNode(rel).types ELSE startNode(rel).types END AS target_types,
       CASE WHEN startNode(rel).id = member.id THEN endNode(rel).category ELSE startNode(rel).category END AS target_category,
       member.id AS mid_id, member.label AS mid_label, member.types AS mid_types, member.category AS mid_category,
       type(member_rel) AS second_relationship_type,
       seed.id AS far_id, seed.label AS far_label, seed.types AS far_types, seed.category AS far_category,
       rel.document_id AS document_id, rel.chunk_id AS chunk_id,
       rel.evidence_summary AS evidence_summary,
       member_rel.document_id AS second_document_id, member_rel.chunk_id AS second_chunk_id,
       member_rel.evidence_summary AS second_evidence_summary,
       rel.confidence AS confidence, rel.certainty AS certainty, rel.polarity AS polarity,
       rel.severity AS severity, rel.scope AS scope
ORDER BY seed_rank, seed.label, member.label, relationship_type, target_label
LIMIT $limit
`;

const TWO_HOP_CONFLICT_QUERY = `
UNWIND range(0, size($seed_ids) - 1) AS seed_rank
WITH $seed_ids[seed_rank] AS seed_id, seed_rank
MATCH (seed:GraphNode {id: seed_id})-[rel1]-(mid:GraphNode)-[rel2]-(far:GraphNode)
WHERE seed.id <> far.id
  AND (type(rel1) IN $conflict_rels OR type(rel2) IN $conflict_rels)
RETURN 'two_hop_conflict' AS retrieval_pattern,
       seed_rank AS seed_rank,
       seed.id AS seed_id, seed.label AS seed_label, seed.types AS seed_types, seed.category AS seed_category,
       seed.id AS source_id, seed.label AS source_label, seed.types AS source_types, seed.category AS source_category,
       type(rel1) AS relationship_type,
       mid.id AS target_id, mid.label AS target_label, mid.types AS target_types, mid.category AS target_category,
       mid.id AS mid_id, mid.label AS mid_label, mid.types AS mid_types, mid.category AS mid_category,
       type(rel2) AS second_relationship_type,
       far.id AS far_id, far.label AS far_label, far.types AS far_types, far.category AS far_category,
       startNode(rel1).label AS hop1_source_label, endNode(rel1).label AS hop1_target_label,
       startNode(rel2).label AS hop2_source_label, endNode(rel2).label AS hop2_target_label,
       rel1.document_id AS document_id, rel1.chunk_id AS chunk_id,
       rel1.evidence_summary AS evidence_summary,
       rel2.document_id AS second_document_id, rel2.chunk_id AS second_chunk_id,
       rel2.evidence_summary AS second_evidence_summary,
       rel1.confidence AS confidence, rel1.certainty AS certainty, rel1.polarity AS polarity,
       rel1.severity AS severity, rel1.scope AS scope
ORDER BY seed_rank, seed.label, relationship_type, mid.label, second_relationship_type, far.label
LIMIT $limit
`;

const TWO_HOP_FAMILY_QUERY = `
UNWIND range(0, size($seed_ids) - 1) AS seed_rank
WITH $seed_ids[seed_rank] AS seed_id, seed_rank
MATCH (seed:GraphNode {id: seed_id})-[rel1]-(mid:GraphNode)-[rel2]-(far:GraphNode)
WHERE seed.id <> far.id
  AND (type(rel1) IN $family_rels OR type(rel2) IN $family_rels)
RETURN 'two_hop_family' AS retrieval_pattern,
       seed_rank AS seed_rank,
       seed.id AS seed_id, seed.label AS seed_label, seed.types AS seed_types, seed.category AS seed_category,
       seed.id AS source_id, seed.label AS source_label, seed.types AS source_types, seed.category AS source_category,
       type(rel1) AS relationship_type,
       mid.id AS target_id, mid.label AS target_label, mid.types AS target_types, mid.category AS target_category,
       mid.id AS mid_id, mid.label AS mid_label, mid.types AS mid_types, mid.category AS mid_category,
       type(rel2) AS second_relationship_type,
       far.id AS far_id, far.label AS far_label, far.types AS far_types, far.category AS far_category,
       startNode(rel1).label AS hop1_source_label, endNode(rel1).label AS hop1_target_label,
       startNode(rel2).label AS hop2_source_label, endNode(rel2).label AS hop2_target_label,
       rel1.document_id AS document_id, rel1.chunk_id AS chunk_id,
       rel1.evidence_summary AS evidence_summary,
       rel2.document_id AS second_document_id, rel2.chunk_id AS second_chunk_id,
       rel2.evidence_summary AS second_evidence_summary,
       rel1.confidence AS confidence, rel1.certainty AS certainty, rel1.polarity AS polarity,
       rel1.severity AS severity, rel1.scope AS scope
ORDER BY seed_rank, seed.label, relationship_type, mid.label, second_relationship_type, far.label
LIMIT $limit
`;

const ALLEGIANCE_QUERY = `
MATCH (source:GraphNode)-[rel]->(target:GraphNode)
WITH source, rel, target,
     toLower(
       coalesce(source.id, '') + ' ' + coalesce(source.label, '') + ' ' +
       coalesce(source.search_text, '') + ' ' +
       reduce(a = '', alias IN coalesce(source.aliases, []) | a + ' ' + alias)
     ) AS source_text,
     toLower(
       coalesce(target.id, '') + ' ' + coalesce(target.label, '') + ' ' +
       coalesce(target.search_text, '') + ' ' +
       reduce(a = '', alias IN coalesce(target.aliases, []) | a + ' ' + alias)
     ) AS target_text
WHERE type(rel) IN ['ALLEGIANT_TO', 'MEMBER_OF', 'RULES', 'HOLDS_TITLE', 'MARRIED', 'BETROTHED_TO']
  AND any(term IN $house_terms WHERE source_text CONTAINS term OR target_text CONTAINS term)
RETURN 'allegiance_sweep' AS retrieval_pattern,
       999 AS seed_rank,
       target.id AS seed_id, target.label AS seed_label, target.types AS seed_types, target.category AS seed_category,
       source.id AS source_id, source.label AS source_label, source.types AS source_types, source.category AS source_category,
       type(rel) AS relationship_type,
       target.id AS target_id, target.label AS target_label, target.types AS target_types, target.category AS target_category,
       NULL AS mid_id, NULL AS mid_label, NULL AS mid_types, NULL AS mid_category,
       NULL AS second_relationship_type, NULL AS far_id, NULL AS far_label, NULL AS far_types, NULL AS far_category,
       rel.document_id AS document_id, rel.chunk_id AS chunk_id,
       rel.evidence_summary AS evidence_summary,
       NULL AS second_document_id, NULL AS second_chunk_id, NULL AS second_evidence_summary,
       rel.confidence AS confidence, rel.certainty AS certainty, rel.polarity AS polarity,
       rel.severity AS severity, rel.scope AS scope
ORDER BY target.label, relationship_type, source.label
LIMIT $limit
`;

// ── term helpers ─────────────────────────────────────────────────────────────

function cleanTerms(values: unknown[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    const text = String(v).trim().toLowerCase();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function uniquePreserveOrder(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const value = String(v).trim().toLowerCase();
    if (value && !seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out;
}

function expandTerms(terms: Iterable<string>): string[] {
  const expanded: string[] = [];
  for (const term of terms) {
    const t = String(term).trim().toLowerCase();
    if (!t) continue;
    expanded.push(t);
    if (DOMAIN_SYNONYMS[t]) expanded.push(...DOMAIN_SYNONYMS[t]);
    for (const token of t.match(/[a-z0-9][a-z0-9-]*/g) || []) {
      if (DOMAIN_SYNONYMS[token]) expanded.push(...DOMAIN_SYNONYMS[token]);
    }
  }
  return uniquePreserveOrder(expanded);
}

function questionTermsList(question: string): string[] {
  const rawTerms = (question.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) || []).filter(
    (t) => t.length > 1 && !STOP_TERMS.has(t),
  );
  const q = question.toLowerCase();
  const phraseTerms = PHRASES.filter((p) => q.includes(p));
  const result = expandTerms([...phraseTerms, ...rawTerms]);
  return result.length ? result : [question.toLowerCase().trim()];
}

function parseJsonObject(text: string): Record<string, unknown> {
  const raw = text.trim();
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    /* fall through */
  }
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return {};
  try {
    const parsed = JSON.parse(match[0]);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// ── Intent ───────────────────────────────────────────────────────────────────

export class Intent {
  character_terms: string[] = [];
  house_terms: string[] = [];
  place_terms: string[] = [];
  conflict_terms: string[] = [];
  alliance_terms: string[] = [];
  focus_entities: string[] = [];
  question_type = "relationship";

  static fromDict(data: Record<string, unknown>): Intent {
    const merged = { ...DEFAULT_INTENT, ...(data || {}) } as Record<string, unknown>;
    const i = new Intent();
    const list = (v: unknown) => expandTerms(cleanTerms((v as unknown[]) || []));
    i.character_terms = list(merged.character_terms);
    i.house_terms = list(merged.house_terms);
    i.place_terms = list(merged.place_terms);
    i.conflict_terms = list(merged.conflict_terms);
    i.alliance_terms = list(merged.alliance_terms);
    i.focus_entities = list(merged.focus_entities);
    i.question_type = String(merged.question_type || "relationship");
    return i;
  }

  allTerms(question: string): string[] {
    return uniquePreserveOrder(
      [
        ...questionTermsList(question),
        ...this.character_terms,
        ...this.house_terms,
        ...this.place_terms,
        ...this.conflict_terms,
        ...this.alliance_terms,
        ...this.focus_entities,
      ]
        .filter(Boolean)
        .map((t) => t.toLowerCase()),
    );
  }

  effectiveHouseTerms(question: string): string[] {
    const terms = [
      ...this.house_terms,
      ...this.character_terms,
      ...this.focus_entities,
      ...questionTermsList(question),
    ];
    return uniquePreserveOrder(terms.filter(Boolean).map((t) => t.toLowerCase()));
  }

  asDict(): Record<string, unknown> {
    return {
      character_terms: this.character_terms,
      house_terms: this.house_terms,
      place_terms: this.place_terms,
      conflict_terms: this.conflict_terms,
      alliance_terms: this.alliance_terms,
      focus_entities: this.focus_entities,
      question_type: this.question_type,
    };
  }
}

async function extractIntent(question: string, model: string): Promise<Intent> {
  try {
    const out = await respond({ model, instructions: INTENT_INSTRUCTIONS, input: question, temperature: 0 });
    return Intent.fromDict(parseJsonObject(out));
  } catch {
    try {
      const out = await respond({ model, instructions: INTENT_INSTRUCTIONS, input: question });
      return Intent.fromDict(parseJsonObject(out));
    } catch {
      return Intent.fromDict(DEFAULT_INTENT);
    }
  }
}

// ── dedupe ─────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

function dedupeByKey(rows: Row[], key: string): Row[] {
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const row of rows) {
    const value = String(row[key] ?? "");
    if (value && !seen.has(value)) {
      seen.add(value);
      out.push(row);
    }
  }
  return out;
}

function pathIdentity(row: Row): string {
  return [
    "retrieval_pattern", "source_id", "relationship_type", "target_id",
    "second_relationship_type", "far_id", "document_id", "chunk_id",
    "second_document_id", "second_chunk_id",
  ].map((k) => String(row[k] ?? "")).join(" ");
}

function dedupePaths(rows: Row[]): Row[] {
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const row of rows) {
    const ident = pathIdentity(row);
    if (!seen.has(ident)) {
      seen.add(ident);
      out.push(row);
    }
  }
  return out;
}

// ── retrieval ────────────────────────────────────────────────────────────────

async function retrieveSeedEntities(question: string, intent: Intent, limit = SEED_LIMIT): Promise<Row[]> {
  const rows = await queryRows(SEED_QUERY, {
    terms: intent.allTerms(question),
    character_types: CHARACTER_TYPES,
    house_types: HOUSE_TYPES,
    limit: neo4j.int(limit),
  });
  return dedupeByKey(rows, "id");
}

async function retrieveEvidencePaths(seeds: Row[], intent: Intent, question = ""): Promise<Row[]> {
  const seedIds = seeds.map((s) => String(s.id)).filter((id) => id && id !== "null");
  const rows: Row[] = [];

  if (seedIds.length) {
    rows.push(...(await queryRows(ONE_HOP_QUERY, { seed_ids: seedIds, limit: neo4j.int(ONE_HOP_LIMIT) })));
    rows.push(
      ...(await queryRows(MEMBER_EXPANSION_QUERY, {
        seed_ids: seedIds,
        house_types: HOUSE_TYPES,
        character_types: CHARACTER_TYPES,
        limit: neo4j.int(MEMBER_EXPANSION_LIMIT),
      })),
    );
    if (["conflict", "conspiracy", "explanation"].includes(intent.question_type) || intent.conflict_terms.length) {
      rows.push(
        ...(await queryRows(TWO_HOP_CONFLICT_QUERY, {
          seed_ids: seedIds,
          conflict_rels: CONFLICT_RELS,
          limit: neo4j.int(TWO_HOP_LIMIT),
        })),
      );
    }
    if (["family", "hierarchy", "relationship", "comparison"].includes(intent.question_type) || intent.alliance_terms.length) {
      rows.push(
        ...(await queryRows(TWO_HOP_FAMILY_QUERY, {
          seed_ids: seedIds,
          family_rels: FAMILY_RELS,
          limit: neo4j.int(TWO_HOP_FAMILY_LIMIT),
        })),
      );
    }
  }

  const houseTerms = intent.effectiveHouseTerms(question);
  if (houseTerms.length) {
    rows.push(...(await queryRows(ALLEGIANCE_QUERY, { house_terms: houseTerms, limit: neo4j.int(ALLEGIANCE_LIMIT) })));
  }

  return dedupePaths(rows);
}

// ── scoring ────────────────────────────────────────────────────────────────

function rowText(row: Row): string {
  const fields = [
    "retrieval_pattern", "seed_label", "seed_types", "seed_category",
    "source_label", "source_types", "source_category", "relationship_type",
    "target_label", "target_types", "target_category", "mid_label", "mid_types",
    "second_relationship_type", "far_label", "far_types", "far_category",
    "evidence_summary", "second_evidence_summary", "polarity", "severity", "scope",
  ];
  return fields.map((f) => String(row[f] ?? "")).join(" ").toLowerCase();
}

function relationshipBucket(relType: string): string {
  const rel = String(relType).toUpperCase();
  if (POSITIVE_REL_HINTS.has(rel)) return "positive";
  if (NEGATIVE_REL_HINTS.has(rel)) return "negative";
  if (STRUCTURAL_REL_HINTS.has(rel)) return "structural";
  return "context";
}

function hasAny(text: string, terms: Iterable<string>): boolean {
  for (const term of terms) if (term && text.includes(term)) return true;
  return false;
}

function scorePath(row: Row, intent: Intent, question: string): number {
  const text = rowText(row);
  const pattern = String(row.retrieval_pattern ?? "");
  const bucket1 = relationshipBucket(String(row.relationship_type ?? ""));
  const bucket2 = relationshipBucket(String(row.second_relationship_type ?? ""));
  let score = 0;

  if (bucket1 === "positive") score += 5;
  if (bucket1 === "negative") score += 7;
  if (bucket2 === "positive") score += 3;
  if (bucket2 === "negative") score += 5;
  if (bucket1 === "structural") score += 3;
  if (bucket1 === "context") score += 1;

  if (pattern === "member_expansion") score += 5;
  else if (pattern === "two_hop_conflict") score += 6;
  else if (pattern === "two_hop_family") score += 6;
  else if (pattern === "allegiance_sweep") score += 4;

  if (hasAny(text, intent.character_terms)) score += 4;
  if (hasAny(text, intent.house_terms)) score += 4;
  if (hasAny(text, intent.place_terms)) score += 3;
  if (hasAny(text, intent.conflict_terms)) score += bucket1 === "negative" || bucket2 === "negative" ? 7 : 3;
  if (hasAny(text, intent.alliance_terms)) score += bucket1 === "positive" || bucket2 === "positive" ? 5 : 2;
  if (hasAny(text, intent.focus_entities)) score += 6;
  if (hasAny(text, questionTermsList(question))) score += 3;

  const q = question.toLowerCase();
  if (["why", "reason", "how", "explain", "connect", "trace", "chain"].some((w) => q.includes(w))) {
    if (["two_hop_conflict", "two_hop_family", "member_expansion", "one_hop"].includes(pattern)) score += 4;
    if (bucket1 === "negative" || bucket2 === "negative") score += 4;
  }

  const qt = intent.question_type;
  const rel1 = String(row.relationship_type ?? "").toUpperCase();
  const rel2 = String(row.second_relationship_type ?? "").toUpperCase();
  if (qt === "hierarchy") {
    if (["MEMBER_OF", "HOLDS_TITLE"].includes(rel1) || ["MEMBER_OF", "HOLDS_TITLE"].includes(rel2)) score += 6;
  }
  if (qt === "conspiracy") {
    if (rel1 === "CONSPIRED_WITH" || rel2 === "CONSPIRED_WITH") score += 6;
  }
  if (qt === "family") {
    if (["PARENT_OF", "SIBLING_OF", "MARRIED", "BETROTHED_TO", "RAISED"].includes(rel1)) score += 4;
    if (pattern === "two_hop_family") score += 3;
  }

  const severity = String(row.severity ?? "").toLowerCase();
  if (severity === "serious") score += 4;
  else if (severity === "moderate") score += 2;

  if (row.document_id && row.chunk_id) score += 2;
  if (row.second_document_id && row.second_chunk_id) score += 1;
  if (row.evidence_summary) score += 2;
  if (row.second_evidence_summary) score += 1;

  return score;
}

function pathString(row: Row): string {
  if (row.second_relationship_type && row.hop1_source_label != null) {
    const hop1 = `${row.hop1_source_label} -> ${row.relationship_type} -> ${row.hop1_target_label}`;
    const hop2 = `${row.hop2_source_label} -> ${row.second_relationship_type} -> ${row.hop2_target_label}`;
    return `${hop1} ; ${hop2}`;
  }
  const first = `${row.source_label} -> ${row.relationship_type} -> ${row.target_label}`;
  if (row.second_relationship_type && row.far_label) {
    return first + ` -> ${row.second_relationship_type} -> ${row.far_label}`;
  }
  return first;
}

export interface GraphPath {
  retrieval_pattern: string;
  seed: NodeRef;
  path: string;
  source: NodeRef;
  relationship: string;
  relationship_bucket: string;
  target: NodeRef;
  intermediate: NodeRef;
  second_relationship: string;
  far: NodeRef;
  document_id: string;
  chunk_id: string;
  evidence_summary: string;
  second_document_id: string;
  second_chunk_id: string;
  second_evidence_summary: string;
  confidence: unknown;
  certainty: unknown;
  polarity: unknown;
  severity: unknown;
  scope: unknown;
  score: number;
}

interface NodeRef {
  id: string;
  label: string;
  types: string[];
  category: unknown;
}

function nodeRef(row: Row, prefix: string): NodeRef {
  return {
    id: String(row[`${prefix}_id`] ?? ""),
    label: String(row[`${prefix}_label`] ?? ""),
    types: (row[`${prefix}_types`] as string[]) ?? [],
    category: row[`${prefix}_category`] ?? null,
  };
}

function graphPath(row: Row, score: number): GraphPath {
  return {
    retrieval_pattern: String(row.retrieval_pattern ?? ""),
    seed: nodeRef(row, "seed"),
    path: pathString(row),
    source: nodeRef(row, "source"),
    relationship: String(row.relationship_type ?? ""),
    relationship_bucket: relationshipBucket(String(row.relationship_type ?? "")),
    target: nodeRef(row, "target"),
    intermediate: nodeRef(row, "mid"),
    second_relationship: String(row.second_relationship_type ?? ""),
    far: nodeRef(row, "far"),
    document_id: String(row.document_id ?? ""),
    chunk_id: String(row.chunk_id ?? ""),
    evidence_summary: String(row.evidence_summary ?? ""),
    second_document_id: String(row.second_document_id ?? ""),
    second_chunk_id: String(row.second_chunk_id ?? ""),
    second_evidence_summary: String(row.second_evidence_summary ?? ""),
    confidence: row.confidence ?? "",
    certainty: row.certainty ?? "",
    polarity: row.polarity ?? "",
    severity: row.severity ?? "",
    scope: row.scope ?? "",
    score,
  };
}

function rankAndGroupPaths(rows: Row[], intent: Intent, question: string, limit = FINAL_PATH_LIMIT): GraphPath[] {
  const scored = rows.map((row) => [scorePath(row, intent, question), row] as [number, Row]);
  scored.sort((a, b) => b[0] - a[0]);
  const perSeed: Record<string, number> = {};
  const perPattern: Record<string, number> = {};
  const selected: GraphPath[] = [];
  for (const [score, row] of scored) {
    const seedLabel = String(row.seed_label || row.source_label || "unknown");
    const pattern = String(row.retrieval_pattern || "unknown");
    if ((perSeed[seedLabel] ?? 0) >= 15) continue;
    if ((perPattern[pattern] ?? 0) >= 40) continue;
    selected.push(graphPath(row, score));
    perSeed[seedLabel] = (perSeed[seedLabel] ?? 0) + 1;
    perPattern[pattern] = (perPattern[pattern] ?? 0) + 1;
    if (selected.length >= limit) break;
  }
  return selected;
}

// ── chunks + evidence pack ───────────────────────────────────────────────────

function chunkSnippetText(text: string, maxLength = 420): string {
  const compact = String(text).split(/\s+/).join(" ").trim();
  return compact.length <= maxLength ? compact : compact.slice(0, maxLength - 3).trimEnd() + "...";
}

interface PackChunk {
  document_id: string;
  chunk_id: string;
  title: string;
  text: string;
  snippet: string;
}

function chunksForPaths(paths: GraphPath[], limit = FINAL_CHUNK_LIMIT): PackChunk[] {
  const chunksByKey = getChunksMap();
  const chunks: PackChunk[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    for (const [didKey, cidKey] of [["document_id", "chunk_id"], ["second_document_id", "second_chunk_id"]] as const) {
      const doc = String((path as unknown as Row)[didKey] ?? "");
      const cid = String((path as unknown as Row)[cidKey] ?? "");
      const key = chunkKey(doc, cid);
      if (!doc || !cid || seen.has(key) || !chunksByKey.has(key)) continue;
      const chunk = chunksByKey.get(key) as ChunkRecord;
      chunks.push({
        document_id: doc,
        chunk_id: cid,
        title: chunk.title ?? "",
        text: chunk.text ?? "",
        snippet: chunkSnippetText(chunk.text ?? ""),
      });
      seen.add(key);
      if (chunks.length >= limit) return chunks;
    }
  }
  return chunks;
}

export interface EvidenceRow {
  retrieval_pattern: string;
  path: string;
  document_id: string;
  chunk_id: string;
  evidence_summary: string;
  second_document_id: string;
  second_chunk_id: string;
  second_evidence_summary: string;
  severity: unknown;
  score: number;
}

function evidenceRows(paths: GraphPath[]): EvidenceRow[] {
  return paths.map((p) => ({
    retrieval_pattern: p.retrieval_pattern,
    path: p.path,
    document_id: p.document_id,
    chunk_id: p.chunk_id,
    evidence_summary: p.evidence_summary,
    second_document_id: p.second_document_id,
    second_chunk_id: p.second_chunk_id,
    second_evidence_summary: p.second_evidence_summary,
    severity: p.severity ?? "",
    score: p.score ?? 0,
  }));
}

function groupedEvidencePack(question: string, intent: Intent, paths: GraphPath[], chunks: PackChunk[]): Record<string, unknown> {
  const grouped: Record<string, Record<string, unknown>> = {};
  for (const path of paths) {
    const seedLabel = String(path.seed?.label || path.source?.label || "Unknown");
    if (!grouped[seedLabel]) {
      grouped[seedLabel] = {
        candidate: seedLabel,
        types: path.seed?.types || [],
        positive_evidence: [],
        conflict_evidence: [],
        structural_evidence: [],
        multi_hop_evidence: [],
        context_evidence: [],
      };
    }
    const item = grouped[seedLabel];
    const record = {
      retrieval_pattern: path.retrieval_pattern,
      path: path.path,
      evidence_summary: path.evidence_summary || "",
      second_evidence_summary: path.second_evidence_summary || "",
      document_id: path.document_id || "",
      chunk_id: path.chunk_id || "",
      second_document_id: path.second_document_id || "",
      second_chunk_id: path.second_chunk_id || "",
      severity: path.severity || "",
      score: path.score || 0,
    };
    if (["two_hop_conflict", "two_hop_family", "member_expansion"].includes(path.retrieval_pattern)) {
      (item.multi_hop_evidence as unknown[]).push(record);
    } else if (path.relationship_bucket === "negative") {
      (item.conflict_evidence as unknown[]).push(record);
    } else if (path.relationship_bucket === "positive") {
      (item.positive_evidence as unknown[]).push(record);
    } else if (path.relationship_bucket === "structural") {
      (item.structural_evidence as unknown[]).push(record);
    } else {
      (item.context_evidence as unknown[]).push(record);
    }
  }

  return {
    question,
    intent: intent.asDict(),
    retrieval_note:
      "Evidence includes: one-hop paths (direct neighbours of seed entities); " +
      "member-expansion paths (House → member Characters → their relationships); " +
      "two-hop conflict chains (paths through KILLED, BETRAYED, CONSPIRED_WITH edges); " +
      "two-hop family chains (paths through PARENT_OF, SIBLING_OF, MARRIED, BETROTHED_TO, RAISED edges); " +
      "and an allegiance/marriage sweep (ALLEGIANT_TO, MEMBER_OF, RULES, HOLDS_TITLE, MARRIED, BETROTHED_TO). " +
      "Direct edges between two entities may be absent — do not fabricate them.",
    candidate_evidence: Object.values(grouped),
    retrieved_chunks: chunks.map((c) => ({
      document_id: c.document_id,
      chunk_id: c.chunk_id,
      title: c.title || "",
      text: c.text,
    })),
  };
}

async function synthesizeAnswer(
  question: string,
  intent: Intent,
  paths: GraphPath[],
  chunks: PackChunk[],
  model: string,
): Promise<string> {
  if (!paths.length) {
    return "The graph retrieval returned no evidence-backed relationship paths for this question.";
  }
  const pack = groupedEvidencePack(question, intent, paths, chunks);
  return respond({
    model,
    instructions: ANSWER_INSTRUCTIONS,
    input: JSON.stringify(pack, null, 2),
    temperature: 0,
  });
}

export interface GraphPayload {
  retrieval_strategy: string;
  intent?: Record<string, unknown>;
  matched_entities: Row[];
  graph_paths: GraphPath[];
  document_id: string[];
  chunk_id: string[];
  evidence_summary: string[];
  evidence: EvidenceRow[];
  retrieved_chunk_snippets: { document_id: string; chunk_id: string; snippet: string }[];
  error: string;
  answer: string;
  graph_answer: string;
}

function failureResult(error: string, seeds: Row[] = []): GraphPayload {
  const answer = `GraphRAG failed gracefully: ${error}`;
  return {
    retrieval_strategy:
      "fixed evidence-pack Cypher templates: one-hop, member-expansion, two-hop conflict chains, " +
      "two-hop family chains, allegiance/marriage sweep; no LLM-generated Cypher",
    matched_entities: seeds,
    answer,
    graph_answer: answer,
    graph_paths: [],
    document_id: [],
    chunk_id: [],
    evidence_summary: [],
    evidence: [],
    retrieved_chunk_snippets: [],
    error,
  };
}

export async function runGraphRag(question: string, model: string = ANSWER_MODEL, limit = DEFAULT_LIMIT): Promise<GraphPayload> {
  let seeds: Row[] = [];
  try {
    const intent = await extractIntent(question, model);
    seeds = await retrieveSeedEntities(question, intent, Math.max(SEED_LIMIT, limit));
    const rawPaths = await retrieveEvidencePaths(seeds, intent, question);
    const rankedPaths = rankAndGroupPaths(rawPaths, intent, question, Math.max(FINAL_PATH_LIMIT, limit));
    const chunks = chunksForPaths(rankedPaths);
    const answer = await synthesizeAnswer(question, intent, rankedPaths, chunks, model);
    return {
      retrieval_strategy:
        "fixed evidence-pack Cypher templates: one-hop, member-expansion, two-hop conflict chains, allegiance sweep; no LLM-generated Cypher",
      intent: intent.asDict(),
      matched_entities: seeds,
      graph_paths: rankedPaths,
      document_id: [
        ...rankedPaths.map((p) => p.document_id || ""),
        ...rankedPaths.filter((p) => p.second_document_id).map((p) => p.second_document_id),
      ],
      chunk_id: [
        ...rankedPaths.map((p) => p.chunk_id || ""),
        ...rankedPaths.filter((p) => p.second_chunk_id).map((p) => p.second_chunk_id),
      ],
      evidence_summary: [
        ...rankedPaths.map((p) => p.evidence_summary || ""),
        ...rankedPaths.filter((p) => p.second_evidence_summary).map((p) => p.second_evidence_summary),
      ],
      evidence: evidenceRows(rankedPaths),
      retrieved_chunk_snippets: chunks.map((c) => ({ document_id: c.document_id, chunk_id: c.chunk_id, snippet: c.snippet })),
      error: "",
      answer,
      graph_answer: answer,
    };
  } catch (error) {
    return failureResult(error instanceof Error ? error.message : String(error), seeds);
  }
}
