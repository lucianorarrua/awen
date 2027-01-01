import { FUSEALIGN } from "./fusealign/release.ts";
import { PARAKEET } from "./parakeet/release.ts";
import type { Release } from "./setup.ts";
import { ZONOS3 } from "./zonos3/release.ts";

export const RELEASE: Release = { voice: ZONOS3, transcriber: PARAKEET, aligner: FUSEALIGN };
