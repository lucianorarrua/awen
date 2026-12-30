# Novels are read by a cast

A Book is read by a Narrator, and each Character has a Voice of their own that fits who they are and stays the same throughout. We first planned one voice for everything, relying on delivery alone to mark who is speaking. Listening to samples changed that: telling the characters apart is not enough, each one has to sound like who they are.

The language model reads the book, describes its Characters and proposes a Voice for each. Code, not the model, first discards the voices of the wrong sex or age, so a grown man can never be given a child's voice. The reader hears a sample of each Character and can change any of them before the book is generated.

## Considered Options

- **One narrator doing every character by bending their own voice.** Closest to a human audiobook, but pushing one voice that far made the model add and drop words.
- **Letting the language model choose freely.** Simpler, but one bad choice is heard for a whole book.

## Consequences

- The voice is recorded for each passage, not for the book.
- Working out who is speaking is hardest in dialogue without tags. When it is uncertain, the passage gets a neutral voice rather than a guess.
- Characters with only a line or two share a few spare voices.
- A voice is cloned only with clear permission: from someone who agreed, or from a recording whose license allows it. A fictional character has no voice of their own to copy, only that of an actor, so their voice is designed instead.
