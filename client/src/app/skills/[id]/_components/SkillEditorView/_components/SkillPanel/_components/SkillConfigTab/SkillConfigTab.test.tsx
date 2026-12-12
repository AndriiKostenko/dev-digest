import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/skills.json";
import { mockFetch, type RouteResult } from "@/test/fetch-mock";
import { ToastProvider, notify } from "@/lib/toast";
import { SkillConfigTab } from "./SkillConfigTab";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SKILL: Skill = {
  id: "sk1",
  name: "layering-rules",
  description: "Check module boundaries.",
  type: "rubric",
  source: "manual",
  body: "# Rule",
  enabled: true,
  version: 2,
};

function setup(put: (body: unknown) => RouteResult) {
  const api = mockFetch({ "PUT /skills/sk1": put });
  const onDirtyChange = vi.fn();
  // Mirrors lib/providers.tsx: every failed mutation raises an error toast.
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({ onError: (err) => notify.error(err.message) }),
  });
  // The view mounts the tab with key={skill.id}; `openSkill` re-renders it for another skill.
  const tree = (skill: Skill) => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
        <ToastProvider>
          <SkillConfigTab key={skill.id} skill={skill} onDirtyChange={onDirtyChange} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(tree(SKILL));
  return { api, onDirtyChange, openSkill: (skill: Skill) => rerender(tree(skill)) };
}

const save = () => screen.getByRole("button", { name: "Save skill" });

describe("SkillConfigTab", () => {
  it("warns that an imported skill holds someone else's instructions, and only for imported skills", () => {
    const { openSkill } = setup(() => ({ body: SKILL }));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    openSkill({ ...SKILL, id: "sk2", source: "imported_file" });
    expect(screen.getByRole("note")).toHaveTextContent("Imported from a file: someone else's instructions.");
  });

  it("shows the skill in the form, saves a changed body and shows the new version", async () => {
    const { api, onDirtyChange } = setup((body) => ({ body: { ...SKILL, ...(body as object), version: 3 } }));
    expect(screen.getByLabelText("Name")).toHaveValue("layering-rules");
    expect(screen.getByLabelText("Description")).toHaveValue("Check module boundaries.");
    expect(screen.getByDisplayValue("# Rule")).toBeInTheDocument();
    expect(screen.getByText("Saving a changed body creates a new immutable version.")).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue("# Rule"), { target: { value: "# Rule v3" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(save());

    await waitFor(() =>
      expect(api.writes()).toEqual([
        {
          method: "PUT",
          path: "/skills/sk1",
          body: { name: "layering-rules", description: "Check module boundaries.", type: "rubric", body: "# Rule v3" },
        },
      ]),
    );
    expect(await screen.findByText("Skill saved (v3).")).toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByDisplayValue("# Rule v3")).toBeInTheDocument();
  });

  it("disables Save and sends nothing while a field is invalid, and reports dirty clearing on revert", () => {
    const { api, onDirtyChange } = setup(() => ({ body: SKILL }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  " } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(save()).toBeDisabled();
    fireEvent.click(save());
    expect(api.writes()).toEqual([]);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "layering-rules" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(save()).toBeEnabled();
  });

  it("keeps edits typed while a save is in flight and still reports them as unsaved", async () => {
    let respond: (r: { body: unknown }) => void = () => {};
    const { api, onDirtyChange } = setup(() => new Promise((resolve) => (respond = resolve)));
    fireEvent.change(screen.getByDisplayValue("# Rule"), { target: { value: "# Rule v3" } });
    fireEvent.click(save());
    await waitFor(() => expect(api.writes()).toHaveLength(1));

    // The PUT is pending; the user keeps typing.
    fireEvent.change(screen.getByDisplayValue("# Rule v3"), { target: { value: "# Rule v3 more" } });
    respond({ body: { ...SKILL, body: "# Rule v3", version: 3 } });

    expect(await screen.findByText("Skill saved (v3).")).toBeInTheDocument();
    expect(screen.getByDisplayValue("# Rule v3 more")).toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    // Reverting to the saved body clears dirty against the new baseline.
    fireEvent.change(screen.getByDisplayValue("# Rule v3 more"), { target: { value: "# Rule v3" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("does not report dirty state when a save resolves after another skill was opened", async () => {
    let respond: (r: { body: unknown }) => void = () => {};
    const { api, onDirtyChange, openSkill } = setup(() => new Promise((resolve) => (respond = resolve)));
    fireEvent.change(screen.getByDisplayValue("# Rule"), { target: { value: "# Rule v3" } });
    fireEvent.click(save());
    await waitFor(() => expect(api.writes()).toHaveLength(1));

    // The user discards and opens skill B while A's PUT is pending, then edits B.
    openSkill({ ...SKILL, id: "sk2", name: "naming-rules", body: "# Naming" });
    fireEvent.change(screen.getByDisplayValue("# Naming"), { target: { value: "# Naming v2" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    const callsBefore = onDirtyChange.mock.calls.length;

    respond({ body: { ...SKILL, body: "# Rule v3", version: 3 } });

    expect(await screen.findByText("Skill saved (v3).")).toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenCalledTimes(callsBefore);
    expect(screen.getByDisplayValue("# Naming v2")).toBeInTheDocument();
  });

  it("keeps the edited values and shows the error inline when saving fails", async () => {
    const { onDirtyChange } = setup(() => ({ status: 500, body: { error: { message: "Save failed" } } }));
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Check layers." } });
    fireEvent.click(save());

    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
    expect(screen.getByLabelText("Description")).toHaveValue("Check layers.");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(save()).toBeEnabled();
  });
});
