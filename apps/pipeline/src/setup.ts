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
import { Refusal } from "./ports.ts";
import type { Environment } from "./opus.ts";
import { layout as transcriberLayout } from "./parakeet/layout.ts";
import { layout as alignerLayout } from "./fusealign/layout.ts";
import { layout as voiceLayout } from "./zonos3/layout.ts";

/** The oldest cargo that builds the voice's server. */
const CARGO = [1, 88] as const;

type Out = Writable & { isTTY?: boolean };

/** A file of a model: where it goes and how to know that it is whole. */
export type ReleaseFile = { path: string; size: number; sha256: string; decoder?: "full" };

/** A model and the source of the program that runs it, pinned so that the same command always gets the same. */
export type Part = {
  /** The files are at this address followed by their path. */
  filesAt: string;
  files: ReleaseFile[];
  repository: string;
  commit: string;
  /** The parts of the repository that the program is built from. */
  submodules: string[];
};

/** Exactly what `setup` gets. */
export type Release = { voice: Part; transcriber: Part; aligner: Part };

/** Where a part goes and how its program is built. */
type Building = {
  what: string;
  paths: { folder: string; models: string; source: string; build: string; buildLog: string };
  /** What is built, which runs the model. */
  program: string;
  cmakeLists: string;
  options: string[];
  target: string;
};

type Tools = { cargo: string; cmake: string[] };

/** Gets the voice, the transcriber and the aligner from where they are published, builds what runs them, and checks that everything is whole. */
export async function setup(dataFolder: string, release: Release, { fullDecoder }: { fullDecoder: boolean }, env: Environment, stdout: Out): Promise<number> {
  const tools = await findTools(env);
  const voice = voiceLayout(dataFolder);
  const damaged = await install(
    release.voice,
    { what: "voice", paths: voice, program: voice.server, cmakeLists: join("servers", "ggml"), options: ["-DBUILD_TESTING=OFF", `-DCARGO=${tools.cargo}`], target: "zonos3-server" },
    fullDecoder,
    tools,
    env,
    stdout,
  );
  if (!(await exists(voice.alignmentHeads))) throw new Refusal(`The source is not complete: ${voice.alignmentHeads} is missing. Delete ${voice.source} and run setup again.`);
  const options = ["-DENGINE_ENABLE_NATIVE_CPU=ON", "-DAUDIOCPP_MODEL_SET=custom", "-DAUDIOCPP_MODELS=parakeet_tdt"];
  const transcriber = transcriberLayout(dataFolder);
  await install(release.transcriber, { what: "transcriber", paths: transcriber, program: transcriber.server, cmakeLists: "", options, target: "audiocpp_server" }, fullDecoder, tools, env, stdout);
  const aligner = alignerLayout(dataFolder);
  await install(release.aligner, { what: "aligner", paths: aligner, program: aligner.program, cmakeLists: "ggml", options: ["-DBUILD_SHARED_LIBS=OFF"], target: "fusealign-cli" }, fullDecoder, tools, env, stdout);
  // Said at the end, once the rest is set up.
  if (damaged) throw new Refusal(`The full decoder is damaged, and the rest is complete. To download it again (${megabytes(damaged.size)}), run: awen setup --full-decoder`);
  return 0;
}

/** Gives the full decoder when it is damaged and was not asked for, which leaves the rest done. */
async function install(part: Part, { what, paths, program, cmakeLists, options, target }: Building, fullDecoder: boolean, tools: Tools, env: Environment, stdout: Out): Promise<ReleaseFile | undefined> {
  const files = part.files.filter(({ decoder }) => !decoder || fullDecoder);
  // The full decoder is only downloaded when asked for, but one that is already there is checked with the rest.
  const there: ReleaseFile[] = [];
  for (const file of part.files) if (!files.includes(file) && (await exists(join(paths.models, file.path)))) there.push(file);

  await mkdir(paths.models, { recursive: true });
  for (const file of files) await get(part.filesAt + file.path, join(paths.models, file.path), file, stdout);

  const built = join(paths.build, "commit");
  if ((await readFile(built, "utf8").catch(() => "")) !== part.commit || !(await exists(program))) {
    stdout.write(`Getting the source of the program that runs the ${what}.\n`);
    await mkdir(paths.source, { recursive: true });
    const git = (...args: string[]) => runLogged("git", ["-C", paths.source, ...args], what, env, paths.buildLog);
    await writeFile(paths.buildLog, "");
    await git("init", "--quiet");
    await git("fetch", "--depth", "1", part.repository, part.commit);
    await git("checkout", "--force", part.commit);
    if (part.submodules.length) await git("submodule", "update", "--init", "--depth", "1", "--force", "--", ...part.submodules);

    stdout.write(`Building the program that runs the ${what}. This takes several minutes.\n`);
    const cmake = (...args: string[]) => runLogged(tools.cmake[0]!, [...tools.cmake.slice(1), ...args], what, env, paths.buildLog);
    await cmake("-S", join(paths.source, cmakeLists), "-B", paths.build, "-DCMAKE_BUILD_TYPE=Release", ...options);
    await cmake("--build", paths.build, "--target", target, "--parallel", `${Math.max(Math.floor(cpus().length / 3), 1)}`);
    if (!(await exists(program))) throw new Refusal(`The build did not make the program that runs the ${what}. See ${paths.buildLog}.`);
    await writeFile(built, part.commit);
  }

  for (const file of there) {
    if (!(await isWhole(join(paths.models, file.path), file.size, file.sha256))) return file;
    files.push(file);
  }

  const size = files.reduce((sum, file) => sum + file.size, 0);
  stdout.write(`The ${what} model is set up in ${paths.folder}: ${files.length} ${files.length === 1 ? "file" : "files"}, ${megabytes(size)}, all complete, and its program.\n`);
  return undefined;
}

/** Fails at once, naming everything that is missing, before downloading anything. */
async function findTools(env: Environment): Promise<Tools> {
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
  if (missing.length) throw new Refusal(`Setting up the models needs these first: ${missing.join("; ")}.`);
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
async function runLogged(program: string, args: string[], what: string, env: Environment, log: string): Promise<void> {
  const output = createWriteStream(log, { flags: "a" });
  await once(output, "open");
  const child = spawn(program, args, { env, stdio: ["ignore", output, output] });
  const [code] = (await once(child, "close")) as [number | null];
  output.end();
  if (code !== 0) throw new Refusal(`${program} failed, so the ${what} could not be set up. See ${log}.`);
}

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);
const megabytes = (bytes: number): string => `${(bytes / 1e6).toLocaleString("en", { maximumFractionDigits: 0 })} MB`;
