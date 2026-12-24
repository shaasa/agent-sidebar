import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'agent-sidebar',
  component: 'Pane',
  requestId: 'agents',
  props: { title: 'Agents', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

test('a written file goes on its card, folds open, and a press previews it formatted', async ($, on) => {
  // Each hook here stands for the engine.
  on('tool.call', () => ({ result: {} }))
  on('clock.now', () => ({ value: 1000 }))
  on('fs.read', () => ({ value: '# Plan\r\n\r\nSome text' }))
  on('ui.panes', () => ({ value: [] }))
  let opened: unknown
  on('ui.open', (_, e) => {
    opened = e
    return { value: { isPlaced: true } }
  })

  await $.tool.call({ tool: 'Write', file_path: '/Users/bea/work/plan.md', content: '# Plan' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Files \(1\)/ }))?.text).toContain('Files (1)')
  expect(await ui.find({ type: 'Text', text: /plan\.md/ })).toBeUndefined()

  await ui.press({ key: 'files:main' })
  expect((await ui.find({ type: 'Text', text: /plan\.md/ }))?.text).toBe('plan.md')

  await ui.press({ key: 'file:main:0' })
  expect(opened).toMatchObject({ id: 'preview', title: 'plan.md', placement: 'full' })
  await ui.unmount()

  const shown = await $.ui.mount({ ...PANE, requestId: 'preview', props: { ...PANE.props, title: 'plan.md' }, surface: 'terminal' })
  expect((await shown.find({ type: 'Markdown' }))?.props).toMatchObject({ text: '# Plan\n\nSome text' })
  await shown.unmount()
})

test('a failed write lists nothing', async ($, on) => {
  on('tool.call', () => ({ result: 'no such folder', isError: true }))
  on('clock.now', () => ({ value: 1000 }))
  await $.tool.call({ tool: 'Write', file_path: '/nowhere/x.md', content: '' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Files/ })).toBeUndefined()
  await ui.unmount()
})

test('a long list shows a page at a time and the last files stay reachable', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  on('clock.now', () => ({ value: 1000 }))
  for (let i = 0; i < 30; i++) await $.tool.call({ tool: 'Write', file_path: `/w/f${i}.md`, content: '' })

  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 20 } }, surface: 'terminal' })
  await ui.press({ key: 'files:main' })
  // Newest first: f29 shows, f21 is the eighth, f20 waits for the next page.
  expect(await ui.find({ type: 'Text', text: /^f29\.md$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^f20\.md$/ })).toBeUndefined()
  for (let i = 0; i < 3; i++) await ui.press({ key: 'filepage:main' })
  expect(await ui.find({ type: 'Text', text: /^f0\.md$/ })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /of 30/ }))?.text).toContain('25–30 of 30')
  await ui.unmount()
})

test('a preview left with Esc closes, and a press shows the file whole again', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  on('clock.now', () => ({ value: 1000 }))
  on('clock.after', () => ({ value: undefined }))
  on('fs.read', () => ({ value: '# Plan' }))
  const closed: unknown[] = []
  on('ui.close', (_, e) => {
    closed.push(e)
    return { value: undefined }
  })
  let open = false
  on('ui.open', () => {
    open = true
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: open ? [{ id: 'preview', title: 'plan.md', isShown: true, isFocused: true, isPlaced: true }] : [] }))
  await $.tool.call({ tool: 'Write', file_path: '/w/plan.md', content: '# Plan' })

  const agents = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await agents.press({ key: 'files:main' })
  await agents.press({ key: 'file:main:0' })
  expect(closed.length).toBe(0)

  const full = await $.ui.mount({ ...PANE, requestId: 'preview', props: { ...PANE.props, placement: 'full' }, surface: 'terminal' })
  await full.unmount()
  const docked = await $.ui.mount({ ...PANE, requestId: 'preview', props: { ...PANE.props, placement: 'dock' }, surface: 'terminal' })
  await docked.unmount()
  for (let i = 0; i < 5; i++) await Promise.resolve()
  expect(closed.length).toBe(1)

  // Pressed again while still listed: closed first, then opened whole.
  await agents.press({ key: 'file:main:0' })
  expect(closed.length).toBe(2)
  await agents.unmount()
})

