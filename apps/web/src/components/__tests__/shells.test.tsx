import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const seen: Record<string, unknown>[] = [];
vi.mock("../layout/AppSidebar", () => ({
  AppSidebar: (props: Record<string, unknown>) => {
    seen.push(props);
    return null;
  },
}));
vi.mock("../layout/BottomTabBar", () => ({ BottomTabBar: () => null, TABS: [] }));
vi.mock("../layout/ProfileLink", () => ({ ProfileLink: () => null }));
vi.mock("../hub/HubBottomBar", () => ({ HubBottomBar: () => null }));
vi.mock("../notices/NoticesBell", () => ({ NoticesBell: () => null }));
vi.mock("../notices/NoticesSheet", () => ({ NoticesSheet: () => null }));
vi.mock("../hub/SpaceSwitcher", () => ({ SpaceSwitcher: () => null }));
vi.mock("../finance/CategoryIconsProvider", () => ({ CategoryIconsProvider: () => null }));

import { HubShell } from "../hub/HubShell";
import { AppShell } from "../layout/AppShell";

const user = {
  id: "u1", display_name: "Daniel", photo_url: null, personal_hub_enabled: true,
} as React.ComponentProps<typeof HubShell>["user"];

/** A function, at any depth. */
const holdsFunction = (value: unknown): boolean =>
  typeof value === "function" ||
  (typeof value === "object" && value !== null && Object.values(value).some(holdsFunction));

describe("the shells", () => {
  // The shells render on the server, and Next refuses to send a function to the browser.
  it.each([
    ["personal", HubShell],
    ["family", AppShell],
  ])("hand the %s sidebar only what can cross to the browser", (space, Shell) => {
    seen.length = 0;
    render(<Shell user={user}>x</Shell>);
    expect(seen).toHaveLength(1);
    expect(holdsFunction(seen[0])).toBe(false);
    expect(seen[0]).toMatchObject({ space });
  });
});
