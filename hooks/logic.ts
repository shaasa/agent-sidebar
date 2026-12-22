import type { AgentInfo } from 'claude-code'

import type { AgentRow, AnchorEntry, BtwEntry, FileEntry, LinkEntry, MainInfo, ToolState } from '../types'

export const MAX_ROWS = 50

// One fixed color per agent, assigned in order of arrival: hues far apart, then it wraps around.
export const PALETTE = [
  '#5fa8ff', '#ffc531', '#ff7a45', '#3dd6c4', '#ff6fb5', '#b18cff',
  '#7bd95f', '#ff5c5c', '#4fd0ff', '#e0e070', '#c88a5a', '#9aa7ff',
  '#ff9ee0', '#5fe0a0', '#ffa15f', '#d0d0d0',
]

export const FINISHED = new Set<AgentRow['status']>(['completed', 'failed', 'killed'])

export const elapsed = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

// Merges the engine's list with what was already seen: keeps the start time and fixes the end
// once an agent reaches a final state. Active agents first, then finished ones, most recent first.
export const merge = (seen: AgentRow[], live: AgentInfo[], now: number): AgentRow[] => {
  const byId = new Map(seen.map(row => [row.id, row]))
  let next = seen.length
  for (const info of live) {
    const old = byId.get(info.id)
    const teammate = info.kind === 'in_process_teammate' || info.teammateId !== undefined
    byId.set(info.id, {
      id: info.id,
      description: info.description,
      type: info.type,
      status: info.status,
      parentId: info.parentId,
      teammate,
      // A proper name only for teammates: the engine gives background subagents a generated one.
      name: teammate ? (info.name ?? info.teammateId?.split('@')[0]) : undefined,
      color: old?.color ?? PALETTE[next++ % PALETTE.length],
      startedAt: old?.startedAt ?? now,
      endedAt: FINISHED.has(info.status) ? (old?.endedAt ?? now) : undefined,
      // The engine's reading, kept once the agent leaves its list.
      tokens: info.tokenCount || old?.tokens,
      usd: info.cost?.usd ?? old?.usd,
      activity: activityOf(info),
      model: info.model ?? old?.model,
      effort: info.effort !== undefined ? String(info.effort) : old?.effort,
      cacheUntil: cacheUntil(info) ?? old?.cacheUntil,
      context: contextOf(info) ?? old?.context,
    })
  }
  // The engine drops a teammate's task as it ends, and a sleeping machine misses the last polls:
  // an active row no longer listed has ended, or it would stay "running" for good.
  const listed = new Set(live.map(info => info.id))
  for (const row of byId.values()) {
    if (!listed.has(row.id) && !FINISHED.has(row.status)) byId.set(row.id, { ...row, status: 'completed', endedAt: now })
  }
  const all = [...byId.values()]
  const active = all.filter(row => !FINISHED.has(row.status))
  const done = all
    .filter(row => FINISHED.has(row.status))
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
  return [...active, ...done].slice(0, MAX_ROWS)
}

// The engine's progress summary on one line; nothing when it only repeats the description.
export const activityOf = (info: Pick<AgentInfo, 'label' | 'description'>): string | undefined => {
  const text = (info.label ?? '').replace(/\s+/g, ' ').trim()
  return text && text !== info.description.trim() ? text : undefined
}

// "slack_send_message" for "mcp__claude_ai_Slack__slack_send_message": built-in names stay as they are.
export const toolName = (tool: string): string => (tool.startsWith('mcp__') ? (tool.split('__').pop() ?? tool) : tool)

// A tool call starts or ends in a loop: the count goes up at the start.
export const toolStarted = (state: ToolState | undefined, id: string, name: string, now: number): ToolState => ({
  calls: (state?.calls ?? 0) + 1,
  running: [...(state?.running ?? []), { id, name: toolName(name), since: now }],
})
export const toolEnded = (state: ToolState | undefined, id: string): ToolState => ({
  calls: state?.calls ?? 0,
  running: (state?.running ?? []).filter(call => call.id !== id),
})

