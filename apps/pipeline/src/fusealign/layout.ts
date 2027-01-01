import { join } from "node:path";

/** Where each part of the installed aligner is, inside the data folder. */
export function layout(dataFolder: string) {
  const folder = join(dataFolder, "fusealign");
  return {
    folder,
    models: join(folder, "models"),
    source: join(folder, "source"),
    build: join(folder, "build"),
    program: join(folder, "build", "fusealign-cli"),
    /** What one run gives the program and gets back. */
    exchange: join(folder, `run-${process.pid}`),
    log: join(folder, "aligner.log"),
    buildLog: join(folder, "build.log"),
  };
}
