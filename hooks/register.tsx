import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentRow, AnchorEntry, FileEntry, LinkEntry, MainInfo, Preview, ToolState } from '../types'
import { INDEX_RULE, anchorsIn, recordAnchors, stripAnchors, CARD_ROWS, FINISHED, MAIN_COLOR, advisorCalls, cacheLeft, contextBar, demoAdvisor, demoFiles, demoLinks, linksIn, linkText, filePathOf, recordLinks, drawable, fileFilter, fileLabel, listHeight, listPage, isMarkdown, recordFile, mainColor, withAdvisor, CONTEXT_CELLS, demoRows, demoTools, demoLimits, limitColor, limitsHeight, mainInfo, resetTime, isDemo, toolEnded, toolLine, toolStarted, withDemo, clip, colorOf, elapsed, fitting, groupOf, heightOf, items, justFinished, lastStart, merge, modelName, rule, scrolled, showsActivity, spend } from './logic'
import type { Group, Palette } from './logic'

const PANE = 'agents'
const PREVIEW = 'preview'
const TITLE = 'Agents'

const rows = atom({ plugin: 'agent-sidebar', key: 'rows' } as const, [])
const demo = atom({ plugin: 'agent-sidebar', key: 'demo' } as const, [])
const sessionInfo = atom({ plugin: 'agent-sidebar', key: 'session' } as const, {} as MainInfo)
const advisor = atom({ plugin: 'agent-sidebar', key: 'advisor' } as const, {} as Record<string, number>)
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
    // shortcut: macOS and Linux openers only; elsewhere the github link beside the star opens the page.
    const opened = await openWith($, `https://github.com/${REPO}`)
    return void (await $.ui.toast(opened ? 'gh is not signed in: star it on the page just opened.' : 'gh is not signed in: press github to star it on the page.'))
  }
  // The atom first: the star goes away even if the store refuses the write.
  await update($, starred, () => true)
  await $.store.set('starred', true).catch(() => undefined)
  await $.ui.toast('Starred. Thank you!')
}

// Opens a URL or a file with the system's own app: whether it did (macOS and Linux only).
async function openWith($: EngineInterface, target: string): Promise<boolean> {
  const opener = { Darwin: 'open', Linux: 'xdg-open' }[(await $.session.machine().catch(() => undefined))?.sysname ?? '']
  const ran = opener ? await $.process.run([opener, target]).catch(() => undefined) : undefined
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
    await update($, files, old => ({ ...old, [key]: recordFile(old[key], path, now) }))
    if ((await read($, preview)).path === path) {
      const text = drawable(await $.fs.read(path))
      await update($, preview, () => ({ path, text }))
    }
  })().catch(() => undefined)
}

// The anchors a drawn reply carries go in the index. Called after the drawing: a render hook cannot write.
async function noteAnchors($: EngineInterface, id: string, titles: string[]) {
  const before = await read($, index)
  const now = await $.clock.now()
  if (JSON.stringify(recordAnchors(before, id, titles, now)) !== JSON.stringify(before)) {
    await update($, index, old => recordAnchors(old, id, titles, now))
  }
}

// The rows each card's index, files and links take ('main' for the main card), as the pane draws them.
async function fileRowsOf($: EngineInterface, withFiles: boolean, withLinks: boolean, withIndex: boolean): Promise<(id: string) => number> {
  const fileMap = withFiles ? await read($, files) : {}
  const linkMap = withLinks ? await read($, links) : {}
  const anchors = withIndex ? await read($, index) : []
  const opened = await read($, filesOpen)
  const pages = await read($, pageOf)
  const l = `links:`
  const x = `index:`
  return id =>
    (id === 'main' ? listHeight(anchors.length, !!opened[x + id], pages[x + id]) : 0) +
    listHeight(fileMap[id]?.length ?? 0, !!opened[id], pages[id]) +
    listHeight(linkMap[id]?.length ?? 0, !!opened[l + id], pages[l + id])
}

