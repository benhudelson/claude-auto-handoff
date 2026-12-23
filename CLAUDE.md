# claude-auto-handoff

A Claude Code mod that hands off, clears and resumes a long conversation. Asked to install it: follow `INSTALL.md`. What it does and its limits: `README.md`.

- `hooks/register.ts` decides when, checks the handoff was saved, clears, and resumes. `hooks/judge.ts` asks a small model whether the work is at a stopping point.
- `skills/handoff` writes the file; `skills/resume` reads it. The mod runs them as `auto-handoff:handoff` and `auto-handoff:resume`, and looks for the text `START HERE`: change a name in both places.
- Keep it self-contained: no other plugin, skill, terminal app or project setting may be needed.
- After any change run `claude plugin test .` and `claude plugin validate .`, and raise `version` in `.claude-plugin/plugin.json`, or installed copies will not update.
