import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { main } from "../src/main.ts";
import { layout } from "../src/zonos3/layout.ts";
import type { Release } from "../src/setup.ts";
import { layout as transcriber } from "../src/parakeet/layout.ts";
import { layout as aligner } from "../src/fusealign/layout.ts";
import { tempFolder } from "./run.ts";

const contents: Record<string, string> = { "backbone.gguf": "the backbone of the model", "voices/a.npy": "a voice", "full.gguf": "the full decoder", "hear.gguf": "the transcriber", "place.gguf": "the aligner" };
const asked: [string, string | undefined][] = [];
let damaged = false;
const server = createServer((request, response) => {
  const path = request.url!.slice(1);
  asked.push([path, request.headers.range]);
  const content = damaged ? contents[path]!.toUpperCase() : contents[path]!;
  const from = Number(/\d+/.exec(request.headers.range ?? "")?.[0] ?? 0);
  response.writeHead(from ? 206 : 200);
  response.end(content.slice(from));
}).listen(0, "127.0.0.1");
await once(server, "listening");
after(() => server.close());

const filesAt = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const fileAt = (path: string) => ({ path, size: contents[path]!.length, sha256: createHash("sha256").update(contents[path]!).digest("hex"), ...(path === "full.gguf" && { decoder: "full" as const }) });
const release: Release = {
  voice: { filesAt, files: ["backbone.gguf", "voices/a.npy", "full.gguf"].map(fileAt), repository: "https://example.org/model", commit: "abc", submodules: ["ggml"] },
  transcriber: { filesAt, files: ["hear.gguf"].map(fileAt), repository: "https://example.org/runtime", commit: "def", submodules: [] },
  aligner: { filesAt, files: ["place.gguf"].map(fileAt), repository: "https://example.org/aligner", commit: "ghi", submodules: ["ggml/ggml"] },
};

/** Programs that note how they were called and leave what the real ones would. */
async function tools(names = ["git", "cmake", "cargo", "c++", "ffmpeg"], cargo = "cargo 1.88.0 (873a06493 2025-05-10)"): Promise<{ path: string; calls(): Promise<string[]> }> {
  const folder = await tempFolder();
  const log = join(folder, "calls");
  const does: Record<string, string> = {
    git: `case "$3" in checkout) mkdir -p "$2/assets/laci_heads" && : > "$2/assets/laci_heads/zonos3_mini_heads.json";; esac`,
    cargo: `echo '${cargo}'`,
    cmake: `case "$1" in --build) if [ "$4" != audiocpp_server ]; then : > "$2/$4"; else mkdir -p "$2/bin" && : > "$2/bin/$4"; fi;; *) mkdir -p "$4";; esac`,
  };
  for (const name of names) await writeFile(join(folder, name), `#!/bin/sh\necho "${name} $*" >> '${log}'\nPATH=/usr/bin:/bin\n${does[name] ?? ""}\n`, { mode: 0o755 });
  return { path: folder, calls: async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter((call) => call && call !== "cargo --version") };
}

async function setup(data: string, path: string, ...args: string[]): Promise<{ code: number; out: string; err: string }> {
  const [stdin, stdout, stderr] = [new PassThrough(), new PassThrough(), new PassThrough()];
  let [out, err] = ["", ""];
  stdout.on("data", (chunk) => (out += chunk));
  stderr.on("data", (chunk) => (err += chunk));
  const code = await main(["setup", ...args], { stdin, stdout, stderr, env: { PATH: path, AWEN_DATA_DIR: data } }, release);
  await new Promise(setImmediate);
  return { code, out, err };
}

