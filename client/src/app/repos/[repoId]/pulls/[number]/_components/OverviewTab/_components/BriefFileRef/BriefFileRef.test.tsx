import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { BriefFileRef, type BriefFileRefProps } from "./BriefFileRef";

const CHANGED = new Set(["src/middleware/ratelimit.ts"]);

function renderRef(props: Partial<BriefFileRefProps> = {}) {
  const onOpenFile = vi.fn();
  render(
    <BriefFileRef
      path="src/middleware/ratelimit.ts"
      changedFiles={CHANGED}
      repoFullName="acme/api"
      headSha="abc1234"
      onOpenFile={onOpenFile}
      {...props}
    />,
  );
  return onOpenFile;
}

afterEach(cleanup);

describe("BriefFileRef", () => {
  it("AC-20/AC-26: a changed file is a native button that Tab reaches and that opens the file", () => {
    const onOpenFile = renderRef({ line: 12 });
    const button = screen.getByRole("button", { name: "src/middleware/ratelimit.ts:12" });
    expect(button).toHaveAttribute("type", "button");
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onOpenFile).toHaveBeenCalledWith("src/middleware/ratelimit.ts");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("AC-24/AC-26: a non-changed file links to GitHub at the head SHA and line, in a new tab", () => {
    const onOpenFile = renderRef({ path: "src/api/public/webhooks.ts", line: 5 });
    const link = screen.getByRole("link", { name: "src/api/public/webhooks.ts:5" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/blob/abc1234/src/api/public/webhooks.ts#L5");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    link.focus();
    expect(link).toHaveFocus();
    expect(onOpenFile).not.toHaveBeenCalled();
  });

  it("AC-25: a non-changed file is plain text when the repository is not loaded", () => {
    renderRef({ path: "src/api/public/webhooks.ts", repoFullName: null });
    expect(screen.getByText("src/api/public/webhooks.ts")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
