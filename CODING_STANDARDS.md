# Coding standards

What a reviewer checks and no tool can. `/code-review` reads this file; a rule that a test, `tsc` or a hook could enforce belongs there instead.

- **A new or changed interface matches the ADRs of its area.** Name the ADR and compare its decision with the types: ADR 0006, for one, lists the pipeline's ports by name. A difference is a finding even when the code works, and the PR either follows the ADR or changes it.
- **Work on what comes from a book is linear in its size.** An EPUB is untrusted input, and one loop over its elements inside another turns a file within the size limits into hours. Look things up in a map built once.
- **A long job fails before it starts.** Whatever can be known up front, such as a destination that cannot be written or a missing program, is checked before the first chapter. Halfway, a failure stops only what depends on it: one chapter, or everything that asks the language model. A program that fails may work again for the next chapter, so it does not end the run. What leaves nowhere to save, such as a full disk, does.
