import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n/en-hub";
import { ChatIcon } from "../ui/icons";
import "./hub-layout.css";

export interface HubNavItem {
  id: string;
  icon: ReactNode;
  title: string;
  /** One line explaining the view; hidden when the menu is collapsed. */
  description: string;
}

export interface HubNavLink {
  href: string;
  label: string;
  icon: ReactNode;
}

export interface HubNavProps {
  items: HubNavItem[];
  active: string;
  onSelect: (id: string) => void;
  links: HubNavLink[];
  /** Send feedback (a host dialog); hidden without it. */
  onFeedback?: () => void;
  /** The content area to the right of the menu. */
  children: ReactNode;
}

/** Collapsed state per user and browser. */
export const COLLAPSED_KEY = "boardmate.hubnav.collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false; // blocked storage → expanded
  }
}

function saveCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Only a convenience: the state still applies in this view.
  }
}

/**
 * The hub's inner left menu with the content area beside it. Below 640 px (CSS) the
 * menu sits behind the "Menu" button and expands on top of the content, which is then inert.
 */
export function HubNav({ items, active, onSelect, links, onFeedback, children }: HubNavProps) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // If the window gets wider than 640 px while the menu is expanded, the button disappears: close
  // the menu, or the content stays inert with no way to reach it.
  useEffect(() => {
    if (!open || typeof window.matchMedia !== "function") return;
    const narrow = window.matchMedia("(max-width: 640px)");
    const onChange = (e: { matches: boolean }) => {
      if (!e.matches) setOpen(false);
    };
    narrow.addEventListener("change", onChange);
    return () => narrow.removeEventListener("change", onChange);
  }, [open]);

  // The expanded menu sits on top: the content behind it can't be reached (the React types lack `inert`).
  useEffect(() => {
    contentRef.current?.toggleAttribute("inert", open);
  }, [open]);

  function close(): void {
    setOpen(false);
    toggleRef.current?.focus();
  }

  function toggleCollapsed(): void {
    setCollapsed((c) => {
      saveCollapsed(!c);
      return !c;
    });
  }

  return (
    <div
      className={`hub-shell${collapsed ? " is-collapsed" : ""}${open ? " is-open" : ""}`}
      // Escape closes the expanded menu wherever focus is (including on the Menu button).
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          close();
        }
      }}
    >
      <button
        type="button"
        ref={toggleRef}
        className="hub-menu-toggle btn-ghost"
        aria-expanded={open}
        aria-controls="hub-nav"
        onClick={() => setOpen((o) => !o)}
      >
        {t("hub.menu")}
      </button>
      <nav
        id="hub-nav"
        className={`hub-nav${collapsed ? " is-collapsed" : ""}`}
        aria-label={t("hub.nav")}
      >
        <ul className="hub-nav-list">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={`hub-nav-item${item.id === active ? " is-active" : ""}`}
                aria-current={item.id === active ? "page" : undefined}
                aria-label={collapsed ? item.title : undefined}
                title={collapsed ? item.title : undefined}
                onClick={() => {
                  onSelect(item.id);
                  if (open) close();
                }}
              >
                <span className="hub-nav-icon">{item.icon}</span>
                {!collapsed && (
                  <span className="hub-nav-text">
                    <span className="hub-nav-title">{item.title}</span>
                    <span className="hub-nav-desc">{item.description}</span>
                  </span>
                )}
              </button>
            </li>
          ))}
          {/* The settings links in the same group as the views; only Collapse sits at the bottom. */}

          {/* The links leave the hub (ADO's settings): a new tab, so the chat stays, marked with ↗. */}
          {links.map((l) => (
            <li key={l.href}>
              <a
                className="hub-nav-link"
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${l.label} ${t("hub.newTab")}`}
                title={collapsed ? `${l.label} ${t("hub.newTab")}` : undefined}
              >
                <span className="hub-nav-icon">{l.icon}</span>
                {!collapsed && (
                  <>
                    {l.label}
                    <span className="hub-nav-ext" aria-hidden="true">↗</span>
                  </>
                )}
              </a>
            </li>
          ))}
          {onFeedback && (
            <li>
              <button
                type="button"
                className="hub-nav-link"
                aria-label={collapsed ? t("hub.feedback") : undefined}
                title={collapsed ? t("hub.feedback") : undefined}
                onClick={onFeedback}
              >
                <span className="hub-nav-icon">
                  <ChatIcon />
                </span>
                {!collapsed && t("hub.feedback")}
              </button>
            </li>
          )}
        </ul>
        <button
          type="button"
          className="hub-nav-collapse btn-ghost"
          aria-label={collapsed ? t("hub.expand") : t("hub.collapse")}
          title={collapsed ? t("hub.expand") : t("hub.collapse")}
          onClick={toggleCollapsed}
        >
          <span aria-hidden="true">{collapsed ? "»" : "«"}</span>
        </button>
      </nav>
      <div className="hub-content" ref={contentRef} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
