# pr-followup

A Claude Code mod that keeps track of what waits on you: review requests, changes requested on your PRs, red CI, new feedback, and tickets assigned to you.

![The band above the prompt and the /followup pane](docs/images/overview.svg)

It gives you:

- **A band above the prompt.** One line, like `👀 2 review · 🔴 1 changes`.
- **A `/followup` pane.** One row per PR or ticket, most urgent first. Click a row for details.
- **Desktop alerts** for new review requests, changes requested, CI failures and feedback.
- **Action buttons** that send a prompt or slash command to Claude, like "review this PR" or "fix CI".
- **Notes on a PR.** A short todo list you tick off. Claude can add to it with the `add_note` tool.
- **Merge flows.** Ordered lists of PRs to merge one after the other, one per project, with tabs to switch.

<p align="center"><img src="docs/images/pane-detail.svg" alt="A PR opened in the pane, with its activity and notes" width="560"></p>

## Guides

- [Getting started](docs/getting-started.md): install, first run, and how to read a row.
- [Notes and the merge flow](docs/notes-and-merge-flow.md)
- [Customizing](docs/customizing.md): button commands, quiet mode, icons, and recipes.
- [Connectors](docs/connectors.md): turn on Linear, or write your own.
- [Troubleshooting](docs/troubleshooting.md)

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install pr-followup --marketplace santiago-guerrawfd/pr-followup
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install pr-followup --marketplace santiago-guerrawfd/pr-followup
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `santiago-guerrawfd/pr-followup`, then **Add plugin**.

### Requirements

- The [GitHub CLI](https://cli.github.com/) (`gh`), signed in with `gh auth login`. The mod reads PRs of the repository open in your session.
- Optional: a Linear MCP server connected to Claude Code, for the `linear` connector.

## Use

| Command | What it does |
| --- | --- |
| `/followup` | Opens the pane. |
| `/followup refresh` | Checks now instead of waiting for the next poll. |
| `/followup seen` | Marks everything as seen, so the band goes quiet. |
| `/followup note 123 deploy after #120` | Adds a todo to the note on PR 123. |

In the pane:

- Click a PR name to open its details, notes and the **+ Merge flow** button.
- **Open** opens the PR in your browser.
- **Review**, **Triage** or **Fix CI** sends the matching command to Claude.
- `#123`, `ABC-45` and `https://` links in notes become links.

A note is deleted 2 days after its PR is merged or closed.

## Customize

Every setting lives in the plugin's config menu (`/plugin`, then the plugin, then configure). You can also set them in `~/.claude/settings.json` under `pluginConfigs`:

```json
{
  "pluginConfigs": {
    "pr-followup": {
      "options": {
        "connectors": "github,linear",
        "onReviewRequested": "/code-review {number}",
        "ignoreChecks": "preview-deploy",
        "icons": "{\"review\":\"🔍\"}"
      }
    }
  }
}
```

| Setting | Default | What it does |
| --- | --- | --- |
| `connectors` | `github` | Comma-separated connectors to read from. See [Connectors](#connectors). |
| `onChangesRequested` | a plain prompt | Sent when you press **Triage** on your PR with changes requested. |
| `onReviewRequested` | a plain prompt | Sent when you press **Review** on a PR that asks for your review. |
| `onCiFailed` | a plain prompt | Sent when you press **Fix CI** on your PR with red CI. |
| `ignoreChecks` | empty | Check-name prefixes that never count as failing CI. |
| `ignoreAuthors` | `github-actions` | Logins whose comments never count as feedback. `[bot]` logins are always ignored. |
| `pollMinutes` | `2` | How often to check. |
| `showBand` | `true` | Show the band above the prompt. |
| `desktopAlerts` | `true` | Send desktop notifications. |
| `openOnStart` | `true` | Open the pane when a session starts. |
| `icons` | empty | JSON from kind to icon. Kinds: `rereview`, `review`, `changes`, `ci`, `comment`, `waiting`, `ticket`, `mine`, `noted`, `done`. |
| `ticketUrl` | empty | Link template for ticket ids in notes, like `https://linear.app/acme/issue/{id}`. |
| `ticketDays` | `14` | List tickets updated in the last N days. |
| `linearServer` | `linear` | Name of the Linear MCP server. |

The three commands accept a plain prompt or a slash command. `{url}`, `{number}` and `{repo}` are filled in. An empty value hides the button.

## Connectors

A connector is where the mod reads items from. Built in:

| Id | Reads | Needs |
| --- | --- | --- |
| `github` | Review requests and your open PRs in the current repository | `gh`, signed in |
| `linear` | Tickets assigned to you, not done | A Linear MCP server |

To add your own (Jira, GitLab, another MCP server), see [docs/connectors.md](docs/connectors.md).

## Develop

```
claude --plugin-dir /path/to/pr-followup   # run it from this folder
claude plugin validate /path/to/pr-followup
claude plugin test /path/to/pr-followup
```

## Privacy

The mod stores its data on your machine only, in Claude Code's plugin store. It talks to GitHub through your own `gh` and to Linear through your own MCP server. It sends nothing anywhere else.

## License

MIT. See [LICENSE](LICENSE).
