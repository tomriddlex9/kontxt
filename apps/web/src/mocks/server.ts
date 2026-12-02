import { setupServer } from "msw/node";
import { fixtureServiceHandlers } from "./fixture-service";
export const server = setupServer(...fixtureServiceHandlers);
