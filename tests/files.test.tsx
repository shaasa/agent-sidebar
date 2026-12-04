import { expect, test } from 'claude-code/testing'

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
