import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";

import { ShareButton } from "../share/ShareButton";

const TEXT = "GuessSenpai · Dec 24\nAnidle 7/20 🟩\nhttps://site/";
const failure = (name: string) => Object.assign(new Error(name), { name });

function open(navigatorStub: Record<string, unknown>) {
  vi.stubGlobal("navigator", navigatorStub);
  render(<ShareButton buildText={() => TEXT} />);
  fireEvent.click(screen.getByRole("button", { name: "Share result" }));
}

describe("ShareButton", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the system share sheet where there is one", async () => {
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn();
    open({ share, clipboard: { writeText } });
    await waitFor(() => expect(share).toHaveBeenCalledWith({ text: TEXT }));
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says nothing when the share sheet is closed", async () => {
    const share = vi.fn().mockRejectedValue(failure("AbortError"));
    const writeText = vi.fn();
    open({ share, clipboard: { writeText } });
    await waitFor(() => expect(share).toHaveBeenCalled());
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("does not open a second sheet over the first", () => {
    const share = vi.fn(() => new Promise<void>(() => {}));
    open({ share });
    fireEvent.click(screen.getByRole("button", { name: "Share result" }));
    expect(share).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["there is no share sheet", undefined],
    [
      "the share sheet fails",
      vi.fn().mockRejectedValue(failure("NotAllowedError")),
    ],
  ])("copies and says so when %s", async (_when, share) => {
    const writeText = vi.fn(async () => undefined);
    open({ share, clipboard: { writeText } });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copied"),
    );
    expect(writeText).toHaveBeenCalledWith(TEXT);
  });

  it.each([
    ["there is no clipboard", undefined],
    [
      "the clipboard refuses",
      { writeText: vi.fn().mockRejectedValue(failure("NotAllowedError")) },
    ],
  ])("shows the selected text to copy when %s", async (_when, clipboard) => {
    open({ clipboard });
    const field = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "Text to share",
    });
    expect(field).toHaveValue(TEXT);
    expect(field).toHaveFocus();
    expect(field.selectionEnd - field.selectionStart).toBe(TEXT.length);
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't copy");
  });
});
