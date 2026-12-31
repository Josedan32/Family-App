import { describe, expect, it } from "vitest";

import { initialChoice, switchesFor, tourOf, type ModuleSwitch } from "../tour/choice";

const personal = (key: string, enabled = true): ModuleSwitch => ({
  key, scope: "personal", enabled, can_edit: true,
});
const shared = (key: string, enabled: boolean, can_edit: boolean): ModuleSwitch => ({
  key, scope: "household", enabled, can_edit,
});

describe("what comes chosen", () => {
  it("asks someone new for their own modules, and keeps the household's as they are", () => {
    const modules = [personal("gym"), personal("travel"), shared("pot", true, true), shared("chores", false, true)];
    expect(initialChoice(modules, true)).toEqual(["pot"]);
  });

  it("starts from what is on for someone who already uses the app", () => {
    const modules = [personal("gym"), personal("travel", false), shared("pot", true, true)];
    expect(initialChoice(modules, false)).toEqual(["gym", "pot"]);
  });

  it("offers nothing that the member cannot decide", () => {
    expect(initialChoice([shared("pot", true, false)], false)).toEqual([]);
  });
});

describe("what has to be switched", () => {
  it("is only what changes", () => {
    const modules = [personal("gym"), personal("travel"), personal("cards", false)];
    expect(switchesFor(modules, ["gym", "cards"])).toEqual([
      { key: "travel", enabled: false },
      { key: "cards", enabled: true },
    ]);
  });

  it("never touches the household's for someone who is not an administrator", () => {
    expect(switchesFor([shared("pot", true, false)], [])).toEqual([]);
  });
});

describe("where the tour goes", () => {
  it("follows the order of the menus, through what was chosen", () => {
    const modules = [personal("gym"), personal("finances"), personal("travel")];
    expect(tourOf(modules, ["gym", "finances"])).toEqual(["finances", "gym"]);
  });

  it("also shows a member the household's active modules", () => {
    const modules = [personal("gym"), shared("pot", true, false), shared("chores", false, false)];
    expect(tourOf(modules, ["gym"])).toEqual(["gym", "pot"]);
  });

  it("ignores a module this version of the web does not know", () => {
    expect(tourOf([personal("habits"), personal("gym")], ["habits", "gym"])).toEqual(["gym"]);
  });
});
