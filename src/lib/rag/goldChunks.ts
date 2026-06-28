// Fix 2 — Retrieval-recall gold labels.
//
// For each KG-advantage question we record the *facts* a method must retrieve to
// answer it, not a single exact chunk. Because the corpus repeats facts across
// many one-sentence chunks, each fact is a GROUP of interchangeable chunk_ids:
// retrieving ANY chunk in a group satisfies that fact.
//
//   recall = (# gold fact-groups with >= 1 retrieved chunk) / (# gold fact-groups)
//
// This is deterministic (pure set arithmetic, no LLM), so it is identical on
// every run — it measures whether retrieval actually found the bridge facts,
// independent of whether the answer model later leaked the answer from memory.

// Document ids (chunk_ids are `${doc}_${0001-style index}`).
const D = {
  stark: "01-stark-house",
  lannister: "02-lannister-house",
  tj: "03-targaryen-and-jon",
  betray: "04-betrayals-and-allegiances",
  baratheon: "05-baratheon-and-roberts-rebellion",
  nw: "06-nights-watch-and-the-wall",
  war: "07-war-of-five-kings",
  houses: "08-great-houses-marriages-and-politics",
  starkext: "09-stark-extended-family",
  targ: "10-targaryen-full-lineage",
  chains: "11-betrayal-chains",
  nwh: "12-nights-watch-hierarchy",
  marriage: "13-political-marriage-network",
} as const;

// id(D.targ, 13) -> "10-targaryen-full-lineage_0013"
const id = (doc: string, n: number): string => `${doc}_${String(n).padStart(4, "0")}`;

export interface GoldGroup {
  // Human-readable fact this group represents (shown in the recall tooltip).
  label: string;
  // Interchangeable chunk_ids — retrieving any one satisfies the fact.
  chunks: string[];
}

