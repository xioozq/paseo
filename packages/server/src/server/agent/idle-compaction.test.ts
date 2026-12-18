import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { createTestLogger } from "../../test-utils/test-logger.js";
import {
  IDLE_COMPACTION_DELAY_MS,
  IDLE_COMPACTION_MIN_CONTEXT_TOKENS,
  IDLE_COMPACTION_RETRY_MS,
  IdleCompactionScheduler,
  type IdleCompactionAgent,
} from "./idle-compaction.js";

function createHarness(overrides: Partial<IdleCompactionAgent> = {}) {
  const agent: IdleCompactionAgent = {
    id: "agent-1",
    provider: "claude",
    lifecycle: "idle",
    contextWindowUsedTokens: IDLE_COMPACTION_MIN_CONTEXT_TOKENS + 50_000,
    ...overrides,
  };
  const state = { idle: true, archived: false };
  const compact = vi.fn(async (_agentId: string) => undefined);
  const scheduler = new IdleCompactionScheduler({
    logger: createTestLogger(),
    getAgent: (agentId) => (agentId === agent.id ? { ...agent } : null),
    isIdle: () => state.idle,
    isArchived: async () => state.archived,
    compact,
  });
  const set = (patch: Partial<IdleCompactionAgent>) => {
    Object.assign(agent, patch);
    scheduler.handleAgentState({ ...agent });
  };
  const finishTurn = () => {
    set({ lifecycle: "running" });
    set({ lifecycle: "idle" });
  };
  return { agent, state, compact, scheduler, set, finishTurn };
}

describe("IdleCompactionScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("compacts a Claude agent that stays idle after a turn", async () => {
    const { compact, finishTurn, scheduler } = createHarness();
    finishTurn();
    expect(scheduler.isArmed("agent-1")).toBe(true);

    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS - 1);
    expect(compact).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(compact).toHaveBeenCalledWith("agent-1");
  });

  test("a new turn before the delay restarts the wait", async () => {
    const { compact, finishTurn, set } = createHarness();
    finishTurn();
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS / 2);
    set({ lifecycle: "running" });
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS);
    expect(compact).not.toHaveBeenCalled();

    set({ lifecycle: "idle" });
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS);
    expect(compact).toHaveBeenCalledTimes(1);
  });

  test("the compaction turn itself does not arm another compaction", async () => {
    const { compact, finishTurn, scheduler } = createHarness();
    finishTurn();
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS);
    expect(compact).toHaveBeenCalledTimes(1);

    finishTurn();
    expect(scheduler.isArmed("agent-1")).toBe(false);
    finishTurn();
    expect(scheduler.isArmed("agent-1")).toBe(true);
  });

  test("skips small contexts, other providers, internal and archived agents", async () => {
    const small = createHarness({ contextWindowUsedTokens: 20_000 });
    small.finishTurn();
    const codex = createHarness({ provider: "codex" });
    codex.finishTurn();
    const internal = createHarness({ internal: true });
    internal.finishTurn();
    const archived = createHarness();
    archived.state.archived = true;
    archived.finishTurn();

    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS);
    expect(codex.scheduler.isArmed("agent-1")).toBe(false);
    for (const harness of [small, codex, internal, archived]) {
      expect(harness.compact).not.toHaveBeenCalled();
    }
  });

  test("loading an idle agent does not arm compaction", () => {
    const { scheduler, set } = createHarness({ lifecycle: "initializing" });
    set({ lifecycle: "idle" });
    expect(scheduler.isArmed("agent-1")).toBe(false);
  });

  test("waits for running work to finish while the cache is still warm", async () => {
    const { compact, finishTurn, state } = createHarness();
    finishTurn();
    state.idle = false;
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS + IDLE_COMPACTION_RETRY_MS);
    expect(compact).not.toHaveBeenCalled();

    state.idle = true;
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_RETRY_MS);
    expect(compact).toHaveBeenCalledTimes(1);
  });

  test("gives up once the cache is about to expire", async () => {
    const { compact, finishTurn, state, scheduler } = createHarness();
    finishTurn();
    state.idle = false;
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS + 10 * IDLE_COMPACTION_RETRY_MS);
    expect(scheduler.isArmed("agent-1")).toBe(false);
    state.idle = true;
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS);
    expect(compact).not.toHaveBeenCalled();
  });

  test("removing the agent cancels the wait", async () => {
    const { compact, finishTurn, scheduler } = createHarness();
    finishTurn();
    scheduler.handleAgentRemoved("agent-1");
    await vi.advanceTimersByTimeAsync(IDLE_COMPACTION_DELAY_MS);
    expect(compact).not.toHaveBeenCalled();
  });
});
