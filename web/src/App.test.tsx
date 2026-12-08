import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "./App";
import { data } from "./data";

describe("scientific dashboard interactions", () => {
  it("shows the experimental boundary and limitations on every route", () => {
    render(<App />);
    for (const page of [
      "overview",
      "results",
      "benchmark",
      "methodology",
      "about",
    ]) {
      history.replaceState(null, "", `#${page}`);
      fireEvent(window, new HashChangeEvent("hashchange"));
      expect(
        screen.getByText(/Strict accuracy includes schema compliance/),
      ).toBeVisible();
      expect(
        screen.getByRole("heading", { name: "Keep the evidence in context" }),
      ).toBeVisible();
      expect(
        screen.getByText(
          /Two responses contain uncertain copying transformations/,
        ),
      ).toBeVisible();
      expect(
        screen.getByText(/All benchmark gold answers are public/),
      ).toBeVisible();
    }
  });
  it("switches validity counts without changing their denominator", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(
      screen.getByRole("img", {
        name: "Schema-valid: 2 of 14. Invalid: 12 of 14.",
      }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "JSON syntax" }));
    expect(
      screen.getByRole("img", {
        name: "Valid JSON syntax: 5 of 14. Invalid JSON syntax: 9 of 14.",
      }),
    ).toBeVisible();
    expect(
      screen.getByText("Three syntax-valid objects fail the response schema."),
    ).toBeVisible();
  });
  it("exposes failure diagnostics and switches category measures", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /Enumeration/ }));
    expect(
      screen.getByText(/Three valid JSON objects used UTR labels/),
    ).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Measure"), "invalid");
    expect(
      screen.getByRole("img", { name: "Missense: 2 invalid out of 2" }),
    ).toBeVisible();
  });
  it("filters public tasks, preserves empty states, and resets pagination", async () => {
    const user = userEvent.setup();
    location.hash = "#benchmark";
    render(<App />);
    await user.selectOptions(screen.getByLabelText("Species"), "Zea mays");
    await user.selectOptions(screen.getByLabelText("Category"), "MISSENSE");
    await user.selectOptions(screen.getByLabelText("Partition"), "evaluation");
    expect(screen.getByRole("status")).toHaveTextContent(
      "4 of 120 public tasks",
    );
    await user.type(screen.getByRole("searchbox"), "no-such-task");
    expect(screen.getByText(/No matching tasks/)).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("0 of 120");
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByRole("status")).toHaveTextContent("120 of 120");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 12")).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Category"), "MISSENSE");
    expect(screen.getByText("Page 1 of 3")).toBeVisible();
  });
  it("opens the unchanged public question and supports closing its dialog", async () => {
    const user = userEvent.setup();
    location.hash = "#benchmark";
    render(<App />);
    await user.click(
      screen.getAllByRole("button", { name: /Inspect BE01-/ })[0],
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(data.benchmark.tasks[0].question),
    ).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Close task" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("persists a theme preference and has keyboard-operable navigation", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(
      screen.getByRole("button", { name: "Switch to dark theme" }),
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("bioeval-theme")).toBe("dark");
    const link = within(screen.getByRole("navigation")).getByRole("link", {
      name: "BioEval Results",
    });
    link.focus();
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Results, with their denominators",
      }),
    ).toBeVisible();
    expect(link).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByRole("link", { name: "Skip to content" }));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Results, with their denominators",
    );
  });
  it("downloads only the checked-in public snapshot", async () => {
    const user = userEvent.setup();
    const create = vi.fn().mockReturnValue("blob:public");
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: create,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<App />);
    await user.click(
      screen.getByRole("button", { name: "Download public data" }),
    );
    expect(create).toHaveBeenCalledWith(expect.any(Blob));
  });
});

describe("final research-facing controls", () => {
  it("copies only the selected original question and labels gold metadata separately", async () => {
    const user = userEvent.setup();
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    location.hash = "#benchmark";
    render(<App />);
    await user.click(
      screen.getAllByRole("button", { name: /Inspect BE01-/ })[0],
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Public benchmark gold metadata"),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        "The category label is excluded from the copied question.",
      ),
    ).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Copy Original Question" }),
    );
    expect(
      await within(dialog).findByText("Original question copied."),
    ).toBeVisible();
    expect(write).toHaveBeenCalledExactlyOnceWith(
      data.benchmark.tasks[0].question,
    );
  });
  it("states the frontend working directory and copies exactly the displayed commands", async () => {
    const user = userEvent.setup();
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    location.hash = "#methodology";
    const { container } = render(<App />);
    expect(screen.getByText(/Run these frontend commands/)).toHaveTextContent(
      "web/ directory",
    );
    await user.click(screen.getByRole("button", { name: "Copy Commands" }));
    expect(await screen.findByText("Frontend commands copied.")).toBeVisible();
    expect(write).toHaveBeenCalledExactlyOnceWith(
      container.querySelector("pre code")!.textContent,
    );
    expect(write).toHaveBeenCalledWith(
      "npm ci\nnpm run data:check\nnpm test\nnpm run build",
    );
  });
  it.each([
    ["Species", "Triticum aestivum", 60],
    ["Species", "Zea mays", 60],
    ["Category", "MISSENSE", 24],
    ["Partition", "evaluation", 40],
  ])("filters %s independently", async (label, value, count) => {
    const user = userEvent.setup();
    location.hash = "#benchmark";
    render(<App />);
    await user.selectOptions(
      screen.getByRole("combobox", { name: String(label) }),
      String(value),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      `${count} of 120 public tasks`,
    );
  });
  it.each([
    [data.benchmark.tasks[0].id.toLowerCase(), 1],
    ["XM_044542390.1", 60],
    ["For Triticum aestivum", 60],
  ])(
    "searches task ID, accession and original question content (%s)",
    async (query, count) => {
      const user = userEvent.setup();
      location.hash = "#benchmark";
      render(<App />);
      await user.type(screen.getByRole("searchbox"), String(query));
      expect(screen.getByRole("status")).toHaveTextContent(
        `${count} of 120 public tasks`,
      );
    },
  );
  it("identifies the prototype, audiences, public author and actual licensing status", () => {
    location.hash = "#about";
    render(<App />);
    expect(
      screen.getByText(/research prototype using public static data/),
    ).toBeVisible();
    expect(screen.getByText(/crop breeders and AI researchers/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Arshad Abbas" })).toHaveAttribute(
      "href",
      "https://github.com/arshadabbas-ai",
    );
    expect(
      screen.getByText(/No top-level software license is declared/),
    ).toBeVisible();
  });
});

it("contains forward and reverse Tab focus at the dialog boundaries", async () => {
  const user = userEvent.setup();
  location.hash = "#benchmark";
  render(<App />);
  await user.click(screen.getAllByRole("button", { name: /Inspect BE01-/ })[0]);
  const dialog = screen.getByRole("dialog");
  const close = within(dialog).getByRole("button", { name: "Close task" });
  const question = within(dialog).getByRole("region", {
    name: "Original question text",
  });
  close.focus();
  fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
  expect(question).toHaveFocus();
  fireEvent.keyDown(question, { key: "Tab" });
  expect(close).toHaveFocus();
});
