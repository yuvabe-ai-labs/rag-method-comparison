// Graph extraction schema + enums shared by the build scripts.
// Ported from src/extract_graph.py (constants + EXTRACTION_SCHEMA + SYSTEM_PROMPT),
// which normalize_graph.py imported from. Keeping them here keeps extractGraph.ts
// and normalizeGraph.ts in lock-step the same way the Python modules were.

export const ENTITY_TYPES = ["Character", "House", "Place", "Title", "Event"] as const;

export const RELATIONSHIP_TYPES = [
  "MARRIED",
  "BETROTHED_TO",
  "PARENT_OF",
  "SIBLING_OF",
  "KILLED",
  "BETRAYED",
  "CONSPIRED_WITH",
  "RAISED",
  "ALLEGIANT_TO",
  "MEMBER_OF",
  "HOLDS_TITLE",
  "FRIENDS_WITH",
  "RULES",
  "LOCATED_AT",
] as const;

export const CONFIDENCE_VALUES = ["high", "medium", "low"] as const;
export const CERTAINTY_VALUES = ["may", "can", "is"] as const;
export const POLARITY_VALUES = ["positive", "negative", "neutral"] as const;
export const SEVERITY_VALUES = ["mild", "moderate", "serious", "not_stated"] as const;

// Strict json_schema passed to the Responses API for per-chunk extraction.
export const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          label: { type: "string" },
          types: {
            type: "array",
            items: { type: "string", enum: [...ENTITY_TYPES] },
          },
          aliases: { type: "array", items: { type: "string" } },
          category: { type: "string" },
          description: { type: "string" },
        },
        required: ["id", "label", "types", "aliases", "category", "description"],
        additionalProperties: false,
      },
    },
    relationships: {
      type: "array",
      items: {
        type: "object",
        properties: {
          source: { type: "string" },
          target: { type: "string" },
          type: { type: "string", enum: [...RELATIONSHIP_TYPES] },
          evidence_summary: { type: "string" },
          confidence: { type: "string", enum: [...CONFIDENCE_VALUES] },
          certainty: { type: "string", enum: [...CERTAINTY_VALUES] },
          polarity: { type: "string", enum: [...POLARITY_VALUES] },
          severity: { type: "string", enum: [...SEVERITY_VALUES] },
          scope: { type: "string" },
        },
        required: [
          "source",
          "target",
          "type",
          "evidence_summary",
          "confidence",
          "certainty",
          "polarity",
          "severity",
          "scope",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["nodes", "relationships"],
  additionalProperties: false,
} as const;

export const SYSTEM_PROMPT = `Extract a Game of Thrones knowledge graph from one chunk only.

Return JSON only and follow the schema exactly.
Use only facts directly stated in this chunk. Do not infer from general knowledge, other chunks, or outside information.
Do not create a relationship unless the chunk text directly supports it.

Use only these node types: ${ENTITY_TYPES.join(", ")}.
Use only these relationship types: ${RELATIONSHIP_TYPES.join(", ")}.

Node guidance:
- id: stable lowercase snake_case (e.g., eddard_stark, house_stark, winterfell).
- label: human display name (e.g., "Eddard Stark", "House Stark", "Winterfell").
- types: one or more matching types from the allowed list.
- aliases: alternative names and nicknames mentioned or clearly implied in the chunk
  (e.g., ["Ned", "Lord Stark"] for Eddard Stark).
- category: compact practical grouping such as "stark_family", "lannister_family",
  "targaryen_family", "kingsguard", "small_council", "north", "westerlands",
  "dragonstone", "politics"; use empty string if none fits.
- description: one short sentence grounded in this chunk only.

Relationship direction rules — follow exactly:
- MARRIED:      (Character) → (Character)   e.g. Ned MARRIED Catelyn
- BETROTHED_TO: (Character) → (Character)   use only when the betrothal did NOT result in marriage (broken or never consummated).
                e.g. "Lyanna was betrothed to Robert" → source: lyanna_stark, target: robert_baratheon
- PARENT_OF:    parent → child              e.g. Eddard PARENT_OF Robb
- SIBLING_OF:   (Character) → (Character)   either direction is fine
- KILLED:       killer → victim             CRITICAL: source=the one who does the killing, target=the one who dies.
                e.g. "Jaime killed the Mad King" → source: jaime_lannister, target: aerys_ii_targaryen
                e.g. "Joffrey had Ned executed" → source: king_joffrey_baratheon, target: eddard_stark
                e.g. "Walder Frey killed Robb" → source: walder_frey, target: robb_stark
                NEVER put the victim as source. The killer acts on the victim.
- BETRAYED:     betrayer → betrayed         source=the one who betrays, target=the one who is betrayed.
                e.g. "Theon betrayed Robb" → source: theon_greyjoy, target: robb_stark
- CONSPIRED_WITH: (Character) → (Character)   use when the chunk states two or more people planned or schemed together.
                e.g. "Tywin, Frey, and Bolton planned the Red Wedding together" →
                     tywin_lannister CONSPIRED_WITH walder_frey,
                     tywin_lannister CONSPIRED_WITH roose_bolton,
                     walder_frey CONSPIRED_WITH roose_bolton
                Emit one edge per pair of conspirators. Either direction is fine.
- RAISED:       foster_parent → fostered_child
- ALLEGIANT_TO: (Character) → (House)
- MEMBER_OF:    (Character) → (House)
- HOLDS_TITLE:  (Character) → (Title)
- FRIENDS_WITH: (Character) → (Character)   either direction
- RULES:        (House) → (Place)
- LOCATED_AT:   (Character) → (Place)

Relationship metadata:
- evidence_summary: short quote-like phrase from the chunk supporting this relationship.
- certainty: "is" for direct stated facts, "can" for capability/possible, "may" for uncertain claims.
- polarity: "positive" for alliance/beneficial (MARRIED, BETROTHED_TO, FRIENDS_WITH, ALLEGIANT_TO, MEMBER_OF,
  HOLDS_TITLE, RULES, LOCATED_AT, RAISED); "negative" for harmful/antagonistic (KILLED, BETRAYED, CONSPIRED_WITH);
  "neutral" for structural/familial (PARENT_OF, SIBLING_OF).
- severity: "not_stated" for almost all GOT relationships; use "serious" only for KILLED.
- scope: temporal or contextual qualifier from the chunk (e.g., "during Robert's Rebellion",
  "at the Red Wedding"); empty string if not stated.
`;
