import { expect, test } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'

import { FINISHED, MAX_ANCHORS, MAX_BTW, askedBtw, forkedBtw, answeredBtw, printedBtw, anchoredSectionIn, sectionOf, anchorsIn, recordAnchors, stripAnchors, MAIN_COLORS, PALETTE, mainColor, SUBAGENT_COLOR, TEAMMATE_COLOR, activityOf, contextBar, contextOf, demoRows, demoTools, isDemo, demoLimits, limitColor, limitsHeight, mainInfo, resetTime, toolEnded, toolLine, toolName, toolStarted, withDemo, cacheLeft, cacheUntil, clip, colorOf, elapsed, fitting, heightOf, items, drawable, linksIn, pathsIn, absolutePath, linkText, filePathOf, recordLinks, fileFilter, fileLabel, listHeight, listPage, LIST_PAGE, isMarkdown, recordFile, MAX_FILES, PREVIEW_CHARS, justFinished, lastStart, merge, modelName, rule, scrolled, spend, wrapParts } from '../hooks/logic'

// Only the fields merge reads: the rest of AgentInfo is not needed here.
const agent = (id: string, status: AgentInfo['status'], parentId?: string, kind: AgentInfo['kind'] = 'local_agent') =>
  ({ id, description: `task ${id}`, type: 'general-purpose', status, parentId, kind }) as AgentInfo

test('a new agent starts when it first appears', () => {
  const rows = merge([], [agent('a', 'running')], 1000)
  expect(rows).toEqual([
    { id: 'a', description: 'task a', type: 'general-purpose', status: 'running', parentId: undefined, teammate: false, name: undefined, color: PALETTE[0], startedAt: 1000, endedAt: undefined },
  ])
})

test('keeps the start and fixes the end only once', () => {
  const first = merge([], [agent('a', 'running')], 1000)
  const done = merge(first, [agent('a', 'completed')], 5000)
  const later = merge(done, [agent('a', 'completed')], 9000)
  expect(later[0]?.startedAt).toBe(1000)
  expect(later[0]?.endedAt).toBe(5000)
})

test('active agents come before finished ones, most recent first', () => {
  let rows = merge([], [agent('a', 'running'), agent('b', 'running'), agent('c', 'running')], 0)
  rows = merge(rows, [agent('a', 'completed'), agent('b', 'running'), agent('c', 'running')], 10)
  rows = merge(rows, [agent('b', 'failed'), agent('c', 'running')], 20)
  expect(rows.map(row => row.id)).toEqual(['c', 'b', 'a'])
})

test('an agent gone from the list keeps its last seen status', () => {
  const rows = merge(merge([], [agent('a', 'completed')], 0), [], 50)
  expect(rows.map(row => row.id)).toEqual(['a'])
})

test('an active agent gone from the list counts as finished', () => {
  const rows = merge(merge([], [agent('a', 'running'), agent('b', 'running')], 0), [agent('b', 'running')], 50)
  expect(rows.map(row => [row.id, row.status, row.endedAt])).toEqual([['b', 'running', undefined], ['a', 'completed', 50]])
})

test('elapsed time reads in seconds, minutes and hours', () => {
  expect(elapsed(4_200)).toBe('4s')
  expect(elapsed(125_000)).toBe('2m 05s')
  expect(elapsed(3_900_000)).toBe('1h 05m')
})

test('each agent gets its own color, and keeps it', () => {
  const first = merge([], [agent('a', 'running'), agent('b', 'running')], 0)
  const later = merge(first, [agent('a', 'completed'), agent('b', 'running'), agent('c', 'running')], 10)
  const color = (id: string) => later.find(row => row.id === id)?.color
  expect([color('a'), color('b'), color('c')]).toEqual([PALETTE[0], PALETTE[1], PALETTE[2]])
})

test('tells teammates from subagents', () => {
  const rows = merge([], [agent('a', 'running'), agent('b', 'running', undefined, 'in_process_teammate')], 0)
  expect(rows.map(row => row.teammate)).toEqual([false, true])
})