// Keyed by the exact question text from kg_advantage_questions.txt.
export const GOLD_CHUNKS: Record<string, GoldGroup[]> = {
  // ── Multi-hop family tree ──────────────────────────────────────────────────
  "Who is Jon Snow's biological grandfather on his father's side?": [
    { label: "Jon's father is Rhaegar", chunks: [id(D.tj, 7), id(D.targ, 13), id(D.targ, 14), id(D.tj, 5)] },
    { label: "Rhaegar's father is Aerys II", chunks: [id(D.tj, 4), id(D.targ, 5), id(D.targ, 4)] },
  ],
  "How is Daenerys Targaryen related to Jon Snow? Trace the path through their shared ancestors.": [
    { label: "Jon's father is Rhaegar", chunks: [id(D.tj, 7), id(D.targ, 13), id(D.targ, 14)] },
    { label: "Daenerys is a child of Aerys II", chunks: [id(D.targ, 4), id(D.targ, 22), id(D.targ, 23), id(D.tj, 8)] },
    { label: "Rhaegar & Daenerys are siblings / Dany is Jon's aunt", chunks: [id(D.targ, 27), id(D.tj, 9), id(D.targ, 25)] },
  ],
  "How were Eddard Stark and Jon Arryn related to each other through marriage?": [
    { label: "Ned married Catelyn Tully", chunks: [id(D.stark, 3), id(D.houses, 15), id(D.marriage, 5)] },
    { label: "Jon Arryn married Lysa Tully", chunks: [id(D.starkext, 12), id(D.marriage, 8), id(D.marriage, 9)] },
    { label: "Catelyn & Lysa are both Hoster Tully's daughters", chunks: [id(D.starkext, 11), id(D.starkext, 19), id(D.marriage, 11)] },
    { label: "They are therefore brothers-in-law", chunks: [id(D.starkext, 20), id(D.marriage, 11)] },
  ],
  "Who are all the grandchildren of Aerys II Targaryen mentioned in the passages?": [
    { label: "Aerys's children include Rhaegar", chunks: [id(D.targ, 4), id(D.targ, 5)] },
    { label: "Rhaegar's children Rhaenys & Aegon (by Elia)", chunks: [id(D.targ, 9), id(D.houses, 11), id(D.marriage, 17)] },
    { label: "Jon Snow is Rhaegar's son (a grandchild)", chunks: [id(D.targ, 13), id(D.targ, 14), id(D.tj, 7)] },
  ],
  "Through which two women does House Tully connect to both House Stark and House Arryn?": [
    { label: "Catelyn Tully connects to House Stark", chunks: [id(D.marriage, 5), id(D.houses, 15), id(D.stark, 3)] },
    { label: "Lysa Tully connects to House Arryn", chunks: [id(D.marriage, 8), id(D.marriage, 9), id(D.starkext, 12)] },
    { label: "Catelyn & Lysa are both Tully sisters", chunks: [id(D.starkext, 11), id(D.starkext, 19), id(D.marriage, 11)] },
  ],

  // ── Constraint filtering ───────────────────────────────────────────────────
  "List every character who holds a rank or position within the Night's Watch.": [
    { label: "Jeor Mormont — Lord Commander", chunks: [id(D.nwh, 6), id(D.nwh, 7)] },
    { label: "Jon Snow — Lord Commander / Steward", chunks: [id(D.nwh, 9), id(D.nw, 23), id(D.nwh, 22)] },
    { label: "Benjen Stark — First Ranger", chunks: [id(D.nwh, 13), id(D.nwh, 14), id(D.nw, 5)] },
    { label: "Alliser Thorne — Master-at-Arms", chunks: [id(D.nwh, 25), id(D.nw, 11)] },
    { label: "Samwell Tarly — Steward", chunks: [id(D.nwh, 23)] },
  ],
  "Which characters have a direct blood relationship to both House Stark and House Targaryen?": [
    { label: "Jon's mother is Lyanna Stark (Stark blood)", chunks: [id(D.tj, 7), id(D.targ, 14), id(D.starkext, 6)] },
    { label: "Jon's father is Rhaegar Targaryen (Targaryen blood)", chunks: [id(D.tj, 7), id(D.targ, 13), id(D.targ, 14)] },
    { label: "Lyanna is a Stark, sister of Eddard", chunks: [id(D.tj, 5), id(D.starkext, 4)] },
  ],
  "Which houses are connected to the Iron Throne through marriage rather than conquest?": [
    { label: "Lannister — Robert married Cersei", chunks: [id(D.lannister, 6), id(D.baratheon, 17), id(D.marriage, 1), id(D.houses, 18)] },
    { label: "Tyrell — married Baratheon kings", chunks: [id(D.marriage, 29), id(D.marriage, 35), id(D.war, 22), id(D.houses, 19)] },
    { label: "Martell — Rhaegar married Elia", chunks: [id(D.marriage, 13), id(D.houses, 11), id(D.targ, 7)] },
  ],
  "Name every character who was killed by another named character in the passages, and state who killed them.": [
    { label: "Aerys II killed by Jaime Lannister", chunks: [id(D.targ, 28), id(D.tj, 3), id(D.targ, 29), id(D.lannister, 8)] },
    { label: "Rhaegar killed by Robert Baratheon", chunks: [id(D.baratheon, 10), id(D.targ, 15), id(D.tj, 4)] },
    { label: "Elia Martell killed by Gregor Clegane", chunks: [id(D.houses, 12), id(D.targ, 18), id(D.marriage, 18)] },
    { label: "Robb Stark killed by Roose Bolton / Frey", chunks: [id(D.chains, 30), id(D.betray, 8), id(D.chains, 29)] },
    { label: "Catelyn Stark killed at the Red Wedding", chunks: [id(D.chains, 29), id(D.betray, 8)] },
    { label: "Viserys killed by Khal Drogo", chunks: [id(D.targ, 21)] },
    { label: "Oberyn Martell killed by Gregor Clegane", chunks: [id(D.houses, 25), id(D.marriage, 25)] },
  ],
  "List all characters who held or were elected to the title of Lord Commander of the Night's Watch.": [
    { label: "Jeor Mormont", chunks: [id(D.nwh, 6), id(D.nwh, 7)] },
    { label: "Jon Snow", chunks: [id(D.nwh, 9), id(D.nw, 23), id(D.nwh, 10)] },
  ],

  // ── Betrayal chain traversal ───────────────────────────────────────────────
  "Trace the chain of events, starting from Littlefinger's first betrayal, that ultimately led to Eddard Stark's execution.": [
    { label: "Littlefinger poisoned Jon Arryn (first link)", chunks: [id(D.chains, 1), id(D.chains, 8), id(D.chains, 37)] },
    { label: "False letter sent via Lysa to Catelyn", chunks: [id(D.chains, 3), id(D.chains, 4)] },
    { label: "Drew Ned to King's Landing", chunks: [id(D.chains, 7), id(D.chains, 9)] },
    { label: "Littlefinger betrayed Ned at the arrest", chunks: [id(D.chains, 12), id(D.chains, 15), id(D.betray, 3)] },
    { label: "Ned executed on Joffrey's orders", chunks: [id(D.chains, 18), id(D.war, 1)] },
  ],
  "Who are all the people who betrayed members of House Stark? List each person and what they did.": [
    { label: "Littlefinger betrayed Ned", chunks: [id(D.betray, 3), id(D.chains, 12), id(D.chains, 15)] },
    { label: "Theon Greyjoy seized Winterfell", chunks: [id(D.betray, 6), id(D.chains, 18), id(D.chains, 23)] },
    { label: "Walder Frey — Red Wedding", chunks: [id(D.betray, 7), id(D.chains, 24), id(D.chains, 29)] },
    { label: "Roose Bolton — Red Wedding", chunks: [id(D.betray, 9), id(D.war, 8), id(D.chains, 30)] },
    { label: "Janos Slynt turned the City Watch", chunks: [id(D.chains, 16), id(D.chains, 17)] },
  ],
  "Which single person's actions most indirectly triggered the War of the Five Kings, and what was the first action they took?": [
    { label: "Littlefinger poisoned Jon Arryn (first action)", chunks: [id(D.chains, 1), id(D.chains, 8), id(D.chains, 37)] },
    { label: "That chain led to Ned's death → war", chunks: [id(D.chains, 36), id(D.war, 1), id(D.chains, 37)] },
  ],
  "How many distinct acts of betrayal connect Littlefinger to the deaths at the Red Wedding?": [
    { label: "Littlefinger poisoned Jon Arryn", chunks: [id(D.chains, 1), id(D.chains, 8)] },
    { label: "Littlefinger's false letter via Lysa", chunks: [id(D.chains, 3), id(D.chains, 4)] },
    { label: "Littlefinger betrayed Ned at the arrest", chunks: [id(D.chains, 12), id(D.chains, 15)] },
    { label: "Full betrayal chain incl. Red Wedding", chunks: [id(D.chains, 36)] },
    { label: "Red Wedding deaths by Frey + Bolton", chunks: [id(D.chains, 29), id(D.betray, 8)] },
  ],
  "Who conspired together to plan the Red Wedding, and what was each conspirator's specific role?": [
    { label: "Planned together by Tywin, Frey, Bolton", chunks: [id(D.chains, 33)] },
    { label: "Tywin orchestrated & promised rewards", chunks: [id(D.chains, 34), id(D.chains, 32)] },
    { label: "Frey hosted the feast & broke guest right", chunks: [id(D.chains, 27), id(D.chains, 28), id(D.betray, 7)] },
    { label: "Bolton stabbed Robb", chunks: [id(D.chains, 30), id(D.chains, 31), id(D.betray, 9)] },
  ],

  // ── Comparative relationship ───────────────────────────────────────────────
  "Compare how Elia Martell and Lyanna Stark each became connected to Rhaegar Targaryen, and what happened to each of them.": [
    { label: "Rhaegar married Elia Martell", chunks: [id(D.targ, 7), id(D.houses, 11), id(D.marriage, 13)] },
    { label: "Elia killed by Gregor Clegane", chunks: [id(D.houses, 12), id(D.targ, 18), id(D.marriage, 18)] },
    { label: "Rhaegar secretly married Lyanna Stark", chunks: [id(D.tj, 5), id(D.targ, 11), id(D.marriage, 19)] },
    { label: "Lyanna died at the Tower of Joy", chunks: [id(D.starkext, 6), id(D.starkext, 7)] },
  ],
  "Which great house has the most marriage alliances with other great houses in the passages?": [
    { label: "Full marriage network across houses", chunks: [id(D.marriage, 38)] },
    { label: "Tyrell's three Baratheon marriages", chunks: [id(D.marriage, 33), id(D.houses, 19), id(D.houses, 22)] },
    { label: "Tully links Stark & Arryn", chunks: [id(D.marriage, 11), id(D.starkext, 20)] },
  ],
  "Compare the roles of Walder Frey and Roose Bolton at the Red Wedding — what did each person personally do?": [
    { label: "Frey hosted & murdered guests", chunks: [id(D.chains, 28), id(D.chains, 29), id(D.betray, 7)] },
    { label: "Bolton personally stabbed Robb", chunks: [id(D.chains, 30), id(D.chains, 31), id(D.betray, 9)] },
    { label: "Both planned it with Tywin", chunks: [id(D.chains, 33)] },
  ],
  "Which children of Aerys II Targaryen had the most turbulent fates, and what ultimately happened to each of them?": [
    { label: "Aerys's three children", chunks: [id(D.targ, 4)] },
    { label: "Rhaegar killed by Robert", chunks: [id(D.baratheon, 10), id(D.targ, 15)] },
    { label: "Viserys killed by Khal Drogo", chunks: [id(D.targ, 21)] },
    { label: "Daenerys exiled / Stormborn", chunks: [id(D.targ, 24), id(D.targ, 20), id(D.tj, 9)] },
  ],
  "Compare Jon Snow's two identities — what does his Stark blood give him, and what does his Targaryen blood give him?": [
    { label: "Targaryen father Rhaegar → claim to throne", chunks: [id(D.tj, 7), id(D.targ, 13), id(D.targ, 33)] },
    { label: "Stark mother Lyanna → Stark blood", chunks: [id(D.tj, 7), id(D.starkext, 6), id(D.targ, 14)] },
    { label: "Line of succession / rightful heir", chunks: [id(D.targ, 32), id(D.targ, 33), id(D.tj, 7)] },
  ],

  // ── Organizational hierarchy ───────────────────────────────────────────────
  "What is the full chain of command in the Night's Watch from Lord Commander down, as described in the passages?": [
    { label: "Lord Commander is the highest rank", chunks: [id(D.nwh, 3), id(D.nwh, 4), id(D.nw, 4)] },
    { label: "First Ranger — senior field commander", chunks: [id(D.nwh, 12), id(D.nwh, 13)] },
    { label: "Three orders: Rangers, Builders, Stewards", chunks: [id(D.nwh, 17), id(D.nwh, 18), id(D.nwh, 19)] },
    { label: "Master-at-Arms trains recruits", chunks: [id(D.nwh, 25), id(D.nwh, 26)] },
  ],
  "Who served directly under Jeor Mormont in the Night's Watch, and in what official capacity did each person serve?": [
    { label: "Jeor Mormont was Lord Commander", chunks: [id(D.nwh, 6), id(D.nwh, 7)] },
    { label: "Jon Snow served as his steward/aide", chunks: [id(D.nwh, 22), id(D.nwh, 20)] },
  ],
  "Which characters in the Night's Watch belonged to the Rangers order, and which belonged to the Stewards order?": [
    { label: "Rangers: Benjen Stark (First Ranger)", chunks: [id(D.nwh, 13), id(D.nwh, 14), id(D.nw, 5)] },
    { label: "Stewards: Jon Snow", chunks: [id(D.nwh, 20), id(D.nwh, 21), id(D.nwh, 22)] },
    { label: "Stewards: Samwell Tarly", chunks: [id(D.nwh, 23)] },
    { label: "Definition of the three orders", chunks: [id(D.nwh, 17)] },
  ],
  "Who was Benjen Stark's superior in the Night's Watch chain of command, and what rank did Benjen hold?": [
    { label: "Benjen held the rank of First Ranger", chunks: [id(D.nwh, 13), id(D.nwh, 14), id(D.nw, 5)] },
    { label: "Lord Commander outranks all", chunks: [id(D.nwh, 3), id(D.nwh, 4)] },
    { label: "Mormont was the Lord Commander", chunks: [id(D.nwh, 6)] },
  ],
  "What happened to each of the men who held or were elected Lord Commander of the Night's Watch in the passages?": [
    { label: "Jeor Mormont — killed by mutineers", chunks: [id(D.nwh, 6), id(D.nwh, 8)] },
    { label: "Jon Snow — assassinated by his own men", chunks: [id(D.nwh, 9), id(D.nwh, 11)] },
  ],
};

export interface RecallResult {
  recall: number; // 0..1 — fraction of gold fact-groups covered
  covered: number; // groups with >= 1 retrieved chunk
  total: number; // total gold fact-groups for this question
  hit: string[]; // labels of covered groups
  missing: string[]; // labels of missed groups
}

// Compute fact-group recall for a question given the chunk_ids a method retrieved.
// Returns null when the question has no gold labels (e.g. a custom question), so
// callers can simply hide the metric.
export function computeRecall(question: string, retrievedChunkIds: string[]): RecallResult | null {
  const groups = GOLD_CHUNKS[question.trim()];
  if (!groups || groups.length === 0) return null;
  const retrieved = new Set(retrievedChunkIds);
  const hit: string[] = [];
  const missing: string[] = [];
  for (const group of groups) {
    if (group.chunks.some((c) => retrieved.has(c))) hit.push(group.label);
    else missing.push(group.label);
  }
  const total = groups.length;
  return { recall: total ? hit.length / total : 0, covered: hit.length, total, hit, missing };
}
