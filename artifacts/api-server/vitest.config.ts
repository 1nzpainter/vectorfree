import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Run tests in Node environment (no browser)
    environment: "node",
    // Increase timeout: Potrace tracing can take a few seconds per layer
    testTimeout: 30_000,
    // Collect coverage from the route file only
    coverage: {
      include: ["src/routes/vectorize.ts"],
    },
  },
});