test('only teammates get a proper name', () => {
  const sub = { ...agent('a', 'running'), name: 'auto-1' }
  const mate = { ...agent('b', 'running', undefined, 'in_process_teammate'), teammateId: 'review-node@my-team' }
  expect(merge([], [sub, mate], 0).map(row => row.name)).toEqual([undefined, 'review-node'])
})

test('clip adds an ellipsis only past the limit', () => {
  expect(clip('abc', 5)).toBe('abc')
  expect(clip('abcdef', 4)).toBe('abc…')
  expect(rule(0)).toBe('─')
})

test('two-tone gives one color per kind, colorful keeps each agent its own', () => {
  const [sub, mate] = merge([], [agent('a', 'running'), agent('b', 'running', undefined, 'in_process_teammate')], 0)
  expect([colorOf(sub!, 'two-tone'), colorOf(mate!, 'two-tone')]).toEqual([SUBAGENT_COLOR, TEAMMATE_COLOR])
  expect([colorOf(sub!, 'colorful'), colorOf(mate!, 'colorful')]).toEqual([PALETTE[0], PALETTE[1]])
})

test('justFinished reports agents that completed or failed since the last poll, once', () => {
  const start = merge([], [agent('a', 'running'), agent('b', 'running'), agent('c', 'running'), agent('d', 'completed')], 0)
  const next = merge(start, [agent('a', 'completed'), agent('b', 'failed'), agent('c', 'killed')], 10)
  expect(justFinished(start, next).map(row => row.id).sort()).toEqual(['a', 'b'])
  expect(justFinished(next, merge(next, [], 20))).toEqual([])
})

test('spend shows tokens and the estimated cost, leaving out what is missing', () => {
  expect(spend(10_400, 0.123)).toBe('10.4k tok · ~$0.12')
  expect(spend(950)).toBe('950 tok')
  expect(spend(2_500_000, 0)).toBe('2.5M tok')
  expect(spend(0, undefined)).toBe('')
})

test('tokens and cost follow the engine and stay once the agent leaves its list', () => {
  const live = { ...agent('a', 'running'), tokenCount: 5000, cost: { usd: 0.4 } }
  const rows = merge(merge([], [live], 0), [], 10)
  expect([rows[0]?.tokens, rows[0]?.usd]).toEqual([5000, 0.4])
})

test('the pane scrolls whole entries and stays in range', () => {
  // 21 rows: the count line and five cards of four rows.
  const cards = [4, 4, 4, 4, 4, 4, 4, 4]
  expect(fitting(cards, 0, 21)).toBe(5)
  expect(fitting(cards, 0, 3)).toBe(1)
  expect(scrolled(0, 1, cards, 21)).toBe(1)
  expect(scrolled(0, -1, cards, 21)).toBe(0)
  expect(scrolled(2, 20, cards, 21)).toBe(3)
  expect(scrolled(3, 1, cards, 21)).toBe(3)
  expect(scrolled(0, 1, [4, 4, 4, 4], 21)).toBe(0)
  // Group headers take two rows: three cards and two headers fit in 17.
  expect(fitting([4, 4, 4, 2, 2], 0, 17)).toBe(5)
  expect(lastStart([4, 4, 4, 4, 2, 2], 17)).toBe(1)
})

test('idle and ended agents fold into their groups under the active ones', () => {
  const rows = merge([], [
    agent('a', 'completed'),
    agent('b', 'running'),
    agent('c', 'idle', undefined, 'in_process_teammate'),
    agent('d', 'killed'),
  ], 0)
  const shown = (open: { idle: boolean; closed: boolean }) =>
    items(rows, open).map(item => ('row' in item ? item.row.id : `${item.group}:${item.count}`))
  expect(shown({ idle: false, closed: false })).toEqual(['b', 'idle:1', 'closed:2'])
  expect(shown({ idle: true, closed: true })).toEqual(['b', 'idle:1', 'c', 'closed:2', 'a', 'd'])
  expect(items(rows, { idle: false, closed: false }).map(heightOf())).toEqual([4, 2, 2])
})

