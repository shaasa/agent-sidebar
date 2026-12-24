# agent-sidebar

[![reach](https://raw.githubusercontent.com/karanb192/awesome-claude-code-mods/main/badges/shaasa--agent-sidebar--agent-sidebar-reach.svg)](https://mods.aidojo.si/mods/shaasa--agent-sidebar--agent-sidebar/)
[![validates](https://raw.githubusercontent.com/karanb192/awesome-claude-code-mods/main/badges/shaasa--agent-sidebar--agent-sidebar-validates.svg)](https://mods.aidojo.si/mods/shaasa--agent-sidebar--agent-sidebar/)

A Claude Code mod that gives your **subagents and teammates** a side pane of their own, drawn in the style of **tmux**.

When you run several agents at once, the transcript gets crowded and it is hard to tell who is doing what. `agent-sidebar` opens a pane beside the chat with one colored card per agent, separated by rules and labeled with a tag on the right, the same way tmux frames its panes:

| `colorful` (default) | `two-tone` |
| --- | --- |
| ![colorful palette](docs/colorful.png) | ![two-tone palette](docs/two-tone.png) |

<sub>Rendered previews of the pane's layout and colors.</sub>

⭐ **If agent-sidebar is useful to you, [star it on GitHub](https://github.com/shaasa/agent-sidebar)**: it helps others find it. You can also press `★ star` in the pane.

## Contents

- [Features](#features)
  - [A card for every agent](#a-card-for-every-agent) · [What the symbols mean](#what-the-symbols-mean) · [What each agent is doing](#what-each-agent-is-doing)
  - [Plan usage](#plan-usage) · [The main card](#the-main-card) · [Tokens and cost](#tokens-and-cost)
  - [Files each agent wrote](#files-each-agent-wrote) · [Links each agent gave](#links-each-agent-gave) · [An index of the chat](#an-index-of-the-chat)
  - [Open at start](#open-at-start) · [Star it from the pane](#star-it-from-the-pane) · [System notifications](#system-notifications) · [More room for the chat](#more-room-for-the-chat)
- [Install](#install)
- [Use](#use)
- [Options](#options)
- [Update](#update)
- [What it runs and what it sends](#what-it-runs-and-what-it-sends)
- [Develop](#develop)
- [License](#license)

## Features

### A card for every agent
- **The main session** on top, in a color of your choice (`main_color`), with its status, turn time and the session's total cost.
- **One card per agent**, in a color that stays the same for the whole session.
- **Kind** of agent: `teammate` or `subagent`.
- **Status** at a glance: queued, running, waiting, idle, done, failed, stopped.
- **Elapsed time**, ticking only while the agent works.
- **The tag** on the closing rule: `@name` for teammates, the agent type for subagents.
- **Nested agents** marked with `↳`.
- Active agents first. Below them, two folded groups: **Inactive** (teammates waiting for a message) and **Finished** (most recent first). Click a group's line to unfold it.
- **Click a card's title** to jump to that agent's transcript; the main card takes you back.

### What the symbols mean
The symbol before each title is the agent's status:

| Symbol | Status | Meaning |
| --- | --- | --- |
| ● | **running** | Working right now. |
| ◐ | **waiting** | Stopped, waiting for you: a permission to give, for example. |
| ◌ | **idle** | Inactive: a teammate waiting for a message. On the main card, Claude waiting for your next message. |
| ○ | **queued** | In line, not started yet. |
| ✓ | **done** | Finished. |
| ✗ | **failed** | Ended with an error. |
| ■ | **stopped** | Stopped by hand. |

A `↳` before the symbol marks a **nested agent**: another subagent started it, not the main session.

### What each agent is doing
- **Activity line**: a line of its own under the status, with what the agent is doing now: `› Reading the tests in logic.ts`. It is Claude Code's own progress summary, shown only while the agent works and only when it says more than the title.
- **Model and effort** next to the title, in the card's color: `· sonnet 5.5 · high`.
- **Prompt cache timer** on the status line: `cache 4m 12s`, then `cache expired`. Resuming an agent whose cache has expired costs more. Shown only while the agent is active.
- **Context bar** on the left of the closing rule, across from the tag: a small box filled in the card's color as far as the agent's context window is used, with the percentage written across it. Left out when the pane is too narrow.
- **Tool in use** on the status line, in the card's color: `⚙ Bash 12s · 23 calls`, the tool running now, for how long, and the tool calls so far. A long time on one tool means the agent is stuck on it. Once the agent is done, only the count stays. The main card shows it too.
- Each one can be turned off with its option: `activity`, `model`, `cache`, `context`, `tools`.

### Plan usage
Above the main card, one line per usage window of your Claude plan:

```
5h  [▓▓▓▓42%   ] resets 15:30

7d  [▓▓▓▓▓▓▓81%] resets Sat 6 Dec, 09:00
```

- A bar filled as far as the window is used, with the percentage inside: amber from 75%, red from 90%.
- **When it resets**, in your local time: the hour for the 5-hour window, day and hour for the weekly one.
- Only on plans that have these windows. During `/agent-sidebar demo` made-up ones show if your plan gives none.
- Turn it off with the `limits` option.

### The main card
The main session's card shows the same kind of figures, from Claude Code's status line data:
- **Context bar** for the main conversation, on the left of the closing rule.
- **Model** next to the title.
- **Prompt cache timer**: `cache 4m 12s`. It keeps counting while you are away from the keyboard, updated every 5 seconds.
- **Tool in use** and the **session total cost**.

### Tokens and cost
- **Tokens and estimated cost** on every card: `8.2k tok · ~$0.31`.
- **The session total** on the main card: `~$1.84 total`.
- They stay on the card after the agent is gone.
- In a narrow pane the line wraps onto more lines, and a model that does not fit beside the title moves down to it.
- The cost is **Claude Code's own estimate**, the same figure as `/cost`. On a subscription it is not what you pay.
- The tokens are Claude Code's own count: the latest request's input plus all the output so far.

### Files each agent wrote
- Every card lists the files its agent **wrote or edited**, and those its replies **name by path**, under a **`▸ Files (3)`** line, folded by default.
- Click the line to unfold it, then click a file to **preview** it over the whole window. Esc closes it.
- Newest first, **8 at a time**: the `1–8 of 30 · older ›` line turns the page.
- **Markdown** is drawn formatted, as Claude's replies are. Any other file shows as highlighted code.
- A file written again moves to the top instead of showing twice. An open preview follows the file's changes.
- Choose which files show with the `files` option: all of them, only markdown, some extensions, or none.
- A path in a reply counts when **the file exists**: absolute, from `~/`, or relative to the working directory. So a file made from the shell (`cat > x.md`, scripts) is listed once the agent names it.
- References to a line, such as `logic.ts:42`, are left out. A path with spaces counts only inside backticks.
- **PDFs, images and Office files** open in their own app instead of the preview.

### Links each agent gave
- Under the files, a **`▸ Links (5)`** line lists the **links** in the agent's replies, folded by default.
- Each one is **clickable** and opens in the browser: no more scrolling a long chat to find an old one.
- **Local files** count too: a `file:///…` link, or a markdown link to an absolute path such as `[report](/tmp/report.pdf)`. A press opens the file with its app (a PDF in Preview), with `open` on macOS, `xdg-open` on Linux and `rundll32 url.dll,FileProtocolHandler` on Windows. Bare paths in the text go under Files instead.
- A file link shows the file name, or its label, with the folder dim beside it.
- A markdown link shows its label, with the site dim beside it; a bare URL shows without `https://`.
- Newest first, 8 at a time, a link given again moves to the top. Turn it off with the `links` option.

### An index of the chat
- Claude marks with **`⚓ Title`** the parts of its replies worth finding again: a **choice** with options, a list of **problems**, a **decision**, a final report.
- The main card lists them under a **`▸ Index (4)`** line, folded by default, newest first, 8 at a time.
- **Click an entry** and the chat scrolls to the reply it lies in. This needs the fullscreen layout.
- After a **summary** of the chat the reply may be gone from the screen: the click then shows the part that anchor marks, read back from the session's transcript, in the preview.
- The `⚓` lines are **hidden in the chat**: you see them only in the index.
- Ask again for something already answered and Claude points to it with **`⚓ Title`** inside a sentence instead of writing it again: less to read, fewer tokens. Find it in the index.
- How: the mod adds a short rule to Claude's system prompt, and reads the `⚓` lines of the main session's replies as they are drawn. Turn it off with the `index` option.

### Side questions
A **`Side question`** button sits above the main card, under the plan usage bars. The `btw_memory` option says what it asks with.

| | `btw_memory` off (default) | `btw_memory` on |
| --- | --- | --- |
| The button puts at the prompt | `/btw `, Claude Code's own | `/aside `, this mod's |
| Answers are kept | No: a mod cannot read the `/btw` window | Yes, under **`▸ Side questions (3)`** on the main card, newest first; click one to read it again |

> ⚠️ **Keeping the memory can use more tokens than `/btw`**: each `/aside` sends the conversation again, at full price once the prompt cache has expired.

`/aside` asks a fork of the conversation: same context, no tools, one model call per question. The answer opens in the preview when it is ready. Turn the button off with the `btw` option.

### Kept with the conversation
- The **files**, **links**, **index** and **side questions** stay when the chat is summarized, when you resume the session and when the mod reloads.
- A rewind puts back the lists as they were at that point; `/clear` starts them empty.

### Open at start
- The pane opens as **every session starts**, not only when the first agent appears. Turn it off with the `open_at_start` option.
- A pane opened unasked waits for a wide enough terminal: about 144 columns.
- In the fullscreen layout it sits beside the chat. On the main screen (`CLAUDE_CODE_NO_FLICKER=0`, tmux) it opens above the prompt instead.
- Closed by hand, it stays closed until the next session, even when the mod updates.

### Star it from the pane
- If agent-sidebar is useful to you, **a star on GitHub** helps others find it. The count line at the top of the pane ends with **`★ star · github`**.
- **Press `★ star`** and the mod stars the repository through your own [GitHub CLI](https://cli.github.com) (`gh api -X PUT user/starred/shaasa/agent-sidebar`). It runs **only when you press it**.
- **No `gh`**, or not signed in: the same press **opens the repository page** in your browser, and you star it there. The **`github`** link does the same anywhere.
- Once starred from the pane it **disappears** for good. Starred on the page instead, or not interested: turn it off with the `star_hint` option.

### System notifications
- A notification when an agent **finishes or fails**, so you can look away while agents work.
- Stopped agents send none, and each agent sends one at most.
- Turn them off with the `notifications` option.

### More room for the chat
- **Hides Claude Code's own agent list** under the prompt: the pane shows the same agents.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install agent-sidebar --marketplace shaasa/agent-sidebar
```

Answer `y` to add the marketplace, then pick a scope (user scope is the default).

From a shell:

```
claude plugin install agent-sidebar --marketplace shaasa/agent-sidebar
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `shaasa/agent-sidebar`, then **Add plugin**.

## Use

- The pane **opens by itself** when the first agent starts, if the terminal is wide enough to dock it beside the chat.
- Open it any time with:

```
/agent-sidebar
```

- **Try it without agents**: `/agent-sidebar demo` fills the pane with made-up agents, one for every status, so you can see every part of a card at once. `/agent-sidebar demo off` removes them. Demo agents are drawn only: no agent runs, nothing is spent, and real agents keep showing beside them.

## Options

Every option has a default and the pane works without setting any: if the install says options are "not yet set", you can skip it. Every part of the pane beyond status and time can be turned on or off. Set the options when you install, later in `/config`, or with the guided setup:

```
/plugin configure agent-sidebar@agent-sidebar
```

Or edit `~/.claude/settings.json` by hand, under `pluginConfigs`:

```json
"pluginConfigs": {
  "agent-sidebar@agent-sidebar": {
    "options": { "palette": "two-tone", "main_color": "blue", "limits": false }
  }
}
```

| Option | What it shows | Values | Default |
| --- | --- | --- | --- |
| `palette` | The cards' colors | `colorful`, `two-tone` | `colorful` |
| `main_color` | The main card's color, and the plan usage bars' | `orange`, `blue`, `teal`, `green`, `yellow`, `purple`, `pink`, `gray`, `white`, or a hex color like `#7aa2f7` | empty: the palette's |
| `notifications` | A system notification when an agent finishes or fails | `true`, `false` | `true` |
| `activity` | The `›` line: what each agent is doing | `true`, `false` | `true` |
| `model` | The model and effort next to each title | `true`, `false` | `true` |
| `cache` | The prompt cache timer | `true`, `false` | `true` |
| `context` | The context bar | `true`, `false` | `true` |
| `tools` | The tool in use and the tool calls so far | `true`, `false` | `true` |
| `limits` | The plan usage bars above the main card | `true`, `false` | `true` |
| `links` | The links each agent's replies gave: web pages and local files | `true`, `false` | `true` |
| `index` | The chat index on the main card, and the rule that asks Claude for `⚓` anchors | `true`, `false` | `true` |
| `btw` | The `Side question` button above the main card | `true`, `false` | `true` |
| `btw_memory` | Ask with `/aside` instead of `/btw`, and keep the answers on the main card. **Can use more tokens** | `true`, `false` | `false` |
| `open_at_start` | Open the pane as every session starts | `true`, `false` | `true` |
| `star_hint` | `★ star · github` on the count line, to star the repository | `true`, `false` | `true` |
| `files` | Which files each card lists, from those its agent wrote, edited or named by path in a reply | `all`, `markdown`, `off`, or extensions like `md, txt, html` | `all` |

### Palette

| Value | Look |
| --- | --- |
| `colorful` | Every agent gets its own color; the main session is always Claude orange. |
| `two-tone` | Only two muted colors: blue-gray for **teammates**, sand for **subagents**. The main session is always **gray**, and status words are plain. |

### Main card color

`main_color` sets the color of the main card and of the plan usage bars. Left empty, the main card is Claude orange in `colorful` and gray in `two-tone`. A value it does not know keeps that default.

### Notifications

Sent through the notification channel set in Claude Code: iTerm2, kitty, Ghostty, or the terminal bell. If no channel is set, nothing is sent and the pane still shows the change.

## Update

What changed in each version, from 1.0.0 on: [releases](https://github.com/shaasa/agent-sidebar/releases).

### Automatic updates
Claude Code does not auto-update plugins from third-party marketplaces unless you turn it on. To turn it on:

1. Run `/plugin`.
2. Open the **Marketplaces** tab.
3. Select `agent-sidebar` and turn on **auto-update**.

### By hand

At the prompt, run `/plugin`, pick `agent-sidebar` and choose **update**. The running session reloads the mod, no restart needed.

From a shell (applies to sessions started afterwards):

```
claude plugin marketplace update agent-sidebar
claude plugin update agent-sidebar@agent-sidebar
```

## What it runs and what it sends

`agent-sidebar` is a Claude Code mod: one hooks module, `hooks/register.tsx`, with no other code, no dependencies and no scripts.

### What each hook does
| Hook | What it does |
| --- | --- |
| `session.start` | Registers the `/agent-sidebar` command. Once a second it reads the session's agent list (`$.agent.list`) the session's figures (`$.session.usage`, `$.session.model`), updates the pane, opens the pane when a new agent appears (and as the session starts, with `open_at_start`), and sends a notification when an agent finishes or fails. |
| `turn.step` | Notes the links and the paths of existing files in its reply text, for the cards. It changes nothing in the step. |
| `tool.call` | Notes which tool each agent starts and when it ends, and counts the calls, for the cards. After a `Write`, `Edit` or `NotebookEdit` that worked it notes the file's path, for the card's file list. It changes nothing in the call and never stops one. |
| `turn.start`, `turn.complete` | Mark the main session as running or idle, for the main card. They change nothing in the turn. |
| `command.run` (`/agent-sidebar`) | Opens the pane. |
| `command.run` (`/aside`) | With `btw_memory` on: keeps the question you typed, asks it to a fork of the conversation and keeps the answer. |
| `ui.render` on `Pane` | Draws the pane, and the preview of the file you clicked. |
| `session.compact` | With `index` on: notes when the main conversation is summarized, so a click on an older index entry reads that part from the transcript. The summary goes on unchanged. |
| `prompt.compose` | With `index` on: adds a short section to the main session's system prompt asking Claude to mark parts of its replies with `⚓ Title`, and to point back to them instead of repeating. Nothing else in the prompt changes. |
| `ui.render` on `AssistantMessage` | With `index` on: reads the `⚓` lines of each drawn reply, for the index, and draws the reply without them. The stored reply, which Claude reads, is unchanged. |
| `ui.render` on `AgentRow` | Hides the rows of Claude Code's own agent list under the prompt. The agents themselves are untouched. |

### What it sends, and where (egress)
- **Nothing leaves your computer** of its own. No web requests, no other plugin called, no files of its own written: the files, links and index lists are kept in the session's transcript, as Claude Code keeps a conversation's state. The one exception is the `★ star` you press yourself, below. The only files it reads are the ones you click to preview, and the session's own transcript when you click an index entry the chat no longer shows; for a path named in a reply it only checks that the file exists.
- **The index rule** (option `index`) is a few lines of fixed text added to Claude's system prompt, so it goes to the model with every request of the main session, like the rest of Claude Code's prompt. It holds nothing of yours.
- **The star** (option `star_hint`): only when you press `★ star`, the mod runs your own `gh` to star `shaasa/agent-sidebar` on GitHub, signed in as you. It sends nothing else, and never runs unpressed. Without `gh`, the press opens the repository page in your browser instead, as the `github` link does.
- **Notifications** are the only other way out of Claude Code, and only to your own desktop: `$.ui.notify` hands the text to the notification channel set in Claude Code (iTerm2, kitty, Ghostty or the terminal bell). The text is the agent's name, description, status and elapsed time. It is sent only when an agent finishes or fails, and never with the `notifications` option off.

Every call the mod makes, and what it does:

| Call | What it does | Sends anything out? |
| --- | --- | --- |
| `$.ui.notify` | Shows a system notification on your computer through Claude Code's notification channel. | Only to your own desktop, as above. |
| `$.agent.list` | Reads the session's subagents and teammates. | No |
| `$.session.usage` | Reads the session's cost estimate, context use, prompt cache and plan usage windows: the figures of `/cost` and the status line. | No |
| `$.session.model` | Reads the main session's model. | No |
| `$.clock.every`, `$.clock.now` | Run the once-a-second refresh and read the time. | No |
| `$.command.register` | Adds the `/agent-sidebar` command. | No |
| `$.state.get`, `$.state.set` | Keep what the pane shows in the session's memory; the files, links and index lists with the conversation (`lasts: "transcript"`), so a summary, a resume or a reload keeps them. | No |
| `$.ui.open`, `$.ui.panes` | Open the pane, and check whether it is open. | No |
| `$.ui.resolve` | Gets the elements the pane is drawn with. | No |
| `$.ui.view` | Switches the view to the agent whose card you clicked. | No |
| `$.prompt.fill` | Puts `/btw ` or `/aside ` at the prompt when you press `Side question`. Only on your press. | No |
| `$.model.fork` | With `btw_memory` on, only for an `/aside` you typed: sends the conversation and your question to the session's model, the provider Claude Code already uses. | No |
| `$.ui.toast` | Shows a short message inside Claude Code when that switch, or a preview, fails. | No |
| `$.fs.read` | Reads the file you clicked, to preview it; and the session's transcript, in pieces, when you click an index entry the chat no longer shows. | No |
| `$.fs.stat` | Checks that a path named in a reply is a file, to list it. It does not read the file. Also reads the transcript's size, to read it in pieces. | No |
| `$.session.info` | Reads where the session's transcript is, for an index entry the chat no longer shows. | No |
| `$.session.cwd`, `$.env.get` | Read the working directory and `HOME`, to complete relative and `~/` paths. | No |
| `$.ui.close` | Closes the preview. | No |
| `$.ui.scroll` | Scrolls the chat to the reply of the index entry you clicked. | No |
| `$.clock.after` | Notes a reply's `⚓` lines right after it is drawn. | No |
| `$.process.run` | Runs `gh api -X PUT user/starred/shaasa/agent-sidebar` when you press `★ star`; if that fails, the system's opener (`open` on macOS, `xdg-open` on Linux, `rundll32 url.dll,FileProtocolHandler` on Windows) with the repository page. Also the opener with a local file when you press its link, or a PDF, image or Office file in the file list. | Yes: your star, to GitHub, through your `gh`. Only on your press. |
| `$.session.machine` | Reads the system's name, to pick the opener. | No |
| `$.store.get`, `$.store.set` | Remember across sessions that you starred, to hide the star. | No |

## Develop

```
claude --plugin-dir ./agent-sidebar   # run a session with the mod loaded from this folder
claude plugin validate .              # check the manifest and the hooks module
claude plugin test .                  # run the tests in tests/
```

## License

[MIT with the Commons Clause](LICENSE): use it, at work too, change it and share it, but do not sell it. Versions up to 1.0.0 stay under plain MIT.