// "⚙ Bash 12s · 23 calls" while a tool runs (the latest one started), "23 calls" otherwise.
export const toolLine = (state: ToolState | undefined, now: number, active: boolean): string => {
  if (!state?.calls) return ''
  const calls = `${state.calls} ${state.calls === 1 ? 'call' : 'calls'}`
  const current = active ? state.running[state.running.length - 1] : undefined
  return current ? `⚙ ${current.name} ${elapsed(now - current.since)} · ${calls}` : calls
}

// The share of the context window in use: the latest request's input plus the output so far.
export const contextOf = (info: Pick<AgentInfo, 'tokenCount' | 'contextWindowSize'>): number | undefined =>
  info.contextWindowSize && info.tokenCount ? Math.min(1, info.tokenCount / info.contextWindowSize) : undefined

// The main session's figures, from `$.session.usage()` and `$.session.model()`.
const LIMIT_NAME: Record<string, string> = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }
export const mainInfo = (
  usage: { context: { percent?: number }; promptCache?: { expiresAt?: number }; rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[] },
  model: string | undefined,
): MainInfo => ({
  context: usage.context.percent !== undefined ? Math.min(1, usage.context.percent / 100) : undefined,
  cacheUntil: usage.promptCache?.expiresAt,
  model: model || undefined,
  limits: usage.rateLimits.length
    ? usage.rateLimits.map(limit => ({
        name: LIMIT_NAME[limit.kind] ?? limit.kind,
        pct: Math.round(limit.percentUsed),
        resetsAt: limit.resetsAt ? Date.parse(limit.resetsAt) || undefined : undefined,
      }))
    : undefined,
})

