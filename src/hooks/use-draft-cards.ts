"use client";

/*
 * Scryfall's answer for the cards a seat has drafted.
 *
 * One request per seventy-five ids, so a finished pool is one. It is asked
 * for by id, which names one printing and cannot resolve to the wrong art —
 * the draft has handled nothing but ids since the pool was uploaded.
 *
 * The key is the pool itself, so picking a card asks again for the whole
 * pool rather than for the one new card. That is one more request per pick
 * from one browser, against a free API that asks for ten a second, and it
 * buys a cache that is simply the list it describes — no merging, nothing
 * stale, and going back to a pile already seen costs nothing.
 * `placeholderData` keeps the last answer on screen while the next arrives,
 * so a pile does not fall back to drafted order for a moment after a pick.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { client } from "@/hooks/use-scryfall";
import type { CardsById, Drafted } from "@/lib/draft-cards";
import type { Card } from "@/lib/scryfall/types";

export interface DraftCards {
  cards: CardsById;
  /** No answer yet. Sorting is off rather than wrong while this is true. */
  loading: boolean;
  /** Scryfall could not be reached. The piles still work; sorting does not. */
  failed: boolean;
}

export function useDraftCards(refs: readonly Drafted[]): DraftCards {
  const ids = useMemo(
    () => [...new Set(refs.map((r) => r.id))].sort(),
    [refs],
  );

  const query = useQuery<Card[]>({
    queryKey: ["draft-cards", ids],
    enabled: ids.length > 0,
    staleTime: Infinity,
    placeholderData: (previous) => previous,
    queryFn: async ({ signal }) => {
      const page = await client.collection(
        ids.map((id) => ({ id })),
        signal,
      );
      return page.data;
    },
  });

  const cards = useMemo(
    () => new Map((query.data ?? []).map((c) => [c.id, c])),
    [query.data],
  );

  return {
    cards,
    loading: ids.length > 0 && !query.data && !query.isError,
    failed: query.isError,
  };
}
