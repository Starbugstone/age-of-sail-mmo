// Execute the actual workspace TypeScript with its @shared alias for offline replay tools.
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
const frontend = new URL("../../frontend/", import.meta.url);
const require = createRequire(new URL("package.json", frontend));
export async function loadSchedule(entry = "/packages/wildlife/src/index.ts") {
  const { createServer } = await import(
    pathToFileURL(require.resolve("vite")).href
  );
  const server = await createServer({
    root: fileURLToPath(frontend),
    configFile: false,
    logLevel: "error",
    resolve: {
      alias: { "@shared": fileURLToPath(new URL("../shared/", frontend)) },
    },
    server: { middlewareMode: true, hmr: false },
  });
  try {
    return await server.ssrLoadModule(entry);
  } finally {
    await server.close();
  }
}
