import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { ScrollView } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SIDEBAR_ITEM_GAP } from "@/components/sidebar/sidebar-metrics";
import { findRecentWorkspaceOnHost } from "@/components/sidebar/sidebar-nav-rows";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { HostStatusIcon } from "@/hosts/host-status-icon";
import { useHostRegistryLoaded, useHosts } from "@/runtime/host-runtime";
import {
  navigateToWorkspace,
  useActiveWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { useSidebarViewStore } from "@/stores/sidebar-view-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { workspaceMruStore } from "@/workspace-switcher/mru";

/**
 * Moves the main view off a workspace that belongs to another host after a host tab switch:
 * to the chosen host's most recent workspace, or New workspace on that host when it has none.
 * Only the view changes. No tab is closed and no agent is stopped or archived, so the other
 * host's workspace is exactly as it was when you switch back.
 */
function leaveOtherHostWorkspace(serverId: string): void {
  const workspaceId = findRecentWorkspaceOnHost(
    useSessionStore.getState(),
    serverId,
    workspaceMruStore.getOrder(),
  );
  if (workspaceId) {
    // `surface: "sidebar"` keeps the phone sidebar open: you are still choosing in it.
    navigateToWorkspace({ serverId, workspaceId, surface: "sidebar" });
    return;
  }
  router.navigate(buildNewWorkspaceRoute({ serverId }));
}

/**
 * Codex-style host switcher: one tab per host, under the usage strip and above Pinned.
 *
 * Exactly one host is always active — there is no mixed "all hosts" tab. A tap switches to that
 * host (it replaces the selection, never adds to it), and the whole list, Pinned included, shows
 * only that host. An open workspace from the host you left gives way to the new host's most
 * recent one (see `leaveOtherHostWorkspace`), and New workspace starts on the highlighted host. The last tab is persisted (`lastHostTab`), so the app reopens on it. Hidden with
 * a single host.
 */
export function PhoneHostTabs() {
  const hosts = useHosts();
  const registryLoaded = useHostRegistryLoaded();
  const hostFilters = useSidebarViewStore((state) => state.hostFilters);
  const lastHostTab = useSidebarViewStore((state) => state.lastHostTab);
  const selectHostFilter = useSidebarViewStore((state) => state.selectHostFilter);
  const activeSelection = useActiveWorkspaceSelection();
  const activeServerIdRef = useRef<string | null>(null);
  activeServerIdRef.current = activeSelection?.serverId ?? null;

  const hostIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  const current =
    hostFilters.length === 1 && hostIds.includes(hostFilters[0] ?? "") ? hostFilters[0]! : null;

  // Keep one host selected: on first run, after a host is removed, or after something else (the
  // Display menu, a notification) left zero or several hosts selected. Prefer the remembered tab.
  useEffect(() => {
    if (!registryLoaded || hostIds.length < 2 || current !== null) return;
    const fallback = lastHostTab && hostIds.includes(lastHostTab) ? lastHostTab : hostIds[0];
    if (fallback) selectHostFilter(fallback);
  }, [current, hostIds, lastHostTab, registryLoaded, selectHostFilter]);

  const options = useMemo<SegmentedControlOption<string>[]>(
    () =>
      hosts.map((host) => ({
        value: host.serverId,
        label: host.label?.trim() || host.serverId,
        icon: () => <HostStatusIcon serverId={host.serverId} size="sm" />,
        testID: `sidebar-host-tab-${host.serverId}`,
      })),
    [hosts],
  );

  const handleChange = useCallback(
    (next: string) => {
      if (next === current) return;
      selectHostFilter(next);
      // A workspace from the host you just left would otherwise stay open beside a list that no
      // longer shows it.
      const activeServerId = activeServerIdRef.current;
      if (activeServerId && activeServerId !== next) leaveOtherHostWorkspace(next);
    },
    [current, selectHostFilter],
  );

  if (hosts.length < 2) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      testID="sidebar-host-tabs"
    >
      <SegmentedControl
        variant="pills"
        options={options}
        value={current}
        onValueChange={handleChange}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    paddingHorizontal: theme.spacing[2],
    paddingBottom: SIDEBAR_ITEM_GAP,
  },
}));
