import type { Voice } from "../ports.ts";

/** A file of the model: where it goes and how to know that it is whole. */
export type ReleaseFile = { path: string; size: number; sha256: string; decoder?: "full" };

/** Exactly what `setup` gets. Pinned, so that the same command always gets the same voice. */
export type Release = {
  /** The files are at this address followed by their path. */
  filesAt: string;
  files: ReleaseFile[];
  repository: string;
  commit: string;
  /** The parts of the repository that the server is built from. */
  submodules: string[];
};

/** The voices that come with the model for English, and the name of their files. */
export const VOICES: (Voice & { file: string })[] = (
  [
    ["Savannah", "American woman", "en-American_F_1", "nonfiction"],
    ["Rupert", "British man", "en-British_M_1", "novels"],
    ["Thaddeus", "announcer, man", "en-announcervoice_M_1", "novels"],
    ["Cillian", "Irish man", "en-Irish_M_1"],
    ["Imogen", "British woman", "en-British_F_1"],
    ["Jett", "energetic man", "en-energetic_M_1"],
    ["Morgana", "witch, woman", "en-witch_F_1"],
    ["Sakura", "anime, woman", "en-anime_F_1"],
    ["Willow", "whispery woman", "en-asrm_F_1"],
    ["Wyatt", "American man", "en-American_M_1"],
  ] as const
).map(([name, description, rest, suggestedFor]) => ({ name, description, suggestedFor, file: `${name}_${rest}` }));

export const voiceCodes = (file: string): string => `voices/English/${file}.codes.npy`;

export const BACKBONE = "backbone-ptq.gguf";
export const DECODER_FILES = { small: "zac-keep2.gguf", full: "zac.gguf" } as const;

const voice = (name: string, size: number, sha256: string): ReleaseFile => ({ path: voiceCodes(VOICES.find((one) => one.name === name)!.file), size, sha256 });

export const RELEASE: Release = {
  filesAt: "https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/8843977b1f3340c2bd8d7082692809ad5189e33c/gguf/",
  files: [
    { path: BACKBONE, size: 663_150_624, sha256: "66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec" },
    { path: DECODER_FILES.small, size: 452_325_440, sha256: "834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd" },
    { path: DECODER_FILES.full, size: 2_199_903_264, sha256: "9dc8e29cb681dae320bd77329c0f7a39806ad5de6c231ad111adab1a1f6774d8", decoder: "full" },
    voice("Savannah", 6968, "f6e450fea8fa521c6be32b64fc61f48d6f9fd8301fe5759abd2315ce6ac946fb"),
    voice("Rupert", 8048, "abf42171c7402fea5888ec350a50b64fd78777e44d7caf665c04e4e2b629fc79"),
    voice("Thaddeus", 9368, "5c76de5bf16fd10282fced313c6c00a03fa2150b1df4c2382e19c6cbad65f179"),
    voice("Cillian", 5928, "dadae1124c63cda7a0627fd282d54aa255a8800155eae1b9da54b08b345c2f10"),
    voice("Imogen", 7728, "c906f6c405c9078607fe9c54cf1b71ef0e112839490499e34bf8791ed1ad7e86"),
    voice("Jett", 6608, "8f32e946509673ae422c37cc9b79957cb569f212360745f9110d343f6f1f9f2c"),
    voice("Morgana", 12448, "2f60227a9f7cdc6ce696548f4c28c199d3f5afeadf7317a1bde132575a1ed731"),
    voice("Sakura", 9168, "4b8c8288b45e1a3ff5aa3adc05a4af386f5889e9ab47902ff36f9daa8900ded2"),
    voice("Willow", 15048, "29ca4c14c16bb09b2bc48bb93f2d5a56327558d64271e54ebd1f713a4204905b"),
    voice("Wyatt", 10248, "7a854f9b66eefa9203a9f752c2a1ec808345b4d72ac34f8547ee776c58e4b72f"),
  ],
  repository: "https://github.com/Zyphra/ZONOS3-Mini",
  commit: "9d9dfaae33f8b8303f22966e7b047fb976f261b2",
  submodules: ["servers/ggml/ggml", "third_party/zyphra-textnorm"],
};
