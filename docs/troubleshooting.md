# Troubleshooting

## The pane says "No GitHub repo here"

The mod reads the repository of the folder Claude Code started in. Start `claude` inside a clone of a GitHub repository. Check with:

```sh
gh repo view
```

## The pane shows `GitHub: ...` in red

`gh` failed. Common causes:

- Not signed in. Run `gh auth login`.
- The token lost access to the repository. Run `gh auth status`.
- No network. The mod tries again on the next check.

## The pane shows `Linear: ...` in red

The `linear` connector could not call your Linear MCP server.

- Check the server is connected: type `/mcp` in Claude Code.
- If your server has another name, set `linearServer` to it.
- Don't use Linear? Remove `linear` from `connectors`.

## The pane does not open by itself

A pane opens unasked only on a wide terminal. Type `/followup` to open it at any width. To stop it opening, set `openOnStart` to `false`.

## A row I already handled is still there

Rows with a "your move" reason stay while that is still true. For example, a 🔴 changes row stays until the reviewer approves, or until you re-request their review (then it becomes ⏳ re-requested). Rows for plain feedback leave once you mark them seen.

## Too many alerts on first run

There should be none: the first check counts everything as seen. If you get a burst after reinstalling, run `/followup seen` once.

## A CI check is always red, but it does not matter

Add the start of its name to `ignoreChecks`, like `preview-`.

## Nothing changes after editing the code

If you run a local copy with `claude --plugin-dir`, saving a file reloads it when the current turn ends. A hook that fails shows one dim line in the transcript, saying why. For more detail, start Claude Code with `claude --debug`.

## Still stuck

Open an issue with what you expected, what you saw, and the red error line from the pane, if there is one. Remove anything private first.
