import type { EngineInterface, Register } from 'claude-code'

import { JUDGE_SYSTEM, judgePrompt, readVerdict } from './judge'

// watching -> handoff (skill running) -> ready (saved, about to clear) -> clearing -> watching.
// A turn that starts in `ready` or `clearing` makes the handoff old: back to
// watching, and the end of that turn starts a new handoff.
// `stopped` lasts until the conversation changes.
type Phase = 'watching' | 'handoff' | 'ready' | 'clearing' | 'stopped'

type Target = { file: string; folder: string }

const SETTLE_MS = 1500
const RETRIES = 8
const FOLDER = '.auto-handoff'
const HANDOFF = 'auto-handoff:handoff'
const RESUME = 'auto-handoff:resume'

// Claude Code compacts the conversation by itself near the end of the window, so
// on a small window both limits come down to stay ahead of that.
const SOFT_SHARE = 0.65
const HARD_SHARE = 0.75

let soft = 200_000
let hard = 270_000

let phase: Phase = 'watching'
let turnsStarted = 0
let inFlight = 0 // work whose result would be lost by clearing
let carried: string[] = [] // work that outlives the clear
let startedAt = 0
let target: Target | undefined

const tell = ($: EngineInterface, text: string) => {
  $.ui.log(text)
  void $.ui.notify(text, { title: 'Auto handoff' }).catch(() => {})
}

const stop = ($: EngineInterface, why: string) => {
  phase = 'stopped'
  tell($, `stopped, nothing was cleared: ${why}`)
}

const backToWatching = () => {
  if (phase === 'ready') phase = 'watching'
}

const git = async ($: EngineInterface, cwd: string, ...args: string[]) => {
  // No git on this machine counts as "not a git folder".
  const run = await $.process.run(['git', '-C', cwd, ...args]).catch(() => undefined)
  return run?.exitCode === 0 ? run.stdout.trim() : undefined
}

// One conversation keeps one file: a session that was itself resumed from a handoff
// writes back to it, and any other gets a new one, so two sessions never share.
const findTarget = async ($: EngineInterface): Promise<Target> => {
  const cwd = await $.session.cwd()
  const resumed = await resumedFrom($)
  if (resumed) return { file: resumed, folder: resumed.replace(/[\\/][^\\/]*$/, '') }

  const root = (await git($, cwd, 'rev-parse', '--show-toplevel')) || cwd
  const branch = (await git($, cwd, 'branch', '--show-current')) || 'session'
  const when = new Date(await $.clock.now()).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
  const folder = `${root}/${FOLDER}`
  return { file: `${folder}/${branch.replace(/[^A-Za-z0-9._-]/g, '-')}-${when}.md`, folder }
}

const resumedFrom = async ($: EngineInterface): Promise<string | undefined> => {
  for (const row of (await $.session.messages()).reverse()) {
    if (row.role !== 'user' || !row.text.includes(`<command-name>/${RESUME}</command-name>`)) continue
    const file = row.text.match(/<command-args>([^<]*)<\/command-args>/)?.[1]?.trim()
    return file && file.includes(FOLDER) && (await $.fs.exists(file)) ? file : undefined
  }
  return undefined
}

// Watching an artifact for comments is listed as background work, but it never
// ends, so the handoff neither waits for it nor lists it.
const isPageWatch = (task: { type: string; description: string }) =>
  task.type === 'monitor' && task.description.startsWith('live updates for artifact https://claude.ai/')

// Shells and monitors belong to the session, not the conversation: they run on
// through the clear and wake the next conversation. It only has to know of them.
const outlivesClear = (task: { type: string }) => task.type === 'shell' || task.type === 'monitor'

const isIdle = async ($: EngineInterface) => (await $.session.info()).state?.status === 'idle'
const hasDraft = async ($: EngineInterface) => (await $.prompt.read()).text.trim() !== ''

// Runs `step` once the session is idle, unless another turn starts first.
const whenIdle = ($: EngineInterface, step: () => Promise<void>, onBusy: () => void) => {
  const seen = turnsStarted
  let tries = 0
  const attempt = async () => {
    if (turnsStarted !== seen) return onBusy()
    if (await isIdle($)) return step()
    tries += 1
    if (tries >= RETRIES) return onBusy()
    $.clock.after(SETTLE_MS, run)
  }
  const run = () => void attempt().catch(error => stop($, String(error)))
  $.clock.after(SETTLE_MS, run)
}

