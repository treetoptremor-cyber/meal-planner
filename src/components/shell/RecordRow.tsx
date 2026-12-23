import type { ReactNode } from "react";
import { Icon } from "./Icons";

/** A notebook index row. The selected row stays highlighted beside its open record. */
export function RecordRow({
  title,
  detail,
  selected,
  onOpen,
  painting,
}: {
  title: string;
  detail?: ReactNode;
  selected?: boolean;
  onOpen: () => void;
  painting?: ReactNode;
}) {
  return (
    <button
      type="button"
      className="sheet-row"
      aria-expanded={selected}
      aria-current={selected || undefined}
      onClick={onOpen}
    >
      {painting}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className={painting ? "block text-[20px] text-emerald-800 [font-family:var(--serif)]" : "block"}>{title}</span>
        {detail && <span className="field-help">{detail}</span>}
      </span>
      <Icon name="next" size={16} />
    </button>
  );
}
