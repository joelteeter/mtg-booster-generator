/*
 * What the cards somebody drafted actually are.
 *
 * The draft itself runs on ids and nothing else, which is what lets a pack
 * appear without asking Scryfall anything — see docs/async-draft.md. That was
 * enough while the deck builder only moved pictures between piles, and the
 * comment at the top of it said as much: names and mana costs "would make
 * this a better builder", and were not worth a request to move a picture.
 *
 * Counting lands and sorting by colour are questions about the cards, so the
 * trade has changed. The browser asks once for the pool the seat already
 * owns — forty-five ids is one `/cards/collection` request — and the draft,
 * the function and the engine still know nothing about any of it.
 *
 * Deliberately not in `lib/draft`: that module is bundled into the Netlify
 * function and knows nothing of Scryfall cards. This is the browser's side of
 * the seam, next to `draft-print.ts`.
 */
import type { Card } from "@/lib/scryfall/types";

/** A pool's cards, by Scryfall id. Missing while the lookup is in flight. */
export type CardsById = Map<string, Card>;

/** Anything the draft hands over: a card key and the printing it stands for. */
export interface Drafted {
  key: string;
  id: string;
}

/**
 * Every type line a card has — one, or one per face.
 *
 * Faces first, because a two-faced card's own `type_line` is the two of them
 * joined with a slash and a question like "is either side a land" is easier
 * to ask of the sides themselves.
 */
const typeLines = (card: Card): string[] =>
  card.card_faces?.length
    ? card.card_faces.map((f) => f.type_line ?? "")
    : [card.type_line ?? ""];

const isLandLine = (line: string): boolean => /\bland\b/i.test(line);

export type LandKind = "basic" | "nonbasic";

/**
 * Whether a card is a land, and which sort — null when it is not one.
 *
 * A card with a land on *either* face counts, which is how a modal
 * double-faced card gets counted: a spell on the front and a land on the back
 * is a card you can play as a land on the turn you need one, and that is what
 * a land count is for. Basic is the word on the type line, so snow basics and
 * Wastes come out basic and `Dryad Arbor` does not.
 */
export function landKind(card: Card | undefined): LandKind | null {
  if (!card) return null;
  const lines = typeLines(card);
  if (!lines.some(isLandLine)) return null;
  return lines.some((t) => isLandLine(t) && /\bbasic\b/i.test(t))
    ? "basic"
    : "nonbasic";
}

export interface LandCount {
  basic: number;
  nonbasic: number;
}

/**
 * The lands among some drafted cards.
 *
 * A card the lookup has not answered for is not counted as anything: a count
 * that quietly grows as a request lands is worse than one that says it is
 * still counting.
 */
export function countLands(
  refs: readonly Drafted[],
  cards: CardsById,
): LandCount {
  const count: LandCount = { basic: 0, nonbasic: 0 };
  for (const ref of refs) {
    const kind = landKind(cards.get(ref.id));
    if (kind) count[kind] += 1;
  }
  return count;
}

/* ------------------------------------------------------------------ sorts */

export type SortBy = "drafted" | "colour" | "cost" | "rarity" | "type";

export const SORTS: ReadonlyArray<{ by: SortBy; label: string }> = [
  { by: "drafted", label: "Drafted" },
  { by: "colour", label: "Colour" },
  { by: "cost", label: "Cost" },
  { by: "rarity", label: "Rarity" },
  { by: "type", label: "Type" },
];

/**
 * Where a land goes in colour, cost and type order: last.
 *
 * Not a rule of anything — it is how a pool gets laid out on a table. A land
 * has no mana value worth curving and no colour worth grouping by, so
 * anywhere else in those three it is in the way.
 *
 * Rarity is the exception, and keeps lands where their rarity puts them. The
 * question that sort answers is "what are the best cards here", and a rare
 * dual land is one of them.
 */
const LAST = 99;

const COLOURS = ["W", "U", "B", "R", "G"];

/** The front face's colours, or the card's own, or what it can cast. */
const coloursOf = (card: Card): string[] =>
  card.colors ?? card.card_faces?.[0]?.colors ?? card.color_identity ?? [];

/** WUBRG, then gold, then colourless, then lands. */
function colourRank(card: Card): number {
  if (landKind(card)) return LAST;
  const colours = coloursOf(card);
  if (!colours.length) return 7;
  if (colours.length > 1) return 6;
  const at = COLOURS.indexOf(colours[0]);
  return at === -1 ? 7 : at;
}

const costRank = (card: Card): number =>
  landKind(card) ? LAST : (card.cmc ?? 0);

const RARITIES = ["mythic", "rare", "special", "bonus", "uncommon", "common"];

/**
 * Best first, which is the question a drafter asks of a pile: the bombs are
 * what a deck gets built around, and they are at the top where they belong.
 */
const rarityRank = (card: Card): number => {
  const at = RARITIES.indexOf(card.rarity ?? "");
  return at === -1 ? RARITIES.length : at;
};

const TYPES = [
  "Creature",
  "Planeswalker",
  "Battle",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
];

/**
 * A card's primary type, in the order a deck is laid out in.
 *
 * Lands are settled first, so an artifact land and `Urza's Saga` sit with the
 * lands rather than with the artifacts and enchantments. After that the first
 * match wins, which is why an Artifact Creature is a creature.
 */
function typeRank(card: Card): number {
  if (landKind(card)) return LAST;
  const lines = typeLines(card).join(" ");
  const at = TYPES.findIndex((t) => new RegExp(`\\b${t}\\b`, "i").test(lines));
  return at === -1 ? TYPES.length : at;
}

const RANK: Record<Exclude<SortBy, "drafted">, (card: Card) => number> = {
  colour: colourRank,
  cost: costRank,
  rarity: rarityRank,
  type: typeRank,
};

/**
 * A pile in the order asked for.
 *
 * Ties break by name and then by when it was drafted, so the order is total:
 * a grid that reshuffles its two identical commons when something unrelated
 * re-renders is a grid nobody can keep their place in.
 *
 * A card Scryfall has not answered for yet sorts to the end in the order it
 * was drafted. It cannot be ranked, and guessing a rank for it would move it
 * again when the answer arrives.
 */
export function sortDrafted<T extends Drafted>(
  refs: readonly T[],
  cards: CardsById,
  by: SortBy,
): T[] {
  if (by === "drafted") return [...refs];
  const rank = RANK[by];
  return refs
    .map((ref, at) => ({ ref, at, card: cards.get(ref.id) }))
    .sort((a, b) => {
      if (!a.card || !b.card)
        return (a.card ? 0 : 1) - (b.card ? 0 : 1) || a.at - b.at;
      return (
        rank(a.card) - rank(b.card) ||
        (a.card.name ?? "").localeCompare(b.card.name ?? "") ||
        a.at - b.at
      );
    })
    .map((x) => x.ref);
}