// When a usage window resets, in local time: "15:30" within a day, "Thu 4 Dec, 09:00" further off.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const resetTime = (at: number, now: number): string => {
  const d = new Date(at)
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return at - now < 24 * 3_600_000 ? time : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${time}`
}

// The usage bar's color: the main card's below 75%, then amber, then red from 90%.
export const limitColor = (pct: number, base: string): string => (pct >= 90 ? '#ff5c5c' : pct >= 75 ? '#ffc531' : base)

// Above the main card: a blank line, then one line per usage window, a blank line between them.
export const limitsHeight = (limits?: MainInfo['limits']): number => (limits?.length ? 2 * limits.length : 0)

// Usage windows for the demo, when the plan gives none: a 5-hour one and a weekly one.
export const demoLimits = (now: number): NonNullable<MainInfo['limits']> => [
  { name: '5h', pct: 42, resetsAt: now + 2 * 3_600_000 + 13 * 60_000 },
  { name: '7d', pct: 81, resetsAt: now + 3 * 86_400_000 },
]

// The context bar on the closing rule: `cells` wide, the percentage in the middle,
// split where the used part ends so it can be drawn in two colors.
export const CONTEXT_CELLS = 10
export const contextBar = (share: number, cells = CONTEXT_CELLS): { used: string; free: string } => {
  const pct = `${Math.round(share * 100)}%`
  const left = Math.floor((cells - pct.length) / 2)
  const text = (' '.repeat(left) + pct).padEnd(cells)
  const filled = Math.min(cells, Math.max(share > 0 ? 1 : 0, Math.round(share * cells)))
  return { used: text.slice(0, filled), free: text.slice(filled) }
}

// When the cache written or read by the last request expires.
export const cacheUntil = (info: Pick<AgentInfo, 'lastRequest'>): number | undefined => {
  const last = info.lastRequest
  if (!last?.cacheTtl) return undefined
  return last.at + (last.cacheTtl === '1h' ? 3_600_000 : 300_000)
}

// "claude-sonnet-5-5" → "sonnet 5.5", with the effort after it: "sonnet 5.5 · high".
export const modelName = (model?: string, effort?: string): string => {
  if (!model) return ''
  const short = model
    .replace(/^claude-/, '')
    .replace(/-\d{8}$/, '')
    .replace(/\[.*\]$/, '')
    .replace(/^([a-z]+)-(\d+)-(\d+)$/, '$1 $2.$3')
    .replace(/^([a-z]+)-(\d+)$/, '$1 $2')
  return effort ? `${short} · ${effort}` : short
}

// "cache 4m 12s" while the prompt cache holds, "cache expired" after.
export const cacheLeft = (until: number | undefined, now: number): string =>
  until === undefined ? '' : until > now ? `cache ${elapsed(until - now)}` : 'cache expired'

// Agents still at work show what they are doing on a line of its own.
export const showsActivity = (row: AgentRow): boolean => !!row.activity && !FINISHED.has(row.status)

// Cuts to `max` cells with an ellipsis, so long titles never wrap and break the rules.
export const clip = (text: string, max: number): string => {
  const chars = [...text]
  return chars.length <= max ? text : chars.slice(0, Math.max(0, max - 1)).join('') + '…'
}

export const rule = (cells: number): string => '─'.repeat(Math.max(1, cells))

export type Palette = 'colorful' | 'two-tone'

// Two-tone: muted hues far apart, one per kind; the main session is always gray.
export const TEAMMATE_COLOR = '#7f9fbf'
export const SUBAGENT_COLOR = '#bfa57f'
export const MAIN_COLOR: Record<Palette, string> = { colorful: '#d97757', 'two-tone': '#8a8a8a' }

// The main card's color from the `main_color` option: a name from this list or a hex color; anything else keeps the palette's.
export const MAIN_COLORS: Record<string, string> = {
  orange: '#d97757', blue: '#5fa8ff', teal: '#3dd6c4', green: '#7bd95f', yellow: '#e0e070',
  purple: '#b18cff', pink: '#ff6fb5', gray: '#8a8a8a', white: '#d0d0d0',
}
export const mainColor = (option: unknown, palette: Palette): string => {
  const value = typeof option === 'string' ? option.trim().toLowerCase() : ''
  if (MAIN_COLORS[value]) return MAIN_COLORS[value]!
  return /^#[0-9a-f]{6}$/.test(value) ? value : MAIN_COLOR[palette]
}

export const colorOf = (row: AgentRow, palette: Palette): string =>
  palette === 'two-tone' ? (row.teammate ? TEAMMATE_COLOR : SUBAGENT_COLOR) : (row.color ?? PALETTE[0]!)

// Agents that reached `completed` or `failed` since the last poll: one seen running, never one first seen finished.
export const justFinished = (before: AgentRow[], after: AgentRow[]): AgentRow[] => {
  const wasActive = new Set(before.filter(row => !FINISHED.has(row.status)).map(row => row.id))
  return after.filter(row => wasActive.has(row.id) && (row.status === 'completed' || row.status === 'failed'))
}

const compact = (n: number): string =>
  n < 1000 ? String(n) : n < 1_000_000 ? `${(n / 1000).toFixed(1)}k` : `${(n / 1_000_000).toFixed(1)}M`

// "10.4k tok · ~$0.12": the cost is the engine's estimate, hence the tilde. Empty parts are left out.
export const spend = (tokens?: number, usd?: number): string =>
  [tokens ? `${compact(tokens)} tok` : '', usd ? `~$${usd.toFixed(2)}` : ''].filter(Boolean).join(' · ')

// Below the active cards, two folded groups: teammates waiting for a message, then ended agents.
export type Group = 'idle' | 'closed'
export const GROUPS: Group[] = ['idle', 'closed']
export const groupOf = (row: AgentRow): Group | undefined =>
  FINISHED.has(row.status) ? 'closed' : row.status === 'idle' ? 'idle' : undefined

// What the pane lists after the main card, in order: active cards, then each non-empty group's header and, open, its cards.
export type Item = { row: AgentRow } | { group: Group; count: number; open: boolean }
export const items = (rows: AgentRow[], open: Record<Group, boolean>): Item[] => [
  ...rows.filter(row => !groupOf(row)).map(row => ({ row })),
  ...GROUPS.flatMap(group => {
    const members = rows.filter(row => groupOf(row) === group)
    if (!members.length) return []
    return [{ group, count: members.length, open: open[group] }, ...(open[group] ? members.map(row => ({ row })) : [])]
  }),
]

// Each card: a blank line, header, status, the activity line when shown, the files when any, and closing rule.
// A group header: a blank line and its title.
export const CARD_ROWS = 4
export const GROUP_ROWS = 2
export const heightOf =
  (activity = true, files: (id: string) => number = () => 0) =>
  (item: Item): number =>
    'row' in item ? CARD_ROWS + (activity && showsActivity(item.row) ? 1 : 0) + files(item.row.id) : GROUP_ROWS

// The files a card lists, under a "Files (n)" line that folds them: 8 at a time, newest first,
// with a line that pages through the rest, so a long list never runs off the pane.
export const LIST_PAGE = 8
export const listPage = (count: number, page = 0): { start: number; end: number; pages: number } => {
  const pages = Math.ceil(count / LIST_PAGE)
  const start = pages ? (page % pages) * LIST_PAGE : 0
  return { start, end: Math.min(count, start + LIST_PAGE), pages }
}
export const listHeight = (count: number, open: boolean, page = 0): number => {
  if (!count) return 0
  if (!open) return 1
  const { start, end, pages } = listPage(count, page)
  return 1 + end - start + (pages > 1 ? 1 : 0)
}

// The `files` option: `off`, `all` (the default), `markdown`, or a list of extensions such as `md, txt, html`.
const MARKDOWN = ['md', 'markdown', 'mdx']
export const fileFilter = (option: unknown): ((path: string) => boolean) | undefined => {
  const value = typeof option === 'string' ? option.trim().toLowerCase() : ''
  if (value === 'off' || value === 'none') return undefined
  if (!value || value === 'all') return () => true
  const wanted = value === 'markdown' ? MARKDOWN : value.split(/[\s,]+/).map(ext => ext.replace(/^\*?\./, '')).filter(Boolean)
  return path => wanted.includes(extensionOf(path))
}
const extensionOf = (path: string): string => {
  const name = path.split('/').pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}
export const isMarkdown = (path: string): boolean => MARKDOWN.includes(extensionOf(path))

// A file written again moves to the top instead of showing twice; the 50 most recent are kept.
export const MAX_FILES = 50
export const recordFile = (list: FileEntry[] | undefined, path: string, at: number): FileEntry[] =>
  [{ path, at }, ...(list ?? []).filter(file => file.path !== path)].slice(0, MAX_FILES)

// "report.md" and, dim beside it, its folder with the home folder as ~.
export const fileLabel = (path: string): { name: string; dir: string } => {
  const cut = path.lastIndexOf('/')
  const dir = cut > 0 ? path.slice(0, cut).replace(/^\/(Users|home)\/[^/]+/, '~') : ''
  return { name: path.slice(cut + 1), dir }
}

// The links in a reply: web ones, `file://` ones, and markdown links to an absolute path (kept as `file://`).
// `[label](url)` with its label, bare URLs as they are, trailing punctuation left out. Bare paths are left out: every `file:line` reference would be one.
export const linksIn = (text: string): { url: string; label?: string }[] => {
  const found: { url: string; label?: string }[] = []
  const rest = text.replace(/\[([^\]\n]*)\]\(((?:https?|file):\/\/[^\s)]+|\/[^\s)]+)\)/g, (_, label: string, target: string) => {
    const url = target.startsWith('/') ? `file://${target}` : target
    found.push({ url, label: label.trim() && label.trim() !== target ? label.trim() : undefined })
    return ' '
  })
  for (const [raw] of rest.matchAll(/(?:https?:\/\/|file:\/\/\/)[^\s<>"'`]+/g)) {
    let url = raw.replace(/[.,;:!?*_~]+$/, '')
    // A closing bracket belongs to the URL only when the URL opened one.
    while (/[)\]]$/.test(url) && (url.match(/[(\[]/g)?.length ?? 0) < (url.match(/[)\]]/g)?.length ?? 0)) url = url.slice(0, -1)
    found.push({ url })
  }
  return found
}

