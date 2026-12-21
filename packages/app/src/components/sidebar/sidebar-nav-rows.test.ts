import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { seedSessionWorkspaces } from "@/test/seed-session";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import {
  findRecentWorkspaceOnHost,
  resolveOpenNewWorkspaceRoute,
  resolveOpenNewWorkspaceRouteForHostTab,
} from "./sidebar-nav-rows";

const SERVER_ID = "srv-nav";

function makeWorkspace(overrides: Partial<WorkspaceDescriptor> = {}): WorkspaceDescriptor {
  return {
    id: "ws-1",
    projectId: "prj-1",
    projectDisplayName: "Project 1",
    projectRootPath: "/repo/prj-1",
    workspaceDirectory: "/repo/prj-1/ws-1",
    projectKind: "git",
    workspaceKind: "worktree",
    name: "ws-1",
    status: "done",
    statusEnteredAt: null,
    archivingAt: null,
    diffStat: null,
    scripts: [],
    createdAt: null,
    lastUserMessageAt: null,
    ...overrides,
  };
}

describe("resolveOpenNewWorkspaceRoute", () => {
  beforeEach(() => {
    useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
    seedSessionWorkspaces(SERVER_ID, new Map([["ws-1", makeWorkspace()]]));
  });

  afterEach(() => {
    useSessionStore.getState().clearSession(SERVER_ID);
  });

  it("reads the latest active workspace from session state without subscription", () => {
    seedSessionWorkspaces(
      SERVER_ID,
      new Map([
        [
          "ws-1",
          makeWorkspace({
            status: "running",
            diffStat: { additions: 10, deletions: 2 },
            projectId: "prj-updated",
            projectRootPath: "/repo/prj-updated",
          }),
        ],
      ]),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toEqual(
      buildNewWorkspaceRoute({
        serverId: SERVER_ID,
        sourceDirectory: "/repo/prj-updated",
        projectId: "prj-updated",
      }),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), null, null)).toEqual(
      buildNewWorkspaceRoute(),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "missing")).toEqual(
      buildNewWorkspaceRoute({ serverId: SERVER_ID }),
    );
  });

  it("opens New workspace on the host, with no project, from a workspace that has none", () => {
    useSessionStore.getState().updateSessionServerInfo(SERVER_ID, {
      serverId: SERVER_ID,
      hostname: SERVER_ID,
      version: "0.21.3",
      features: { projectlessWorkspaces: true },
    });
    seedSessionWorkspaces(
      SERVER_ID,
      new Map([
        [
          "ws-1",
          makeWorkspace({
            projectId: null,
            projectDisplayName: null,
            projectRootPath: null,
            projectKind: null,
            workspaceKind: "directory",
            workspaceDirectory: "/home/me/.paseo/workspaces/ws-1",
          }),
        ],
      ]),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toBe(
      `/new?serverId=${SERVER_ID}&noProject=1`,
    );
  });

  it("opens New workspace on the host's default project when the host cannot start one with no project", () => {
    seedSessionWorkspaces(
      SERVER_ID,
      new Map([
        [
          "ws-1",
          makeWorkspace({
            projectId: null,
            projectDisplayName: null,
            projectRootPath: null,
            projectKind: null,
            workspaceKind: "directory",
          }),
        ],
      ]),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toBe(
      `/new?serverId=${SERVER_ID}`,
    );
  });
});

describe("resolveOpenNewWorkspaceRouteForHostTab", () => {
  const OTHER_ID = "srv-other";

  beforeEach(() => {
    useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
    useSessionStore.getState().initializeSession(OTHER_ID, null as unknown as DaemonClient);
    seedSessionWorkspaces(SERVER_ID, new Map([["ws-1", makeWorkspace()]]));
    seedSessionWorkspaces(
      OTHER_ID,
      new Map([
        ["ws-a", makeWorkspace({ id: "ws-a", projectId: "prj-a", projectRootPath: "/repo/prj-a" })],
        [
          "ws-gone",
          makeWorkspace({
            id: "ws-gone",
            projectId: "prj-gone",
            projectRootPath: "/repo/prj-gone",
            archivingAt: "2026-12-21T00:00:00Z",
          }),
        ],
      ]),
    );
  });

  afterEach(() => {
    useSessionStore.getState().clearSession(SERVER_ID);
    useSessionStore.getState().clearSession(OTHER_ID);
  });

  it("keeps the open workspace's project when the tab is on its host or absent", () => {
    const expected = buildNewWorkspaceRoute({
      serverId: SERVER_ID,
      sourceDirectory: "/repo/prj-1",
      projectId: "prj-1",
    });
    for (const hostTab of [SERVER_ID, null]) {
      expect(
        resolveOpenNewWorkspaceRouteForHostTab({
          sessionState: useSessionStore.getState(),
          activeServerId: SERVER_ID,
          activeWorkspaceId: "ws-1",
          hostTab,
          recent: [],
        }),
      ).toEqual(expected);
    }
  });

  it("starts on the highlighted host in its most recent live workspace's project", () => {
    expect(
      resolveOpenNewWorkspaceRouteForHostTab({
        sessionState: useSessionStore.getState(),
        activeServerId: SERVER_ID,
        activeWorkspaceId: "ws-1",
        hostTab: OTHER_ID,
        recent: [
          { serverId: SERVER_ID, workspaceId: "ws-1" },
          { serverId: OTHER_ID, workspaceId: "ws-gone" },
          { serverId: OTHER_ID, workspaceId: "ws-a" },
        ],
      }),
    ).toEqual(
      buildNewWorkspaceRoute({
        serverId: OTHER_ID,
        sourceDirectory: "/repo/prj-a",
        projectId: "prj-a",
      }),
    );
  });

  it("starts on the highlighted host with no preset project when it has no recent workspace", () => {
    expect(
      resolveOpenNewWorkspaceRouteForHostTab({
        sessionState: useSessionStore.getState(),
        activeServerId: SERVER_ID,
        activeWorkspaceId: "ws-1",
        hostTab: OTHER_ID,
        recent: [{ serverId: SERVER_ID, workspaceId: "ws-1" }],
      }),
    ).toEqual(buildNewWorkspaceRoute({ serverId: OTHER_ID }));
    expect(
      findRecentWorkspaceOnHost(useSessionStore.getState(), OTHER_ID, [
        { serverId: OTHER_ID, workspaceId: "missing" },
      ]),
    ).toBeNull();
  });
});
