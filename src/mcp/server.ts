import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { CanvasFileStore, resolveBoardPath } from "./canvasFileStore.js";
import { resolveBoardPaths } from './boardSources.js';
import { buildServer } from "./serverFactory.js";

const store = new CanvasFileStore(resolveBoardPath());

async function main() {
  console.error(`sovern-mindmap-server: graph backend: ${store.path}`);
  if (!store.exists()) {
    console.error(
      "sovern-mindmap-server: board file not found — reads return an empty graph; " +
        "the first mutation will create it"
    );
  }
  const boards = resolveBoardPaths().paths;
  serveStdio(() => buildServer(store, boards), { onerror: (e) => console.error("sovern-mindmap-server:", e) });
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
