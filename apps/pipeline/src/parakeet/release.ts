import type { Part } from "../setup.ts";

export const WEIGHTS = "Parakeet-TDT-0.6B-v3-GGUF/parakeet-tdt-0.6b-v3-q8_0.gguf";

/**
 * NVIDIA's Parakeet TDT 0.6B v3 (CC BY 4.0) in the form that audio.cpp (Apache 2.0) runs, both as audio.cpp
 * publishes them.
 */
export const PARAKEET: Part = {
  filesAt: "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/0dc9c9307387635eb7731ae879671026c6994824/",
  files: [{ path: WEIGHTS, size: 915_735_472, sha256: "50d4acd0c99b71cd16a8521c3ffc14aa95fc7363b85df8e7cb5dae0c6c5c1b06" }],
  repository: "https://github.com/0xShug0/audio.cpp",
  commit: "37e97235e48f538bc4f19aeefdc39195dd4e8a7c",
  submodules: [],
};