const consider = async ($: EngineInterface, answer: string) => {
  const { tokens = 0, window } = (await $.session.usage()).context
  const softAt = window ? Math.min(soft, window * SOFT_SHARE) : soft
  const hardAt = window ? Math.min(hard, window * HARD_SHARE) : hard
  if (tokens < softAt || inFlight > 0 || (await hasDraft($))) return

  const seen = turnsStarted
  const request = (await $.session.messages())
    .reverse()
    .find(row => row.role === 'user' && row.text.trim() !== '' && !row.toolResults?.length)
  const judged = await $.model.complete({
    model: 'haiku',
    system: JUDGE_SYSTEM,
    prompt: judgePrompt(request?.text ?? '', answer),
  })
  const verdict = judged.isAnswered ? readVerdict(judged.text) : undefined
  // Below the hard limit only unfinished work waits. An open question never does: it
  // is carried over and asked again on resume.
  const isTime =
    tokens >= hardAt || verdict === 'finished' || verdict === 'asking' || (verdict === 'partway' && carried.length > 0)
  if (!isTime || turnsStarted !== seen || phase !== 'watching' || (await hasDraft($))) return

  phase = 'handoff'
  const found = await findTarget($)
  target = found
  startedAt = await $.clock.now()
  // Keeps the folder out of git without touching the project's own ignore file.
  await $.fs.write(`${found.folder}/.gitignore`, '*\n')
  tell($, `context is at ${Math.round(tokens / 1000)}K tokens. Handing off, then clearing. Press Esc to cancel.`)
  await $.command.run({
    command: HANDOFF,
    args:
      'Automatic run by the auto-handoff mod; the conversation is cleared right after this turn. ' +
      'Do not ask questions and do not start new work. ' +
      'If a question to the user is still open, copy it word for word, with its options and your recommendation, to the top of START HERE, ' +
      'marked "ask this first, nothing was answered". Do not answer it or act on it. ' +
      (carried.length
        ? 'This background work keeps running through the clear and will wake the next session. List each item under ' +
          'a "Running in the background" heading, with its id, command, output file, what it is for, and what to do when it ends. ' +
          `Do not stop or restart it:\n- ${carried.join('\n- ')}\n`
        : '') +
      `Write the handoff to ${found.file}.`,
  })
}

const problemWith = async ($: EngineInterface, { file }: Target) => {
  const stat = await $.fs.stat(file).catch(() => undefined)
  if (!stat) return `no handoff file at ${file}`
  if (stat.mtimeMs < startedAt) return `the handoff file was not updated: ${file}`
  if (!(await $.fs.read(file)).includes('START HERE')) return `the handoff file has no START HERE section: ${file}`
  return undefined
}

const clearAndResume = async ($: EngineInterface): Promise<void> => {
  if (!target || phase !== 'ready') return
  if (inFlight > 0) return stop($, 'background work is still running')
  const problem = await problemWith($, target)
  if (problem) return stop($, problem)
  if (await hasDraft($)) {
    // Wait for the person to send or delete what they are typing.
    return whenIdle($, () => clearAndResume($), () => backToWatching())
  }

  if (phase !== 'ready') return // a turn started during the checks above
  phase = 'clearing'
  const { file } = target
  const refusal = await $.session.load({ messages: [] }).then(loaded => loaded.skip, String)
  if (refusal !== undefined) {
    // Enter empties the box a moment before its turn starts, so a message can get
    // in first. With no new turn soon after, something else is wrong: stop.
    $.clock.after(SETTLE_MS, () => {
      if (phase === 'clearing') stop($, refusal)
    })
    return
  }
  phase = 'watching'
  target = undefined
  await $.command
    .run({ command: RESUME, args: file })
    .catch(error => tell($, `cleared, but the resume did not start (${error}). Type /${RESUME} ${file}`))
}

export const register: Register = (on, options) => {
  soft = Number(options.softLimit ?? soft)
  hard = Number(options.hardLimit ?? hard)

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      turnsStarted += 1
      if (phase === 'ready' || phase === 'clearing') phase = 'watching'
    }
    return next(e)
  })

  on('classic.Stop', ($, e, next) => {
    if (e.agent_id === undefined) {
      const work = (e.background_tasks ?? []).filter(task => !isPageWatch(task))
      inFlight = work.filter(task => !outlivesClear(task)).length + (e.session_crons?.length ?? 0)
      carried = work.filter(outlivesClear).map(
        task => `${task.id} (${task.type}): ${task.description}${task.command ? `. Command: ${task.command}` : ''}`,
      )
    }
    return next(e)
  })

  // The person's own /clear or resume starts over.
  on('session.load', async ($, e, next) => {
    const result = await next(e)
    if (result.skip === undefined && phase !== 'clearing') phase = 'watching'
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    // Headless runs and `--agent` runs never hand themselves off.
    const isPersonal =
      (await $.session.surfaces()).includes('terminal') &&
      (await $.session.info()).agentType === undefined
    if (!isPersonal) return result

    if (phase === 'handoff') {
      if (e.reason !== 'answer') stop($, 'the handoff was interrupted')
      else {
        phase = 'ready'
        whenIdle($, () => clearAndResume($), () => backToWatching())
      }
    } else if (phase === 'watching' && e.reason === 'answer') {
      whenIdle($, () => consider($, e.answer), () => {})
    }
    return result
  })
}