export const register: Register = (on, options) => {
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
    advisor: options.advisor !== false,
    links: options.links !== false,
    index: options.index !== false,
  }
  const starHint = options.star_hint !== false
  // Open the pane as the session starts, not only when the first agent appears.
  const openAtStart = options.open_at_start !== false
  // Whether the preview pane has had the whole window since it opened.
  let previewWasFull = false
  // Which files the cards list: undefined when the option turns them off.
  const keepFile = fileFilter(options.files)


  on('session.start', async ($, e, next) => {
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
        const advisorModel = await $.settings.read({ key: 'advisorModel' }).catch(() => undefined)
        const info = {
          ...mainInfo(usage, await $.session.model().catch(() => undefined)),
          advisor: typeof advisorModel === 'string' && advisorModel ? advisorModel : undefined,
        }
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

  if (show.index) {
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
  // Counts the times each loop's model consulted the advisor: the API runs it inside the request,
  // so it shows only in the step's result. Read only: the step goes on unchanged.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    if (!result) return result
    const key = e.agentId ?? 'main'
    const calls = show.advisor ? (result.serverToolUses ?? []).filter(use => use.name === 'advisor').length : 0
    if (calls) await update($, advisor, old => ({ ...old, [key]: (old[key] ?? 0) + calls })).catch(() => undefined)
    // The web links of the reply go on the card, so an old one is found without scrolling the chat.
    const found = show.links ? linksIn(result.answer) : []
    if (found.length) {
      await (async () => {
        const now = await $.clock.now()
        await update($, links, old => ({ ...old, [key]: recordLinks(old[key], found, now) }))
      })().catch(() => undefined)
    }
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
      await update($, advisor, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))))
      await update($, files, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))))
      await update($, links, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))))
      return { text: 'Demo agents removed.' }
    }
    if (args && args !== 'demo') return { text: 'Usage: /agent-sidebar [demo | demo off]' }
    if (args === 'demo') {
      const now = await $.clock.now()
      await update($, demo, () => demoRows(now))
      await update($, tools, old => ({ ...old, ...demoTools(now) }))
      await update($, advisor, old => ({ ...old, ...demoAdvisor() }))
      if (keepFile) await update($, files, old => ({ ...old, ...demoFiles($.plugin.root, now) }))
      if (show.links) await update($, links, old => ({ ...old, ...demoLinks(now) }))
      await update($, clock, () => now)
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    const where = opened.isPlaced ? 'Agents pane opened.' : 'Agents pane waiting for room.'
    return { text: args === 'demo' ? `${where} Showing made-up demo agents: /agent-sidebar demo off removes them.` : where }
  })

  // The pane scrolls its own cards, so the count line above them stays put: the engine's window never moves.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const usage = await usageOf($, show.limits)
    const fileRows = await fileRowsOf($, !!keepFile, show.links, show.index)
    const heights = [...(usage.length ? [limitsHeight(usage)] : []), CARD_ROWS + fileRows('main'), ...items(withDemo(await read($, demo), await read($, rows)), await read($, open)).map(heightOf(show.activity, fileRows))]
    await update($, skip, old => scrolled(old, e.by, heights, e.bodyRows))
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
    const advisorMap = await read($, advisor)
    const sessionData = await read($, sessionInfo)
    const usage = await usageOf($, show.limits)
    const entries = items(list, folded)
    const fileMap = keepFile ? await read($, files) : {}
    const linkMap = show.links ? await read($, links) : {}
    const anchors = show.index ? await read($, index) : []
    const fileOpen = await read($, filesOpen)
    const filePage = await read($, pageOf)
    const fileRows = await fileRowsOf($, !!keepFile, show.links, show.index)
    const heights = [...(usage.length ? [limitsHeight(usage)] : []), CARD_ROWS + fileRows('main'), ...entries.map(heightOf(show.activity, fileRows))]
    const bodyRows = e.props.scroll.bodyRows
    const closed = list.filter(row => groupOf(row) === 'closed').length
    const idle = list.filter(row => groupOf(row) === 'idle').length
    const active = list.length - closed - idle
    // Clamped again here: the list may have shrunk since the last scroll.
    const first = Math.min(await read($, skip), lastStart(heights, bodyRows))
    const fit = fitting(heights, first, bodyRows)
    const below = Math.max(0, heights.length - first - fit)
    const head = `${active} active${idle ? ` · ${idle} inactive` : ''} · ${closed} finished`
    const counts = `${first ? ` · ↑ ${first}` : ''}${below ? ` · ↓ ${below} more` : ''}`
    // On the count line, so it takes no row of its own; left out where the line has no room for it.
    const showStar = starHint && !(await read($, starred)) && [...head, ...counts].length + 17 <= width

    const card = (c: {
      key: string
      id: string
      title: string
      kind: string
      status: AgentRow['status']
      time: string
      extra?: string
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
      const model = c.model ? clip(` · ${c.model}`, Math.max(0, width - 16)) : ''
      const title = clip(c.title, Math.max(8, width - 6 - [...model].length))
      const tag = clip(c.tag, width - 6)
      // Left out where the pane is too narrow to hold it beside the tag.
      const bar = c.context !== undefined && width >= [...tag].length + CONTEXT_CELLS + 12 ? contextBar(c.context) : undefined
      // A folded list on the card, files or links: its line, 8 entries a page, and the line that turns it.
      const fold = (
        kind: 'file' | 'link' | 'anchor',
        count: number,
        entry: (i: number) => { name: string; dim: string; label: string; press?: () => Promise<void>; href?: string },
      ) => {
        if (!count) return []
        const at = kind === 'file' ? c.id : `${kind === 'link' ? 'links' : 'index'}:${c.id}`
        const word = kind === 'file' ? 'files' : kind === 'link' ? 'links' : 'index'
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
                {shown ? '▾' : '▸'} {kind === 'file' ? 'Files' : kind === 'link' ? 'Links' : 'Index'} ({count})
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
      return (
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
          <Text wrap="truncate-end">
            <Text dimColor>  {c.kind} · </Text>
            {/* Two-tone keeps the status word plain: the only colors are the cards'. */}
            {palette === 'two-tone' ? <Text>{label.word}</Text> : <Text color={label.color}>{label.word}</Text>}
            {c.tool ? <Text color={c.color}> · {c.tool}</Text> : null}
            <Text dimColor>
              {' '}· {c.time}{c.extra ? ` · ${c.extra}` : ''}
            </Text>
          </Text>
          {c.activity ? (
            <Text wrap="truncate-end" dimColor italic>
              {'  › '}
              {c.activity}
            </Text>
          ) : null}
          {fold('anchor', c.id === 'main' ? anchors.length : 0, i => ({ name: `⚓ ${anchors[i]!.title}`, dim: '', label: `Jump to ${anchors[i]!.title}`, press: jump(anchors[i]!.id) }))}
          {fold('file', cardFiles.length, i => {
            const { name, dir } = fileLabel(cardFiles[i]!.path)
            return { name, dim: dir, label: `Preview ${name}`, press: showFile(cardFiles[i]!.path) }
          })}
          {fold('link', cardLinks.length, i => {
            const { text, host } = linkText(cardLinks[i]!)
            const path = filePathOf(cardLinks[i]!.url)
            return path === undefined ? { name: text, dim: host, label: text, href: cardLinks[i]!.url } : { name: text, dim: host, label: `Open ${text}`, press: () => openFile($, path) }
          })}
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
    }

    // A press on a file reads it and shows it over the whole window; Esc closes it.
    const showFile = (path: string) => async () => {
      const text = await $.fs.read(path).catch(() => undefined)
      if (typeof text !== 'string') return void (await $.ui.toast(`Cannot open ${fileLabel(path).name}: it is gone or too large.`))
      await update($, preview, () => ({ path, text: drawable(text) }))
      // A preview still open (left with Esc, now a tab) would only be retitled, never shown whole again: closed first.
      if ((await $.ui.panes()).some(pane => pane.id === PREVIEW)) await $.ui.close({ id: PREVIEW })
      await $.ui.open({ id: PREVIEW, title: fileLabel(path).name, placement: 'full', focus: true, closeOnEscape: true })
    }

    // A press on an index entry scrolls the chat to the reply it lies in: allowed because the person pressed.
    const jump = (id: string) => async () => {
      const moved = await $.ui.scroll({ to: { requestId: id }, block: 'start' })
      if (moved.deny) await $.ui.toast(`Cannot jump there: ${moved.deny}`)
    }

    const view = (agentId?: string) => async () => {
      if (agentId && isDemo(agentId)) return void (await $.ui.toast('A demo agent has no transcript.'))
      const shown = await $.ui.view(agentId ? { agentId } : {})
      if (shown.deny) await $.ui.toast(`Cannot open: ${shown.deny}`)
    }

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
          ...(usage.length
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
                </Box>,
              ]
            : []),
          card({
            key: 'agent:main',
            id: 'main',
            title: `${session.status === 'running' ? '●' : '◌'} Main session`,
            kind: 'main',
            status: session.status,
            time: session.startedAt ? elapsed((session.status === 'running' ? now : (session.endedAt ?? now)) - session.startedAt) : '—',
            // Cache first, then the total: a narrow pane cuts the end.
            extra: [
              show.cache ? cacheLeft(sessionData.cacheUntil, now) : '',
              show.advisor ? advisorCalls(advisorMap.main) : '',
              sessionUsd ? `${spend(undefined, sessionUsd)} total` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            model: show.model ? withAdvisor(modelName(sessionData.model), show.advisor ? sessionData.advisor : undefined) : undefined,
            context: show.context ? sessionData.context : undefined,
            tool: show.tools ? toolLine(toolMap.main, now, session.status === 'running') : undefined,
            tag: 'main',
            color: mainHue,
            open: view(),
          }),
          ...entries.map(entry =>
            'group' in entry ? (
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
            ) : (
            card({
              key: `agent:${entry.row.id}`,
              id: entry.row.id,
              title: `${entry.row.parentId ? '↳ ' : ''}${LABEL[entry.row.status].icon} ${entry.row.description}`,
              kind: entry.row.teammate ? 'teammate' : 'subagent',
              status: entry.row.status,
              time: elapsed((entry.row.endedAt ?? now) - entry.row.startedAt),
              // Cache and tokens before the type: a narrow pane cuts the end of the line.
              extra: [
                show.cache && !FINISHED.has(entry.row.status) ? cacheLeft(entry.row.cacheUntil, now) : '',
                show.advisor ? advisorCalls(advisorMap[entry.row.id]) : '',
                spend(entry.row.tokens, entry.row.usd),
                entry.row.name ? entry.row.type : '',
              ]
                .filter(Boolean)
                .join(' · '),
              // An agent shows the advisor once it has consulted it.
              model: show.model
                ? withAdvisor(modelName(entry.row.model, entry.row.effort), show.advisor && advisorMap[entry.row.id] ? (sessionData.advisor ?? 'advisor') : undefined)
                : undefined,
              activity: show.activity && showsActivity(entry.row) ? entry.row.activity : undefined,
              context: show.context ? entry.row.context : undefined,
              tool: show.tools ? toolLine(toolMap[entry.row.id], now, !FINISHED.has(entry.row.status)) : undefined,
              tag: entry.row.name ? `@${entry.row.name}` : entry.row.type,
              color: colorOf(entry.row, palette),
              open: view(entry.row.id),
            })
            ),
          ),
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
          <Text dimColor>{clip(shown.path, width - 9)} </Text>
          <Button key="close" label="Close the preview" role="dismiss" plain onPress={() => $.ui.close({ id: PREVIEW })}>
            <Text bold>[close]</Text>
          </Button>
        </Box>
        <Box marginTop={1} flexDirection="column">
          {!shown.text ? (
            <Text dimColor>The file is empty.</Text>
          ) : isMarkdown(shown.path) ? (
            <Markdown text={shown.text} />
          ) : (
            <Code source={shown.text} path={shown.path} />
          )}
        </Box>
      </Box>
    )
  })
}
