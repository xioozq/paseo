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

/** Minutes a permission prompt may wait before it is deferred so the agent can compact. */
export const PERMISSION_DEFER_DELAY_MS = 55 * 60_000;

export const IDLE_COMPACTION_PROMPT = "/compact";

/** Answer to a permission prompt left waiting until the cache was about to expire. */
export const DEFERRED_PERMISSION_MESSAGE =
  "用户暂时不在，这个权限请求先不处理。Paseo 会压缩对话，以免提示缓存过期。" +
  "请不要换别的办法绕过，也不要继续做别的操作：用一句话说明你在等哪个权限、准备做什么，然后停下。" +
  "用户回来后会让你重新申请。";

/** Compaction after a deferred permission keeps the deferred step in the summary. */
export const DEFERRED_PERMISSION_COMPACTION_PROMPT =
  "/compact 保留未完成的工作，并写明刚才有一个权限请求因为用户不在被推迟了：" +
  "用户回来后，先重新申请这个权限，再继续。";

const COMPACTABLE_PROVIDERS = new Set(["claude"]);

export interface IdleCompactionAgent {
  id: string;
  provider: string;
  lifecycle: AgentLifecycleStatus;
  /** Hidden helper agents are never compacted. */
  internal?: boolean;
  contextWindowUsedTokens?: number;
  /** Permission prompts waiting on the user. */
  pendingPermissionIds?: readonly string[];
}

export interface IdleCompactionSchedulerOptions {
  logger: Logger;
  getAgent(agentId: string): IdleCompactionAgent | null;
  /** True when no turn, permission prompt, subagent or queued message is pending (background work is fine). */
  isIdle(agentId: string): boolean;
  isArchived(agentId: string): Promise<boolean>;
  /** Starts a compaction turn with `prompt`; resolves once it is dispatched. */
  compact(agentId: string, prompt: string): Promise<void>;
  /** Denies the waiting permission prompts with DEFERRED_PERMISSION_MESSAGE, ending the turn. */
  deferPermissions(agentId: string, requestIds: readonly string[]): Promise<void>;
  delayMs?: number;
  permissionDeferDelayMs?: number;
  minContextTokens?: number;
  retryMs?: number;
  deadlineMs?: number;
  now?: () => number;
}

interface ArmedTimer {
  handle: ReturnType<typeof setTimeout>;
  turnEndedAt: number;
  prompt: string;
}

export class IdleCompactionScheduler {
  private readonly timers = new Map<string, ArmedTimer>();
  private readonly lifecycles = new Map<string, AgentLifecycleStatus>();
  /** Agents whose current or next turn is the compaction this scheduler started. */
  private readonly compacting = new Set<string>();
  /** Permission prompts each agent waits on, and when the newest of them appeared. */
  private readonly permissionWaits = new Map<
    string,
    { ids: ReadonlySet<string>; handle: ReturnType<typeof setTimeout> | null }
  >();
  /** Agents whose permission prompts were deferred; they compact as soon as that turn ends. */
  private readonly compactAfterTurn = new Set<string>();
  private readonly permissionDeferDelayMs: number;
  private readonly delayMs: number;
  private readonly minContextTokens: number;
  private readonly retryMs: number;
  private readonly deadlineMs: number;
  private readonly now: () => number;
  private disposed = false;