test('the activity line is the summary on one line, and only when it says more than the description', () => {
  expect(activityOf({ label: 'Reading\n  the tests', description: 'fix tests' })).toBe('Reading the tests')
  expect(activityOf({ label: 'fix tests', description: 'fix tests' })).toBeUndefined()
  expect(activityOf({ label: '', description: 'fix tests' })).toBeUndefined()
})

test('an active card with an activity takes one more row, unless the option is off', () => {
  const [row] = merge([], [{ ...agent('a', 'running'), label: 'Reading the tests' } as AgentInfo], 0)
  expect(heightOf()({ row: row! })).toBe(5)
  expect(heightOf(false)({ row: row! })).toBe(4)
  expect(heightOf()({ row: { ...row!, status: 'completed' } })).toBe(4)
})

test('the model reads short, with the effort after it', () => {
  expect(modelName('claude-sonnet-5-5', 'high')).toBe('sonnet 5.5 · high')
  expect(modelName('claude-haiku-4-5-20251001')).toBe('haiku 4.5')
  expect(modelName('claude-opus-5-5[1m]', '32000')).toBe('opus 5.5 · 32000')
  expect(modelName(undefined, 'high')).toBe('')
})

test('the cache timer counts down from the last request and says when it expired', () => {
  const until = cacheUntil({ lastRequest: { at: 1000, model: 'm', cacheTtl: '5m' } })
  expect(until).toBe(301_000)
  expect(cacheUntil({ lastRequest: { at: 1000, model: 'm' } })).toBeUndefined()
  expect(cacheLeft(until, 1000 + 48_000)).toBe('cache 4m 12s')
  expect(cacheLeft(until, 400_000)).toBe('cache expired')
  expect(cacheLeft(undefined, 0)).toBe('')
})

test('model and cache follow the engine and stay once the agent leaves its list', () => {
  const live = { ...agent('a', 'running'), model: 'claude-sonnet-5-5', effort: 'high', lastRequest: { at: 0, model: 'x', cacheTtl: '1h' } } as AgentInfo
  const rows = merge(merge([], [live], 0), [], 10)
  expect([rows[0]?.model, rows[0]?.effort, rows[0]?.cacheUntil]).toEqual(['claude-sonnet-5-5', 'high', 3_600_000])
})

test('the demo shows every status, a nested agent, and a cache that expires during it', () => {
  const rows = demoRows(1_000_000)
  expect(new Set(rows.map(row => row.status))).toEqual(new Set(['running', 'waiting', 'idle', 'completed', 'failed']))
  expect(rows.some(row => row.parentId)).toBe(true)
  expect(rows.every(row => isDemo(row.id))).toBe(true)
  const left = rows.map(row => (row.cacheUntil ?? 0) - 1_000_000)
  expect(left.some(ms => ms > 0 && ms < 60_000)).toBe(true)
  expect(left.some(ms => ms < 0 && ms > -60_000)).toBe(true)
})

test('demo agents sit among the real ones in the pane order, active first', () => {
  const real = merge([], [agent('a', 'running')], 0)
  const list = withDemo(demoRows(100_000), real)
  const firstDone = list.findIndex(row => FINISHED.has(row.status))
  expect(list.slice(0, firstDone).every(row => !FINISHED.has(row.status))).toBe(true)
  expect(list.slice(firstDone).every(row => FINISHED.has(row.status))).toBe(true)
  expect(list.map(row => row.id)).toContain('a')
  expect(isDemo('a')).toBe(false)
})

