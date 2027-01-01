#!/usr/bin/env node
import { main } from "./main.ts";

const args = process.argv.slice(2);

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  // Whoever was reading, such as `head`, has seen enough. A package still has to be finished.
  if (error.code === "EPIPE") {
    if (args.includes("generate")) return;
    process.exit(0);
  }
  process.stderr.write(`awen could not finish: ${error.message}\n`);
  process.exit(1);
});

// The same may happen to what it complains about, and there is nowhere left to say so.
process.stderr.on("error", () => {});

process.exitCode = await main(args, process);