  constructor(private readonly options: IdleCompactionSchedulerOptions) {
    this.delayMs = options.delayMs ?? IDLE_COMPACTION_DELAY_MS;
    this.permissionDeferDelayMs = options.permissionDeferDelayMs ?? PERMISSION_DEFER_DELAY_MS;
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
    this.trackPermissionWait(agent);
    if (agent.lifecycle === "error" || agent.lifecycle === "closed") {
      this.compactAfterTurn.delete(agent.id);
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
    if (this.compactAfterTurn.delete(agent.id)) {
      // The turn ended on a deferred permission: compact now, while the cache is warm.
      this.arm(agent.id, this.now(), 0, DEFERRED_PERMISSION_COMPACTION_PROMPT);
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

  isWaitingOnPermission(agentId: string): boolean {
    return Boolean(this.permissionWaits.get(agentId)?.handle);
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) clearTimeout(timer.handle);
    this.timers.clear();
    for (const wait of this.permissionWaits.values()) {
      if (wait.handle) clearTimeout(wait.handle);
    }
    this.permissionWaits.clear();
    this.compactAfterTurn.clear();
    this.lifecycles.clear();
    this.compacting.clear();
  }

  private arm(
    agentId: string,
    turnEndedAt: number,
    delay: number,
    prompt: string = IDLE_COMPACTION_PROMPT,
  ): void {
    this.cancel(agentId);
    const handle = setTimeout(() => {
      void this.fire(agentId, turnEndedAt, prompt).catch((err) => {
        this.options.logger.warn({ err, agentId }, "Idle compaction failed");
      });
    }, delay);
    handle.unref?.();
    this.timers.set(agentId, { handle, turnEndedAt, prompt });
  }

  /**
   * A permission prompt holds the turn open, so the agent never goes idle and its cache expires
   * while it waits. A prompt that waits until shortly before then is deferred: it is denied with
   * a note telling Claude to stop, that turn ends (and notifies as usual), and the agent compacts.
   */
  private trackPermissionWait(agent: IdleCompactionAgent): void {
    const ids = agent.pendingPermissionIds ?? [];
    const wait = this.permissionWaits.get(agent.id);
    if (ids.length === 0) {
      this.clearPermissionWait(agent.id);
      return;
    }
    const hasNewRequest = !wait || ids.some((id) => !wait.ids.has(id));
    if (!hasNewRequest) {
      this.permissionWaits.set(agent.id, { ids: new Set(ids), handle: wait.handle });
      return;
    }
    // A new prompt means Claude just made a request, which refreshed the cache.
    if (wait?.handle) clearTimeout(wait.handle);
    const handle = setTimeout(() => {
      void this.deferPermissions(agent.id).catch((err) => {
        this.options.logger.warn({ err, agentId: agent.id }, "Deferring permission prompt failed");
      });
    }, this.permissionDeferDelayMs);
    handle.unref?.();
    this.permissionWaits.set(agent.id, { ids: new Set(ids), handle });
  }

  private clearPermissionWait(agentId: string): void {
    const wait = this.permissionWaits.get(agentId);
    if (wait?.handle) clearTimeout(wait.handle);
    this.permissionWaits.delete(agentId);
  }

  private async deferPermissions(agentId: string): Promise<void> {
    const wait = this.permissionWaits.get(agentId);
    if (!wait) return;
    this.permissionWaits.set(agentId, { ids: wait.ids, handle: null });

    const agent = this.options.getAgent(agentId);
    if (!agent || !isCompactable(agent)) return;
    const requestIds = (agent.pendingPermissionIds ?? []).filter((id) => wait.ids.has(id));
    if (requestIds.length === 0) return;
    const contextTokens = agent.contextWindowUsedTokens ?? 0;
    if (contextTokens < this.minContextTokens) return;
    if (await this.options.isArchived(agentId)) return;
    if (this.disposed) return;

    this.options.logger.info(
      { agentId, contextTokens, requestIds },
      "Deferring waiting permission prompts to compact the agent",
    );
    this.compactAfterTurn.add(agentId);
    try {
      await this.options.deferPermissions(agentId, requestIds);
    } catch (err) {
      this.compactAfterTurn.delete(agentId);
      throw err;
    }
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
    this.compactAfterTurn.delete(agentId);
    this.clearPermissionWait(agentId);
  }

  private async fire(agentId: string, turnEndedAt: number, prompt: string): Promise<void> {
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
        this.arm(agentId, turnEndedAt, this.retryMs, prompt);
      }
      return;
    }
    if (await this.options.isArchived(agentId)) return;
    // The archive lookup awaited, so a turn may have started meanwhile.
    if (this.disposed || this.timers.has(agentId) || !this.options.isIdle(agentId)) return;

    this.options.logger.info({ agentId, contextTokens }, "Compacting idle Claude agent");
    this.compacting.add(agentId);
    try {
      await this.options.compact(agentId, prompt);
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
  pendingPermissions?: ReadonlyMap<string, unknown>;
}): IdleCompactionAgent {
  return {
    id: agent.id,
    provider: agent.provider,
    lifecycle: agent.lifecycle,
    internal: agent.internal,
    contextWindowUsedTokens: agent.lastUsage?.contextWindowUsedTokens,
    pendingPermissionIds: agent.pendingPermissions ? [...agent.pendingPermissions.keys()] : [],
  };
}