test('the links of a card fold open as clickable links', async ($, on) => {
  // What earlier replies left: one link on the main card.
  on('state.get', ($, e, next) =>
    e.key === 'links' ? { value: { value: { main: [{ url: 'https://github.com/a/b', label: 'the repo', at: 1 }] }, version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Links \(1\)/ }))?.text).toContain('Links (1)')
  await ui.press({ key: 'links:main' })
  expect((await ui.findAll({ type: 'Link' })).map(link => link.props.href)).toContain('https://github.com/a/b')
  await ui.unmount()
})

test('a file link opens the file with the system app', async ($, on) => {
  on('state.get', ($, e, next) =>
    e.key === 'links' ? { value: { value: { main: [{ url: 'file:///tmp/s/esempio.pdf', at: 1 }] }, version: 1 } } : next(e),
  )
  on('session.machine', () => ({ value: { sysname: 'Darwin', release: '24.1.0', machine: 'arm64', packageManagers: [], runtimes: [] } }))
  let ran: unknown
  on('process.run', (_, e) => {
    ran = e
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'links:main' })
  expect((await ui.find({ type: 'Text', text: /esempio\.pdf/ }))?.text).toBe('esempio.pdf')
  await ui.press({ key: 'link:main:0' })
  expect(JSON.stringify(ran)).toContain('["open","/tmp/s/esempio.pdf"]')
  await ui.unmount()
})

test('the index folds open on the main card, one pressable entry per anchor', async ($, on) => {
  // The jump itself ($.ui.scroll to a transcript row) has no stand-in in tests: checked on screen.
  on('state.get', ($, e, next) =>
    e.key === 'index' ? { value: { value: [{ id: 'msg-1', title: 'Scelta: dove salvare', at: 1 }], version: 1 } } : next(e),
  )
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Index \(1\)/ }))?.text).toContain('Index (1)')
  await ui.press({ key: 'index:main' })
  expect((await ui.find({ type: 'Text', text: /Scelta: dove salvare/ }))?.text).toBe('⚓ Scelta: dove salvare')
  await ui.unmount()
})

test('an entry older than the last summary shows its part from the transcript, read in pieces', async ($, on) => {
  on('state.get', ($, e, next) =>
    e.key === 'index' ? { value: { value: [{ id: 'msg-1', title: 'Decisione', at: 1 }], version: 1 } }
    : e.key === 'compactedAt' ? { value: { value: 5, version: 1 } }
    : next(e),
  )
  let scrolled = false
  on('ui.scroll', () => {
    scrolled = true
    return {}
  })
  on('session.info', () => ({ value: { transcriptPath: '/t/s.jsonl' } }))
  on('ui.toast', () => ({ value: undefined }))
  // A file past one piece: the first read ends inside the matching line, the second starts at that line.
  const first = JSON.stringify({ type: 'user', message: { content: 'perché' } }) + '\n'
  const match = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Intro\n⚓ Decisione\nUsiamo **A**' }] } }) + '\n'
  const firstBytes = new TextEncoder().encode(first).length
  on('fs.stat', () => ({ value: { kind: 'file', size: 4_000_000 + firstBytes, mtimeMs: 0, isLink: false } }))
  const reads: number[] = []
  on('fs.read', (_, e) => {
    const offset = e.offset ?? 0
    reads.push(offset)
    return { value: offset === 0 ? first + match.slice(0, 20) : match }
  })
  on('ui.panes', () => ({ value: [] }))
  let opened: unknown
  on('ui.open', (_, e) => {
    opened = e
    return { value: { isPlaced: true } }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'index:main' })
  await ui.press({ key: 'anchor:main:0' })
  expect(scrolled).toBe(false)
  expect(reads).toEqual([0, firstBytes])
  expect(JSON.stringify(opened)).toContain('"placement":"full"')
  await ui.unmount()
  const shown = await $.ui.mount({ plugin: 'agent-sidebar', component: 'Pane', requestId: 'preview', props: { ...PANE.props, title: 'p', placement: 'full' }, surface: 'terminal' })
  expect((await shown.find({ type: 'Text', text: /from the transcript/ }))?.text).toContain('⚓ Decisione · from the transcript')
  expect(JSON.stringify(await shown.find({ type: 'Markdown' }))).toContain('Usiamo **A**')
  await shown.unmount()
})

