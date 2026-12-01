import { setupWorker } from "msw/browser";
import { resourceHandlers } from "./handlers/resources";
export const worker = setupWorker(...resourceHandlers);
