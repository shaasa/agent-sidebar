import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderElement } from 'claude-code'

import type { AgentRow, AnchorEntry, BtwEntry, FileEntry, LinkEntry, MainInfo, Preview, ToolState } from '../types'
import { INDEX_RULE, anchoredSectionIn, askedBtw, answeredBtw, anchorsIn, recordAnchors, stripAnchors, CARD_ROWS, FINISHED, MAIN_COLOR, cacheLeft, contextBar, demoFiles, demoLinks, linksIn, pathsIn, absolutePath, opensInApp, linkText, filePathOf, recordLinks, drawable, fileFilter, fileLabel, listHeight, listPage, isMarkdown, recordFile, mainColor, CONTEXT_CELLS, demoRows, demoTools, demoLimits, limitColor, limitsHeight, mainInfo, resetTime, isDemo, toolEnded, toolLine, toolStarted, withDemo, clip, colorOf, elapsed, fitting, groupOf, heightOf, items, justFinished, lastStart, merge, modelName, rule, scrolled, showsActivity, spend, wrapParts } from './logic'
import type { Group, Palette } from './logic'

const PANE = 'agents'
const PREVIEW = 'preview'
const TITLE = 'Agents'

const rows = atom({ plugin: 'agent-sidebar', key: 'rows' } as const, [])
const demo = atom({ plugin: 'agent-sidebar', key: 'demo' } as const, [])
const sessionInfo = atom({ plugin: 'agent-sidebar', key: 'session' } as const, {} as MainInfo)
const tools = atom({ plugin: 'agent-sidebar', key: 'tools' } as const, {} as Record<string, ToolState>)
const clock = atom({ plugin: 'agent-sidebar', key: 'now' } as const, 0)
const total = atom({ plugin: 'agent-sidebar', key: 'total' } as const, 0)
const skip = atom({ plugin: 'agent-sidebar', key: 'skip' } as const, 0)
const open = atom({ plugin: 'agent-sidebar', key: 'open' } as const, { idle: false, closed: false })
const main = atom({ plugin: 'agent-sidebar', key: 'main' } as const, { status: 'idle', startedAt: 0 })
const files = atom({ plugin: 'agent-sidebar', key: 'files' } as const, {} as Record<string, FileEntry[]>)
const filesOpen = atom({ plugin: 'agent-sidebar', key: 'filesOpen' } as const, {} as Record<string, boolean>)
const links = atom({ plugin: 'agent-sidebar', key: 'links' } as const, {} as Record<string, LinkEntry[]>)
// Fold and page of each card's lists, by card id for its files and `links:<id>` for its links.
const pageOf = atom({ plugin: 'agent-sidebar', key: 'filesPage' } as const, {} as Record<string, number>)
const index = atom({ plugin: 'agent-sidebar', key: 'index' } as const, [] as AnchorEntry[])
// When the main conversation was last summarized: index entries older than it lie in replies the chat no longer holds.
const compactedAt = atom({ plugin: 'agent-sidebar', key: 'compactedAt' } as const, 0)
// The side questions asked with /btw, with their answers: kept with the conversation.
const btw = atom({ plugin: 'agent-sidebar', key: 'btw' } as const, [] as BtwEntry[])
// Whether the pane was opened as this session started: a reload runs session.start again, and must not reopen a pane closed since.
const autoOpened = atom({ plugin: 'agent-sidebar', key: 'autoOpened' } as const, false)
const preview = atom({ plugin: 'agent-sidebar', key: 'preview' } as const, { path: '', text: '' } as Preview)
// Whether the person starred the repository from the pane: kept in the store too, so the star stays hidden in later sessions.
const starred = atom({ plugin: 'agent-sidebar', key: 'starred' } as const, false)
const REPO = 'shaasa/agent-sidebar'

// A press on the star stars the repository with the person's own gh; without gh it opens the repository page instead.
async function star($: EngineInterface) {
  const ran = await $.process.run(['gh', 'api', '-X', 'PUT', `user/starred/${REPO}`]).catch(() => undefined)
  if (ran?.exitCode !== 0) {
    const opened = await openWith($, `https://github.com/${REPO}`)
    return void (await $.ui.toast(opened ? 'gh is not signed in: star it on the page just opened.' : 'gh is not signed in: press github to star it on the page.'))
  }
  // The atom first: the star goes away even if the store refuses the write.
  await update($, starred, () => true)
  await $.store.set('starred', true).catch(() => undefined)
  await $.ui.toast('Starred. Thank you!')
}

// The system's own opener for a URL or a file. On Windows not `cmd /c start`: cmd would read the `&` of a URL as a new command.
const OPENER: Record<string, string[]> = { Darwin: ['open'], Linux: ['xdg-open'], Windows_NT: ['rundll32', 'url.dll,FileProtocolHandler'] }

// Opens a URL or a file with the system's own app: whether it did.
async function openWith($: EngineInterface, target: string): Promise<boolean> {
  const opener = OPENER[(await $.session.machine().catch(() => undefined))?.sysname ?? '']
  const ran = opener ? await $.process.run([...opener, target]).catch(() => undefined) : undefined
  return ran?.exitCode === 0
}

