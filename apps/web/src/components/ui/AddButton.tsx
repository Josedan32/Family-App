import { IconPlus } from "./Icons";

/** Starts something new from the head of a page. It never floats over the
 *  content: down there it covered whatever amount or button was under it. */
export function AddButton({
  children,
  label,
  tour,
  onClick,
}: {
  children: React.ReactNode;
  /** The whole name, when what is written needs the page's title to make sense. */
  label?: string;
  /** Its `data-tour`, for the guided tour to point at. */
  tour?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tour={tour}
      onClick={onClick}
      className="hub-press flex min-h-[44px] max-w-full items-center gap-1 rounded-full bg-brand-tint px-4 text-sm font-semibold text-brand"
    >
      <IconPlus className="text-base" />
      {children}
    </button>
  );
}
