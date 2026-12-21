/*
 * Counting a pool's lands, and laying it out.
 *
 * The case that earns its place is the modal double-faced card: a spell on
 * the front and a land on the back is a land in every way that matters to
 * somebody counting them, and the only way to see it is to look at both
 * faces. A `type_line` read off the top of the card says "Sorcery // Land",
 * which is neither answer.
 */
import { describe, expect, it } from "vitest";

import {
  countLands,
  landKind,
  sortDrafted,
  type CardsById,
  type Drafted,
} from "@/lib/draft-cards";
import type { Card } from "@/lib/scryfall/types";

const card = (
  id: string,
  name: string,
  type_line: string,
  extra: Partial<Card> = {},
): Card => ({ id, name, type_line, ...extra }) as Card;

/** Two faces and no type line of its own, as Scryfall sends one. */
const twoFaced = (
  id: string,
  name: string,
  front: string,
  back: string,
  extra: Partial<Card> = {},
): Card =>
  ({
    id,
    name,
    card_faces: [
      { name: name.split(" // ")[0], type_line: front },
      { name: name.split(" // ")[1], type_line: back },
    ],
    ...extra,
  }) as Card;

const shelf = (...cards: Card[]): CardsById =>
  new Map(cards.map((c) => [c.id, c]));

const refs = (...cards: Card[]): Drafted[] =>
  cards.map((c, i) => ({ key: `k${i}`, id: c.id }));

describe("what a land is", () => {
  it("knows a basic from a nonbasic", () => {
    expect(landKind(card("1", "Plains", "Basic Land — Plains"))).toBe("basic");
    expect(landKind(card("2", "Underground Sea", "Land — Island Swamp"))).toBe(
      "nonbasic",
    );
  });

  it("counts a snow basic and Wastes as basic", () => {
    expect(landKind(card("1", "Snow-Covered Forest", "Basic Snow Land — Forest"))).toBe("basic");
    expect(landKind(card("2", "Wastes", "Basic Land"))).toBe("basic");
  });

  /* The whole reason this reads the faces rather than the card. */
  it("counts a double-faced card with a land on either side", () => {
    const mdfc = twoFaced(
      "1",
      "Shatterskull Smashing // Shatterskull, the Hammer Pass",
      "Sorcery",
      "Land",
    );
    expect(landKind(mdfc)).toBe("nonbasic");

    /* And the other way round, which is how a werewolf land is written. */
    expect(landKind(twoFaced("2", "A // B", "Land", "Land"))).toBe("nonbasic");
  });

  it("is not fooled by a land in the name or by a landwalker", () => {
    expect(landKind(card("1", "Landfall Druid", "Creature — Elf Druid"))).toBe(
      null,
    );
    expect(landKind(card("2", "Dryad Arbor", "Land Creature — Forest Dryad"))).toBe(
      "nonbasic",
    );
  });

  it("says nothing about a card Scryfall has not answered for", () => {
    expect(landKind(undefined)).toBe(null);
  });
});

describe("counting a pool's lands", () => {
  const plains = card("p", "Plains", "Basic Land — Plains");
  const sea = card("s", "Underground Sea", "Land — Island Swamp");
  const mdfc = twoFaced("m", "Spell // Place", "Instant", "Land");
  const bear = card("b", "Grizzly Bears", "Creature — Bear");

  it("counts basics and nonbasics apart, the two-faced one included", () => {
    expect(
      countLands(refs(plains, sea, mdfc, bear), shelf(plains, sea, mdfc, bear)),
    ).toEqual({ basic: 1, nonbasic: 2 });
  });

  /*
   * A count that grows as a request lands is worse than one that waits: it
   * is read, believed and acted on while it is still wrong.
   */
  it("counts nothing for a card it has no answer for", () => {
    expect(countLands(refs(plains, sea), shelf(plains))).toEqual({
      basic: 1,
      nonbasic: 0,
    });
  });
});

