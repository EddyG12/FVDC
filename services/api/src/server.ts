import { startServer } from "./start.js";

try {
  await startServer();
} catch {
  process.exitCode = 1;
}
