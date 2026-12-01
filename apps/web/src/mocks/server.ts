import { setupServer } from "msw/node";
import { resourceHandlers } from "./handlers/resources";
export const server = setupServer(...resourceHandlers);
