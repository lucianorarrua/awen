import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { access, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { Refusal } from "../ports.ts";
import type { Environment } from "../opus.ts";
import { layout } from "./layout.ts";
import type { Release, ReleaseFile } from "./release.ts";

/** The oldest cargo that builds the server. */
const CARGO = [1, 88] as const;

type Out = Writable & { isTTY?: boolean };

/** Gets the model from where it is published, builds its server, and checks that everything is whole. */
export async function setup(dataFolder: string, release: Release, { fullDecoder }: { fullDecoder: boolean }, env: Environment, stdout: Out): Promise<number> {
  const paths = layout(dataFolder);
  const tools = await findTools(env);
  const files = release.files.filter(({ decoder }) => !decoder || fullDecoder);
  // The full decoder is only downloaded when asked for, but one that is already there is checked with the rest.
  const there: ReleaseFile[] = [];
  for (const file of release.files) if (!files.includes(file) && (await exists(join(paths.models, file.path)))) there.push(file);

  await mkdir(paths.models, { recursive: true });
  for (const file of files) await get(release.filesAt + file.path, join(paths.models, file.path), file, stdout);

  const built = join(paths.build, "commit");
  if ((await readFile(built, "utf8").catch(() => "")) !== release.commit || !(await exists(paths.server))) {
    stdout.write("Getting the source of the voice server.\n");
    await mkdir(paths.source, { recursive: true });
    const git = (...args: string[]) => runLogged("git", ["-C", paths.source, ...args], env, paths.buildLog);
    await writeFile(paths.buildLog, "");
    await git("init", "--quiet");
    await git("fetch", "--depth", "1", release.repository, release.commit);
    await git("checkout", "--force", release.commit);
    await git("submodule", "update", "--init", "--depth", "1", "--force", "--", ...release.submodules);

    stdout.write("Building the voice server. This takes several minutes.\n");
    const cmake = (...args: string[]) => runLogged(tools.cmake[0]!, [...tools.cmake.slice(1), ...args], env, paths.buildLog);
    await cmake("-S", join(paths.source, "servers", "ggml"), "-B", paths.build, "-DCMAKE_BUILD_TYPE=Release", "-DBUILD_TESTING=OFF", `-DCARGO=${tools.cargo}`);
    await cmake("--build", paths.build, "--target", "zonos3-server", "--parallel", `${Math.max(Math.floor(cpus().length / 3), 1)}`);
    if (!(await exists(paths.server))) throw new Refusal(`The build did not make the voice server. See ${paths.buildLog}.`);
    await writeFile(built, release.commit);
  }
  if (!(await exists(paths.alignmentHeads))) throw new Refusal(`The source is not complete: ${paths.alignmentHeads} is missing. Delete ${paths.source} and run setup again.`);

  for (const file of there) {
    if (await isWhole(join(paths.models, file.path), file.size, file.sha256)) files.push(file);
    else throw new Refusal(`The full decoder is damaged, and the rest is complete. To download it again (${megabytes(file.size)}), run: awen setup --full-decoder`);
  }

  const size = files.reduce((sum, file) => sum + file.size, 0);
  stdout.write(`The voice model is set up in ${paths.folder}: ${files.length} files, ${megabytes(size)}, all complete, and the server.\n`);
  return 0;
}

/** Fails at once, naming everything that is missing, before downloading anything. */
async function findTools(env: Environment): Promise<{ cargo: string; cmake: string[] }> {
  const folders = (env.PATH ?? "").split(delimiter).filter(Boolean);
  const find = async (name: string, more: string[] = []) => {
    for (const folder of [...folders, ...more]) if (await exists(join(folder, name))) return join(folder, name);
    return undefined;
  };
  const cargo = await find("cargo", env.HOME ? [join(env.HOME, ".cargo", "bin")] : []);
  const version = cargo && (await cargoVersion(cargo, env));
  const [cmake, uvx] = [await find("cmake"), await find("uvx")];
  const missing = [
    !(await find("git")) && "git",
    !(await find("c++")) && "a C++ compiler (on Ubuntu: sudo apt install build-essential)",
    !(version && version.recent) && `Rust's cargo, ${CARGO.join(".")} or later (https://rustup.rs)${version ? `, because ${cargo} ${version.said}` : ""}`,
    !cmake && !uvx && "cmake (or uv, which can provide it: https://docs.astral.sh/uv)",
    !(await find("ffmpeg")) && "ffmpeg",
  ].filter(Boolean);
  if (missing.length) throw new Refusal(`Setting up the voice needs these first: ${missing.join("; ")}.`);
  return { cargo: cargo!, cmake: cmake ? [cmake] : [uvx!, "--from", "cmake", "cmake"] };
}

async function cargoVersion(cargo: string, env: Environment): Promise<{ recent: boolean; said: string }> {
  const { stdout } = await promisify(execFile)(cargo, ["--version"], { env }).catch(() => ({ stdout: "" }));
  const [, version, major, minor] = /^cargo ((\d+)\.(\d+)\S*)/.exec(stdout) ?? [];
  if (!version) return { recent: false, said: "does not say its version" };
  const recent = Number(major) > CARGO[0] || (Number(major) === CARGO[0] && Number(minor) >= CARGO[1]);
  return { recent, said: `is ${version}` };
}

/** Downloads a file unless it is already whole. What was downloaded before an interruption is kept. */
async function get(url: string, path: string, { size, sha256, path: name }: ReleaseFile, stdout: Out): Promise<void> {
  if (await isWhole(path, size, sha256)) return;
  await mkdir(dirname(path), { recursive: true });
  const part = `${path}.part`;
  let done = (await stat(part).then((found) => found.size, () => 0)) as number;
  if (done >= size && !(await isWhole(part, size, sha256))) done = 0;
  if (done < size) {
    stdout.write(`Downloading ${name} (${megabytes(size)}).\n`);
    const response = await fetch(url, done ? { headers: { range: `bytes=${done}-` } } : {}).catch((error: Error) => {
      throw new Refusal(`${name} could not be downloaded: ${(error.cause as Error | undefined)?.message ?? error.message}. Run setup again to continue.`);
    });
    if (!response.ok || !response.body) throw new Refusal(`${name} could not be downloaded: the server answered ${response.status}.`);
    // A server that ignores the range sends the whole file again.
    if (response.status !== 206) done = 0;
    const file = await open(part, done ? "a" : "w");
    let shown = 0;
    async function* counted(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
      for await (const chunk of body) {
        done += chunk.length;
        const percent = Math.floor((done / size) * 100);
        if (stdout.isTTY && percent > shown) stdout.write(`\r  ${(shown = percent)}%`);
        yield chunk;
      }
    }
    try {
      await pipeline(counted(response.body), file.createWriteStream());
    } catch (error) {
      throw new Refusal(`The download of ${name} was interrupted: ${(error as Error).message}. Run setup again to continue.`);
    }
    if (stdout.isTTY) stdout.write("\n");
  }
  if (!(await isWhole(part, size, sha256))) {
    // Kept when it is only short, so that the next run continues it.
    if ((await stat(part)).size >= size) await rm(part);
    throw new Refusal(`${name} did not arrive whole. Run setup again.`);
  }
  await rename(part, path);
}

async function isWhole(path: string, size: number, sha256: string): Promise<boolean> {
  if ((await stat(path).catch(() => undefined))?.size !== size) return false;
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex") === sha256;
}

/** Runs a program with what it says going to a log, which is only worth reading when it fails. */
async function runLogged(program: string, args: string[], env: Environment, log: string): Promise<void> {
  const output = createWriteStream(log, { flags: "a" });
  await once(output, "open");
  const child = spawn(program, args, { env, stdio: ["ignore", output, output] });
  const [code] = (await once(child, "close")) as [number | null];
  output.end();
  if (code !== 0) throw new Refusal(`${program} failed, so the voice could not be set up. See ${log}.`);
}

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);
const megabytes = (bytes: number): string => `${(bytes / 1e6).toLocaleString("en", { maximumFractionDigits: 0 })} MB`;
