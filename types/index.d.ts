export type AgentRow = {
  id: string
  description: string
  type: string
  status: 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'
  parentId?: string
  color?: string
  teammate?: boolean
  name?: string
  startedAt: number
  endedAt?: number
  tokens?: number
  usd?: number
  // What it is doing now, one line: the engine's latest progress summary.
  activity?: string
  // The model it runs on and the effort set for it, as the engine names them.
  model?: string
  effort?: string
  // When the prompt cache of its last request expires, in ms since the epoch.
  cacheUntil?: number
  // The share of its model's context window in use, 0 to 1.
  context?: number
}

// Each loop's tool calls, by agent id ('main' for the main session): how many so far, and those running now.
export type ToolState = { calls: number; running: { id: string; name: string; since: number }[] }

// What the engine tells of the main session beside its status: context share (0 to 1), prompt cache
// expiry, model, and the plan's usage windows ("5h", "7d") with their percentage used.
export type MainInfo = { context?: number; cacheUntil?: number; model?: string; limits?: { name: string; pct: number; resetsAt?: number }[] }

// A file an agent wrote, edited or named in a reply: its absolute path and when it was last written, or first named.
export type FileEntry = { path: string; at: number }

// A web link a loop's reply gave: its address, the label the markdown gave it, when it last appeared.
export type LinkEntry = { url: string; label?: string; at: number }

// An entry of the chat's index: the `⚓` title a reply of the main session gave, the id of the
// transcript message it lies in (what a press scrolls to), when it was first seen.
export type AnchorEntry = { id: string; title: string; at: number }

// The file shown in the preview pane, its text already made drawable. With `from`, it is no file: `transcript`, an
// index title (`path`) and the part of the reply it marks, read back because the chat no longer holds it; `btw`,
// a side question (`path`) and its answer.
export type Preview = { path: string; text: string; from?: 'transcript' | 'btw' }

// A side question asked with /btw: the question, the id of the fork that answers it (absent when none started),
// the answer once there is one, when it was asked.
export type BtwEntry = { id?: string; question: string; answer?: string; at: number }

export type MainState = { status: 'running' | 'idle'; startedAt: number; endedAt?: number }

declare module 'claude-code' {
  interface PluginState {
    'agent-sidebar': { rows: AgentRow[]; demo: AgentRow[]; tools: Record<string, ToolState>; session: MainInfo; now: number; main: MainState; total: number; skip: number; open: Record<'idle' | 'closed', boolean>; files: Record<string, FileEntry[]>; filesOpen: Record<string, boolean>; filesPage: Record<string, number>; links: Record<string, LinkEntry[]>; index: AnchorEntry[]; compactedAt: number; btw: BtwEntry[]; autoOpened: boolean; preview: Preview; starred: boolean }
  }
}
