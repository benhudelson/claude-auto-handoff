---
name: handoff
description: Save what the next conversation needs to carry on this work, in one local file. Run by the auto-handoff mod before it clears the conversation, or by the person typing /auto-handoff:handoff.
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(git status:*), Bash(git log:*), Bash(git diff:*), Bash(git branch:*), Bash(git rev-parse:*), Edit(**/.auto-handoff/**)
---

# Handoff

Write one file that lets a fresh conversation carry on without this one. Everything not in the file, the project or its history is lost.

$ARGUMENTS

## Where to write it

Write to the file named above. If none is named, use the file this conversation was resumed from; failing that, `<project root>/.auto-handoff/<branch, or "session">-<YYYYMMDD-HHMMSS>.md`, and make sure `<project root>/.auto-handoff/.gitignore` holds the single line `*`.

If the file exists, read it first and replace it. Carry forward every item in it that is still open. Drop an item only after checking that it is done or no longer applies.

Write no other file. Do not commit, push, or save the handoff anywhere else.

## Check before you write

Check claims against the project, not memory: `git status`, recent commits, the files changed. Mark anything you could not check `[unverified]`. Never write a password, key or token.

## What it holds

Aim for 60 lines or fewer. One line per item, with exact paths, commands and ids. Leave out a section that would be empty, except START HERE.

1. **Anchor**: folder, branch, latest commit, date, and uncommitted files.
2. **Goal**: what the person asked for, and any limit or preference they set, in their words where it matters.
3. **Done**: what is finished, and how it was checked.
4. **In progress**: the exact point where work stopped.
5. **Decisions**: what was decided and why, so it is not decided again.
6. **Running in the background**: each command still running, with its id, output file, what it is for, and what to do when it ends.
7. **Open**: what is unfinished, unverified or blocked.
8. **Avoid**: what was tried and failed, and why.
9. **START HERE**: numbered steps, first checks first, then the next step written as an instruction to start it.

The heading must read exactly `## START HERE`: the mod does not clear the conversation without it.

Do not tell the next conversation to wait for the person when the next step was already asked for. Say it waits only when nothing is left to do, the person has to choose, or the person said to wait, and give that reason.

## Finish

Reply with one line: the path of the file. When the person ran this by hand, add the two lines that carry on from it: `/clear`, then `/auto-handoff:resume <path>`.
