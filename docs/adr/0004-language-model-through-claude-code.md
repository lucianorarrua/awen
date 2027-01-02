# Reach the language model through Claude Code first

Contextual translations, reading formulas aloud, working out who is speaking and choosing voices all need a language model. The pipeline asks for them through a port whose first and only MVP adapter runs `claude -p` on the subscription of whoever runs it, because quality in context matters most and it needs no API key. The port must not assume a subscription, so that a paid API or a local model can be added as another adapter.

## Considered Options

- **A local open model.** Private and free of plan limits, but its quality in context is unproven and it would compete with speech generation for the same laptop. Deferred.
- **A paid API.** Simplest to automate, but it charges per book. Deferred.

## Consequences

- The text of the book is sent to Anthropic, and the images of its formulas.
- A run can use up the plan's limit. There it stops asking the model, says so, and goes on with what does not need it, such as the narration. The next run asks only for what is missing. A failure that may pass, such as a cut in the network, is tried once more at the next chapter. If the account has usage credits enabled, going past the limit is charged.
- Proposing how formulas are read is not left alone for hours. So there any failure stops the asking, also one that may pass, and a person runs it again.
- The adapter never passes API keys to the process, so a run cannot be billed to an API account by accident.
- Usage is measured on one chapter before running a whole book.
