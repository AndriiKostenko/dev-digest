import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SpecFile } from "@devdigest/shared";
import contextMessages from "../../../../messages/en/context.json";
import { ContextAttachList, type ContextAttachListProps } from "./ContextAttachList";

vi.mock("@/lib/hooks/project-context", () => ({
  useContextDocument: (_repoId: string, path: string | null) => ({
    isLoading: false,
    isError: false,
    data: path ? { content: `# Heading of ${path}` } : undefined,
    refetch: vi.fn(),
  }),
}));

afterEach(cleanup);

const DOCS: SpecFile[] = [
  { path: "docs/architecture.md", type: "docs", tokens: 1200, too_large: false, size: 4800 },
  { path: "specs/api.md", type: "specs", tokens: 300, too_large: false, size: 1200 },
  { path: "insights/huge.md", type: "insights", tokens: null, too_large: true, size: 204_800 },
  { path: "docs/Readme.md", type: "docs", tokens: 50, too_large: false, size: 200 },
];

function setup(over: Partial<ContextAttachListProps> = {}) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
      <ContextAttachList
        repoId="r1"
        docs={DOCS}
        paths={["specs/api.md", "docs/architecture.md"]}
        onChange={onChange}
        saving={false}
        unavailable={false}
        variant="agent"
        {...over}
      />
    </NextIntlClientProvider>,
  );
  return onChange;
}

const rowPaths = () => screen.getAllByTestId("context-attach-row").map((r) => r.getAttribute("data-path"));
const row = (path: string) => screen.getAllByTestId("context-attach-row").find((r) => r.getAttribute("data-path") === path)!;

describe("ContextAttachList", () => {
  it("lists attached documents first with handle, checkbox, path, type badge, counts and token total", () => {
    setup();
    expect(rowPaths()).toEqual(["specs/api.md", "docs/architecture.md", "insights/huge.md", "docs/Readme.md"]);
    expect(screen.getByText("2 of 4 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 1,500 tokens")).toBeInTheDocument();
    const api = row("specs/api.md");
    expect(within(api).getByRole("button", { name: /Reorder specs\/api\.md/ })).toBeInTheDocument();
    expect(within(api).getByRole("checkbox", { name: "specs/api.md" })).toHaveAttribute("aria-checked", "true");
    expect(within(api).getByText("specs")).toBeInTheDocument();
    expect(within(api).getByText("#1")).toBeInTheDocument();
    expect(within(api).getByRole("button", { name: "Preview specs/api.md" })).toBeInTheDocument();
    expect(within(row("docs/Readme.md")).queryByRole("button", { name: /Reorder/ })).not.toBeInTheDocument();
  });

  it("attaches at the end and detaches through the checkbox", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "docs/Readme.md" }));
    expect(onChange).toHaveBeenLastCalledWith(["specs/api.md", "docs/architecture.md", "docs/Readme.md"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "specs/api.md" }));
    expect(onChange).toHaveBeenLastCalledWith(["docs/architecture.md"]);
  });

  it("reorders with Arrow keys on the drag handle and with drag and drop", () => {
    const onChange = setup();
    const handle = screen.getByRole("button", { name: /Reorder specs\/api\.md/ });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith(["docs/architecture.md", "specs/api.md"]);
    expect(screen.getByText("specs/api.md moved to position 2.")).toBeInTheDocument();

    const dataTransfer = { setData: vi.fn(), getData: vi.fn(), effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(row("docs/architecture.md"), { dataTransfer });
    fireEvent.dragOver(row("specs/api.md"), { dataTransfer });
    fireEvent.drop(row("specs/api.md"), { dataTransfer });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(["docs/architecture.md", "specs/api.md"]);
  });

  it("filters by path case-insensitively", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Filter documents…"), { target: { value: "README" } });
    expect(rowPaths()).toEqual(["docs/Readme.md"]);
    fireEvent.change(screen.getByLabelText("Filter documents…"), { target: { value: "nothing" } });
    expect(screen.getByText("No documents match the filter.")).toBeInTheDocument();
  });

  it("previews a document's rendered Markdown", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/architecture.md" }));
    expect(screen.getByRole("heading", { name: "Heading of docs/architecture.md" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview docs/architecture.md" })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows a too-large document with its size and a disabled checkbox", () => {
    const onChange = setup();
    const big = row("insights/huge.md");
    expect(within(big).getByText("too large · 200 KB")).toBeInTheDocument();
    const box = within(big).getByRole("checkbox", { name: "insights/huge.md" });
    expect(box).toBeDisabled();
    fireEvent.click(box);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("marks an attached path missing from the repo and detaches it", () => {
    const onChange = setup({ paths: ["gone/old.md", "specs/api.md"] });
    const gone = row("gone/old.md");
    expect(within(gone).getByText("not found in this repo")).toBeInTheDocument();
    expect(within(gone).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("≈ 300 tokens")).toBeInTheDocument();
    fireEvent.click(within(gone).getByRole("button", { name: "Detach gone/old.md" }));
    expect(onChange).toHaveBeenLastCalledWith(["specs/api.md"]);
  });

  it("shows saved paths read-only and saves nothing while documents are unavailable", () => {
    const onChange = setup({ docs: [], unavailable: true });
    expect(screen.getByRole("status")).toHaveTextContent("Documents are unavailable");
    expect(screen.getByText("2 attached")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Attached" })).toHaveTextContent("specs/api.mddocs/architecture.md");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows only the attached count and name, folder, tokens and an eye button per row in the skill variant", () => {
    setup({ variant: "skill", paths: ["specs/api.md", "gone/old.md"] });
    expect(screen.getByText("2 attached")).toBeInTheDocument();
    expect(screen.queryByTestId("context-attach-tokens")).not.toBeInTheDocument();

    const api = row("specs/api.md");
    expect(within(api).getByRole("button", { name: /Reorder specs\/api\.md/ })).toBeInTheDocument();
    expect(within(api).getByRole("checkbox", { name: "api.md" })).toHaveAttribute("aria-checked", "true");
    expect(within(api).getByText("specs")).toBeInTheDocument();
    expect(within(api).getByText("300 tokens")).toBeInTheDocument();
    expect(within(api).queryByText("#1")).not.toBeInTheDocument();
    // The folder is the only "specs" text: no type badge.
    expect(within(api).getAllByText("specs")).toHaveLength(1);
    const eye = within(api).getByRole("button", { name: "Preview specs/api.md" });
    expect(eye).toHaveAttribute("aria-expanded", "false");
    expect(eye).not.toHaveTextContent(/\S/);
    fireEvent.click(eye);
    expect(eye).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Heading of specs/api.md" })).toBeInTheDocument();

    const gone = row("gone/old.md");
    expect(within(gone).getByText("not found in this repo")).toBeInTheDocument();
    expect(within(gone).getByRole("button", { name: "Detach gone/old.md" })).toBeInTheDocument();
  });
});
