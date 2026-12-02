import { getResponse } from "msw";
import { fixtureServiceHandlers } from "./fixture-service";
/** Next owns its fetch wrapper; resolve its synthetic upstream through the same MSW handlers directly. */
export async function fixtureFetch(
  input: string,
  init?: RequestInit,
): Promise<Response> {
  const response = await getResponse(
    fixtureServiceHandlers,
    new Request(input, init),
  );
  if (!response)
    throw new Error(
      "No MSW fixture handles this request. Integrated services are required for this scenario.",
    );
  return response;
}
