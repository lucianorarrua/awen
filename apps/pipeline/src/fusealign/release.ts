import type { Part } from "../setup.ts";

export const WEIGHTS = "fusealign-multilingual-v2-q8_0.gguf";

/** Zyphra's FuseAlign multilingual v2, weights and program, both under Apache 2.0. */
export const FUSEALIGN: Part = {
  filesAt: "https://huggingface.co/Zyphra/zyphra-fusealign-v2/resolve/4aec425eaa73a71c431a468bb347fee474509691/",
  files: [{ path: WEIGHTS, size: 514_803_776, sha256: "e2d85e12ba8169e48b376f03740201f3cf35b52bd1f8106539a21b73e1faa2b2" }],
  repository: "https://github.com/Zyphra/fusealign-multilingual",
  commit: "3f11097be1323b0432020c754d148212dd9ed2d7",
  submodules: ["ggml/ggml"],
};