test("gets the voice, the transcriber and the aligner, builds what runs them, and does nothing twice", async () => {
  const data = await tempFolder();
  const { path, calls } = await tools();
  asked.length = 0;
  const result = await setup(data, path);
  assert.equal(result.err, "");
  assert.match(result.out, /The voice model is set up in .*: 2 files, 0 MB, all complete, and its program\./);
  assert.match(result.out, /The transcriber model is set up in .*: 1 file, 0 MB, all complete, and its program\./);
  assert.match(result.out, /The aligner model is set up in .*: 1 file, 0 MB, all complete, and its program\./);
  assert.equal(await readFile(join(aligner(data).models, "place.gguf"), "utf8"), "the aligner");
  assert.equal(await readFile(join(transcriber(data).models, "hear.gguf"), "utf8"), "the transcriber");
  assert.equal(await readFile(join(layout(data).models, "voices/a.npy"), "utf8"), "a voice");
  assert.deepEqual(asked.map(([file]) => file), ["backbone.gguf", "voices/a.npy", "hear.gguf", "place.gguf"]);
  const done = await calls();
  assert.ok(done.some((call) => call.includes("fetch --depth 1 https://example.org/model abc")));
  assert.ok(done.some((call) => call.endsWith("submodule update --init --depth 1 --force -- ggml")));
  assert.ok(done.some((call) => /^cmake --build .* --target zonos3-server/.test(call)));
  assert.ok(done.some((call) => call.includes("fetch --depth 1 https://example.org/runtime def")));
  assert.ok(done.some((call) => call.includes("-DAUDIOCPP_MODELS=parakeet_tdt")));
  assert.ok(done.some((call) => /^cmake --build .* --target audiocpp_server/.test(call)));
  assert.ok(done.some((call) => call.includes("fetch --depth 1 https://example.org/aligner ghi")));
  assert.ok(done.some((call) => call.endsWith("submodule update --init --depth 1 --force -- ggml/ggml")));
  assert.ok(done.some((call) => /^cmake -S \S+\/ggml -B .* -DBUILD_SHARED_LIBS=OFF$/.test(call)));
  assert.ok(done.some((call) => /^cmake --build .* --target fusealign-cli/.test(call)));
  assert.equal(done.filter((call) => call.includes("submodule")).length, 2);

  assert.equal((await setup(data, path)).code, 0);
  assert.equal(asked.length, 4);
  assert.deepEqual(await calls(), done);

  await setup(data, path, "--full-decoder");
  assert.deepEqual(asked.map(([file]) => file).slice(4), ["full.gguf"]);
});

test("continues an interrupted download, and replaces what is not whole", async () => {
  const data = await tempFolder();
  const { path } = await tools();
  const { models } = layout(data);
  await mkdir(models, { recursive: true });
  await writeFile(join(models, "backbone.gguf.part"), "the backbone");
  asked.length = 0;
  assert.equal((await setup(data, path)).code, 0);
  assert.deepEqual(asked[0], ["backbone.gguf", "bytes=12-"]);

  await writeFile(join(models, "backbone.gguf"), "the backbone of the MODEL");
  damaged = true;
  const refused = await setup(data, path);
  damaged = false;
  assert.equal(refused.code, 1);
  assert.match(refused.err, /backbone\.gguf did not arrive whole/);
  assert.equal((await setup(data, path)).code, 0);
  assert.equal(await readFile(join(models, "backbone.gguf"), "utf8"), contents["backbone.gguf"]);
});

test("names everything that is missing before downloading anything", async () => {
  const { path } = await tools(["git"]);
  asked.length = 0;
  const result = await setup(await tempFolder(), path);
  assert.equal(result.code, 1);
  assert.match(result.err, /needs these first: a C\+\+ compiler.*cargo.*cmake.*ffmpeg\./);
  assert.deepEqual(asked, []);
});

test("checks a full decoder that is already there, and does not download it again unasked", async () => {
  const data = await tempFolder();
  const { path } = await tools();
  await setup(data, path, "--full-decoder");
  assert.match((await setup(data, path)).out, /3 files, 0 MB, all complete/);

  const file = join(layout(data).models, "full.gguf");
  await writeFile(file, "the full DECODER");
  asked.length = 0;
  const refused = await setup(data, path);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /The full decoder is damaged.*run: awen setup --full-decoder/);
  assert.doesNotMatch(refused.out, /The voice model is set up/);
  assert.match(refused.out, /The transcriber model is set up/);
  assert.deepEqual(asked, []);
  assert.equal((await setup(data, path, "--full-decoder")).code, 0);
  assert.equal(await readFile(file, "utf8"), contents["full.gguf"]);
});

test("refuses a cargo that is too old, or does not say its version, before downloading anything", async () => {
  asked.length = 0;
  for (const [cargo, message] of [
    ["cargo 1.87.0 (99624be96 2025-05-06)", /cargo, 1\.88 or later \(https:\/\/rustup\.rs\), because .*cargo is 1\.87\.0\./],
    ["", /cargo, 1\.88 or later .*does not say its version\./],
  ] as const) {
    const { path } = await tools(undefined, cargo);
    const result = await setup(await tempFolder(), path);
    assert.equal(result.code, 1);
    assert.match(result.err, message);
  }
  assert.deepEqual(asked, []);
  const { path } = await tools(undefined, "cargo 2.0.0");
  assert.equal((await setup(await tempFolder(), path)).code, 0);
});

test("says where to look when the build fails", async () => {
  const { path } = await tools();
  await writeFile(join(path, "cmake"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const data = await tempFolder();
  const result = await setup(data, path);
  assert.equal(result.code, 1);
  assert.match(result.err, /cmake failed.*build\.log\./);
});