describe("laying a pool out", () => {
  const bolt = card("bolt", "Lightning Bolt", "Instant", { cmc: 1, colors: ["R"], rarity: "common" });
  const bear = card("bear", "Grizzly Bears", "Creature — Bear", { cmc: 2, colors: ["G"], rarity: "common" });
  const angel = card("angel", "Serra Angel", "Creature — Angel", { cmc: 5, colors: ["W"], rarity: "uncommon" });
  const gold = card("gold", "Vindicate", "Sorcery", { cmc: 3, colors: ["W", "B"], rarity: "rare" });
  const rock = card("rock", "Sol Ring", "Artifact", { cmc: 1, colors: [], rarity: "mythic" });
  const sea = card("sea", "Underground Sea", "Land — Island Swamp", { cmc: 0, colors: [], rarity: "rare" });
  const golem = card("golem", "Bronze Golem", "Artifact Creature — Golem", { cmc: 4, colors: [], rarity: "common" });

  const all = [bolt, bear, angel, gold, rock, sea, golem];
  const cards = shelf(...all);
  const pool: Drafted[] = all.map((c) => ({ key: c.id, id: c.id }));
  const order = (by: Parameters<typeof sortDrafted>[2]) =>
    sortDrafted(pool, cards, by).map((r) => r.id);

  it("leaves drafted order alone", () => {
    expect(order("drafted")).toEqual(all.map((c) => c.id));
  });

  it("puts colours in WUBRG order, then gold, then colourless", () => {
    expect(order("colour")).toEqual([
      "angel", // W
      "bolt", // R
      "bear", // G
      "gold", // two colours
      "golem", // colourless, before Sol Ring by name
      "rock",
      "sea", // a land, whatever it taps for
    ]);
  });

  it("curves by mana value, with the lands off the end of it", () => {
    expect(order("cost")).toEqual([
      "bolt", // 1, before Sol Ring by name
      "rock",
      "bear",
      "gold",
      "golem",
      "angel",
      "sea",
    ]);
  });

  /*
   * The one sort that leaves lands where they fall. A rare dual land is one
   * of the best cards in a pool, and this is the sort that asks which those
   * are — so `Underground Sea` sits with the rares, ahead of `Vindicate`
   * only because U comes before V.
   */
  it("puts the bombs first when sorting by rarity, lands included", () => {
    expect(order("rarity")).toEqual([
      "rock", // mythic
      "sea", // rare
      "gold", // rare
      "angel", // uncommon
      /* Three commons, in name order: Bronze, Grizzly, Lightning. */
      "golem",
      "bear",
      "bolt",
    ]);
  });

  /* An artifact creature is a creature; a land is a land before anything. */
  it("groups by type, creatures first and lands last", () => {
    expect(order("type")).toEqual([
      "golem", // Artifact Creature
      "bear",
      "angel",
      "bolt", // Instant
      "gold", // Sorcery
      "rock", // Artifact
      "sea", // Land
    ]);
  });

  it("keeps a card it cannot rank at the end, in drafted order", () => {
    const known = shelf(bolt, bear);
    const some: Drafted[] = [
      { key: "a", id: "gold" },
      { key: "b", id: "bear" },
      { key: "c", id: "angel" },
      { key: "d", id: "bolt" },
    ];
    expect(sortDrafted(some, known, "cost").map((r) => r.key)).toEqual([
      "d", // Lightning Bolt, 1
      "b", // Grizzly Bears, 2
      "a", // unknown, in the order it was drafted
      "c",
    ]);
  });

  it("breaks a tie by name, so a pile does not reshuffle itself", () => {
    const a = card("a", "Alpha", "Creature — Bear", { cmc: 2, rarity: "common" });
    const z = card("z", "Zed", "Creature — Bear", { cmc: 2, rarity: "common" });
    const both = shelf(a, z);
    const asDrafted: Drafted[] = [
      { key: "1", id: "z" },
      { key: "2", id: "a" },
    ];
    expect(sortDrafted(asDrafted, both, "cost").map((r) => r.id)).toEqual([
      "a",
      "z",
    ]);
  });
});
