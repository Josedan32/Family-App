import { act, fireEvent } from "@testing-library/react";

/** What a person does, one step at a time, letting each request answer. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

export const user = {
  async click(element: HTMLElement) {
    fireEvent.click(element);
    await settle();
  },
  async type(element: HTMLElement, text: string) {
    const { value } = element as HTMLInputElement;
    fireEvent.change(element, { target: { value: value + text } });
    await settle();
  },
  async clear(element: HTMLElement) {
    fireEvent.change(element, { target: { value: "" } });
    await settle();
  },
  async selectOptions(element: HTMLElement, value: string) {
    fireEvent.change(element, { target: { value } });
    await settle();
  },
};
