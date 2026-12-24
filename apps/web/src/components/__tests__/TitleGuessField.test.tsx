import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { vi } from "vitest";

import {
  TitleGuessField,
  type TitleGuessFieldHandle,
} from "../games/TitleGuessField";
import { clearTitleSuggestionCache } from "../../hooks/useTitleSuggestions";

const titles = [
  { id: 42, title: "Cowboy Bebop" },
  { id: 43, title: "Cowboy Bebop: The Movie" },
];

const fetchMock = vi.fn();
const onSubmit = vi.fn();
const onValueChange = vi.fn();

function Harness({
  submitOnEnter,
  fieldRef,
}: {
  submitOnEnter?: boolean;
  fieldRef?: React.RefObject<TitleGuessFieldHandle>;
}) {
  const [value, setValue] = useState("");
  return (
    <TitleGuessField
      ref={fieldRef}
      value={value}
      onValueChange={(next) => {
        onValueChange(next);
        setValue(next);
      }}
      onSubmit={onSubmit}
      submitOnEnter={submitOnEnter}
      ariaLabel="Anime title"
    />
  );
}

const input = () => screen.getByRole("combobox", { name: "Anime title" });
const type = (value: string) => {
  fireEvent.focus(input());
  fireEvent.change(input(), { target: { value } });
};
const press = (key: string) => fireEvent.keyDown(input(), { key });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("TitleGuessField", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearTitleSuggestionCache();
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ results: titles }),
    }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("picks the top suggestion on Enter, then submits on the next Enter", async () => {
    render(<Harness />);
    type("Cow");
    await wait(300);
    press("Enter");
    expect(input()).toHaveValue("Cowboy Bebop");
    expect(onSubmit).not.toHaveBeenCalled();
    press("Enter");
    expect(onSubmit).toHaveBeenCalledWith({
      value: "Cowboy Bebop",
      suggestionId: 42,
      resolved: true,
    });
  });

  it("picks the highlighted suggestion before the top one", async () => {
    render(<Harness />);
    type("Cow");
    await wait(300);
    press("ArrowDown");
    press("ArrowDown");
    const option = screen.getByRole("option", {
      name: "Cowboy Bebop: The Movie",
    });
    expect(option).toHaveAttribute("aria-selected", "true");
    expect(input()).toHaveAttribute("aria-activedescendant", option.id);
    press("Enter");
    expect(input()).toHaveValue("Cowboy Bebop: The Movie");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("only searches at once when Enter beats the debounce", async () => {
    render(<Harness />);
    type("Cow");
    press("Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    await wait(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(input()).toHaveValue("Cow");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(input()).toHaveAttribute("aria-expanded", "true");
  });

  it("never uses the previous text's list while the new one is on its way", async () => {
    render(<Harness />);
    type("Cow");
    await wait(300);
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    type("Nar");
    press("Enter");
    await wait(1);
    // Now loading: a second Enter must neither pick nor search again.
    press("Enter");
    await wait(1);
    expect(input()).toHaveValue("Nar");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(input()).toHaveAttribute("aria-expanded", "false");
    expect(input()).not.toHaveAttribute("aria-controls");
  });

  it("submits text typed exactly as a listed title", async () => {
    render(<Harness />);
    type("cowboy bebop");
    await wait(300);
    press("Enter");
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ suggestionId: 42, resolved: true }),
    );
  });

  it("leaves submitting to the button when submitOnEnter is false", async () => {
    render(<Harness submitOnEnter={false} />);
    type("Cowboy Bebop");
    await wait(300);
    press("Enter");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does nothing for text with no matches, and ignores IME Enter", async () => {
    render(<Harness />);
    type("Cow");
    await wait(300);
    fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
    expect(input()).toHaveValue("Cow");
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ results: [] }),
    }));
    type("zzz");
    await wait(300);
    press("Enter");
    expect(input()).toHaveValue("zzz");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("tells callers whether the text is resolved or search is down", async () => {
    const fieldRef = createRef<TitleGuessFieldHandle>();
    render(
      <Harness fieldRef={fieldRef as React.RefObject<TitleGuessFieldHandle>} />,
    );
    type("Cow");
    await wait(300);
    let selection = null;
    act(() => {
      selection = fieldRef.current!.submit();
    });
    expect(selection).toEqual({ value: "Cow", resolved: false });

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fetchMock.mockRejectedValue(new Error("offline"));
    type("Nar");
    await wait(300);
    press("Enter"); // Retries, never submits.
    await wait(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(onSubmit).not.toHaveBeenCalled();
    act(() => {
      selection = fieldRef.current!.submit();
    });
    expect(selection).toEqual({
      value: "Nar",
      resolved: false,
      searchUnavailable: true,
    });
  });

  it("uses click activation to select without submitting", async () => {
    render(<Harness />);
    type("Cow");
    await wait(300);
    fireEvent.click(screen.getByRole("option", { name: "Cowboy Bebop" }));
    expect(onValueChange).toHaveBeenLastCalledWith("Cowboy Bebop");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("opens above the field when a phone keyboard covers the space below", async () => {
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 0,
      height: 400,
    });
    vi.stubGlobal("visualViewport", viewport);
    render(<Harness />);
    vi.spyOn(input(), "getBoundingClientRect").mockReturnValue({
      top: 330,
      bottom: 380,
    } as DOMRect);
    type("Cow");
    await wait(300);
    const popup = screen.getByRole("listbox").parentElement!;
    expect(popup).toHaveClass("bottom-full");
    expect(popup.style.maxHeight).toBe("258px");
  });
});
