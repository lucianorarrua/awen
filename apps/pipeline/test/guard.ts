import { delimiter } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Loaded before every test, so that none can ever ask the real Claude Code, which spends the plan of whoever runs them:
 * the `claude` found through this PATH always fails. A test that needs answers puts the fake one before it.
 */
const NO_CLAUDE = fileURLToPath(new URL("./no-claude", import.meta.url));
if (!process.env.PATH?.startsWith(NO_CLAUDE)) process.env.PATH = `${NO_CLAUDE}${delimiter}${process.env.PATH}`;
