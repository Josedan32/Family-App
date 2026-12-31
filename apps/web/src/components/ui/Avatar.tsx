"use client";

import { useState } from "react";

import { isAllowedPhoto } from "@/lib/avatarImage";

const PALETTE_SIZE = 8;

/** Orange on its own light orange stops at 4.27:1; this one reaches 6.6. */
const INK: Record<number, number> = { 8: 1 };

/** Deterministic: the same member always lands on the same color, and two
 * members never look the same purely by luck of the initial letter. */
export function avatarColorIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return (hash % PALETTE_SIZE) + 1;
}

export function avatarInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : "";
  return (first + last).toUpperCase();
}

const SIZE_CLASSES = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-16 w-16 text-lg",
} as const;

export function Avatar({
  displayName,
  photoUrl,
  /** Colors by this id, not by name — two members can share a first name,
   * and a display name can change without the person becoming someone else. */
  seed,
  size = "md",
  className = "",
}: {
  displayName: string;
  photoUrl?: string | null;
  seed?: string;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);

  if (photoUrl && photoUrl !== failed && isAllowedPhoto(photoUrl)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        ref={(img) => {
          // One in the server's HTML can fail before React is there to hear it.
          if (img?.complete && img.naturalWidth === 0) setFailed(photoUrl);
        }}
        src={photoUrl}
        alt=""
        onError={() => setFailed(photoUrl)}
        className={`flex-none rounded-full object-cover ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  const colorIndex = avatarColorIndex(seed || displayName);

  return (
    <div
      aria-hidden="true"
      className={`flex flex-none items-center justify-center rounded-full font-semibold ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: `var(--avatar-${colorIndex}-bg)`,
        color: `var(--avatar-${INK[colorIndex] ?? colorIndex}-fg)`,
      }}
    >
      {avatarInitials(displayName)}
    </div>
  );
}
