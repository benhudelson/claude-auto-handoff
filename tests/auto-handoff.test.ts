import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'

const FINISHED = 'finished'
const PARTWAY = 'partway'
const ASKING = 'asking'

type World = {
  tokens: number
  window: number
  kind: string
  branch: string
  root: string
  draft: string
  agentType?: string
  resumedAs?: string
  isHeld?: boolean
  savedAt: number
  saved: string
}

// Stands for the engine. `calls` lists what the mod did, in order.
const setUp = (on: On, change: Partial<World> = {}) => {
  const w: World = {
    tokens: 210_000, window: 1_000_000, kind: FINISHED, branch: 'main', root: '/r', draft: '',
    savedAt: 1e9, saved: '## START HERE', ...change,
  }
  const calls: string[] = []
  const files: (string | undefined)[] = []
  const written: string[] = []
  const briefs: string[] = []
  const clock = mock.clock(on, { now: 1000 })
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('classic.Stop', () => ({}))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('session.info', () => ({
    value: { transcriptPath: '', agentType: w.agentType, state: { status: 'idle' } } as never,
  }))
  on('session.usage', () => ({
    value: { startedAt: 0, rateLimits: [], context: { tokens: w.tokens, window: w.window } },
  }))
  on('session.cwd', () => ({ value: '/r/sub' }))
  on('session.messages', () => ({
    value: (w.resumedAs
      ? [{ role: 'user', toolUses: [], text: `<command-name>/auto-handoff:resume</command-name>\n<command-args>${w.resumedAs}</command-args>` }]
      : []) as never,
  }))
  on('prompt.read', () => ({ value: { text: w.draft, cursor: 0 } }))
  on('model.complete', () => ({ value: w.kind ? { isAnswered: true, text: w.kind, usage: {} } : { isAnswered: false, reason: 'empty-reply' } }) as never)
  on('ui.log', () => ({ value: undefined }))
  on('ui.notify', (_, e) => {
    calls.push(`tell: ${e.text}`)
    return { value: { isSent: true, channel: 'x' } } as never
  })
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: w.saved }) as never)
  on('fs.write', (_, e) => {
    written.push(e.path)
    return { value: undefined } as never
  })
  on('fs.stat', () => ({
    value: { kind: 'file', size: 1, mtimeMs: w.savedAt, isLink: false, version: 1 },
  }))
  on('process.run', (_, e) => {
    const out = e.argv.includes('--show-toplevel') ? w.root : w.branch
    return { value: { exitCode: out ? 0 : 128, stdout: out, stderr: '' } } as never
  })
  on('command.run', (_, e) => {
    calls.push(`/${e.command} ${e.command.endsWith(':resume') ? e.args : ''}`.trim())
    if (e.command.endsWith(':handoff')) briefs.push(e.args ?? '')
    if (e.command.endsWith(':handoff')) files.push(e.args?.match(/Write the handoff to (.*)\.$/)?.[1])
    return {}
  })
  on('session.load', (_, e, next) => {
    calls.push(`clear ${JSON.stringify(e.messages)}`)
    if (w.isHeld) throw new Error('a turn holds the conversation')
    return next(e)
  })
  const acts = () => calls.filter(c => !c.startsWith('tell'))
  return { w, calls, files, briefs, written, acts, clock }
}

