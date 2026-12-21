import { router } from "expo-router";
import { useCallback, useMemo, useRef } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import { canCreateWorktreeForProjectKind } from "@/projects/host-projects";
import { selectHostFeature } from "@/runtime/host-features";
import { shownSidebarItems, useSidebarArrangement } from "@/sidebar-nav";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import type { ActiveWorkspaceSelection } from "@/stores/last-workspace-selection";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { getActiveHostTab } from "@/stores/sidebar-view-store";
import { workspaceMruStore } from "@/workspace-switcher/mru";
import { selectWorkspace } from "@/stores/session-store-hooks/selectors";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";

interface SidebarNavRowProps {
  onBeforeNavigate?: () => void;
}

interface SidebarNavRowsProps extends SidebarNavRowProps {
  /** Style for the group wrapper, which the sidebar owns. */
  style?: StyleProp<ViewStyle>;
}

/** The top-level plugin items the user keeps visible, in display order. */
export function useVisibleSidebarNavItems() {
  const { arrangement } = useSidebarArrangement("wide");
  return useMemo(() => shownSidebarItems(arrangement.header), [arrangement]);
}

/**
 * Top-level sidebar plugin navigation, ordered and filtered by the user's
 * `sidebarNavItems` preference. Renders nothing — not even the group wrapper —
 * when no plugin items are visible.
 */
export function SidebarNavRows({ style, onBeforeNavigate }: SidebarNavRowsProps) {
  const visibleItems = useVisibleSidebarNavItems();
  const groupRef = useRef<View | null>(null);

  if (visibleItems.length === 0) return null;

  return (
    <View ref={groupRef} collapsable={false} style={style}>
      {visibleItems.map((item) => (
        <PluginSidebarItem
          key={item.key}
          group={item.group}
          section="header"
          fallbackAnchorRef={groupRef}
          onBeforeNavigate={onBeforeNavigate}
        />
      ))}
    </View>
  );
}

export function resolveOpenNewWorkspaceRoute(
  sessionState: ReturnType<typeof useSessionStore.getState>,
  serverId: string | null,
  workspaceId: string | null,
) {
  if (!serverId) {
    return buildNewWorkspaceRoute();
  }

  const activeWorkspace = selectWorkspace(sessionState, serverId, workspaceId);
  // The next workspace starts where the active one is: with no project when it has none.
  if (activeWorkspace?.projectId === null) {
    const noProject = selectHostFeature(sessionState, serverId, "projectlessWorkspaces");
    return buildNewWorkspaceRoute({ serverId, noProject });
  }
  if (!activeWorkspace?.projectId || !activeWorkspace.projectRootPath) {
    return buildNewWorkspaceRoute({ serverId });
  }
  const supportsWorkspaceMultiplicity = selectHostFeature(
    sessionState,
    serverId,
    "workspaceMultiplicity",
  );
  if (
    !supportsWorkspaceMultiplicity &&
    !canCreateWorktreeForProjectKind(activeWorkspace.projectKind)
  ) {
    return buildNewWorkspaceRoute({ serverId });
  }
  return buildNewWorkspaceRoute({
    serverId,
    sourceDirectory: activeWorkspace.projectRootPath,
    projectId: activeWorkspace.projectId,
  });
}

/**
 * The most recently visited workspace on `serverId` that still exists and is not being archived,
 * or null. `recent` is the workspace MRU, newest first.
 */
export function findRecentWorkspaceOnHost(
  sessionState: ReturnType<typeof useSessionStore.getState>,
  serverId: string,
  recent: readonly ActiveWorkspaceSelection[],
): string | null {
  for (const entry of recent) {
    if (entry.serverId !== serverId) continue;
    const workspace = selectWorkspace(sessionState, serverId, entry.workspaceId);
    if (workspace && !workspace.archivingAt) return entry.workspaceId;
  }
  return null;
}

/**
 * New workspace's route when a host tab may be active. The highlighted host wins over the open
 * workspace's host: on the same host nothing changes (the open workspace's project); on another
 * host the new workspace starts in the project of that host's most recent workspace, or with no
 * preset project when the host has none.
 */
export function resolveOpenNewWorkspaceRouteForHostTab(input: {
  sessionState: ReturnType<typeof useSessionStore.getState>;
  activeServerId: string | null;
  activeWorkspaceId: string | null;
  hostTab: string | null;
  recent: readonly ActiveWorkspaceSelection[];
}) {
  const { sessionState, activeServerId, activeWorkspaceId, hostTab } = input;
  if (!hostTab || hostTab === activeServerId) {
    return resolveOpenNewWorkspaceRoute(sessionState, activeServerId, activeWorkspaceId);
  }
  return resolveOpenNewWorkspaceRoute(
    sessionState,
    hostTab,
    findRecentWorkspaceOnHost(sessionState, hostTab, input.recent),
  );
}

/** The active host tab, when it names a host that is still registered. */
export function getRegisteredActiveHostTab(): string | null {
  const hostTab = getActiveHostTab();
  if (!hostTab) return null;
  const registered = getHostRuntimeStore()
    .getHosts()
    .some((host) => host.serverId === hostTab);
  return registered ? hostTab : null;
}

/** New workspace's route for the current moment: active host tab, open workspace, MRU. */
export function resolveCurrentNewWorkspaceRoute(
  activeServerId: string | null,
  activeWorkspaceId: string | null,
) {
  return resolveOpenNewWorkspaceRouteForHostTab({
    sessionState: useSessionStore.getState(),
    activeServerId,
    activeWorkspaceId,
    hostTab: getRegisteredActiveHostTab(),
    recent: workspaceMruStore.getOrder(),
  });
}

/**
 * Opens New workspace on the highlighted host tab when there is one; otherwise in the active
 * workspace's project when its host can make another one, or with no project when the active
 * workspace has none.
 */
export function useOpenNewWorkspace(onBeforeNavigate?: () => void): () => void {
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const activeWorkspaceServerId = activeWorkspaceSelection?.serverId ?? null;
  const activeWorkspaceId = activeWorkspaceSelection?.workspaceId ?? null;

  return useCallback(() => {
    onBeforeNavigate?.();
    router.navigate(resolveCurrentNewWorkspaceRoute(activeWorkspaceServerId, activeWorkspaceId));
  }, [activeWorkspaceId, activeWorkspaceServerId, onBeforeNavigate]);
}
