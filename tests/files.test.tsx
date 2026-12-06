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
