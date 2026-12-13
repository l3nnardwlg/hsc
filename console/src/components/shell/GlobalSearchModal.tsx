import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Search,
  Building2,
  Layers,
  Cpu,
  Monitor,
  Bot,
  ArrowRight,
  CornerDownLeft,
} from "lucide-react";
import { useHscApi } from "../../state/ApiContext";
import { parseHsciAddress } from "../../lib/hsci";
import { Badge } from "../ui/Badge";

export function GlobalSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { api } = useHscApi();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const parsedAddress = useMemo(() => parseHsciAddress(query), [query]);

  const { data: results = [], isFetching } = useQuery({
    queryKey: ["global-search", query],
    queryFn: () => api.globalSearch(query),
    enabled: open && query.trim().length > 0,
  });

  const quickNavItems = useMemo(
    () => [
      {
        title: "Houses",
        subtitle: "Browse knowledge Houses and Stacks",
        route: "/houses",
        kind: "nav" as const,
      },
      {
        title: "Clients",
        subtitle: "Manage connected HSC workstations and servers",
        route: "/clients",
        kind: "nav" as const,
      },
      {
        title: "Agents",
        subtitle: "Monitor concurrent AI agent sessions and sync lag",
        route: "/agents",
        kind: "nav" as const,
      },
      {
        title: "Activity",
        subtitle: "Inspect chronological revision and conflict stream",
        route: "/activity",
        kind: "nav" as const,
      },
      {
        title: "Access",
        subtitle: "Review identities, registration keys, and House/Stack ACLs",
        route: "/access",
        kind: "nav" as const,
      },
      {
        title: "Settings",
        subtitle:
          "Instance configuration, Brain Sync protocol, and diagnostics",
        route: "/settings",
        kind: "nav" as const,
      },
      {
        title: "First-Run Onboarding",
        subtitle: "Launch self-hosted setup and client pairing wizard",
        route: "/onboarding",
        kind: "nav" as const,
      },
    ],
    [],
  );

  const directAddressRoute = useMemo(() => {
    if (!parsedAddress) return null;
    if (parsedAddress.house && parsedAddress.stack && parsedAddress.chip) {
      return `/houses/${encodeURIComponent(parsedAddress.house)}/stacks/${encodeURIComponent(parsedAddress.stack)}/chips/${encodeURIComponent(parsedAddress.chip)}`;
    }
    if (parsedAddress.house && parsedAddress.stack) {
      return `/houses/${encodeURIComponent(parsedAddress.house)}/stacks/${encodeURIComponent(parsedAddress.stack)}`;
    }
    return `/houses/${encodeURIComponent(parsedAddress.house)}`;
  }, [parsedAddress]);

  const combinedItems = useMemo(() => {
    if (!query.trim()) {
      return quickNavItems.map((item) => ({
        kind: "nav" as const,
        title: item.title,
        subtitle: item.subtitle,
        route: item.route,
        hsciAddress: undefined,
        badge: "Jump",
      }));
    }
    const list = [...results];
    if (directAddressRoute && parsedAddress) {
      list.unshift({
        kind: "chip",
        title: `Open HSCI address ${query.trim()}`,
        subtitle: `Resolved H=${parsedAddress.house}${parsedAddress.stack ? ` · S=${parsedAddress.stack}` : ""}${parsedAddress.chip ? ` · C=${parsedAddress.chip}` : ""}`,
        hsciAddress: query.trim(),
        route: directAddressRoute,
        badge: "HSCI Direct",
      });
    }
    return list;
  }, [query, results, quickNavItems, directAddressRoute, parsedAddress]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((i) =>
          combinedItems.length ? (i + 1) % combinedItems.length : 0,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((i) =>
          combinedItems.length
            ? (i - 1 + combinedItems.length) % combinedItems.length
            : 0,
        );
      } else if (e.key === "Enter" && combinedItems[selectedIndex]) {
        e.preventDefault();
        navigate(combinedItems[selectedIndex]!.route);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, combinedItems, selectedIndex, navigate, onClose]);

  if (!open) return null;

  const renderIcon = (kind: string) => {
    switch (kind) {
      case "house":
        return <Building2 className="h-3.5 w-3.5 text-fg-secondary" />;
      case "stack":
        return <Layers className="h-3.5 w-3.5 text-fg-secondary" />;
      case "chip":
        return <Cpu className="h-3.5 w-3.5 text-fg-secondary" />;
      case "client":
        return <Monitor className="h-3.5 w-3.5 text-fg-secondary" />;
      case "agent":
        return <Bot className="h-3.5 w-3.5 text-fg-secondary" />;
      default:
        return <ArrowRight className="h-3.5 w-3.5 text-fg-secondary" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-bg/70 p-4 pt-[10vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Global search and command palette"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-md border border-border bg-bg-elevated shadow-xl">
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
          <Search className="h-4 w-4 text-fg-secondary shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Search Houses, Chips, Agents, or paste /H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I...'
            className="w-full bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
          />
          <kbd className="rounded border border-border bg-bg-surface px-1.5 py-0.5 text-2xs text-fg-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-border-subtle">
          {combinedItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-fg-secondary">
              {isFetching
                ? "Searching knowledge index..."
                : `No matches for "${query}"`}
            </div>
          ) : (
            combinedItems.map((item, idx) => (
              <button
                key={`${item.route}-${idx}`}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  navigate(item.route);
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition-colors ${
                  idx === selectedIndex ? "bg-bg-hover" : "bg-transparent"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {renderIcon(item.kind)}
                  <div className="min-w-0">
                    <div className="font-medium text-fg truncate">
                      {item.title}
                    </div>
                    <div className="text-2xs text-fg-secondary truncate">
                      {item.hsciAddress ? (
                        <span className="font-mono">{item.hsciAddress}</span>
                      ) : (
                        item.subtitle
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.badge && (
                    <Badge
                      variant={
                        item.badge === "CONFLICT"
                          ? "warning"
                          : item.badge === "HSCI Direct"
                            ? "accent"
                            : "mono"
                      }
                    >
                      {item.badge}
                    </Badge>
                  )}
                  {idx === selectedIndex && (
                    <CornerDownLeft className="h-3.5 w-3.5 text-fg-muted" />
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-bg-surface px-3.5 py-1.5 text-2xs text-fg-secondary">
          <span>
            ↑↓ navigate · Enter open · Supports canonical
            /H&#123;&#125;/S&#123;&#125;/C&#123;&#125;/I addresses
          </span>
          <span className="font-mono">AGF HSC</span>
        </div>
      </div>
    </div>
  );
}