// A press on a file link opens the file with its app (a PDF in Preview): a terminal may not open `file://` links itself.
async function openFile($: EngineInterface, path: string) {
  if (!(await openWith($, path))) await $.ui.toast(`Cannot open ${fileLabel(path).name}: it is gone, or there is no app for it here.`)
}

const GROUP_TITLE: Record<Group, string> = { idle: 'Inactive', closed: 'Finished' }

const LABEL: Record<AgentRow['status'], { icon: string; word: string; color: string }> = {
  pending: { icon: '○', word: 'queued', color: 'subtle' },
  running: { icon: '●', word: 'running', color: 'claude' },
  waiting: { icon: '◐', word: 'waiting', color: 'warning' },
  idle: { icon: '◌', word: 'idle', color: 'subtle' },
  completed: { icon: '✓', word: 'done', color: 'success' },
  failed: { icon: '✗', word: 'failed', color: 'error' },
  killed: { icon: '■', word: 'stopped', color: 'inactive' },
}

// The plan's usage windows shown above the main card; made-up ones during the demo when the plan gives none.
async function usageOf($: EngineInterface, enabled: boolean) {
  if (!enabled) return []
  const real = (await read($, sessionInfo)).limits ?? []
  if (real.length || !(await read($, demo)).length) return real
  return demoLimits(await read($, clock))
}

// Every file a loop writes or edits goes on its card; an open preview of it is read again.
// Read only: the call goes on unchanged, and a failed write of the list is dropped.
async function track(
  $: EngineInterface,
  keep: (path: string) => boolean,
  agentId: string | undefined,
  path: string,
  ran: { deny?: unknown; isError?: unknown },
) {
  if (ran.deny !== undefined || ran.isError === true || !path || !keep(path)) return
  const key = agentId ?? 'main'
  await (async () => {
    const now = await $.clock.now()
    await update($, files, old => ({ ...old, [key]: recordFile(old[key], path, now) }), { lasts: 'transcript' })
    if ((await read($, preview)).path === path) {
      const text = drawable(await $.fs.read(path))
      await update($, preview, () => ({ path, text }))
    }
  })().catch(() => undefined)
}

// The files a reply names by their bare path go on the card too, when they exist. One already listed keeps its place.
async function trackNamed($: EngineInterface, keep: (path: string) => boolean, key: string, text: string) {
  const named = pathsIn(text)
  if (!named.length) return
  const cwd = await $.session.cwd()
  const home = await $.env.get('HOME').catch(() => undefined)
  const paths = [...new Set(named.map(path => absolutePath(path, cwd, home)))].filter(path => path !== undefined && keep(path)) as string[]
  const kinds = await Promise.all(paths.map(path => $.fs.stat(path).then(stat => stat.kind, () => undefined)))
  const found = paths.filter((_, i) => kinds[i] === 'file')
  if (!found.length) return
  const now = await $.clock.now()
  await update($, files, old => {
    const listed = new Set((old[key] ?? []).map(file => file.path))
    const added = found.filter(path => !listed.has(path))
    return added.length ? { ...old, [key]: added.reduce((list, path) => recordFile(list, path, now), old[key] ?? []) } : old
  }, { lasts: 'transcript' })
}

// The anchors a drawn reply carries go in the index. Called after the drawing: a render hook cannot write.
async function noteAnchors($: EngineInterface, id: string, titles: string[]) {
  const before = await read($, index)
  const now = await $.clock.now()
  if (JSON.stringify(recordAnchors(before, id, titles, now)) !== JSON.stringify(before)) {
    await update($, index, old => recordAnchors(old, id, titles, now), { lasts: 'transcript' })
  }
}

// The part of a reply an index entry marks, read back from the session's transcript: for an entry whose reply the
// chat no longer holds, as after a summary. The transcript is read in pieces under the 4 MiB a read may give, each
// ending at a line's end; of several replies with that anchor, the latest wins.
const PIECE = 4_000_000
async function anchoredSection($: EngineInterface, title: string): Promise<string | undefined> {
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return undefined
  const { size } = await $.fs.stat(transcriptPath)
  let found: string | undefined
  for (let offset = 0; offset < size; ) {
    const text = await $.fs.read(transcriptPath, { offset, length: PIECE })
    const last = offset + PIECE >= size
    const end = text.lastIndexOf('\n')
    // shortcut: a single line longer than a piece is skipped; replies are far shorter.
    const whole = last || end < 0 ? text : text.slice(0, end + 1)
    for (const line of whole.split('\n')) found = anchoredSectionIn(line, title) ?? found
    if (last) break
    offset += end < 0 ? PIECE : new TextEncoder().encode(whole).length
  }
  return found
}

async function showPreview($: EngineInterface, shown: Preview, title: string) {
  await update($, preview, () => shown)
  // A preview still open (left with Esc, now a tab) would only be retitled, never shown whole again: closed first.
  if ((await $.ui.panes()).some(pane => pane.id === PREVIEW)) await $.ui.close({ id: PREVIEW })
  await $.ui.open({ id: PREVIEW, title, placement: 'full', focus: true, closeOnEscape: true })
}

