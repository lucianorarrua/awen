#!/usr/bin/env node
import { main } from "./main.ts";

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  // Whoever was reading, such as `head`, has seen enough.
  if (error.code === "EPIPE") process.exit(0);
  process.stderr.write(`awen could not finish: ${error.message}\n`);
  process.exit(1);
});

process.exitCode = await main(process.argv.slice(2), process);
