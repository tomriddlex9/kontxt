import { it, expect } from "vitest";
import { safeRoute, safeSpanAttributes } from "./trace-safety";
it("drops query strings and dynamic identifiers from trace routes", () =>
  expect(
    safeRoute(
      "/v1/contexts/ctx_private/versions/1.2.0/describe?q=raw+question",
    ),
  ).toBe("/v1/contexts/{id}/versions/{id}/describe"));
it("exports only safe trace fields", () =>
  expect(
    safeSpanAttributes({
      "http.route": "/api/ask?q=private",
      authorization: "secret",
      cookie: "secret",
      question: "private",
      "url.full": "http://host/ask?q=private",
      "exception.message": "private",
      "http.response.status_code": 200,
    }),
  ).toEqual({ "http.route": "/api/ask", "http.response.status_code": 200 }));
