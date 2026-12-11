# Getting started

This guide takes you from nothing to a working `/followup` pane in about five minutes.

## 1. Install the GitHub CLI

The mod reads your PRs through `gh`, the official GitHub CLI.

```sh
# macOS
brew install gh
# Windows
winget install --id GitHub.cli
# Linux: see https://github.com/cli/cli#installation
```

Sign in once:

```sh
gh auth login
```

Check that it works from a repository folder:

```sh
cd ~/code/your-repo
gh pr list --author @me
```

If that lists your PRs, the mod can see them too.

## 2. Install the mod

Open Claude Code in a terminal and type:

```
/plugin install pr-followup --marketplace santiago-guerrawfd/pr-followup
```

1. Answer `y` to add the marketplace.
2. Pick a scope. **User** turns the mod on in every project.
3. A settings screen may show up. The defaults are fine. Press Enter.

You should see `Installed pr-followup. Plugin is now active.`

## 3. Open it

Start Claude Code inside a GitHub repository:

```sh
cd ~/code/your-repo
claude
```

On a wide terminal the pane opens by itself on the right. On a narrow one, type `/followup`.

![The band above the prompt and the /followup pane](images/overview.svg)

The first check takes a few seconds. Everything that waits on you right now counts as already seen, so you get no burst of alerts. From then on, anything new gets a `•` and a desktop alert.

## 4. Read a row

Each row is one PR. It shows the most urgent reason first.

| Icon | Means | Whose move |
| --- | --- | --- |
| 🔁 re-review | Someone asked you to review again | You |
| 👀 review | Someone asked for your review | You |
| 🔴 changes | A reviewer asked for changes on your PR | You |
| ❌ CI red | A check failed on your PR | You |
| 💬 feedback | A new review or comment on your PR | You |
| ⏳ re-requested | You asked the reviewer to look again | Them |
| ○ approved | Your PR is approved | Merge it |
| · in review / draft | Your PR, nothing new | Nobody |
| 🎫 | A ticket assigned to you (Linear connector) | You |

Click a PR name to open its details:

![A PR opened in the pane, with its activity and notes](images/pane-detail.svg)

The buttons on the right send a ready-made request to Claude. For example, **Triage** asks Claude to read the review and fix it. You can change what each button sends: see [Customizing](customizing.md).

## 5. Quiet the band

The band above the prompt counts what is new:

![The band above the prompt](images/band.svg)

Run `/followup seen`, or press **✓ seen** in the pane, once you have looked. The band goes dim and the dots go away. A row stays listed as long as it still needs you.

## Next

- [Notes and the merge flow](notes-and-merge-flow.md)
- [Customizing](customizing.md)
- [Adding Linear or your own connector](connectors.md)
- [Troubleshooting](troubleshooting.md)