test('the context share follows the engine, and the bar colors only the used part', () => {
  expect(contextOf({ tokenCount: 50_000, contextWindowSize: 200_000 })).toBe(0.25)
  expect(contextOf({ tokenCount: 0, contextWindowSize: 200_000 })).toBeUndefined()
  expect(contextOf({ tokenCount: 10 })).toBeUndefined()
  expect(contextBar(0.62)).toEqual({ used: '   62%', free: '    ' })
  expect(contextBar(0.05)).toEqual({ used: ' ', free: '   5%    ' })
  expect(contextBar(1)).toEqual({ used: '   100%   ', free: '' })
  const live = { ...agent('a', 'running'), tokenCount: 30_000, contextWindowSize: 200_000 } as AgentInfo
  expect(merge(merge([], [live], 0), [], 10)[0]?.context).toBe(0.15)
})

test('the tool line shows the latest tool running and the calls so far', () => {
  let state = toolStarted(undefined, 't1', 'Bash', 0)
  state = toolStarted(state, 't2', 'mcp__claude_ai_Slack__slack_send_message', 5_000)
  expect(toolLine(state, 17_000, true)).toBe('⚙ slack_send_message 12s · 2 calls')
  state = toolEnded(state, 't2')
  expect(toolLine(state, 20_000, true)).toBe('⚙ Bash 20s · 2 calls')
  state = toolEnded(state, 't1')
  expect(toolLine(state, 20_000, true)).toBe('2 calls')
  expect(toolLine(toolStarted(undefined, 't', 'Read', 0), 1_000, false)).toBe('1 call')
  expect(toolLine(undefined, 0, true)).toBe('')
  expect(toolName('Edit')).toBe('Edit')
})

test('every demo agent has its tool calls', () => {
  const tools = demoTools(0)
  expect(demoRows(0).every(row => tools[row.id])).toBe(true)
})

test('the main card reads context, cache, model and the plan windows from the session', () => {
  const info = mainInfo(
    { context: { percent: 42 }, promptCache: { expiresAt: 9_000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 42.4, resetsAt: '2026-12-03T15:30:00Z' }, { kind: 'seven_day', percentUsed: 18 }] },
    'claude-opus-5-5',
  )
  expect(info).toEqual({ context: 0.42, cacheUntil: 9_000, model: 'claude-opus-5-5', limits: [{ name: '5h', pct: 42, resetsAt: Date.parse('2026-12-03T15:30:00Z') }, { name: '7d', pct: 18, resetsAt: undefined }] })
  expect(mainInfo({ context: {}, rateLimits: [] }, '')).toEqual({ context: undefined, cacheUntil: undefined, model: undefined, limits: undefined })
})

test('usage windows: reset time, color by how much is used, rows above the main card', () => {
  const now = new Date(2026, 11, 3, 10, 0).getTime()
  expect(resetTime(new Date(2026, 11, 3, 15, 30).getTime(), now)).toBe('15:30')
  expect(resetTime(new Date(2026, 11, 8, 9, 5).getTime(), now)).toBe('Tue 8 Dec, 09:05')
  expect(limitColor(42, '#d97757')).toBe('#d97757')
  expect(limitColor(80, '#d97757')).toBe('#ffc531')
  expect(limitColor(95, '#d97757')).toBe('#ff5c5c')
  expect(limitsHeight(demoLimits(now))).toBe(4)
  expect(limitsHeight(undefined)).toBe(0)
})

test('the main card color: a name, a hex color, or the palette default', () => {
  expect(mainColor('Blue', 'colorful')).toBe(MAIN_COLORS.blue)
  expect(mainColor('#7AA2F7', 'colorful')).toBe('#7aa2f7')
  expect(mainColor('', 'colorful')).toBe('#d97757')
  expect(mainColor('nope', 'two-tone')).toBe('#8a8a8a')
  expect(mainColor(undefined, 'two-tone')).toBe('#8a8a8a')
})

