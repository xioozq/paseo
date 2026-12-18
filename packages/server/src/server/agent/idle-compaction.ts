import type { Logger } from "pino";

import type { AgentLifecycleStatus } from "@getpaseo/protocol/agent-lifecycle";

/**
 * Claude Code compacts an idle conversation by itself before its one-hour prompt cache expires,
 * but only in its own terminal and IDE surfaces, never through the Agent SDK that Paseo drives.
 * Without it, the first prompt after an hour away re-sends the whole history uncached. This
 * scheduler sends `/compact` to an idle Claude agent (a main agent or a Paseo sub-agent) shortly
 * before that cache expires, while the summarizing request can still read the cache.
 */

/** Minutes after a turn ends before an idle agent is compacted; the cache lasts sixty. */
export const IDLE_COMPACTION_DELAY_MS = 50 * 60_000;
/** Below this many context tokens, compaction saves too little to be worth a turn. */
export const IDLE_COMPACTION_MIN_CONTEXT_TOKENS = 100_000;
/** How often to look again while a permission prompt or a queued message holds the agent. */
export const IDLE_COMPACTION_RETRY_MS = 2 * 60_000;
/** Past this point after the turn ended, the cache is about to expire and compaction stops trying. */
export const IDLE_COMPACTION_DEADLINE_MS = 58 * 60_000;

export const IDLE_COMPACTION_PROMPT = "/compact";

const COMPACTABLE_PROVIDERS = new Set(["claude"]);

export interface IdleCompactionAgent {
  id: string;
  provider: string;
  lifecycle: AgentLifecycleStatus;
  /** Hidden helper agents are never compacted. */
  internal?: boolean;
  contextWindowUsedTokens?: number;
}

export interface IdleCompactionSchedulerOptions {
  logger: Logger;
  getAgent(agentId: string): IdleCompactionAgent | null;
  /** True when no turn, permission prompt, subagent or queued message is pending (background work is fine). */
  isIdle(agentId: string): boolean;
  isArchived(agentId: string): Promise<boolean>;
  /** Starts the compaction turn; resolves once it is dispatched. */
  compact(agentId: string): Promise<void>;
  delayMs?: number;
  minContextTokens?: number;
  retryMs?: number;
  deadlineMs?: number;
  now?: () => number;
}

interface ArmedTimer {
  handle: ReturnType<typeof setTimeout>;
  turnEndedAt: number;
}

export class IdleCompactionScheduler {
  private readonly timers = new Map<string, ArmedTimer>();
  private readonly lifecycles = new Map<string, AgentLifecycleStatus>();
  /** Agents whose current or next turn is the compaction this scheduler started. */
  private readonly compacting = new Set<string>();
  private readonly delayMs: number;
  private readonly minContextTokens: number;
  private readonly retryMs: number;
  private readonly deadlineMs: number;
  private readonly now: () => number;
  private disposed = false;

  constructor(private readonly options: IdleCompactionSchedulerOptions) {
    this.delayMs = options.delayMs ?? IDLE_COMPACTION_DELAY_MS;
    this.minContextTokens = options.minContextTokens ?? IDLE_COMPACTION_MIN_CONTEXT_TOKENS;
    this.retryMs = options.retryMs ?? IDLE_COMPACTION_RETRY_MS;
    this.deadlineMs = options.deadlineMs ?? IDLE_COMPACTION_DEADLINE_MS;
    this.now = options.now ?? Date.now;
  }

  /** Feed every agent state change. Only a turn that ends arms the timer. */
  handleAgentState(agent: IdleCompactionAgent): void {
    if (this.disposed) return;
    const previous = this.lifecycles.get(agent.id);
    this.lifecycles.set(agent.id, agent.lifecycle);

    if (!isCompactable(agent)) {
      this.forget(agent.id);
      return;
    }
    if (agent.lifecycle !== "idle") {
      // A new turn, a permission prompt inside it, an error or a close all cancel the wait.
      this.cancel(agent.id);
      return;
    }
    if (previous !== "running") {
      // Loading or a metadata update while idle: no fresh cache write to protect.
      return;
    }
    if (this.compacting.delete(agent.id)) {
      // The turn that just ended was the compaction; the next real turn arms again.
      this.cancel(agent.id);
      return;
    }
    this.arm(agent.id, this.now(), this.delayMs);
  }

  handleAgentRemoved(agentId: string): void {
    this.forget(agentId);
    this.lifecycles.delete(agentId);
  }

  isArmed(agentId: string): boolean {
    return this.timers.has(agentId);
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) clearTimeout(timer.handle);
    this.timers.clear();
    this.lifecycles.clear();
    this.compacting.clear();
  }

  private arm(agentId: string, turnEndedAt: number, delay: number): void {
    this.cancel(agentId);
    const handle = setTimeout(() => {
      void this.fire(agentId, turnEndedAt).catch((err) => {
        this.options.logger.warn({ err, agentId }, "Idle compaction failed");
      });
    }, delay);
    handle.unref?.();
    this.timers.set(agentId, { handle, turnEndedAt });
  }

  private cancel(agentId: string): void {
    const timer = this.timers.get(agentId);
    if (!timer) return;
    clearTimeout(timer.handle);
    this.timers.delete(agentId);
  }

  private forget(agentId: string): void {
    this.cancel(agentId);
    this.compacting.delete(agentId);
  }

  private async fire(agentId: string, turnEndedAt: number): Promise<void> {
    if (this.timers.get(agentId)?.turnEndedAt !== turnEndedAt) return;
    this.timers.delete(agentId);

    const agent = this.options.getAgent(agentId);
    if (!agent || !isCompactable(agent) || agent.lifecycle !== "idle") return;
    const contextTokens = agent.contextWindowUsedTokens ?? 0;
    if (contextTokens < this.minContextTokens) return;

    if (!this.options.isIdle(agentId)) {
      // A permission prompt or a queued message: look again while the cache is still warm.
      const elapsed = this.now() - turnEndedAt;
      if (elapsed + this.retryMs <= this.deadlineMs) {
        this.arm(agentId, turnEndedAt, this.retryMs);
      }
      return;
    }
    if (await this.options.isArchived(agentId)) return;
    // The archive lookup awaited, so a turn may have started meanwhile.
    if (this.disposed || this.timers.has(agentId) || !this.options.isIdle(agentId)) return;

    this.options.logger.info({ agentId, contextTokens }, "Compacting idle Claude agent");
    this.compacting.add(agentId);
    try {
      await this.options.compact(agentId);
    } catch (err) {
      this.compacting.delete(agentId);
      throw err;
    }
  }
}

function isCompactable(agent: IdleCompactionAgent): boolean {
  return COMPACTABLE_PROVIDERS.has(agent.provider) && agent.internal !== true;
}

export function toIdleCompactionAgent(agent: {
  id: string;
  provider: string;
  lifecycle: AgentLifecycleStatus;
  internal?: boolean;
  lastUsage?: { contextWindowUsedTokens?: number };
}): IdleCompactionAgent {
  return {
    id: agent.id,
    provider: agent.provider,
    lifecycle: agent.lifecycle,
    internal: agent.internal,
    contextWindowUsedTokens: agent.lastUsage?.contextWindowUsedTokens,
  };
}
