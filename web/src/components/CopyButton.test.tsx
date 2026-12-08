import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import CopyButton from "./CopyButton";

describe("truthful clipboard controls", () => {
  it("copies the supplied text without trimming, wrapping or adding metadata", async () => {
    const user = userEvent.setup();
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    const text = "  Original question\nwith preserved whitespace.  ";
    render(
      <CopyButton
        text={text}
        label="Copy text"
        successMessage="Text copied."
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    expect(await screen.findByText("Text copied.")).toBeVisible();
    expect(write).toHaveBeenCalledExactlyOnceWith(text);
  });
  it("reports a denied write and lets the researcher retry", async () => {
    const user = userEvent.setup();
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Permission denied"))
      .mockResolvedValueOnce();
    render(
      <CopyButton
        text="original"
        label="Copy text"
        successMessage="Text copied."
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Copying was blocked",
    );
    expect(screen.queryByText("Text copied.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    expect(await screen.findByText("Text copied.")).toBeVisible();
    expect(write).toHaveBeenNthCalledWith(2, "original");
  });
  it("gives a useful message when the clipboard API is unavailable", async () => {
    const user = userEvent.setup();
    const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    try {
      render(
        <CopyButton
          text="original"
          label="Copy text"
          successMessage="Text copied."
        />,
      );
      await user.click(screen.getByRole("button", { name: "Copy text" }));
      expect(await screen.findByRole("status")).toHaveTextContent(
        "copy it manually",
      );
      expect(screen.queryByText("Text copied.")).not.toBeInTheDocument();
    } finally {
      if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
    }
  });
  it("prevents duplicate clicks while a clipboard write is pending", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <CopyButton
        text="original"
        label="Copy text"
        successMessage="Text copied."
      />,
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    expect(screen.getByRole("button", { name: /Copying/ })).toBeDisabled();
    await act(async () => {
      finish();
    });
    expect(screen.getByRole("button", { name: "Copy text" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Text copied.");
  });
});
