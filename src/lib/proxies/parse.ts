/*
 * Reading a decklist.
 *
 * The format asked for is `QUANTITY NAME (SET) NUMBER`, which is what
 * Moxfield, Archidekt and Scryfall's own export all produce:
 *
 *     1 Academy Ruins (TRC) 512
 *
 * Nothing here talks to Scryfall. A line becomes a `ProxyLine` saying what
 * was asked for, and `resolve.ts` turns that into cards — so every oddity of
 * the format is settled in a pure function with the whole list in front of it,
 * and a bad line is a thing to report rather than a request that fails.
 *
 * It is deliberately forgiving, because the lists people paste come from
 * everywhere: `4x Sol Ring`, a bare name with no set at all, `[TRC]` brackets,
 * `6 forest neo 302` with no brackets at all, Moxfield's `*F*` foil marker,
 * category tags, and the section headings a deck export writes between its
 * parts.
 *
 * The one thing it will not do is decide something it cannot know. `Deep
 * Space 9` is a card and `Plains 318` is a printing, and they are the same
 * shape — so that line comes out with both readings on it and the lookup
 * settles it.
 */

export interface ProxyLine {
  /** 1-based line in the pasted text, so the report can point at it. */
  line: number;
  raw: string;
  /** How many copies. 1 when the line does not say. */
  qty: number;
  /** As typed, for the report. The front face only — see `matchName`. */
  name: string;
  /** Upper case, or null when the line names no set. */
  set: string | null;
  /** As typed: collector numbers are not always numbers (`123a`, `★`). */
  number: string | null;
  /**
   * The name with the trailing number still on it — `Deep Space 9` — set only
   * when a bare number was taken off a line that named no set.
   *
   * Nothing in the format tells the end of a name from a collector number.
   * `Plains 318` is a card and a printing of it; `Deep Space 9` is a card,
   * and so is `Battle of Wolf 359`. Both readings are kept here and
   * `resolve.ts` settles it the only way it can be settled: by asking which
   * of them is a card.
   */
  wholeName: string | null;
}

export interface BadLine {
  line: number;
  raw: string;
  why: string;
}

export interface ProxyParse {
  lines: ProxyLine[];
  bad: BadLine[];
  /** Cards asked for, counting copies. */
  total: number;
}

/**
 * Headings a deck export writes between its sections. Ignored rather than
 * treated as cards, but only when the line has no quantity on it: "Commander"
 * alone is a heading, and `1 Commander Tower` is not.
 */
const HEADINGS =
  /^(deck|decklist|main ?deck|sideboard|side ?board|commanders?|companion|maybe ?board|considering|tokens?|about|planes?|schemes?|stickers?|attractions?)\s*(\(\s*\d+\s*\))?\s*:?\s*$/i;

/** `//` and `#` start a comment only at the start of a line: see `matchName`. */
const COMMENT = /^\s*(\/\/|#)/;

/** `1`, `1x`, `4 x`, or nothing at all. */
const QTY = /^(\d{1,4})\s*[xX*]?\s+/;

/**
 * Moxfield's finish markers and category tags, which sit after the collector
 * number: `*F*` foil, `*E*` etched, `#Ramp`. A proxy is paper either way, so
 * the finish is dropped rather than recorded.
 */
const TRAILING = /(\s+\*[A-Za-z]\*|\s+#[^\s#]+)+\s*$/;

/**
 * `(TRC) 512`, `[TRC] 512`, or a set with no number after it.
 *
 * Two to six characters, which is every Scryfall set code, and letters and
 * digits only — enough to tell a set code from Archidekt's category brackets,
 * which hold words.
 */
const SET_AND_NUMBER = /[([]([A-Za-z0-9]{2,6})[)\]]\s*([^\s]+)?\s*$/;

/**
 * A trailing collector number with no set in front of it: `Plains 318`.
 *
 * Also the last word of `Deep Space 9`, which is why a line this matches
 * keeps both readings. There is no pattern that separates them — only
 * Scryfall knows which is a card.
 */
const BARE_NUMBER = /\s+(\d{1,5}[a-z★†]?)\s*$/i;

/**
 * A set code with no brackets round it: `6 forest neo 302`.
 *
 * Only taken as a set when it is a set — `knownSets` decides, because
 * `Academy Ruins 512` has the same shape and `ruins` is not a set code. A
 * name must survive it too, so `Plains 318` keeps `Plains` as the card rather
 * than reading it as a set with nothing in front of it.
 */
const BARE_SET_AND_NUMBER = /\s+([A-Za-z][A-Za-z0-9]{1,5})\s+(\d{1,5}[a-z★†]?)\s*$/i;

/**
 * The name to look a card up by.
 *
 * A double-faced card is written `Front // Back` by most exporters, and
 * Scryfall knows it by its front face, so that is what gets sent.
 */
export const matchName = (name: string): string =>
  (name.split("//")[0] ?? name).trim();

/** One space between words, none at either end. */
const tidy = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * `knownSets` are the codes Scryfall lists, which is what makes an
 * unbracketed set code safe to recognise. Without them — a test, or the set
 * list still loading — only the bracketed forms are read as sets, which is
 * what this did before and is never wrong, only less helpful.
 */
export function parseProxyList(
  text: string,
  knownSets?: Iterable<string>,
): ProxyParse {
  const known = new Set<string>();
  for (const code of knownSets ?? []) known.add(code.toLowerCase());

  const lines: ProxyLine[] = [];
  const bad: BadLine[] = [];
  let total = 0;

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || COMMENT.test(trimmed) || HEADINGS.test(trimmed)) return;

    let rest = trimmed;
    let qty = 1;
    const q = QTY.exec(rest);
    if (q) {
      qty = parseInt(q[1], 10);
      rest = rest.slice(q[0].length);
    }
    rest = rest.replace(TRAILING, "").trim();

    let set: string | null = null;
    let number: string | null = null;
    let wholeName: string | null = null;
    const m = SET_AND_NUMBER.exec(rest);
    if (m) {
      set = m[1].toUpperCase();
      number = m[2] ?? null;
      rest = rest.slice(0, m.index).trim();
    } else {
      const bare = BARE_SET_AND_NUMBER.exec(rest);
      if (bare && known.has(bare[1].toLowerCase()) && rest.slice(0, bare.index).trim()) {
        set = bare[1].toUpperCase();
        number = bare[2];
        rest = rest.slice(0, bare.index).trim();
      } else {
        const n = BARE_NUMBER.exec(rest);
        if (n) {
          number = n[1];
          wholeName = tidy(rest);
          rest = rest.slice(0, n.index).trim();
        }
      }
    }

    const name = tidy(rest);
    if (!name) {
      bad.push({ line, raw: trimmed, why: "no card name on this line" });
      return;
    }
    if (qty < 1) {
      bad.push({ line, raw: trimmed, why: "asks for no copies" });
      return;
    }
    lines.push({ line, raw: trimmed, qty, name, set, number, wholeName });
    total += qty;
  });

  return { lines, bad, total };
}
