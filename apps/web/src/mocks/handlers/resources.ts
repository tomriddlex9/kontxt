import { http, HttpResponse } from "msw";
import seed from "../fixtures/demo.json";
export const resourceHandlers = [
  http.get("/api/bootstrap", () =>
    HttpResponse.json({
      contexts: seed.contexts,
      kps: seed.kps,
      dataProducts: seed.dataProducts,
      glossary: seed.glossary,
      employees: seed.employees,
      inbox: seed.inbox,
      runs: seed.runs,
      user: {
        id: "user_test",
        name: "Test owner",
        email: "owner@example.test",
        employeeId: "E1042",
        roles: ["context_owner"],
        domains: ["HR"],
        mustChangePassword: false,
      },
    }),
  ),
  http.get("/api/contexts", () => HttpResponse.json(seed.contexts)),
  http.get("/api/knowledge", () => HttpResponse.json(seed.kps)),
  http.get("/api/runs/unknown", () =>
    HttpResponse.json(
      { code: "not_found", message: "This run does not exist." },
      { status: 404 },
    ),
  ),
];
