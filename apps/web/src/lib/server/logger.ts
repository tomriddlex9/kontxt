import "server-only";
import pino from "pino";
export const logger = pino({
  name: "web",
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "web", environment: process.env.NODE_ENV },
  redact: [
    "authorization",
    "cookie",
    "password",
    "token",
    "question",
    "facts",
    "inputs",
    "session_token",
    "access_token",
  ],
});
