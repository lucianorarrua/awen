import { join } from "node:path";

/** Where each part of the installed transcriber is, inside the data folder. */
export function layout(dataFolder: string) {
  const folder = join(dataFolder, "parakeet");
  return {
    folder,
    models: join(folder, "models"),
    source: join(folder, "source"),
    build: join(folder, "build"),
    server: join(folder, "build", "bin", "audiocpp_server"),
    /** Which models the server loads, written before it starts. */
    serverConfig: join(folder, "server.json"),
    serverLog: join(folder, "server.log"),
    buildLog: join(folder, "build.log"),
  };
}
