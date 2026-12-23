# Install steps for Claude

Follow these in order when a person asks you to install auto-handoff. Run the commands yourself. Stop and say what happened if a step fails.

| # | Do | Expect |
|---|---|---|
| 1 | `claude --version` | 2.1.354 or later. That is the version this was tested on; an older one may not load mods. If it is older, ask the person before running `claude update` |
| 2 | `claude plugin list` | No other plugin named `auto-handoff`. Two copies would both try to hand off: ask the person which to keep |
| 3 | From GitHub: `claude plugin install auto-handoff --marketplace benhudelson/claude-auto-handoff`. From a folder: the same, with the full path of this folder in place of `benhudelson/claude-auto-handoff` | A success message |
| 4 | `claude plugin list` | `auto-handoff@claude-auto-handoff`, enabled |
| 5 | `claude plugin test <folder>` and `claude plugin validate <folder>`, when you have this folder on disk | All tests pass; validation passes |
| 6 | Tell the person to type `/reload-plugins` in each session already open | New sessions need nothing |

Do not copy files into `~/.claude/` by hand, and do not edit the person's settings: the install does everything.

## Change the limits

```
claude plugin install auto-handoff@claude-auto-handoff --config softLimit=150000 --config hardLimit=200000
```

Or in a session, `/plugin`, then auto-handoff, then its options.

## See it work

1. Set both limits low for one session, in a scratch folder:

   ```
   claude --settings '{"pluginConfigs":{"auto-handoff@claude-auto-handoff":{"options":{"softLimit":1000,"hardLimit":1000}}}}'
   ```

2. Ask for something small, such as "create hello.txt".
3. When it finishes, the mod says it is handing off. The conversation then clears and `/auto-handoff:resume` runs by itself.
4. Close that session. With limits this low it hands off after every turn.

## Remove it

```
claude plugin uninstall auto-handoff@claude-auto-handoff
claude plugin marketplace remove claude-auto-handoff
```

Handoff files stay in each project's `.auto-handoff/` folder until someone deletes them.
