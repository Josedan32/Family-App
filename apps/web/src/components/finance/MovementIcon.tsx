import { CategoryIcon } from "@/components/ui/CategoryIcon";
import type { IconComponent } from "@/components/ui/Icons";
import { resolveMerchantIcon, type Merchant } from "@/lib/merchants";

const TILE = "flex h-9 w-9 flex-none items-center justify-center rounded-[10px]";

export function MerchantBadge({ merchant }: { merchant: Merchant }) {
  return (
    <span
      aria-hidden="true"
      data-merchant={merchant.id}
      // The ring keeps a black mark's tile visible on a black page.
      className={`${TILE} text-sm font-bold text-white ring-1 ring-inset ring-white/15`}
      style={{ backgroundColor: merchant.color }}
    >
      {merchant.path ? (
        <svg viewBox="0 0 24 24" width="1.125rem" height="1.125rem" fill="currentColor">
          <path d={merchant.path} />
        </svg>
      ) : (
        merchant.label[0]
      )}
    </span>
  );
}

/** The brand named in the description; failing that, the category. */
export function MovementIcon({
  description,
  category,
  categoryId,
  Fallback,
}: {
  description: string | null;
  category: string;
  categoryId?: string;
  /** For what has no category of its own, such as a debt. */
  Fallback?: IconComponent;
}) {
  const merchant = resolveMerchantIcon(description);
  return merchant ? (
    <MerchantBadge merchant={merchant} />
  ) : (
    <span aria-hidden="true" className={`${TILE} bg-surface-sunken text-[1.375rem] text-text-muted`}>
      {Fallback ? <Fallback /> : <CategoryIcon id={categoryId} name={category} />}
    </span>
  );
}