// What may be a file's path in a reply: whole code spans (a path with spaces) and words holding a `/` or an extension.
// Only a guess: the caller keeps those that are files. `file:line` references stay out (no file has that name),
// and so do the local files Links already lists.
// shortcut: the first 200 candidates of a reply, raise it if a long list of paths loses its end.
export const pathsIn = (text: string): string[] => {
  const rest = text.replace(/\]\((?:[a-z]+:\/\/|\/)[^\s)]+\)/g, '] ')
  const spans = [...rest.matchAll(/`([^`\n]+)`/g)].map(([, span]) => span!.trim())
  const words = rest.split(/[\s`"'<>()[\]|,;*]+/).map(word => word.replace(/[.:!?…]+$/, ''))
  const like = (path: string) => /\/[^/]|[^/]\.\w+$/.test(path) && !path.includes('://') && !path.startsWith('//')
  return [...new Set([...spans, ...words].filter(like))].slice(0, 200)
}

// A path of a reply made absolute, `.` and `..` folded, so a file has one spelling; undefined for `~` with no home known.
export const absolutePath = (path: string, cwd: string, home?: string): string | undefined => {
  if (path.startsWith('~/') && !home) return undefined
  const full = path.startsWith('~/') ? `${home}${path.slice(1)}` : path.startsWith('/') ? path : `${cwd}/${path}`
  const parts: string[] = []
  for (const part of full.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `/${parts.join('/')}`
}

// Files an app shows and the text preview cannot.
export const opensInApp = (path: string): boolean => /\.(pdf|png|jpe?g|gif|webp|heic|docx?|xlsx?|pptx?)$/i.test(path)

// The path a `file://` link names, percent escapes decoded; undefined for any other link.
export const filePathOf = (url: string): string | undefined => {
  if (!url.startsWith('file:///')) return undefined
  const path = url.slice('file://'.length)
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

// A link seen again moves to the top, keeping the label it had if the new one has none; 50 kept.
export const recordLinks = (list: LinkEntry[] | undefined, found: { url: string; label?: string }[], at: number): LinkEntry[] => {
  let next = list ?? []
  for (const link of found) {
    const old = next.find(entry => entry.url === link.url)
    next = [{ url: link.url, label: link.label ?? old?.label, at }, ...next.filter(entry => entry.url !== link.url)]
  }
  return next.slice(0, MAX_FILES)
}

// The chat's index: a line `⚓ Title` (also as a heading or in bold) marks a part of a reply worth finding again.
// Only at the start of a line and outside fenced code, so "see ⚓ Title" and a reply quoting the marker add nothing.
const ANCHOR = /^\s{0,3}(?:#{1,6}\s+)?(?:\*\*)?\u2693\uFE0F?\s+(.+?)(?:\*\*)?\s*$/
export const anchorsIn = (text: string): string[] => anchorLines(text).titles

// The reply without its anchor lines, as the chat draws it: the index shows them, the chat does not.
export const stripAnchors = (text: string): string => anchorLines(text).text

const anchorLines = (text: string): { titles: string[]; text: string } => {
  const titles: string[] = []
  const kept: string[] = []
  let fenced = false
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const title = fenced ? undefined : ANCHOR.exec(line)?.[1]?.trim()
    if (title) titles.push(title)
    else kept.push(line)
  }
  return { titles, text: kept.join('\n') }
}

// The part of a reply an anchor marks, as the reply stored it: from the line after `⚓ title` to the next anchor
// or the end, anchors left out. Undefined when the reply has no such anchor.
export const sectionOf = (text: string, title: string): string | undefined => {
  const kept: string[] = []
  let fenced = false
  let inside = false
  let found = false
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const anchor = fenced ? undefined : ANCHOR.exec(line)?.[1]?.trim()
    if (anchor !== undefined) {
      if (inside) break
      inside = anchor === title
      found ||= inside
      continue
    }
    if (inside) kept.push(line)
  }
  return found ? kept.join('\n').trim() : undefined
}

// One line of the session's transcript (JSONL): the section `title` marks, when the line is a reply of the
// main session that carries that anchor. Anything else, a line that does not parse included, is undefined.
export const anchoredSectionIn = (line: string, title: string): string | undefined => {
  if (!line.includes('\u2693')) return undefined
  let row: unknown
  try {
    row = JSON.parse(line)
  } catch {
    return undefined
  }
  const entry = row as { type?: unknown; isSidechain?: unknown; message?: { content?: unknown } }
  if (entry?.type !== 'assistant' || entry.isSidechain === true) return undefined
  const content = entry.message?.content
  const text = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.filter((block): block is { text: string } => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n')
      : ''
  return sectionOf(text, title)
}

// A reply's entries follow its latest drawing (a streamed line may be drawn half written), in the place
// they had; a title another reply already gave keeps that one. Newest first, 200 kept.
export const MAX_ANCHORS = 200
export const recordAnchors = (list: AnchorEntry[] | undefined, id: string, titles: string[], at: number): AnchorEntry[] => {
  const old = list ?? []
  const where = Math.max(0, old.findIndex(entry => entry.id === id))
  const rest = old.filter(entry => entry.id !== id)
  const mine = [...new Set(titles)]
    .filter(title => !rest.some(entry => entry.title === title))
    .map(title => ({ id, title, at: old.find(entry => entry.id === id && entry.title === title)?.at ?? at }))
    .reverse()
  return [...rest.slice(0, where), ...mine, ...rest.slice(where)].slice(0, MAX_ANCHORS)
}

// What the main session's model is told, so its replies carry the anchors the index lists.
export const INDEX_RULE = [
  '# Chat index',
  'The person follows this chat through an index in a side pane. In replies to the person, put a line `⚓ <short title>` on its own line right before each part worth finding again later: a choice with options, a list of problems or findings, a decision, a final report. The title is 3 to 6 words in the language of the reply, and unique in this conversation. At most 3 per reply, none in short replies.',
  'When the person asks again for something an earlier reply already covered, do not write it again: point to it inside a sentence (never on a line of its own) with `⚓ <its exact title>`, and add only what changed. The `⚓` lines are hidden from the chat and listed in the index.',
].join('\n')

// "github.com/shaasa/agent-sidebar" for a link with no label: the URL without its scheme.
// A file link: its label or file name, and its folder dim beside it.
export const linkText = (link: LinkEntry): { text: string; host: string } => {
  const path = filePathOf(link.url)
  if (path !== undefined) {
    const { name, dir } = fileLabel(path)
    return { text: link.label ?? name, host: dir }
  }
  const bare = link.url.replace(/^https?:\/\//, '')
  return { text: link.label ?? bare, host: link.label ? bare.split('/')[0]! : '' }
}

// What a Markdown or Code element accepts: newlines and tabs the only control characters, 100000 characters in all.
export const PREVIEW_CHARS = 90_000
export const drawable = (text: string): string => {
  const clean = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
  return clean.length <= PREVIEW_CHARS ? clean : `${clean.slice(0, PREVIEW_CHARS)}\n\n… cut here: the file is longer than the preview shows.`
}

// How many entries from `skip` fit under the pinned count line: at least one.
export const fitting = (heights: number[], skip: number, bodyRows: number): number => {
  let used = 0
  let n = 0
  for (const h of heights.slice(skip)) {
    if (n && used + h > bodyRows - 1) break
    used += h
    n++
  }
  return Math.max(1, n)
}

// The furthest first entry: the one from which the rest of the list just fits.
export const lastStart = (heights: number[], bodyRows: number): number => {
  let used = 0
  let i = heights.length
  while (i > 0 && used + heights[i - 1]! <= bodyRows - 1) used += heights[--i]!
  return Math.max(0, Math.min(i, heights.length - 1))
}

// The first entry shown after a scroll of `by` rows: whole entries, at least one per wheel tick, kept in range.
export const scrolled = (skip: number, by: number, heights: number[], bodyRows: number): number => {
  const step = Math.sign(by) * Math.max(1, Math.round(Math.abs(by) / CARD_ROWS))
  return Math.min(Math.max(0, skip + step), lastStart(heights, bodyRows))
}

// Made-up agents for `/agent-sidebar demo`: every status, the nesting, a long title, models,
// and one prompt cache that expires during the demo. Ids start with `demo:` and no engine call sees them.
export const DEMO_PREFIX = 'demo:'
export const isDemo = (id: string): boolean => id.startsWith(DEMO_PREFIX)
export const demoRows = (now: number): AgentRow[] => {
  const min = 60_000
  const base = { type: 'general-purpose', teammate: false } as const
  return [
    { ...base, context: 0.62, id: 'demo:1', description: 'Research the agent list API', type: 'teammate', teammate: true, name: 'researcher', status: 'running', color: PALETTE[0], startedAt: now - 3 * min, tokens: 48_200, usd: 0.84, model: 'claude-opus-5-5', effort: 'high', cacheUntil: now + 52 * min, activity: 'Reading the AgentInfo type to find where the context window size comes from' },
    { ...base, context: 0.18, id: 'demo:2', description: 'Find every place the pane is drawn', type: 'Explore', status: 'running', color: PALETTE[1], startedAt: now - 70_000, tokens: 12_400, usd: 0.03, model: 'claude-haiku-4-5-20251001', cacheUntil: now + 45_000, activity: 'Searching hooks/ for ui.render' },
    { ...base, context: 0.05, id: 'demo:3', parentId: 'demo:2', description: 'Check that every card still fits in a narrow pane when its title is very long and keeps going', status: 'running', color: PALETTE[2], startedAt: now - 20_000, tokens: 3_100, usd: 0.01, model: 'claude-sonnet-5-5', effort: 'medium', cacheUntil: now + 4 * min },
    { ...base, context: 0.91, id: 'demo:4', description: 'Wait for the permission to run the tests', status: 'waiting', color: PALETTE[3], startedAt: now - 5 * min, tokens: 22_900, usd: 0.21, model: 'claude-sonnet-5-5', effort: 'high', cacheUntil: now - 10_000, activity: 'Asking to run claude plugin test' },
    { ...base, context: 0.35, id: 'demo:5', description: 'Review the README', type: 'teammate', teammate: true, name: 'reviewer', status: 'idle', color: PALETTE[4], startedAt: now - 9 * min, tokens: 15_000, usd: 0.12, model: 'claude-sonnet-5-5', cacheUntil: now + 30 * min },
    { ...base, context: 0.47, id: 'demo:6', description: 'Write the tests for the cache timer', status: 'completed', color: PALETTE[5], startedAt: now - 12 * min, endedAt: now - 2 * min, tokens: 31_000, usd: 0.27, model: 'claude-sonnet-5-5' },
    { ...base, context: 0.12, id: 'demo:7', description: 'Type-check the mod', status: 'failed', color: PALETTE[6], startedAt: now - 8 * min, endedAt: now - min, tokens: 4_800, usd: 0.02, model: 'claude-haiku-4-5-20251001' },
  ]
}

// The demo's agents and the real ones in one list, in the pane's order: active, then finished, most recent first.
export const withDemo = (demo: AgentRow[], rows: AgentRow[]): AgentRow[] => {
  const all = [...demo, ...rows]
  return [...all.filter(row => !FINISHED.has(row.status)), ...all.filter(row => FINISHED.has(row.status)).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))]
}

// Tool calls for the demo's agents: some running now, the finished ones with their count only.
export const demoTools = (now: number): Record<string, ToolState> => ({
  'demo:1': { calls: 23, running: [{ id: 'demo-t1', name: 'Read', since: now - 2_000 }] },
  'demo:2': { calls: 41, running: [{ id: 'demo-t2', name: 'Grep', since: now - 1_000 }] },
  'demo:3': { calls: 4, running: [{ id: 'demo-t3', name: 'Bash', since: now - 95_000 }] },
  'demo:4': { calls: 12, running: [] },
  'demo:5': { calls: 9, running: [] },
  'demo:6': { calls: 30, running: [] },
  'demo:7': { calls: 6, running: [] },
})

// Files for the demo's agents: the mod's own, so a press shows a real preview.
export const demoFiles = (root: string, now: number): Record<string, FileEntry[]> => ({
  'demo:1': [{ path: `${root}/README.md`, at: now - 60_000 }, { path: `${root}/hooks/logic.ts`, at: now - 120_000 }],
  'demo:6': [{ path: `${root}/tests/logic.test.ts`, at: now - 3 * 60_000 }],
})

// Links for the demo's agents.
export const demoLinks = (now: number): Record<string, LinkEntry[]> => ({
  'demo:1': [
    { url: 'https://github.com/shaasa/agent-sidebar', label: 'agent-sidebar on GitHub', at: now - 30_000 },
    { url: 'https://mods.aidojo.si/mods/shaasa--agent-sidebar--agent-sidebar/', at: now - 90_000 },
  ],
})

// Side questions asked with /btw, newest first. A question is kept with the fork that answers it, matched by its
// prompt (what followed the command); the answer comes with the fork's report, or as the command's own output when
// no fork started. Answers are cut past MAX_BTW_CHARS, and the oldest questions dropped past MAX_BTW.
export const MAX_BTW = 50
export const MAX_BTW_CHARS = 20_000
const cut = (text: string): string => (text.length > MAX_BTW_CHARS ? `${text.slice(0, MAX_BTW_CHARS)}\n\n…` : text)

export const askedBtw = (list: BtwEntry[] | undefined, question: string, at: number): BtwEntry[] =>
  [{ question: question.trim(), at }, ...(list ?? [])].slice(0, MAX_BTW)

// The newest question with that text and no fork yet takes the fork's id. Undefined when none waits for it.
export const forkedBtw = (list: BtwEntry[], prompt: string, id: string): BtwEntry[] | undefined => {
  const i = list.findIndex(entry => entry.id === undefined && entry.answer === undefined && entry.question === prompt.trim())
  return i < 0 ? undefined : list.map((entry, j) => (j === i ? { ...entry, id } : entry))
}

// The fork's report answers its question; a report of another agent changes nothing.
export const answeredBtw = (list: BtwEntry[], id: string, text: string): BtwEntry[] | undefined =>
  list.some(entry => entry.id === id) ? list.map(entry => (entry.id === id ? { ...entry, answer: cut(text) } : entry)) : undefined

// No fork started: the command's printed output, when it has any, is the answer of the newest question waiting.
export const printedBtw = (list: BtwEntry[], question: string, text: string): BtwEntry[] | undefined => {
  const i = list.findIndex(entry => entry.id === undefined && entry.answer === undefined && entry.question === question.trim())
  return i < 0 || !text.trim() ? undefined : list.map((entry, j) => (j === i ? { ...entry, answer: cut(text.trim()) } : entry))
}


// Packs the parts of a card's info into lines of at most `room` cells, ' · ' between those on one line.
// A part wider than the room takes a line of its own, cut where it is drawn.
export const wrapParts = <T extends { text: string }>(parts: T[], room: number): T[][] => {
  const lines: T[][] = []
  let used = 0
  for (const part of parts) {
    const cells = [...part.text].length
    if (lines.length && used + 3 + cells <= room) {
      lines[lines.length - 1]!.push(part)
      used += 3 + cells
    } else {
      lines.push([part])
      used = cells
    }
  }
  return lines
}