test('a card grows by its files: the fold line, and one line each when open', () => {
  const [row] = demoRows(0)
  expect(listHeight(0, true)).toBe(0)
  expect(listHeight(3, false)).toBe(1)
  expect(listHeight(3, true)).toBe(4)
  // A long list shows a page at a time, with the line that turns it.
  expect(listHeight(20, true)).toBe(1 + LIST_PAGE + 1)
  expect(listHeight(20, true, 2)).toBe(1 + 4 + 1)
  expect(listPage(20, 2)).toEqual({ start: 16, end: 20, pages: 3 })
  expect(listPage(20, 3).start).toBe(0)
  expect(heightOf(true, id => (id === row!.id ? 4 : 0))({ row: row! })).toBe(9)
})

test('the files option picks which files the cards list', () => {
  expect(fileFilter('off')).toBeUndefined()
  expect(fileFilter(undefined)?.('/a/b.ts')).toBe(true)
  expect(fileFilter('all')?.('/a/Makefile')).toBe(true)
  const md = fileFilter('markdown')!
  expect([md('/a/b.md'), md('/a/b.MDX'), md('/a/b.ts'), md('/a/md')]).toEqual([true, true, false, false])
  const some = fileFilter(' md, .txt *.html ')!
  expect([some('/x.md'), some('/x.txt'), some('/x.html'), some('/x.ts')]).toEqual([true, true, true, false])
})

test('a file written again moves to the top, once, and the list is capped', () => {
  let list = recordFile(undefined, '/a.md', 1)
  list = recordFile(list, '/b.md', 2)
  list = recordFile(list, '/a.md', 3)
  expect(list).toEqual([{ path: '/a.md', at: 3 }, { path: '/b.md', at: 2 }])
  for (let i = 0; i < MAX_FILES + 5; i++) list = recordFile(list, `/f${i}`, i)
  expect(list.length).toBe(MAX_FILES)
})

test('a file shows by name, its folder with the home as ~', () => {
  expect(fileLabel('/Users/bea/notes/plan.md')).toEqual({ name: 'plan.md', dir: '~/notes' })
  expect(fileLabel('/tmp/x.md')).toEqual({ name: 'x.md', dir: '/tmp' })
  expect(isMarkdown('/a/README.md')).toBe(true)
  expect(isMarkdown('/a/x.ts')).toBe(false)
})

test('the preview text keeps newlines and tabs only, and is cut when too long', () => {
  expect(drawable('a\r\nb\tc\u001b[31md\u0000')).toBe('a\nb\tc[31md')
  const long = drawable('x'.repeat(PREVIEW_CHARS + 10))
  expect(long.startsWith('x'.repeat(PREVIEW_CHARS))).toBe(true)
  expect(long.endsWith('the preview shows.')).toBe(true)
})

test('the links of a reply: markdown ones with their label, bare ones without the trailing punctuation', () => {
  const text = 'See [the PR](https://github.com/a/b/pull/1), then https://example.com/x. Also (https://en.wikipedia.org/wiki/Foo_(bar)) and http://x.io/a?b=1!'
  expect(linksIn(text)).toEqual([
    { url: 'https://github.com/a/b/pull/1', label: 'the PR' },
    { url: 'https://example.com/x' },
    { url: 'https://en.wikipedia.org/wiki/Foo_(bar)' },
    { url: 'http://x.io/a?b=1' },
  ])
  expect(linksIn('[https://a.io](https://a.io)')).toEqual([{ url: 'https://a.io', label: undefined }])
  expect(linksIn('no links, /tmp/x or ./a.md or file:/tmp/y')).toEqual([])
})

test('file links: file:// ones and markdown links to an absolute path, shown by file name', () => {
  const text = 'Here [the PDF](/tmp/s/esempio.pdf), and file:///tmp/s/a%20b.pdf. Also [x](file:///tmp/c.md)'
  expect(linksIn(text)).toEqual([
    { url: 'file:///tmp/s/esempio.pdf', label: 'the PDF' },
    { url: 'file:///tmp/c.md', label: 'x' },
    { url: 'file:///tmp/s/a%20b.pdf' },
  ])
  expect(filePathOf('file:///tmp/s/a%20b.pdf')).toBe('/tmp/s/a b.pdf')
  expect(filePathOf('file:///tmp/100%.pdf')).toBe('/tmp/100%.pdf')
  expect(filePathOf('https://a.io')).toBeUndefined()
  expect(linkText({ url: 'file:///Users/bea/x/report.pdf', at: 1 })).toEqual({ text: 'report.pdf', host: '~/x' })
  expect(linkText({ url: 'file:///tmp/r.pdf', label: 'Report', at: 1 })).toEqual({ text: 'Report', host: '/tmp' })
})

