"use client";

import { useState, type ComponentProps } from "react";

import { IconEye, IconEyeOff } from "./Icons";
import { Input } from "./Input";

/** A password field with a button to read what was typed. Hidden to begin with. */
export function PasswordInput(props: Omit<ComponentProps<typeof Input>, "type" | "trailing">) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? IconEyeOff : IconEye;
  return (
    <Input
      autoCapitalize="none"
      spellCheck={false}
      {...props}
      type={visible ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-xl text-xl text-text-muted active:text-text"
        >
          <Icon />
          {/* Text, not aria-label: a second label would compete with the field's. */}
          <span className="sr-only">
            {visible ? "Ocultar" : "Mostrar"}: {props.label}
          </span>
        </button>
      }
    />
  );
}
