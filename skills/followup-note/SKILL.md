---
name: followup-note
description: Save a follow-up note on a GitHub PR in the /followup pane (pr-followup mod). Use right after opening, reviewing or merging a PR when it needs a manual step someone must remember (a deploy order, a step after merge, a PR that must land first, a ticket to close) or carries a fact the reader needs later. Also use when the user asks to "add a note", "add a todo" or "remember this" for a PR.
---

# Follow-up notes on a PR

The pr-followup mod shows the user's PRs in the `/followup` pane. A PR can carry a **note**: a short list of todos the user ticks off. Write one with the `add_note` tool (`mcp__pr-followup__add_note`), giving `pr`, `todos`, and `repo` when the PR is not in the current folder's repository.

## When to save a note

Save one when a PR has something a person must **do** or **know** later, and nothing else will remind them.

Save:

- **A step that gates the merge.** Example: "turn the feature flag on in staging, then mark the PR ready".
- **A step after merge.** Example: "run the backfill once the deploy finishes".
- **An order between PRs.** Example: "merge after #1234".
- **A fact needed later.** Example: "two tests fail locally on Node 18, not because of this PR".

Don't save:

- What CI, a required check, or a pending review already tracks.
- A generic reminder ("review this", "check CI").
- Secrets, tokens, or personal data.

Ask first only when it is unclear whether the user wants the step tracked. Otherwise save it and say so in one line.

## How to write the todos

- One action or fact per todo, in the order it must happen.
- Plain words, under about 150 characters.
- Put exact commands and names in the text.
- `#123`, `ABC-45` and `https://` links become links in the pane.

The tool skips a todo the note already has. It never removes, reorders or unticks one: those are the user's.

A note is deleted 2 days after its PR merges or closes. If a step may wait longer, put it on a PR that is still open, or tell the user the note will disappear.
