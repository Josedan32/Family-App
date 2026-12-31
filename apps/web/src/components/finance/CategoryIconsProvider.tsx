"use client";

import { useMemo } from "react";

import { categoryKey, ChosenIcons } from "@/components/ui/CategoryIcon";

import { useAllCategories } from "./useCategories";

export function CategoryIconsProvider({ children }: { children: React.ReactNode }) {
  const { data } = useAllCategories();
  const chosen = useMemo(() => {
    const icons = new Map<string, string>();
    for (const category of Array.isArray(data) ? data : []) {
      if (!category.icon) continue;
      icons.set(category.id, category.icon);
      icons.set(categoryKey(category.name), category.icon);
    }
    return icons;
  }, [data]);
  return <ChosenIcons.Provider value={chosen}>{children}</ChosenIcons.Provider>;
}
