# Customizing

Every setting can be changed in two places:

- **The menu.** Type `/plugin`, pick `pr-followup`, then configure. A change applies right away.
- **Settings file.** In `~/.claude/settings.json`:

  ```json
  {
    "pluginConfigs": {
      "pr-followup": {
        "options": { "pollMinutes": 5 }
      }
    }
  }
  ```

The full list of settings is in the [README](../README.md#customize). Below are common recipes.

## Change what the buttons do

Each button sends text to Claude, exactly as if you typed it. It can be a plain prompt or a slash command. `{url}`, `{number}` and `{repo}` are filled in.

```json
"options": {
  "onReviewRequested": "/code-review {number}",
  "onChangesRequested": "Read every review comment on {url}. Fix the real problems in small commits. List what you disagree with and why.",
  "onCiFailed": "Run `gh run view --log-failed` for {url}, find the root cause, and fix it."
}
```

Set a value to `""` to hide that button.

If you have your own skills, point the buttons at them: `"onChangesRequested": "/my-triage-skill {url}"`.

## Make it quieter

```json
"options": {
  "desktopAlerts": false,
  "showBand": false,
  "openOnStart": false,
  "pollMinutes": 10
}
```

The pane is still one `/followup` away.

## Ignore noise

Preview deploys that fail often, and bots that comment on every PR:

```json
"options": {
  "ignoreChecks": "vercel,netlify,preview-",
  "ignoreAuthors": "github-actions,codecov,sonarcloud"
}
```

`ignoreChecks` matches the start of a check's name. Logins ending in `[bot]` are always ignored.

## Change the icons

Swap any icon with a JSON object:

```json
"options": {
  "icons": "{\"review\":\"🔍\",\"ci\":\"🚨\",\"changes\":\"✏️\"}"
}
```

Kinds: `rereview`, `review`, `changes`, `ci`, `comment`, `waiting`, `ticket`, `mine`, `noted`, `done`.

## Link ticket ids in notes

```json
"options": { "ticketUrl": "https://yourcompany.atlassian.net/browse/{id}" }
```

Now `ABC-45` in a note opens that ticket.

## Go further

The mod is plain TypeScript, so you can change anything:

| To change | Edit |
| --- | --- |
| Where items come from | `hooks/connectors/` (see [connectors.md](connectors.md)) |
| How items are sorted and labeled | `hooks/classify.ts` (`PRIORITY`, `SHORT`, `ICON`) |
| What the pane and band draw | `hooks/register.tsx` (the `ui.render` hooks) |
| A new setting | `userConfig` in `.claude-plugin/plugin.json`, then `hooks/settings.ts` |

Run your copy with `claude --plugin-dir /path/to/pr-followup`. Saving a file reloads the mod. Check your change with:

```sh
claude plugin validate /path/to/pr-followup
claude plugin test /path/to/pr-followup
```
