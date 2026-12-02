import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { SourceForm } from "./source-form";
import { sourceScopeExamples } from "@/test/source-v2";
import { sourceKinds } from "./source-labels";

describe("source metadata registration", () => {
  it("offers every canonical source family, submits metadata and never requests credentials", async () => {
    const save = vi.fn();
    const user = userEvent.setup();
    render(
      <SourceForm
        options={sourceScopeExamples}
        currentUserId="usr_data"
        onSave={save}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByLabelText("Source name")).toHaveValue("New data source");
    expect(
      screen.getByLabelText("Source type").querySelectorAll("option"),
    ).toHaveLength(sourceKinds.length);
    expect(
      screen.queryByLabelText(/password|token|secret|connection string/i),
    ).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Source name"));
    await user.type(screen.getByLabelText("Source name"), "Expense warehouse");
    await user.selectOptions(
      screen.getByLabelText("Source type"),
      "databricks",
    );
    await user.click(screen.getByRole("button", { name: "Register source" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        schemaVersion: "2",
        name: "Expense warehouse",
        kind: "databricks",
        scope: sourceScopeExamples[0].scope,
        ownerId: "usr_data",
        configuration: {},
      }),
    );
  });
  it("restricts owners to the selected authorized scope and omits scopes without create rights", async () => {
    const options = [
      ...sourceScopeExamples,
      {
        ...sourceScopeExamples[0],
        scope: {
          ...sourceScopeExamples[0].scope,
          businessUnitId: "bu_finance",
        },
        businessUnitName: "Finance",
        owners: [{ id: "usr_finance", name: "Finance owner" }],
      },
      {
        ...sourceScopeExamples[0],
        scope: { ...sourceScopeExamples[0].scope, businessUnitId: "bu_denied" },
        businessUnitName: "Not authorized",
        canCreate: false,
      },
    ];
    const save = vi.fn();
    render(
      <SourceForm
        options={options}
        currentUserId="usr_data"
        onSave={save}
        onCancel={() => {}}
      />,
    );
    expect(
      screen.queryByRole("option", { name: /Not authorized/ }),
    ).not.toBeInTheDocument();
    const scopeSelect = screen.getByLabelText("Scope");
    const nextValue = scopeSelect.querySelectorAll("option")[1].value;
    fireEvent.change(scopeSelect, { target: { value: nextValue } });
    expect(screen.getByLabelText("Data owner")).toHaveValue("usr_finance");
    expect(
      screen.queryByRole("option", { name: "Data owner" }),
    ).not.toBeInTheDocument();
    fireEvent.submit(
      screen.getByRole("button", { name: "Register source" }).closest("form")!,
    );
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerId: "usr_finance",
          scope: options[1].scope,
        }),
      ),
    );
  });
  it("keeps failed registration visible and provides no fake success", async () => {
    const save = vi.fn();
    render(
      <SourceForm
        options={sourceScopeExamples}
        currentUserId="usr_data"
        error={new Error("Source registration is unavailable. Retry later.")}
        onSave={save}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Source registration is unavailable",
    );
    fireEvent.change(screen.getByLabelText("Source name"), {
      target: { value: "" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Register source" }).closest("form")!,
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Source name")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(save).not.toHaveBeenCalled();
  });
});