type Setup = ReturnType<typeof setUp>
let turn = 0
const runTurn = async ($: any, { clock }: Setup, more: object = {}, background: object[] = []) => {
  turn += 1
  const turnId = `t${turn}`
  await $.turn.start({ turnId, ...more })
  await $.classic.Stop({ stop_hook_active: false, background_tasks: background })
  await $.turn.complete({ turnId, answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer', ...more })
  await clock.advance(2000)
}

// The kit has no conversation to clear: it refuses, so /resume never follows
// here. The step after a real clear is checked in a live session.
const ALL = ['/auto-handoff:handoff', 'clear []']

describe('when it starts', () => {
  const cases: [string, Partial<World>, boolean][] = [
    ['199K, finished', { tokens: 199_000 }, false],
    ['200K, finished', { tokens: 200_000 }, true],
    ['269K, partway', { tokens: 269_000, kind: PARTWAY }, false],
    ['270K, partway', { tokens: 270_000, kind: PARTWAY }, true],
    ['199K, a question is open', { tokens: 199_000, kind: ASKING }, false],
    ['200K, a question is open', { tokens: 200_000, kind: ASKING }, true],
    ['269K, the judge gave no answer', { tokens: 269_000, kind: '' }, false],
    ['270K, the judge gave no answer', { tokens: 270_000, kind: '' }, true],
    ['something typed in the box', { draft: 'wait' }, false],
    ['small window, 129K of 200K, finished', { window: 200_000, tokens: 129_000 }, false],
    ['small window, 130K of 200K, finished', { window: 200_000, tokens: 130_000 }, true],
    ['small window, 149K of 200K, partway', { window: 200_000, tokens: 149_000, kind: PARTWAY }, false],
    ['small window, 150K of 200K, partway', { window: 200_000, tokens: 150_000, kind: PARTWAY }, true],
    ['a folder without git', { root: '', branch: '' }, true],
    ['an --agent run', { agentType: 'technical' }, false],
  ]
  for (const [name, world, starts] of cases) {
    test(`${name}: ${starts ? 'hands off' : 'waits'}`, async ($, on) => {
      const s = setUp(on, world)
      await runTurn($, s)
      expect(s.acts()).toEqual(starts ? ['/auto-handoff:handoff'] : [])
    })
  }

  // A shell outlives the clear and wakes the next session when it ends.
  test('a shell running: hands off, lists it, and clears', async ($, on) => {
    const s = setUp(on)
    const shell = { id: 'b7', type: 'shell', status: 'running', description: 'Full test run', command: 'npm test' }
    await runTurn($, s, {}, [shell])
    await runTurn($, s, {}, [shell])
    expect(s.acts()).toEqual(ALL)
    expect(s.briefs[0]).toContain('b7 (shell): Full test run. Command: npm test')
  })

  test('200K, only waiting on a shell: hands off', async ($, on) => {
    const s = setUp(on, { tokens: 200_000, kind: PARTWAY })
    await runTurn($, s, {}, [{ id: 'b7', type: 'shell', status: 'running', description: 'Full test run' }])
    expect(s.acts()).toEqual(['/auto-handoff:handoff'])
  })

  test('a question is open while a shell runs: hands off', async ($, on) => {
    const s = setUp(on, { tokens: 210_000, kind: ASKING })
    await runTurn($, s, {}, [{ id: 'b7', type: 'shell', status: 'running', description: 'Full test run' }])
    expect(s.acts()).toEqual(['/auto-handoff:handoff'])
  })

  test('an open question is carried over', async ($, on) => {
    const s = setUp(on, { kind: ASKING })
    await runTurn($, s)
    expect(s.briefs[0]).toContain('ask this first, nothing was answered')
  })

  test('nothing running: the handoff is not told about background work', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s, {}, [WATCH])
    expect(s.briefs[0]).not.toContain('background')
  })

  test('a subagent running: waits', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s, {}, [{ id: 'a', type: 'subagent', status: 'running', description: 'x' }])
    expect(s.acts()).toEqual([])
  })

  // A page watch never ends.
  const WATCH = {
    id: 'svoyo4d31', type: 'monitor', status: 'running',
    description: 'live updates for artifact https://claude.ai/artifact/abc123 (watch requested)',
  }

  test('a page being watched: hands off and clears', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s, {}, [WATCH])
    await runTurn($, s, {}, [WATCH])
    expect(s.acts()).toEqual(ALL)
  })

  test('a page watch beside a real monitor: lists only the monitor', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s, {}, [WATCH, { id: 'm', type: 'monitor', status: 'running', description: 'errors in deploy.log' }])
    expect(s.acts()).toEqual(['/auto-handoff:handoff'])
    expect(s.briefs[0]).toContain('m (monitor): errors in deploy.log')
    expect(s.briefs[0]).not.toContain('live updates')
  })

  test('a subagent ending: ignored', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s, { agentId: 'a1' })
    expect(s.acts()).toEqual([])
  })
})