test('the paths of a reply: bare and in backticks, not URLs, file:line references or markdown links Links lists', () => {
  expect(pathsIn('Wrote /tmp/s/a.csv, `~/My Docs/b.md` and docs/c.md. See README.md!')).toEqual(['~/My Docs/b.md', '/tmp/s/a.csv', '~/My', 'Docs/b.md', 'docs/c.md', 'README.md'])
  expect(pathsIn('[pdf](/tmp/x.pdf) [w](https://a.io/b.md) https://a.io/c.md file:///tmp/d.md plain words')).toEqual([])
  expect(pathsIn('at hooks/logic.ts:42')).toEqual(['hooks/logic.ts:42'])
})

test('a path made absolute has one spelling', () => {
  expect(absolutePath('./a/../b.md', '/w')).toBe('/w/b.md')
  expect(absolutePath('~/b.md', '/w', '/Users/bea')).toBe('/Users/bea/b.md')
  expect(absolutePath('~/b.md', '/w')).toBeUndefined()
  expect(absolutePath('/tmp/b.md', '/w')).toBe('/tmp/b.md')
})

test('a link seen again moves to the top and keeps its label', () => {
  let list = recordLinks(undefined, [{ url: 'https://a.io', label: 'A' }, { url: 'https://b.io' }], 1)
  expect(list.map(link => link.url)).toEqual(['https://b.io', 'https://a.io'])
  list = recordLinks(list, [{ url: 'https://a.io' }], 2)
  expect(list[0]).toEqual({ url: 'https://a.io', label: 'A', at: 2 })
  expect(list.length).toBe(2)
  expect(linkText(list[0]!)).toEqual({ text: 'A', host: 'a.io' })
  expect(linkText(list[1]!)).toEqual({ text: 'b.io', host: '' })
})

test('anchors count at the start of a line and outside code, as heading or bold too', () => {
  const text = ['⚓ Scelta: dove salvare', 'see ⚓ Altro titolo', '### ⚓ Problemi trovati', '**⚓ Decisione finale**', '```', '⚓ In un blocco di codice', '```', '⚓️ Con selettore'].join('\n')
  expect(anchorsIn(text)).toEqual(['Scelta: dove salvare', 'Problemi trovati', 'Decisione finale', 'Con selettore'])
})

test('the chat draws a reply without its anchor lines, references and code kept', () => {
  const text = ['Intro', '⚓ Scelta', '- a', 'see ⚓ Altro', '```', '⚓ codice', '```'].join('\n')
  expect(stripAnchors(text)).toBe(['Intro', '- a', 'see ⚓ Altro', '```', '⚓ codice', '```'].join('\n'))
})

test('a reply drawn again replaces its own entries in place; a title of another reply is not repeated', () => {
  const first = recordAnchors(undefined, 'm1', ['A', 'B'], 1)
  expect(first.map(entry => entry.title)).toEqual(['B', 'A'])
  const two = recordAnchors(first, 'm2', ['A', 'C'], 2)
  expect(two.map(entry => [entry.id, entry.title])).toEqual([['m2', 'C'], ['m1', 'B'], ['m1', 'A']])
  // m1 streamed on: a half-written title becomes whole, its time and place kept.
  const grown = recordAnchors(two, 'm1', ['A', 'Bee'], 3)
  expect(grown.map(entry => [entry.id, entry.title, entry.at])).toEqual([['m2', 'C', 2], ['m1', 'Bee', 3], ['m1', 'A', 1]])
  expect(recordAnchors(grown, 'm1', ['A', 'Bee'], 4)).toEqual(grown)
})

