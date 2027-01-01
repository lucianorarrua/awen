import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync } from "node:fs";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { availableParallelism, setPriority } from "node:os";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import type { Environment } from "./opus.ts";
import { Refusal } from "./ports.ts";

type Server = {
  program: string;
  args(port: number): string[] | Promise<string[]>;
  /** What answers once it is ready. */
  ready: string;
  env: Environment;
  log: string;
  /** How a person knows it. */
  name: string;
  /** How long it may take to answer, in milliseconds. By default, whatever it takes. */
  timeLimit?: number;
};

/** How many threads a model is told to use: half of those of the laptop, which are its cores. */
export const threads = (): number => Math.max(Math.floor(availableParallelism() / 2), 1);

/** Starts a program that runs a model, in a way that leaves the laptop usable. What it says goes to a log, a new one unless told to go on with it. */
export function startModel(program: string, args: string[], env: Environment, log: string, { goOn = false } = {}): ChildProcess {
  const output = openSync(log, goOn ? "a" : "w");
  // Waiting threads sleep instead of spinning.
  const child = spawn(program, args, { env: { OMP_WAIT_POLICY: "passive", ...env }, stdio: ["ignore", output, output] });
  closeSync(output);
  if (child.pid) setPriority(child.pid, 10);
  return child;
}

/** Whether a process is still there, whoever it belongs to. */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A model's own server on this computer, which starts the first time it is needed. */
export function localServer({ program, args, ready, env, log, name, timeLimit }: Server) {
  let url: Promise<string> | undefined;
  let child: ChildProcess | undefined;

  async function start(): Promise<string> {
    const port = await freePort();
    child = startModel(program, await args(port), env, log);
    let failed: Error | undefined;
    child.on("error", (error) => (failed = error));
    await Promise.race([once(child, "spawn"), once(child, "error")]).catch(() => {});
    const address = `http://127.0.0.1:${port}`;
    for (const started = Date.now(); Date.now() - started < 180_000; await sleep(50)) {
      if (failed || child.exitCode !== null || child.signalCode !== null) break;
      if (await fetch(`${address}${ready}`).then((response) => response.ok, () => false)) return address;
    }
    throw new Refusal(`${name} did not start. What it said is in ${log}.`);
  }

  return {
    async post(path: string, body: unknown): Promise<{ ok: boolean; content: Buffer }> {
      const address = await (url ??= start());
      const response = await post(`${address}${path}`, body, timeLimit).catch(() => undefined);
      if (!response) throw new Refusal(`${name} stopped. What it said is in ${log}. Run the same command again to continue.`);
      return response;
    },
    /** Safe to call more than once. */
    stop(): void {
      child?.kill("SIGKILL");
      child = undefined;
      url = undefined;
    },
  };
}

/** Without a limit it waits however long it takes, which `fetch` does not: a long sentence with the full decoder is minutes of work. */
function post(url: string, body: unknown, timeLimit?: number): Promise<{ ok: boolean; content: Buffer }> {
  return new Promise((resolve, reject) => {
    const signal = timeLimit === undefined ? undefined : AbortSignal.timeout(timeLimit);
    const sent = request(url, { method: "POST", headers: { "content-type": "application/json" }, signal }, (answer) => {
      buffer(answer).then((content) => resolve({ ok: answer.statusCode === 200, content }), reject);
    });
    sent.on("error", reject);
    sent.end(JSON.stringify(body));
  });
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}
