import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Input } from "../ui/Input";
import { MoneyInput } from "../ui/MoneyInput";

const root = join(process.cwd(), "src");
const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx") && !file.includes("__tests__"))
  .map((file) => [file, readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n")] as const);

/** Opening tags of everything a person types into or picks from. */
const fields = sources.flatMap(([file, source]) =>
  [...source.matchAll(/<(?:input|select|textarea)\n[\s\S]*?\n\s*\/?>/g)].map(([tag]) => [file, tag] as const),
);

describe("the edge of a field", () => {
  it("is never the decorative border, which is below the 3:1 a control needs", () => {
    expect(fields.length).toBeGreaterThan(20);
    expect(fields.filter(([, tag]) => tag.includes("border-border")).map(([file]) => file)).toEqual([]);
  });

  it("keeps the color of an error or a warning", () => {
    render(
      <>
        <Input label="Normal" />
        <Input label="Con error" error="Falta" />
        <Input label="Con aviso" warning="Revisa" />
        <MoneyInput label="Monto" value={0} onChange={() => {}} currency="COP" />
        <MoneyInput label="Monto con error" value={0} onChange={() => {}} currency="COP" error="Falta" />
      </>,
    );
    const field = (name: string) => screen.getByLabelText(name);
    expect(field("Normal")).toHaveClass("border-outline");
    expect(field("Con error")).toHaveClass("border-danger");
    expect(field("Con error")).not.toHaveClass("border-outline");
    expect(field("Con aviso")).toHaveClass("border-warning");
    expect(field("Monto")).toHaveClass("border-outline");
    expect(field("Monto con error")).toHaveClass("border-danger");
  });
});
