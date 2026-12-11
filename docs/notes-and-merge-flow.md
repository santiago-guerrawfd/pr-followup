# Notes and the merge flow

## Notes

A note is a short todo list on one PR. Use it for what nothing else will remind you of:

- a step before merging ("turn the flag on in staging first")
- a step after merging ("run the backfill once deployed")
- an order between PRs ("merge after #125")
- a fact you will need later ("two tests fail locally on Node 18, not this PR")

### Add a note

Pick whichever is closest:

- **In the pane.** Click the PR name, type in **Add a note**, press Enter.
- **With a command.** `/followup note 118 merge after #125`
- **Ask Claude.** "Remember to run the backfill after #118 merges." Claude uses the mod's `add_note` tool, guided by the bundled `followup-note` skill.

A PR with open todos shows `📝2` on its row. Tick a todo with `☐`, remove it with `✕`.

`#123`, `ABC-45` and `https://` links in a note are clickable. For ticket ids to link, set `ticketUrl` (see [Customizing](customizing.md)) or turn on the Linear connector.

### How long a note lives

A note stays while its PR is open, even after the PR leaves every list. It is deleted **2 days after** the PR merges or closes. If a step may wait longer, put it on a PR that is still open.

Notes stay on your machine. They are never posted to GitHub.

## The merge flow

The merge flow is an ordered list of PRs to land one after the other. It is handy for a stack of PRs, or a release with a set order.

![The merge flow at the bottom of the pane](images/overview.svg)

- **Add a PR:** open its details and press **+ Merge flow**, or type its number in **Add a PR by number**.
- **Reorder:** `↑` and `↓`.
- **Remove:** `✕`.

`▶` marks the first PR not merged yet: the one to push now. Each PR shows its live state, so you can see at a glance whether it is blocked. A merged PR gets `✔` and leaves the list 2 days later.
