# auto-handoff

A Claude Code mod for long conversations. When a conversation passes a size limit, it:

1. asks Claude to save a handoff file with everything the next conversation needs,
2. checks that the file was saved,
3. clears the conversation,
4. resumes from the file and carries on.

Nobody has to type anything.

## Install

Ask Claude Code: "Install the mod in this repo. Follow INSTALL.md." Or type this in a terminal session:

```
/plugin install auto-handoff --marketplace benhudelson/claude-auto-handoff
```

To install from a local copy, use the full path of its folder in place of `benhudelson/claude-auto-handoff`.

It needs nothing else: no other plugin, terminal app or project setting. It was built and tested on Claude Code 2.1.354 on macOS. Other versions and systems are untested.

## When it hands off

| Conversation size | What happens |
|---|---|
| Under the soft limit (200,000 tokens) | Nothing |
| Past the soft limit | Hands off when the work is finished, or when Claude is waiting for your answer. An open question is asked again after the resume |
| Past the hard limit (270,000 tokens) | Hands off at the next pause, even with work unfinished |

On a model with a smaller context window, the limits drop to 65% and 75% of the window. A 200,000-token window gives 130,000 and 150,000.

It waits while you have text in the message box, while a helper agent is running, and while a scheduled prompt is set. Shell commands keep running through the clear, and the handoff lists them. Press Esc during the handoff to cancel. If the file was not saved properly, nothing is cleared.

It works in terminal sessions only, and is on in every project once installed.

## By hand

| Type | To |
|---|---|
| `/auto-handoff:handoff` | Save a handoff without clearing |
| `/auto-handoff:resume` | Carry on from the newest handoff, or add a path to choose one |

## Where handoffs go

`.auto-handoff/` in the project's top folder, one file per conversation. The folder tells git to ignore it, so nothing is committed or pushed. Files stay until you delete them.

## Good to know

- Past the soft limit, each pause makes one short call to Claude Haiku to judge whether the work is at a stopping point. It counts toward your usage.
- Writing the handoff file is allowed without a prompt, even in the mode that asks before edits. Anything else Claude does still follows your permission settings, and a prompt during the handoff waits for you.
- `/clear` starts a new session in Claude Code's own list. The old conversation is still there under `/resume`.

Change the limits, try it safely, or remove it: `INSTALL.md`.
