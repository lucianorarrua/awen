import { fileURLToPath } from "node:url";
import { makeSample, SAMPLE } from "./sample.ts";

await makeSample(fileURLToPath(SAMPLE));
