import { constants } from "node:os";

const STOPS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Cleans up once the work ends, also when it fails or the program is stopped in the middle of it. */
export async function cleaningUp<Result>(cleanUp: () => void, work: () => Promise<Result>): Promise<Result> {
  // Being stopped does not reach the end of this function, and by default it does not even count as an exit.
  const stop = (signal: (typeof STOPS)[number]) => process.exit(128 + constants.signals[signal]);
  process.once("exit", cleanUp);
  for (const signal of STOPS) process.once(signal, stop);
  try {
    return await work();
  } finally {
    cleanUp();
    process.off("exit", cleanUp);
    for (const signal of STOPS) process.off(signal, stop);
  }
}
