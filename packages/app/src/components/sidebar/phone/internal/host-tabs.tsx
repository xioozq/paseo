import { useCallback, useEffect, useMemo } from "react";
import { ScrollView } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SIDEBAR_ITEM_GAP } from "@/components/sidebar/sidebar-metrics";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { HostStatusIcon } from "@/hosts/host-status-icon";
import { useHostRegistryLoaded, useHosts } from "@/runtime/host-runtime";
import { useSidebarViewStore } from "@/stores/sidebar-view-store";

/**
 * Codex-style host switcher: one tab per host, under the usage strip and above Pinned.
 *
 * Exactly one host is always active — there is no mixed "all hosts" tab. A tap switches to that
 * host (it replaces the selection, never adds to it), and the whole list, Pinned included, shows
 * only that host. The last tab is persisted (`lastHostTab`), so the app reopens on it. Hidden with
 * a single host.
 */
export function PhoneHostTabs() {
  const hosts = useHosts();
  const registryLoaded = useHostRegistryLoaded();
  const hostFilters = useSidebarViewStore((state) => state.hostFilters);
  const lastHostTab = useSidebarViewStore((state) => state.lastHostTab);
  const selectHostFilter = useSidebarViewStore((state) => state.selectHostFilter);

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
      if (next !== current) selectHostFilter(next);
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
