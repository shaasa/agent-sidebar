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

export type MainState = { status: 'running' | 'idle'; startedAt: number; endedAt?: number }

declare module 'claude-code' {
  interface PluginState {
    'agent-sidebar': { rows: AgentRow[]; demo: AgentRow[]; tools: Record<string, ToolState>; now: number; main: MainState; total: number; skip: number; open: Record<'idle' | 'closed', boolean> }
  }
}
