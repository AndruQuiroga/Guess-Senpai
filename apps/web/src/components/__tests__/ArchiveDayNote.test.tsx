import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { ArchiveDayNote } from "../ArchiveDayNote";

it("names the past day and links back to it", () => {
  render(<ArchiveDayNote date="2026-12-23" />);
  expect(
    screen.getByRole("link", { name: "December 23, 2026" }),
  ).toHaveAttribute("href", "/archive/2026-12-23");
});
