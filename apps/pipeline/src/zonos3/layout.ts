import { join } from "node:path";

/** Where each part of the installed model is, inside the data folder. */
export function layout(dataFolder: string) {
  const folder = join(dataFolder, "zonos3");
  return {
    folder,
    models: join(folder, "models"),
    source: join(folder, "source"),
    build: join(folder, "build"),
    server: join(folder, "build", "zonos3-server"),
    /** What lets the server notice skipped or made up words and go back. */
    alignmentHeads: join(folder, "source", "assets", "laci_heads", "zonos3_mini_heads.json"),
    serverLog: join(folder, "server.log"),
    buildLog: join(folder, "build.log"),
  };
}
