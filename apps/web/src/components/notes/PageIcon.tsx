import { createElement } from "react";

import { IconTrash } from "@/components/ui/Icons";
import { PAGE_ICONS } from "@/lib/notes/notes";

/** The icon of a page: one the app draws, or an emoji. */
export function PageIcon({ icon, className = "" }: { icon: string | null; className?: string }) {
  if (icon && !(icon in PAGE_ICONS) && !/^[a-z]/.test(icon)) {
    return (
      <span aria-hidden="true" className={`inline-block flex-none leading-none ${className}`}>
        {icon}
      </span>
    );
  }
  const { Icon } = PAGE_ICONS[icon ?? "page"] ?? PAGE_ICONS.page;
  return createElement(Icon, { className: `flex-none ${className}` });
}

export const GonePageIcon = IconTrash;
