import { setupWorker } from "msw/browser";
import { http, passthrough } from "msw";
// SSR and browser mutations share the Node fixture service authority.
export const worker = setupWorker(http.all("/api/*", () => passthrough()));
