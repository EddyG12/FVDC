import { startServer } from "./start.js";

try {
  await startServer();
} catch (error) {
  console.error("FVDC API failed to start:", error);
  process.exitCode = 1;
}
