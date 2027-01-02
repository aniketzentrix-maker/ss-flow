"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Accessibility, ArrowUpRight, ChartNoAxesCombined, CircleHelp,
  History, ListTodo, MessagesSquare, Pin,
  type LucideIcon,
} from "lucide-react";
import { ActivityReminders } from "@/components/leads/activity-reminders";
import { AnnouncementsTool } from "@/components/announcements-tool";
import { ContactsTool } from "@/components/contacts-tool";
import { StickyNotesTool } from "@/components/sticky-notes-tool";
import { toast } from "@/components/toast";

const workspaceTools = [
  { label: "My Pins", icon: Pin },
  { label: "Chats", icon: MessagesSquare },
];

const beforeReminders = [
  { label: "Insights", icon: ChartNoAxesCombined },
  { label: "Shortcuts", icon: ArrowUpRight },
];

const afterReminders = [
  { label: "Recent activity", icon: History },
  { label: "Accessibility", icon: Accessibility },
];

function UpcomingTool({ label, icon: Icon, showLabel }: {
  label: string;
  icon: LucideIcon;
  showLabel?: boolean;
}) {
  return (
    <button type="button" aria-label={label} title={label}
      onClick={() => toast.info("Coming soon", { title: label })}
      className="inline-flex h-full min-w-8 shrink-0 items-center justify-center gap-1.5 border-s border-border px-2 text-xs font-medium text-muted hover:bg-muted/20 hover:text-accent sm:min-w-10">
      <Icon size={16} aria-hidden />
      {showLabel && <span className="hidden sm:inline">{label}</span>}
    </button>
  );
}

export function DeskUtilityBar({ workspace, showReminders }: {
  workspace: "desk" | "shop";
  showReminders: boolean;
}) {
  const path = usePathname();
  const shop = workspace === "shop";
  const helpHref = shop ? "/shop/help" : "/help";
  return (
    <nav aria-label="Workspace tools" className="fixed inset-x-0 bottom-16 z-20 flex h-9 items-stretch justify-between border-t border-border bg-card shadow-[0_-1px_8px_rgba(15,23,42,0.06)] lg:bottom-0">
      <div className="flex h-full items-stretch">
        {!shop && <div className="hidden h-full items-stretch lg:flex">
          {workspaceTools.map(tool => <UpcomingTool key={tool.label} {...tool} showLabel />)}
        </div>}
        <ContactsTool />
      </div>
      <div className="flex h-full items-stretch">
        {!shop && <UpcomingTool label="Quick actions" icon={ListTodo} />}
        <AnnouncementsTool />
        {!shop && beforeReminders.map(tool => <UpcomingTool key={tool.label} {...tool} />)}
        {showReminders && <ActivityReminders />}
        {!shop && afterReminders.map(tool => <UpcomingTool key={tool.label} {...tool} />)}
        <Link href={helpHref} prefetch={false} aria-label="Help" title="Help"
          aria-current={path === helpHref ? "page" : undefined}
          className="inline-flex h-full min-w-8 shrink-0 items-center justify-center gap-1.5 border-s border-border bg-accent/10 px-2 text-xs font-medium text-accent hover:bg-accent/15 sm:min-w-10">
          <CircleHelp size={16} aria-hidden />
          <span className="hidden sm:inline">Help</span>
        </Link>
        <StickyNotesTool />
      </div>
    </nav>
  );
}
