"use client";

/*
 * How a pile of drafted cards is laid out.
 *
 * One control for the whole page rather than one per pile: the question is
 * "how am I looking at my pool", not "how is this one box arranged", and
 * three boxes sorted three ways is a pool you cannot read.
 */
import { SORTS, type SortBy } from "@/lib/draft-cards";
import { cn } from "@/lib/utils";

export function SortCards({
  by,
  onSort,
  loading,
  failed,
}: {
  by: SortBy;
  onSort: (by: SortBy) => void;
  loading: boolean;
  failed: boolean;
}) {
  /*
   * Sorting needs Scryfall, and the draft itself does not. When the lookup
   * has not landed, the buttons are there and disabled rather than missing,
   * because a control that appears a second later is one you have already
   * stopped looking for.
   */
  const off = loading || failed;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-xs text-muted-foreground">Sort by</span>
      {SORTS.map((sort) => {
        const on = sort.by === by;
        return (
          <button
            key={sort.by}
            type="button"
            aria-pressed={on}
            disabled={off && sort.by !== "drafted"}
            onClick={() => onSort(sort.by)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition",
              on
                ? "border-primary bg-primary/10 font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
              off && sort.by !== "drafted" && "cursor-not-allowed opacity-40",
            )}
          >
            {sort.label}
          </button>
        );
      })}
      {loading && (
        <span className="text-xs text-muted-foreground">
          looking the cards up…
        </span>
      )}
      {failed && (
        <span className="text-xs text-muted-foreground">
          Scryfall could not be reached, so only drafted order is available.
        </span>
      )}
    </div>
  );
}
