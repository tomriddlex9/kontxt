import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect } from "vitest";
import { OneTimeSecret } from "./one-time-secret";
import type { ClientSecretGrant } from "@/lib/contracts/models";
const fixture: ClientSecretGrant = {
  client: {
    id: "client_fixture",
    name: "Fixture app",
    kind: "app",
    domains: ["HR"],
    contextIds: ["ctx_wfa"],
    employeeIds: ["E1042"],
    rateLimitPerSecond: 20,
    active: true,
    grantVersion: 1,
    createdAt: "2026-12-02T00:00:00Z",
    syncStatus: "synced",
  },
  clientSecret: "synthetic-one-time-secret",
};
it("masks a new secret and removes it from the document when closed", async () => {
  function Harness() {
    const [grant, setGrant] = useState<ClientSecretGrant | undefined>(fixture);
    return <OneTimeSecret grant={grant} onClose={() => setGrant(undefined)} />;
  }
  render(<Harness />);
  expect(screen.getByLabelText("Client secret")).toHaveAttribute(
    "type",
    "password",
  );
  await userEvent.click(screen.getByRole("button", { name: "Show secret" }));
  expect(screen.getByLabelText("Client secret")).toHaveAttribute(
    "type",
    "text",
  );
  await userEvent.click(screen.getByRole("button", { name: "I've saved it" }));
  expect(screen.queryByLabelText("Client secret")).not.toBeInTheDocument();
  expect(document.documentElement.outerHTML).not.toContain(
    fixture.clientSecret,
  );
});