test('the index keeps growing past its cap, dropping the oldest', () => {
  let list = recordAnchors(undefined, 'm0', ['t0'], 0)
  for (let i = 1; i <= MAX_ANCHORS; i++) list = recordAnchors(list, `m${i}`, [`t${i}`], i)
  expect(list.length).toBe(MAX_ANCHORS)
  expect(list[0]?.title).toBe(`t${MAX_ANCHORS}`)
})

test('the section an anchor marks runs to the next anchor, a fence holding no anchor', () => {
  const reply = ['Intro', '\u2693 Prima scelta', '- A', '```', '\u2693 not an anchor', '```', '', '\u2693 Seconda', 'B'].join('\n')
  expect(sectionOf(reply, 'Prima scelta')).toBe(['- A', '```', '\u2693 not an anchor', '```'].join('\n'))
  expect(sectionOf(reply, 'Seconda')).toBe('B')
  expect(sectionOf(reply, 'Missing')).toBeUndefined()
})

test('a transcript line gives the section only for a main-session reply with that anchor', () => {
  const reply = (extra: object) => JSON.stringify({ type: 'assistant', ...extra, message: { content: [{ type: 'tool_use' }, { type: 'text', text: '\u2693 Decisione\nUsiamo A' }] } })
  expect(anchoredSectionIn(reply({}), 'Decisione')).toBe('Usiamo A')
  expect(anchoredSectionIn(reply({ isSidechain: true }), 'Decisione')).toBeUndefined()
  expect(anchoredSectionIn(JSON.stringify({ type: 'user', message: { content: '\u2693 Decisione\nx' } }), 'Decisione')).toBeUndefined()
  expect(anchoredSectionIn('{"type":"assistant", \u2693 broken', 'Decisione')).toBeUndefined()
  expect(anchoredSectionIn(reply({}), 'Altro')).toBeUndefined()
})

test('a side question waits, takes its fork, then its answer; other agents change nothing', () => {
  const asked = askedBtw([], '  cos\'è il remo kepler ', 5)
  expect(asked).toEqual([{ question: "cos'è il remo kepler", at: 5 }])
  expect(forkedBtw(asked, 'altro', 'f1')).toBeUndefined()
  const forked = forkedBtw(asked, "cos'è il remo kepler", 'f1')!
  expect(forked[0]!.id).toBe('f1')
  expect(answeredBtw(forked, 'other', 'x')).toBeUndefined()
  expect(answeredBtw(forked, 'f1', 'Un remo.')![0]!.answer).toBe('Un remo.')
  expect(askedBtw(Array.from({ length: MAX_BTW }, (_, i) => ({ question: `q${i}`, at: i })), 'new', 99).length).toBe(MAX_BTW)
})

test('with no fork, the printed output answers the waiting question, when there is one', () => {
  const asked = askedBtw([], 'q', 1)
  expect(printedBtw(asked, 'q', '  ')).toBeUndefined()
  expect(printedBtw(asked, 'q', 'Risposta')![0]!.answer).toBe('Risposta')
  expect(printedBtw(asked, 'altra', 'Risposta')).toBeUndefined()
})

test('info parts wrap to the width, a part wider than it alone on its line', () => {
  const parts = ['main', 'running', 'cache 4m 12s', '~$1.20 total'].map(text => ({ text }))
  expect(wrapParts(parts, 16).map(line => line.map(part => part.text))).toEqual([['main', 'running'], ['cache 4m 12s'], ['~$1.20 total']])
  expect(wrapParts(parts, 5)).toHaveLength(4)
  expect(wrapParts(parts, 80)).toHaveLength(1)
})

test('a scroll before anything is drawn stays at the top', () => {
  expect(scrolled(2, 3, [], 40)).toBe(0)
})