// Asks the question to a fork of the conversation (same context, no tools), keeps the answer or why there is none, and shows it.
async function answerAside($: EngineInterface, question: string, at: number) {
  const reply = await $.model.fork({ prompt: `A side question, apart from the work: answer it briefly, without using tools.\n\n${question}` })
  const text = reply.isAnswered ? stripAnchors(reply.text) : `No answer: ${reply.reason}.`
  await update($, btw, old => answeredBtw(old, question, at, text), { lasts: 'transcript' })
  await showPreview($, { path: question, text: drawable(text), from: 'btw' }, 'aside')
}

// The rows each card's index, files and links take ('main' for the main card), as the pane draws them.
async function fileRowsOf($: EngineInterface, withFiles: boolean, withLinks: boolean, withIndex: boolean, withAside: boolean): Promise<(id: string) => number> {
  const asked = withAside ? await read($, btw) : []
  const fileMap = withFiles ? await read($, files) : {}
  const linkMap = withLinks ? await read($, links) : {}
  const anchors = withIndex ? await read($, index) : []
  const opened = await read($, filesOpen)
  const pages = await read($, pageOf)
  const l = `links:`
  const x = `index:`
  // A blank line sets any lists apart.
  return id => {
    const n =
    (id === 'main' ? listHeight(asked.length, !!opened['btw:' + id], pages['btw:' + id]) : 0) +
    (id === 'main' ? listHeight(anchors.length, !!opened[x + id], pages[x + id]) : 0) +
    listHeight(fileMap[id]?.length ?? 0, !!opened[id], pages[id]) +
    listHeight(linkMap[id]?.length ?? 0, !!opened[l + id], pages[l + id])
    return n ? n + 1 : 0
  }
}

