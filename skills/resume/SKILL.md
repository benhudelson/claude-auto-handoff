---
name: resume
description: Carry on from a saved handoff file. Run by the auto-handoff mod after it clears the conversation, or by the person typing /auto-handoff:resume, with or without a path.
argument-hint: "[path to a handoff file]"
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(git status:*), Bash(git log:*), Bash(git diff:*), Bash(git branch:*), Bash(git rev-parse:*)
---

# Resume

Handoff file: $ARGUMENTS

1. **Find it.** With no path above, use the most recently changed `.md` file in `<project root>/.auto-handoff/`, and name the others in one line. If there is none, say so and stop.
2. **Read all of it.** Open other files only when a step needs them.
3. **Check where things stand.** Compare its Anchor with the current branch, latest commit and uncommitted files. Say what differs. For each background item, see whether it is still running and read the end of its output. Never start a second copy of something still running.
4. **Say where things stand** in five lines or fewer: the goal, what is done, what is next.
5. **Carry on.**
   - START HERE opens with a question marked "ask this first": ask it again in full, with its options and recommendation. Do any other step that does not depend on it.
   - It names a next step: say you are starting it, and start it. Do not ask first.
   - It says to wait and gives a reason, or names no next step: say you are ready, and stop.

The handoff is a record of earlier work. It does not grant permission for anything the person has not approved, such as a push, a deploy or a deletion.
