import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths work for both https://<user>.github.io/ and https://<user>.github.io/<repo>/.
  base: "./",
  define: {
    BUILD_ID: JSON.stringify((process.env.GITHUB_SHA ?? "dev").slice(0, 7)),
  },
});