describe('after the handoff turn', () => {
  test('saved: clears', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s)
    await runTurn($, s)
    expect(s.acts()).toEqual(ALL)
  })

  const bad: [string, Partial<World>][] = [
    ['old file', { savedAt: 5 }],
    ['no START HERE', { saved: 'half' }],
  ]
  for (const [name, world] of bad) {
    test(`${name}: never clears, and says so`, async ($, on) => {
      const s = setUp(on, world)
      await runTurn($, s)
      await runTurn($, s)
      await runTurn($, s)
      expect(s.acts()).toEqual(['/auto-handoff:handoff'])
      expect(s.calls.at(-1)).toContain('nothing was cleared')
    })
  }

  test('Esc during the handoff: never clears', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s)
    await runTurn($, s, { reason: 'aborted', isAborted: true })
    await runTurn($, s)
    expect(s.acts()).toEqual(['/auto-handoff:handoff'])
  })

  test('typing when it is about to clear: waits for the draft', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s)
    s.w.draft = 'hold on'
    await runTurn($, s)
    await s.clock.advance(60_000)
    expect(s.acts()).toEqual(['/auto-handoff:handoff'])
    s.w.draft = ''
    await s.clock.advance(2000)
    expect(s.acts()).toEqual(ALL)
  })
})

describe('a clear that is refused', () => {
  // Enter empties the box just before the turn starts.
  test('the person pressed Enter: hands off again after that turn', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s)
    s.w.draft = 'messages received'
    await runTurn($, s)
    s.w.draft = ''
    s.w.isHeld = true
    await s.clock.advance(1500)
    expect(s.acts()).toEqual(ALL)
    s.w.isHeld = false
    await runTurn($, s)
    expect(s.acts()).toEqual([...ALL, '/auto-handoff:handoff'])
    expect(s.calls.join()).not.toContain('nothing was cleared')
    await runTurn($, s)
    expect(s.acts()).toEqual([...ALL, ...ALL])
  })

  test('a message sent while it waits for the typing: never clears on the old handoff', async ($, on) => {
    const s = setUp(on)
    await runTurn($, s)
    s.w.draft = 'one more thing'
    await runTurn($, s)
    s.w.draft = ''
    await runTurn($, s)
    expect(s.acts()).toEqual(['/auto-handoff:handoff', '/auto-handoff:handoff'])
    await runTurn($, s)
    expect(s.acts()).toEqual(['/auto-handoff:handoff', ...ALL])
  })

  test('refused with no new turn: stops, says so, and does not loop', async ($, on) => {
    const s = setUp(on, { isHeld: true })
    await runTurn($, s)
    await runTurn($, s)
    await s.clock.advance(10_000)
    expect(s.calls.at(-1)).toContain('nothing was cleared')
    await runTurn($, s)
    expect(s.acts()).toEqual(ALL)
  })
})

describe('which file', () => {
  const OLD = '/r/.auto-handoff/main-old one.md'
  const places: [string, Partial<World>, RegExp][] = [
    ['a new file at the project root', {}, /^\/r\/\.auto-handoff\/main-\d{8}-\d{6}\.md$/],
    ['a branch name made safe', { branch: 'fix/a b' }, /^\/r\/\.auto-handoff\/fix-a-b-\d{8}-\d{6}\.md$/],
    ['no git: the working folder', { root: '', branch: '' }, /^\/r\/sub\/\.auto-handoff\/session-\d{8}-\d{6}\.md$/],
    ['resumed from a handoff: the same file', { resumedAs: OLD }, /^\/r\/\.auto-handoff\/main-old one\.md$/],
    ['resumed with no path: a new file', { resumedAs: ' ' }, /^\/r\/\.auto-handoff\/main-\d{8}-\d{6}\.md$/],
  ]
  for (const [name, world, file] of places) {
    test(name, async ($, on) => {
      const s = setUp(on, world)
      await runTurn($, s)
      expect(s.files[0]).toMatch(file)
      expect(s.written).toEqual([s.files[0]!.replace(/[^/]*$/, '.gitignore')])
    })
  }
})