export const register: Register = (on, options) => {
  // The rows of each block as last drawn: the info lines wrap to the pane's width, which only the render knows.
  let drawnHeights: number[] = []
  const palette: Palette = options.palette === 'two-tone' ? 'two-tone' : 'colorful'
  const notifications = options.notifications !== false
  const mainHue = mainColor(options.main_color, palette)
  // What each card shows besides status, time, tokens and cost: all on unless turned off.
  const show = {
    activity: options.activity !== false,
    model: options.model !== false,
    cache: options.cache !== false,
    context: options.context !== false,
    tools: options.tools !== false,
    limits: options.limits !== false,
    links: options.links !== false,
    index: options.index !== false,
    btw: options.btw !== false,
    // The button asks with /aside, which keeps the answers, in place of Claude Code's /btw.
    aside: options.btw !== false && options.btw_memory === true,
  }
  const starHint = options.star_hint !== false
  // Open the pane as the session starts, not only when the first agent appears.
  const openAtStart = options.open_at_start !== false
  // Whether the preview pane has had the whole window since it opened.
  let previewWasFull = false
  // Which files the cards list: undefined when the option turns them off.
  const keepFile = fileFilter(options.files)


  on('session.start', async ($, e, next) => {
    if (show.aside) {
      // Refused when another command holds the name: the pane still starts.
      await $.command
        .register({ name: 'aside', description: 'Asks a side question and keeps the answer on the agents pane', argumentHint: '<question>', immediate: true })
        .catch(() => undefined)
    }
    await $.command.register({
      name: 'agent-sidebar',
      description: 'Opens the side pane with the agents of this session',
      argumentHint: '[demo | demo off]',
    })
    if (starHint && (await $.store.get('starred').catch(() => undefined)) === true) await update($, starred, () => true)

    $.clock.every(1000, () => {
      void (async () => {
        const live = await $.agent.list()
        const now = await $.clock.now()
        const before = await read($, rows)
        const after = merge(before, live, now)
        if (JSON.stringify(after) !== JSON.stringify(before)) {
          await update($, rows, () => after)
        }
        if (notifications) {
          const ended = justFinished(before, after)
          // After a sleep many end at once: one summary instead of a burst of notifications.
          if (ended.length > 3) {
            await $.ui.notify(`✓ ${ended.length} agents finished`, { title: 'agent-sidebar' }).catch(() => undefined)
          }
          for (const row of ended.length > 3 ? [] : ended) {
            const label = LABEL[row.status]
            const time = elapsed((row.endedAt ?? now) - row.startedAt)
            // A system notification can fail (no channel, turned off): the pane still shows it.
            await $.ui
              .notify(`${label.icon} ${row.name ? `@${row.name} ` : ''}${row.description} ${label.word} · ${time}`, { title: 'agent-sidebar' })
              .catch(() => undefined)
          }
        }
        const usage = await $.session.usage()
        const usd = usage.cost?.usd ?? 0
        if (usd !== (await read($, total))) await update($, total, () => usd)
        const info = mainInfo(usage, await $.session.model().catch(() => undefined))
        if (JSON.stringify(info) !== JSON.stringify(await read($, sessionInfo))) await update($, sessionInfo, () => info)
        // The clock ticks every second only while someone is working: no redraws at rest.
        // At rest, a warm prompt cache still counts down on the main card, every 5 seconds.
        const busy =
          (await read($, main)).status === 'running' || (await read($, demo)).length > 0 || after.some(row => !FINISHED.has(row.status))
        const cacheTicks = show.cache && (info.cacheUntil ?? 0) > now && now - (await read($, clock)) >= 5000
        if (busy || cacheTicks) await update($, clock, () => now)
        // A new agent opens the pane (if the terminal is wide enough).
        const known = new Set(before.map(row => row.id))
        if (after.some(row => !known.has(row.id))) {
          const panes = await $.ui.panes()
          if (!panes.some(pane => pane.id === PANE)) {
            await $.ui.open({ id: PANE, title: TITLE })
          }
        }
      })().catch(() => undefined)
    })

    const started = await next(e)
    if (openAtStart) {
      await (async () => {
        if (await read($, autoOpened)) return
        await update($, autoOpened, () => true)
        if (!(await $.ui.panes()).some(pane => pane.id === PANE)) await $.ui.open({ id: PANE, title: TITLE })
      })().catch(() => undefined)
    }
    return started
  })

  if (show.aside) {
    // /aside <question>: a side question the mod asks itself, so that it can keep the answer.
    on('command.run', { command: 'aside' }, async ($, e) => {
      const question = e.args.trim()
      if (!question) return { text: 'Usage: /aside <question>' }
      const at = await $.clock.now()
      await update($, btw, old => askedBtw(old, question, at), { lasts: 'transcript' })
      // Asked from a timer: the prompt is free again while the answer is on its way.
      $.clock.after(0, () => void answerAside($, question, at).catch(() => undefined))
      return { text: 'Asked aside: the answer opens when it is ready.' }
    })
  }

  if (show.index) {
    // A summary of the main conversation: noted, so the index reads older entries back from the transcript.
    on('session.compact', async ($, e, next) => {
      const done = await next(e)
      if (e.agentId === undefined && e.trigger !== 'precompute' && !('skip' in done)) {
        const now = await $.clock.now()
        await update($, compactedAt, () => now, { lasts: 'transcript' }).catch(() => undefined)
      }
      return done
    })
    // The main session's model is asked to mark what is worth finding again; a teammate's is not.
    on('prompt.compose', async ($, e, next) => {
      const composed = await next(e)
      if (e.traits.includes('teammate') || e.traits.includes('bare')) return composed
      return { sections: [...composed.sections, { id: 'agent-sidebar:index', text: INDEX_RULE, scope: 'session' as const }] }
    })
    // A reply drawn with anchors: they go in the index under its message id, and the chat draws it without them.
    on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
      const titles = e.props.isSummary ? [] : anchorsIn(e.props.text)
      if (!titles.length) return next(e)
      $.clock.after(0, () => void noteAnchors($, e.requestId, titles).catch(() => undefined))
      return next({ ...e, props: { ...e.props, text: stripAnchors(e.props.text) } })
    })
  }

  // The main session's own turns: no agentId. A subagent's turns carry theirs.
  // Reads each step's reply. Read only: the step goes on unchanged.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    if (!result) return result
    const key = e.agentId ?? 'main'
    // The web links of the reply go on the card, so an old one is found without scrolling the chat.
    const found = show.links ? linksIn(result.answer) : []
    if (found.length) {
      await (async () => {
        const now = await $.clock.now()
        await update($, links, old => ({ ...old, [key]: recordLinks(old[key], found, now) }), { lasts: 'transcript' })
      })().catch(() => undefined)
    }
    if (keepFile) await trackNamed($, keepFile, key, result.answer).catch(() => undefined)
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      const now = await $.clock.now()
      await update($, main, () => ({ status: 'running' as const, startedAt: now }))
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      const now = await $.clock.now()
      await update($, main, old => ({ ...old, status: 'idle' as const, endedAt: now }))
    }
    return next(e)
  })

  // Which tool each loop runs now, and how many it has run: read only, the call goes on unchanged.
  on('tool.call', async ($, e, next) => {
    if (!show.tools) return next(e)
    const key = e.agentId ?? 'main'
    const id = e.tool_use_id ?? `${key}:${Math.random()}`
    // The count must never get in the call's way: a failed state write is dropped.
    await (async () => {
      const now = await $.clock.now()
      await update($, tools, old => ({ ...old, [key]: toolStarted(old[key], id, e.tool, now) }))
    })().catch(() => undefined)
    try {
      return await next(e)
    } finally {
      await update($, tools, old => ({ ...old, [key]: toolEnded(old[key], id) })).catch(() => undefined)
    }
  })

  // The file tools, after they ran: what they wrote goes on the card.
  if (keepFile) {
    on('tool.call', { tool: 'Write' }, async ($, e, next) => {
      const ran = await next(e)
      await track($, keepFile, e.agentId, e.file_path, ran)
      return ran
    })
    on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
      const ran = await next(e)
      await track($, keepFile, e.agentId, e.file_path, ran)
      return ran
    })
    on('tool.call', { tool: 'NotebookEdit' }, async ($, e, next) => {
      const ran = await next(e)
      await track($, keepFile, e.agentId, e.notebook_path, ran)
      return ran
    })
  }

  // The pane replaces the engine's agent list under the prompt, which only took room from the chat.
  on('ui.render', { component: 'AgentRow' }, ($, e, next) => next({ ...e, props: { ...e.props, isHidden: true } }))

  on('command.run', { command: 'agent-sidebar' }, async ($, e) => {
    const args = e.args.trim().toLowerCase()
    if (args === 'demo off') {
      await update($, demo, () => [])
      await update($, tools, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))))
      await update($, files, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))), { lasts: 'transcript' })
      await update($, links, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))), { lasts: 'transcript' })
      return { text: 'Demo agents removed.' }
    }
    if (args && args !== 'demo') return { text: 'Usage: /agent-sidebar [demo | demo off]' }
    if (args === 'demo') {
      const now = await $.clock.now()
      await update($, demo, () => demoRows(now))
      await update($, tools, old => ({ ...old, ...demoTools(now) }))
      if (keepFile) await update($, files, old => ({ ...old, ...demoFiles($.plugin.root, now) }), { lasts: 'transcript' })
      if (show.links) await update($, links, old => ({ ...old, ...demoLinks(now) }), { lasts: 'transcript' })
      await update($, clock, () => now)
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    const where = opened.isPlaced ? 'Agents pane opened.' : 'Agents pane waiting for room.'
    return { text: args === 'demo' ? `${where} Showing made-up demo agents: /agent-sidebar demo off removes them.` : where }
  })

  // The pane scrolls its own cards, so the count line above them stays put: the engine's window never moves.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e) => {
    await update($, skip, old => scrolled(old, e.by, drawnHeights, e.bodyRows))
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const list = withDemo(await read($, demo), await read($, rows))
    const session = await read($, main)
    const sessionUsd = await read($, total)
    const now = Math.max(await read($, clock), session.endedAt ?? 0, ...list.map(row => row.endedAt ?? 0))
    const width = Math.max(20, e.props.bodyColumns ?? e.viewport?.columns ?? 60)
    const folded = await read($, open)
    const toolMap = await read($, tools)
    const sessionData = await read($, sessionInfo)
    const usage = await usageOf($, show.limits)
    const entries = items(list, folded)
    const fileMap = keepFile ? await read($, files) : {}
    const linkMap = show.links ? await read($, links) : {}
    const anchors = show.index ? await read($, index) : []
    const asked = show.aside ? await read($, btw) : []
    const fileOpen = await read($, filesOpen)
    const filePage = await read($, pageOf)
    const fileRows = await fileRowsOf($, !!keepFile, show.links, show.index, show.aside)
    const closed = list.filter(row => groupOf(row) === 'closed').length
    const idle = list.filter(row => groupOf(row) === 'idle').length
    const active = list.length - closed - idle
    const card = (c: {
      key: string
      id: string
      title: string
      kind: string
      status: AgentRow['status']
      time: string
      extra?: string[]
      tool?: string
      model?: string
      activity?: string
      context?: number
      tag: string
      color: string
      open: () => Promise<void>
    }) => {
      const label = LABEL[c.status]
      // The model goes after the title, in the card's color; the title gives way first.
      // Where the model would leave the title under 20 cells, it opens the info lines instead.
      const inTitle = !!c.model && width - [...c.model].length - 9 >= Math.min(20, [...c.title].length)
      const model = inTitle ? ` · ${c.model}` : ''
      const title = clip(c.title, Math.max(8, width - 6 - [...model].length))
      const tag = clip(c.tag, width - 6)
      // Left out where the pane is too narrow to hold it beside the tag.
      const bar = c.context !== undefined && width >= [...tag].length + CONTEXT_CELLS + 12 ? contextBar(c.context) : undefined
      // A folded list on the card, files or links: its line, 8 entries a page, and the line that turns it.
      const fold = (
        kind: 'file' | 'link' | 'anchor' | 'btw',
        count: number,
        entry: (i: number) => { name: string; dim: string; label: string; press?: () => Promise<void>; href?: string },
      ) => {
        if (!count) return []
        const at = kind === 'file' ? c.id : `${kind === 'link' ? 'links' : kind === 'btw' ? 'btw' : 'index'}:${c.id}`
        const word = kind === 'file' ? 'files' : kind === 'link' ? 'links' : kind === 'btw' ? 'btw' : 'index'
        const heading = kind === 'file' ? 'Files' : kind === 'link' ? 'Links' : kind === 'btw' ? 'Side questions' : 'Index'
        const shown = !!fileOpen[at]
        const page = listPage(count, filePage[at])
        const rows = [
          <Box key={`${word}row:${c.id}`} flexDirection="row">
            <Text>  </Text>
            <Button
              key={`${word}:${c.id}`}
              label={`${shown ? 'Fold' : 'Unfold'} the ${word} of ${c.tag}`}
              plain
              onPress={async () => {
                await update($, filesOpen, old => ({ ...old, [at]: !old[at] }))
              }}
            >
              <Text dimColor bold>
                {shown ? '▾' : '▸'} {heading} ({count})
              </Text>
            </Button>
          </Box>,
        ]
        if (!shown) return rows
        for (let i = page.start; i < page.end; i++) {
          // One row each: the name gives way last, the dim part first.
          const it = entry(i)
          const name = clip(it.name, Math.max(4, width - 6))
          const room = width - 7 - [...name].length
          const dim = room > 4 && it.dim ? <Text dimColor> {clip(it.dim, room)}</Text> : null
          rows.push(
            <Box key={`${kind}row:${c.id}:${i}`} flexDirection="row">
              <Text>    </Text>
              {it.href ? (
                <Text>
                  <Link href={it.href}>
                    <Text color={c.color}>{name}</Text>
                  </Link>
                </Text>
              ) : (
                <Button key={`${kind}:${c.id}:${i}`} label={it.label} plain onPress={it.press!}>
                  <Text color={c.color}>{name}</Text>
                </Button>
              )}
              {dim}
            </Box>,
          )
        }
        if (page.pages > 1) {
          rows.push(
            <Box key={`${kind}pagerow:${c.id}`} flexDirection="row">
              <Text>    </Text>
              <Button
                key={`${kind}page:${c.id}`}
                label={`Next ${word} of ${c.tag}`}
                plain
                onPress={async () => {
                  await update($, pageOf, old => ({ ...old, [at]: ((old[at] ?? 0) + 1) % page.pages }))
                }}
              >
                <Text dimColor>
                  {page.start + 1}–{page.end} of {count} · {page.end < count ? 'older ›' : '‹ newest'}
                </Text>
              </Button>
            </Box>,
          )
        }
        return rows
      }
      const cardFiles = fileMap[c.id] ?? []
      const cardLinks = linkMap[c.id] ?? []
      // Kind, status, tool, time and figures, on as many lines as the width asks for.
      const info = wrapParts<{ text: string; color?: string; plain?: boolean }>(
        [
          ...(c.model && !inTitle ? [{ text: c.model, color: c.color }] : []),
          { text: c.kind },
          // Two-tone keeps the status word plain: the only colors are the cards'.
          palette === 'two-tone' ? { text: label.word, plain: true } : { text: label.word, color: label.color },
          ...(c.tool ? c.tool.split(' · ').map(text => ({ text, color: c.color })) : []),
          ...[c.time, ...(c.extra ?? [])].flatMap(part => part.split(' · ')).map(text => ({ text })),
        ],
        width - 2,
      )
      // The side questions come last.
      const lists = [
      ...fold('anchor', c.id === 'main' ? anchors.length : 0, i => ({ name: `⚓ ${anchors[i]!.title}`, dim: '', label: `Jump to ${anchors[i]!.title}`, press: jump(anchors[i]!) })),
      ...fold('file', cardFiles.length, i => {
            const { name, dir } = fileLabel(cardFiles[i]!.path)
            return { name, dim: dir, label: `${opensInApp(cardFiles[i]!.path) ? 'Open' : 'Preview'} ${name}`, press: showFile(cardFiles[i]!.path) }
          }),
      ...fold('link', cardLinks.length, i => {
            const { text, host } = linkText(cardLinks[i]!)
            const path = filePathOf(cardLinks[i]!.url)
            return path === undefined ? { name: text, dim: host, label: text, href: cardLinks[i]!.url } : { name: text, dim: host, label: `Open ${text}`, press: () => openFile($, path) }
          }),
      ...(c.id === 'main' && show.btw
        ? [
            ...fold('btw', asked.length, i => ({ name: asked[i]!.question, dim: asked[i]!.answer === undefined ? 'waiting' : '', label: `Read the answer to ${asked[i]!.question}`, press: showBtw(asked[i]!) })),
          ]
        : []),
      ]
      const element = (
        <Box flexDirection="column" marginTop={1}>
          {/* A row Box, not a Text: a Button cannot sit inside a Text. */}
          <Box flexDirection="row">
            <Text color={c.color}>── </Text>
            <Button key={c.key} label={c.tag} plain onPress={c.open}>
              <Text color={c.color} bold>{title}</Text>
            </Button>
            {model ? <Text color={c.color}>{model}</Text> : null}
            <Text color={c.color}> {rule(width - 4 - [...title].length - [...model].length)}</Text>
          </Box>
          {info.map((line, n) => (
            <Text key={`info:${c.id}:${n}`} wrap="truncate-end">
              {'  '}
              {line.map((part, i) => (
                <Text key={`part:${i}`}>
                  {i ? <Text dimColor> · </Text> : null}
                  <Text color={part.color} dimColor={!part.color && !part.plain}>{part.text}</Text>
                </Text>
              ))}
            </Text>
          ))}
          {c.activity ? (
            <Text wrap="truncate-end" dimColor italic>
              {'  › '}
              {c.activity}
            </Text>
          ) : null}
          {lists.length ? (
            <Box flexDirection="column" marginTop={1}>
              {lists}
            </Box>
          ) : null}
          <Text wrap="truncate-end">
            {/* The context bar on the left, the tag on the right: the used part in the card's color,
                the rest dark, the percentage across both. */}
            {bar ? <Text color={c.color}>─ </Text> : null}
            {bar ? <Text backgroundColor={c.color} color="#1e1e1e">{bar.used}</Text> : null}
            {bar ? <Text backgroundColor="#3a3a3a" color="#d0d0d0">{bar.free}</Text> : null}
            <Text color={c.color}>{bar ? ' ' : ''}{rule(width - [...tag].length - 4 - (bar ? CONTEXT_CELLS + 3 : 0))} </Text>
            <Text backgroundColor={c.color} color="#1e1e1e"> {tag} </Text>
            <Text color={c.color}>─</Text>
          </Text>
        </Box>
      )
      // CARD_ROWS already counts one info line.
      return { element, wrapped: info.length - 1 }
    }

    // A press on a file reads it and shows it over the whole window (Esc closes it); a PDF or an image opens in its app.
    const showFile = (path: string) => async () => {
      if (opensInApp(path)) return openFile($, path)
      const text = await $.fs.read(path).catch(() => undefined)
      if (typeof text !== 'string') return void (await $.ui.toast(`Cannot open ${fileLabel(path).name}: it is gone or too large.`))
      await showPreview($, { path, text: drawable(text) }, fileLabel(path).name)
    }


    // A press on a side question shows it with its answer.
    const showBtw = (entry: BtwEntry) => async () => {
      await showPreview($, { path: entry.question, text: drawable(entry.answer ?? ''), from: 'btw' }, 'btw')
    }

    // «side question» puts `/aside ` or `/btw ` in the prompt box, to type the question after it.
    const askAside = async () => {
      const filled = await $.prompt.fill({ text: show.aside ? '/aside ' : '/btw ' })
      if (!filled.isFilled) await $.ui.toast(`Type ${show.aside ? '/aside' : '/btw'} and your question at the prompt.`)
    }

    // A press on an index entry scrolls the chat to the reply it lies in: allowed because the person pressed.
    // When the chat no longer holds that reply (after a summary), the part the anchor marks shows in the preview,
    // read from the transcript.
    const jump = (entry: AnchorEntry) => async () => {
      const gone = entry.at < (await read($, compactedAt))
      const moved = gone ? { deny: 'the reply is no longer in the chat' } : await $.ui.scroll({ to: { requestId: entry.id }, block: 'start' })
      if (!moved.deny) return
      const section = await anchoredSection($, entry.title).catch(() => undefined)
      if (section === undefined) return void (await $.ui.toast(`Cannot jump there: ${moved.deny}`))
      await showPreview($, { path: entry.title, text: drawable(section), from: 'transcript' }, `\u2693 ${entry.title}`)
    }

    const view = (agentId?: string) => async () => {
      if (agentId && isDemo(agentId)) return void (await $.ui.toast('A demo agent has no transcript.'))
      const shown = await $.ui.view(agentId ? { agentId } : {})
      if (shown.deny) await $.ui.toast(`Cannot open: ${shown.deny}`)
    }

    const mainCard = card({
            key: 'agent:main',
            id: 'main',
            title: `${session.status === 'running' ? '●' : '◌'} Main session`,
            kind: 'main',
            status: session.status,
            time: session.startedAt ? elapsed((session.status === 'running' ? now : (session.endedAt ?? now)) - session.startedAt) : '—',
            extra: [
              show.cache ? cacheLeft(sessionData.cacheUntil, now) : '',
              sessionUsd ? `${spend(undefined, sessionUsd)} total` : '',
            ].filter(Boolean),
            model: show.model ? modelName(sessionData.model) : undefined,
            context: show.context ? sessionData.context : undefined,
            tool: show.tools ? toolLine(toolMap.main, now, session.status === 'running') : undefined,
            tag: 'main',
            color: mainHue,
            open: view(),
          })
    const cards = entries.map(entry =>
            'group' in entry ? { wrapped: 0, element: (
              <Box key={`group:${entry.group}`} marginTop={1}>
                <Button
                  label={`${entry.open ? 'Fold' : 'Unfold'} ${GROUP_TITLE[entry.group].toLowerCase()} agents`}
                  plain
                  onPress={async () => {
                    await update($, open, old => ({ ...old, [entry.group]: !old[entry.group] }))
                  }}
                >
                  <Text dimColor bold>
                    {entry.open ? '▾' : '▸'} {GROUP_TITLE[entry.group]} ({entry.count})
                  </Text>
                </Button>
              </Box>
            ) } : (
            card({
              key: `agent:${entry.row.id}`,
              id: entry.row.id,
              title: `${entry.row.parentId ? '↳ ' : ''}${LABEL[entry.row.status].icon} ${entry.row.description}`,
              kind: entry.row.teammate ? 'teammate' : 'subagent',
              status: entry.row.status,
              time: elapsed((entry.row.endedAt ?? now) - entry.row.startedAt),
              extra: [
                show.cache && !FINISHED.has(entry.row.status) ? cacheLeft(entry.row.cacheUntil, now) : '',
                spend(entry.row.tokens, entry.row.usd),
                entry.row.name ? entry.row.type : '',
              ].filter(Boolean),
              model: show.model
                ? modelName(entry.row.model, entry.row.effort)
                : undefined,
              activity: show.activity && showsActivity(entry.row) ? entry.row.activity : undefined,
              context: show.context ? entry.row.context : undefined,
              tool: show.tools ? toolLine(toolMap[entry.row.id], now, !FINISHED.has(entry.row.status)) : undefined,
              tag: entry.row.name ? `@${entry.row.name}` : entry.row.type,
              color: colorOf(entry.row, palette),
              open: view(entry.row.id),
            })
            ),
          )
    const heights = [
      ...(usage.length || show.btw ? [limitsHeight(usage) + (show.btw ? 2 : 0)] : []),
      CARD_ROWS + fileRows('main') + mainCard.wrapped,
      ...entries.map((entry, i) => heightOf(show.activity, fileRows)(entry) + cards[i]!.wrapped),
    ]
    drawnHeights = heights
    const bodyRows = e.props.scroll.bodyRows
    // Clamped again here: the list may have shrunk since the last scroll.
    const first = Math.min(await read($, skip), lastStart(heights, bodyRows))
    const fit = fitting(heights, first, bodyRows)
    const below = Math.max(0, heights.length - first - fit)
    const head = `${active} active${idle ? ` · ${idle} inactive` : ''} · ${closed} finished`
    const counts = `${first ? ` · ↑ ${first}` : ''}${below ? ` · ↓ ${below} more` : ''}`
    // On the count line, so it takes no row of its own; left out where the line has no room for it.
    const showStar = starHint && !(await read($, starred)) && [...head, ...counts].length + 17 <= width

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold>
            {head}
            {first ? <Text dimColor> · ↑ {first}</Text> : null}
            {below ? <Text dimColor> · ↓ {below} more</Text> : null}
          </Text>
          {showStar ? <Text dimColor>  </Text> : null}
          {showStar ? (
            <Button key="star" label="Star agent-sidebar on GitHub" plain onPress={() => star($)}>
              <Text color="warning">★ star</Text>
            </Button>
          ) : null}
          {showStar ? (
            <Text dimColor>
              {' · '}
              <Link href={`https://github.com/${REPO}`}>github</Link>
            </Text>
          ) : null}
        </Box>
        {[
          ...(usage.length || show.btw
            ? [
                <Box key="usage" flexDirection="column" marginTop={1}>
                  {usage.map((limit, i) => {
                    const bar = contextBar(limit.pct / 100)
                    const color = limitColor(limit.pct, mainHue)
                    return (
                      // A blank line between the bars: stacked, they read as one block.
                      <Box key={limit.name} marginTop={i ? 1 : 0}>
                      <Text wrap="truncate-end">
                        <Text bold>{limit.name.padEnd(3)}</Text>
                        <Text backgroundColor={color} color="#1e1e1e">{bar.used}</Text>
                        <Text backgroundColor="#3a3a3a" color="#d0d0d0">{bar.free}</Text>
                        <Text dimColor>{limit.resetsAt ? ` resets ${resetTime(limit.resetsAt, now)}` : ''}</Text>
                      </Text>
                      </Box>
                    )
                  })}
                  {show.btw ? (
                    // Under the plan usage: text on the main color, so it reads as a button.
                    <Box key="btw:askrow" flexDirection="row" marginTop={1}>
                      <Button key="btw:ask" label="Ask a side question" plain onPress={askAside}>
                        <Text backgroundColor={mainHue} color="#1e1e1e"> Side question </Text>
                      </Button>
                    </Box>
                  ) : null}
                </Box>,
              ]
            : []),
          mainCard.element,
          ...cards.map(card => card.element),
        ].slice(first, first + fit)}
      </Box>
    )
  })

  // The file pressed on a card: markdown drawn as a reply draws it, any other file as highlighted code.
  on('ui.render', { component: 'Pane', requestId: PREVIEW }, async ($, e) => {
    const { Box, Button, Code, Markdown, Text } = $.ui.resolve(e)
    // Esc leaves the whole window and the terminal docks the preview as a tab beside the agents:
    // once it has been shown whole, a dock seat means it was left, so it closes.
    if (e.props.placement === 'full') previewWasFull = true
    else if (e.props.placement === 'dock' && previewWasFull) {
      previewWasFull = false
      $.clock.after(0, () => void $.ui.close({ id: PREVIEW }).catch(() => undefined))
    }
    const shown = await read($, preview)
    const width = Math.max(20, e.props.bodyColumns ?? e.viewport?.columns ?? 60)
    if (!shown.path) return <Text dimColor>No file chosen: press one on a card in the agents pane.</Text>
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text dimColor>{clip(shown.from === 'transcript' ? `\u2693 ${shown.path} · from the transcript` : shown.from === 'btw' ? `aside · ${shown.path}` : shown.path, width - 9)} </Text>
          <Button key="close" label="Close the preview" role="dismiss" plain onPress={() => $.ui.close({ id: PREVIEW })}>
            <Text bold>[close]</Text>
          </Button>
        </Box>
        <Box marginTop={1} flexDirection="column">
          {!shown.text ? (
            <Text dimColor>{shown.from === 'transcript' ? 'Nothing follows this anchor.' : shown.from === 'btw' ? 'No answer yet.' : 'The file is empty.'}</Text>
          ) : shown.from || isMarkdown(shown.path) ? (
            <Markdown text={shown.text} />
          ) : (
            <Code source={shown.text} path={shown.path} />
          )}
        </Box>
      </Box>
    )
  })
}
