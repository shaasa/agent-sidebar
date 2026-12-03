import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentRow, MainInfo, ToolState } from '../types'
import { CARD_ROWS, FINISHED, MAIN_COLOR, advisorCalls, cacheLeft, contextBar, demoAdvisor, mainColor, withAdvisor, CONTEXT_CELLS, demoRows, demoTools, demoLimits, limitColor, limitsHeight, mainInfo, resetTime, isDemo, toolEnded, toolLine, toolStarted, withDemo, clip, colorOf, elapsed, fitting, groupOf, heightOf, items, justFinished, lastStart, merge, modelName, rule, scrolled, showsActivity, spend } from './logic'
import type { Group, Palette } from './logic'

const PANE = 'agents'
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
  }
  const height = heightOf(show.activity)


  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'agent-sidebar',
      description: 'Opens the side pane with the agents of this session',
      argumentHint: '[demo | demo off]',
    })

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

    return next(e)
  })

  // The main session's own turns: no agentId. A subagent's turns carry theirs.
  // Counts the times each loop's model consulted the advisor: the API runs it inside the request,
  // so it shows only in the step's result. Read only: the step goes on unchanged.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    if (!result || !show.advisor) return result
    const calls = (result.serverToolUses ?? []).filter(use => use.name === 'advisor').length
    if (calls) {
      const key = e.agentId ?? 'main'
      await update($, advisor, old => ({ ...old, [key]: (old[key] ?? 0) + calls })).catch(() => undefined)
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

  // The pane replaces the engine's agent list under the prompt, which only took room from the chat.
  on('ui.render', { component: 'AgentRow' }, ($, e, next) => next({ ...e, props: { ...e.props, isHidden: true } }))

  on('command.run', { command: 'agent-sidebar' }, async ($, e) => {
    const args = e.args.trim().toLowerCase()
    if (args === 'demo off') {
      await update($, demo, () => [])
      await update($, tools, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))))
      await update($, advisor, old => Object.fromEntries(Object.entries(old).filter(([id]) => !isDemo(id))))
      return { text: 'Demo agents removed.' }
    }
    if (args && args !== 'demo') return { text: 'Usage: /agent-sidebar [demo | demo off]' }
    if (args === 'demo') {
      const now = await $.clock.now()
      await update($, demo, () => demoRows(now))
      await update($, tools, old => ({ ...old, ...demoTools(now) }))
      await update($, advisor, old => ({ ...old, ...demoAdvisor() }))
      await update($, clock, () => now)
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    const where = opened.isPlaced ? 'Agents pane opened.' : 'Agents pane waiting for room.'
    return { text: args === 'demo' ? `${where} Showing made-up demo agents: /agent-sidebar demo off removes them.` : where }
  })

  // The pane scrolls its own cards, so the count line above them stays put: the engine's window never moves.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const usage = await usageOf($, show.limits)
    const heights = [...(usage.length ? [limitsHeight(usage)] : []), CARD_ROWS, ...items(withDemo(await read($, demo), await read($, rows)), await read($, open)).map(height)]
    await update($, skip, old => scrolled(old, e.by, heights, e.bodyRows))
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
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
    const heights = [...(usage.length ? [limitsHeight(usage)] : []), CARD_ROWS, ...entries.map(height)]
    const bodyRows = e.props.scroll.bodyRows
    const closed = list.filter(row => groupOf(row) === 'closed').length
    const idle = list.filter(row => groupOf(row) === 'idle').length
    const active = list.length - closed - idle
    // Clamped again here: the list may have shrunk since the last scroll.
    const first = Math.min(await read($, skip), lastStart(heights, bodyRows))
    const fit = fitting(heights, first, bodyRows)
    const below = Math.max(0, heights.length - first - fit)

    const card = (c: {
      key: string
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

    const view = (agentId?: string) => async () => {
      if (agentId && isDemo(agentId)) return void (await $.ui.toast('A demo agent has no transcript.'))
      const shown = await $.ui.view(agentId ? { agentId } : {})
      if (shown.deny) await $.ui.toast(`Cannot open: ${shown.deny}`)
    }

    return (
      <Box flexDirection="column">
        <Text bold>
          {active} active{idle ? ` · ${idle} inactive` : ''} · {closed} finished
          {first ? <Text dimColor> · ↑ {first}</Text> : null}
          {below ? <Text dimColor> · ↓ {below} more</Text> : null}
        </Text>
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
}
