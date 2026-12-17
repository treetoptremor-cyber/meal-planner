import { daysBetween, formatAmount, formatDate, formatWeight, isWeightUnit } from "@/lib/pantry/amounts";
import { STOCK_LABELS, type ItemDraft, type PantryState } from "@/lib/pantry/types";

/** "2 bunches · about 13.4 oz", or "Staple · Low". */
export function describeAmount(item: ItemDraft, units: PantryState["units"]): string {
  if (item.kind === "staple") return `Staple · ${STOCK_LABELS[item.status]}`;
  const amount = formatAmount(item.qty ?? 1, item.unit ?? "item", units);
  if (isWeightUnit(item.unit)) return amount;
  return `${amount} · ${item.grams ? `about ${formatWeight(item.grams, units)}` : "weight unknown"}`;
}

/** The use-by line. Without `today` (before the page is live) it shows just the date. */
export function UseBy({ date, today }: { date: string | null; today?: string }) {
  if (!date) return <span className="text-stone-600">No use-by date</span>;
  const left = today ? daysBetween(today, date) : null;
  const tone = left === null || left > 3 ? "text-stone-600" : left < 0 ? "text-madder-700" : "text-ochre-800";
  const note = left === null || left > 3 ? "" : left < 0 ? " · past" : left === 0 ? " · today" : " · soon";
  return (
    <span className={tone}>
      Use by {formatDate(date)}
      {note}
    </span>
  );
}