for (const [name, reply, shownText] of [
  ['keeps its answer', { isAnswered: true, text: 'Un remo.' }, 'Un remo.'],
  ['says why there is none', { isAnswered: false, reason: 'nothing-to-fork' }, 'No answer: nothing-to-fork.'],
] as const) {
  test(`with btw_memory, a question asked with /aside ${name} and reads again in the preview`, { options: { btw_memory: true } }, async ($, on) => {
    const clock = mock.clock(on, { now: 1000 })
    on('model.fork', () => ({ value: reply as never }))
    on('ui.panes', () => ({ value: [] }))
    on('ui.open', () => ({ value: { isPlaced: true } }))
    let filled = ''
    on('prompt.fill', (_, e) => {
      filled = e.text
      return { isFilled: true }
    })
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: 'btw:ask' })
    expect(filled).toBe('/aside ')
    await ui.unmount()

    await $.command.run({ command: 'aside', args: "cos'è il remo kepler" } as never)
    await clock.advance(1)

    const again = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await again.press({ key: 'btw:main' })
    await again.press({ key: 'btw:main:0' })
    await again.unmount()
    const shown = await $.ui.mount({ plugin: 'agent-sidebar', component: 'Pane', requestId: 'preview', props: { ...PANE.props, title: 'p', placement: 'full' }, surface: 'terminal' })
    expect((await shown.find({ type: 'Text', text: /aside · / }))?.text).toContain("aside · cos'è il remo kepler")
    expect(JSON.stringify(await shown.find({ type: 'Markdown' }))).toContain(shownText)
    await shown.unmount()
  })
}

test('without btw_memory the button fills /btw and no stored question is listed', async ($, on) => {
  on('state.get', ($, e, next) => (e.key === 'btw' ? { value: { value: [{ question: 'vecchia', at: 1 }], version: 1 } } : next(e)))
  let filled = ''
  on('prompt.fill', (_, e) => {
    filled = e.text
    return { isFilled: true }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Side questions/ })).toBeUndefined()
  await ui.press({ key: 'btw:ask' })
  expect(filled).toBe('/btw ')
  await ui.unmount()
})

test('the main model is asked for anchors', async ($, on) => {
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'hi', scope: 'shared' }] }))
  const composed = await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] })
  expect(composed.sections.map(section => section.id)).toEqual(['intro', 'agent-sidebar:index'])
})

test('a reply with anchors is drawn without them, and they land in the index', async ($, on) => {
  const clock = mock.clock(on, { now: 1000 })
  // Beneath the mod, where Claude Code draws the reply: what text reaches it.
  let drawn = ''
  on('ui.render', { component: 'AssistantMessage' }, (_, e, next) => {
    if (e.component === 'AssistantMessage') drawn = e.props.text
    return next(e)
  })
  const reply = await $.ui.mount({
    plugin: 'agent-sidebar',
    component: 'AssistantMessage',
    requestId: 'msg-7',
    props: { text: 'Intro\n⚓ Problemi trovati\n- uno', isFirstOfReply: true },
    surface: 'terminal',
  })
  expect(drawn).toBe('Intro\n- uno')
  await reply.unmount()
  // The index is written right after the drawing.
  await clock.advance(1)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'index:main' })
  expect((await ui.find({ type: 'Text', text: /Problemi trovati/ }))?.text).toBe('⚓ Problemi trovati')
  await ui.unmount()
})

