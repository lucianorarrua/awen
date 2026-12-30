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
import type { Release } from "../src/zonos3/release.ts";
import { tempFolder } from "./run.ts";

const contents: Record<string, string> = { "backbone.gguf": "the backbone of the model", "voices/a.npy": "a voice", "full.gguf": "the full decoder" };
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

const release: Release = {
  filesAt: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
  files: Object.entries(contents).map(([path, content]) => ({ path, size: content.length, sha256: createHash("sha256").update(content).digest("hex"), ...(path === "full.gguf" && { decoder: "full" as const }) })),
  repository: "https://example.org/model",
  commit: "abc",
  submodules: ["ggml"],
};

/** Programs that note how they were called and leave what the real ones would. */
async function tools(names = ["git", "cmake", "cargo", "c++", "ffmpeg"]): Promise<{ path: string; calls(): Promise<string[]> }> {
  const folder = await tempFolder();
  const log = join(folder, "calls");
  const does: Record<string, string> = {
    git: `case "$3" in checkout) mkdir -p "$2/assets/laci_heads" && : > "$2/assets/laci_heads/zonos3_mini_heads.json";; esac`,
    cmake: `case "$1" in --build) : > "$2/zonos3-server";; *) mkdir -p "$4";; esac`,
  };
  for (const name of names) await writeFile(join(folder, name), `#!/bin/sh\necho "${name} $*" >> '${log}'\nPATH=/usr/bin:/bin\n${does[name] ?? ""}\n`, { mode: 0o755 });
  return { path: folder, calls: async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean) };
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

test("gets the model and its voices, builds the server, and does nothing twice", async () => {
  const data = await tempFolder();
  const { path, calls } = await tools();
  asked.length = 0;
  const result = await setup(data, path);
  assert.equal(result.err, "");
  assert.match(result.out, /2 files, 0 MB, all complete, and the server\./);
  assert.equal(await readFile(join(layout(data).models, "voices/a.npy"), "utf8"), "a voice");
  assert.deepEqual(asked.map(([file]) => file), ["backbone.gguf", "voices/a.npy"]);
  const done = await calls();
  assert.ok(done.some((call) => call.includes("fetch --depth 1 https://example.org/model abc")));
  assert.ok(done.some((call) => call.endsWith("submodule update --init --depth 1 --force -- ggml")));
  assert.ok(done.some((call) => /^cmake --build .* --target zonos3-server/.test(call)));

  assert.equal((await setup(data, path)).code, 0);
  assert.equal(asked.length, 2);
  assert.deepEqual(await calls(), done);

  await setup(data, path, "--full-decoder");
  assert.deepEqual(asked.map(([file]) => file).slice(2), ["full.gguf"]);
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

test("says where to look when the build fails", async () => {
  const { path } = await tools();
  await writeFile(join(path, "cmake"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const data = await tempFolder();
  const result = await setup(data, path);
  assert.equal(result.code, 1);
  assert.match(result.err, /cmake failed.*build\.log\./);
});