test('a press on the star stars the repository with gh, and the star goes away', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('ui.toast', () => ({ value: undefined }))
  let stored: unknown
  on('store.set', (_, e) => {
    stored = e
    return { value: undefined }
  })
  let ran: unknown
  on('process.run', (_, e) => {
    ran = e
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.findAll({ type: 'Link' })).map(link => link.props.href)).toContain('https://github.com/shaasa/agent-sidebar')
  await ui.press({ key: 'star' })
  expect(JSON.stringify(ran)).toContain('user/starred/shaasa/agent-sidebar')
  expect(await ui.find({ type: 'Text', text: /★ star/ })).toBeUndefined()
  expect(JSON.stringify(stored)).toContain('starred')
  await ui.unmount()
})

test('without gh the star opens the repository page, and stays', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  let said = ''
  on('ui.toast', (_, e) => {
    said = JSON.stringify(e)
    return { value: undefined }
  })
  on('session.machine', () => ({ value: { sysname: 'Darwin', release: '24.1.0', machine: 'arm64', packageManagers: [], runtimes: [] } }))
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return { value: { exitCode: e.argv[0] === 'gh' ? 1 : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'star' })
  expect(runs[1]).toEqual(['open', 'https://github.com/shaasa/agent-sidebar'])
  expect(said).toContain('page just opened')
  expect(await ui.find({ type: 'Text', text: /★ star/ })).toBeDefined()
  await ui.unmount()
})

test('on Windows the star opens the page with the system opener', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('session.machine', () => ({ value: { sysname: 'Windows_NT', release: '10.0.22621', machine: 'x86_64', packageManagers: [], runtimes: [] } }))
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return { value: { exitCode: e.argv[0] === 'gh' ? 1 : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'star' })
  expect(runs[1]).toEqual(['rundll32', 'url.dll,FileProtocolHandler', 'https://github.com/shaasa/agent-sidebar'])
  await ui.unmount()
})

test('a file a reply names by path goes on the card when it exists; a written one keeps its place', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  on('clock.now', () => ({ value: 1000 }))
  on('session.cwd', () => ({ value: '/w' }))
  on('env.get', () => ({ value: '/Users/bea' }))
  on('fs.stat', (_, e) => {
    if (!['/w/docs/a.md', '/Users/bea/r.pdf', '/w/plan.md'].includes(e.path)) {
      if (e.path === '/w/docs') return { value: { kind: 'dir' as const, size: 0, mtimeMs: 1, isLink: false } }
      throw new Error('fs.stat failed: ENOENT')
    }
    return { value: { kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false } }
  })
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: 'See docs/a.md, ~/r.pdf, /w/plan.md, ./docs and gone/b.md; also docs/a.md:12', toolUses: [], stopReason: 'end_turn' as const, usage: null }
  })
  await $.tool.call({ tool: 'Write', file_path: '/w/plan.md', content: '' })
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1 })) void _

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Files \(3\)/ }))?.text).toContain('Files (3)')
  await ui.press({ key: 'files:main' })
  const names = (await ui.findAll({ type: 'Text', text: /^(a\.md|r\.pdf|plan\.md)$/ })).map(found => found.text)
  expect(names).toEqual(['r.pdf', 'a.md', 'plan.md'])
  await ui.unmount()
})

test('a narrow pane wraps the main card info, and the model moves under the title', async ($, on) => {
  const values: Record<string, unknown> = { session: { model: 'claude-opus-5-5', cacheUntil: 250_000 }, total: 1.2 }
  on('state.get', ($, e, next) => (e.key in values ? { value: { value: values[e.key], version: 1 } } : next(e)))
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 24 }, surface: 'terminal' })
  for (const text of [/opus 5\.5/, /cache 4m 10s/, /\$1\.20 total/]) expect(await ui.find({ type: 'Text', text })).toBeDefined()
  await ui.unmount()
})

test('the side question button sits above the main card, on the main color', { options: { main_color: 'purple' } }, async $ => {
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(JSON.stringify(await ui.find({ key: 'btw:askrow' }))).toContain('"backgroundColor":"#b18cff"')
  await ui.unmount()
})
