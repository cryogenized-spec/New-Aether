import { useMemo, useRef, useState } from 'react';
import type { ChatThread, MainView, ProjectConfig, WorkspacePage } from '../types';
import { Icon } from './Icon';

interface NavigationDrawerProps {
  open: boolean;
  onClose: () => void;
  mainView: MainView;
  activeThreadId: string;
  activeProjectId: string;
  projects: ProjectConfig[];
  threads: ChatThread[];
  onSelectHome: () => void;
  onNewThread: () => void;
  onSelectThread: (threadId: string) => void;
  onSelectProject: (projectId: string) => void;
  onOpenProjects: () => void;
  onOpenWorkspacePage: (tab: WorkspacePage) => void;
}

export function NavigationDrawer({
  open,
  onClose,
  mainView,
  activeThreadId,
  activeProjectId,
  projects,
  threads,
  onSelectHome,
  onNewThread,
  onSelectThread,
  onSelectProject,
  onOpenProjects,
  onOpenWorkspacePage,
}: NavigationDrawerProps) {
  const [search, setSearch] = useState('');
  const [dragX, setDragX] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const groupedThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? threads.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.messages.some((m) => m.content.toLowerCase().includes(q))
        )
      : threads;

    const groups: Array<{ label: 'Today' | 'Yesterday' | 'Dec 23'; items: ChatThread[] }> = [
      { label: 'Today', items: [] },
      { label: 'Yesterday', items: [] },
      { label: 'Dec 23', items: [] },
    ];

    for (const thread of filtered) {
      const target = groups.find((g) => g.label === thread.group) ?? groups[0];
      target.items.push(thread);
    }

    return groups.filter((g) => g.items.length > 0);
  }, [search, threads]);

  if (!open) return null;

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    setDragX(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const t = e.touches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (dx < 0 && Math.abs(dx) > Math.abs(dy)) {
      setDragX(dx);
    }
  };

  const handleTouchEnd = () => {
    if (dragX < -64) {
      setDragX(0);
      onClose();
    } else {
      setDragX(0);
    }
    touchStartRef.current = null;
  };

  return (
    <div
      className="absolute inset-0 z-40 flex fade-enter"
      role="dialog"
      aria-modal="true"
      aria-label="History and projects drawer"
    >
      <aside
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={dragX < 0 ? { transform: `translateX(${dragX}px)` } : undefined}
        className="relative z-20 w-[86vw] max-w-[340px] h-full bg-surface/96 backdrop-blur-2xl border-r border-outline-variant/60 flex flex-col justify-between shadow-2xl shadow-obsidian/90 transition-transform duration-150 aether-glass"
      >
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-page-margin pt-safe pb-gutter-lg flex flex-col gap-gutter-lg">
          {/* Drawer Brand & Close */}
          <div className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  onSelectHome();
                  onClose();
                }}
                className="min-h-[44px] flex items-center gap-gutter-sm text-left cursor-pointer group min-w-0"
              >
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-sapphire to-amethyst flex items-center justify-center text-obsidian shrink-0 shadow-md shadow-cosmic-indigo/40">
                  <Icon name="auto_awesome" className="text-body-md" />
                </div>
                <span className="font-headline text-headline-md text-on-surface truncate whitespace-nowrap">
                  Aether Deck
                </span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close history drawer"
                className="min-w-[44px] min-h-[44px] shrink-0 rounded-full flex items-center justify-center bg-surface-container-low/80 border border-outline-variant/50 text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="close" className="text-title-md" />
              </button>
            </div>

            <label className="relative flex items-center w-full">
              <span className="sr-only">Search chat history</span>
              <Icon
                name="search"
                className="text-title-md text-outline absolute left-3.5 pointer-events-none"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chat history..."
                className="w-full min-h-[44px] rounded-full bg-surface-container-lowest/90 border border-outline-variant/60 pl-10 pr-gutter-md py-2 font-body text-base text-on-surface placeholder:text-outline focus:border-sapphire focus:ring-1 focus:ring-sapphire focus:outline-none"
              />
            </label>

            {/* New Thread Button */}
            <div className="p-[1.5px] rounded-md bg-gradient-to-r from-sapphire to-amethyst">
              <button
                type="button"
                onClick={() => {
                  onNewThread();
                  onClose();
                }}
                className="w-full min-h-[44px] flex items-center justify-center gap-gutter-sm px-gutter-lg py-2 rounded-[14.5px] bg-surface-container-lowest/95 text-on-surface active:scale-[0.99] transition-transform cursor-pointer"
              >
                <Icon name="add" className="text-title-md text-primary" />
                <span className="font-label text-label-lg whitespace-nowrap">New Thread</span>
              </button>
            </div>
          </div>

          {/* Projects */}
          <section className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-label text-label-md text-outline tracking-wide">Projects</h2>
              <button
                type="button"
                onClick={() => {
                  onOpenProjects();
                  onClose();
                }}
                className="min-h-[44px] px-2 inline-flex items-center font-label text-label-md text-primary active:opacity-75 cursor-pointer"
              >
                Manage
              </button>
            </div>
            <div className="flex flex-col gap-gutter-sm">
              {projects.map((project) => {
                const isSelected = activeProjectId === project.id;
                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(project.id);
                      onOpenProjects();
                      onClose();
                    }}
                    className={`w-full min-h-[56px] text-left p-gutter-sm rounded-md flex items-center justify-between gap-gutter-sm transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-surface-container-low/85 border border-sapphire/50'
                        : 'bg-surface/60 border border-outline-variant/60'
                    }`}
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <div
                        className={`w-10 h-10 shrink-0 rounded-DEFAULT flex items-center justify-center ${
                          isSelected
                            ? 'bg-gradient-to-br from-sapphire/30 to-amethyst/30 border border-sapphire/50 text-primary'
                            : 'bg-surface-container-high border border-outline-variant/60 text-secondary'
                        }`}
                      >
                        <Icon name={project.icon} className="text-title-md" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-gutter-xs">
                          <span className="font-title text-label-lg text-on-surface truncate">
                            {project.name}
                          </span>
                          <span
                            className="font-mono text-mono-sm text-secondary shrink-0"
                            title="System Prompt active"
                          >
                            · {project.shortTag}
                          </span>
                        </div>
                        <p className="font-body text-body-sm text-on-surface-variant tabular-nums">
                          {threads.filter(t => t.projectId === project.id).length} threads
                        </p>
                      </div>
                    </div>
                    <Icon name="chevron_right" className="text-outline text-body-md shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Date-Grouped Threads with Electric Blue #60A5FA Timestamps */}
          <section className="flex flex-col gap-gutter-md">
            {groupedThreads.length === 0 ? (
              <p className="font-body text-body-sm text-outline py-gutter-sm">
                No matching threads found.
              </p>
            ) : (
              groupedThreads.map((group) => (
                <div key={group.label} className="flex flex-col gap-gutter-xs">
                  <h2 className="font-label text-label-sm text-outline tracking-wide">
                    {group.label}
                  </h2>
                  {group.items.map((thread) => {
                    const isActive = mainView === 'chat' && activeThreadId === thread.id;
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        onClick={() => {
                          onSelectThread(thread.id);
                          onClose();
                        }}
                        className={`w-full min-h-[48px] text-left px-gutter-sm py-2 rounded-DEFAULT flex items-center justify-between gap-gutter-sm transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-surface-container-low/95 border border-outline-variant/60 text-on-surface'
                            : 'border border-transparent active:bg-surface-container-low/60 text-on-surface-variant'
                        }`}
                      >
                        <span className="font-body text-body-md truncate">{thread.title}</span>
                        <span className="font-mono text-mono-sm text-electric-blue tabular-nums shrink-0">
                          {thread.lastResponseAt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </section>
        </div>

        {/* Bottom Quick-Links Rail → opens mutually exclusive right_settings drawer */}
        <nav
          aria-label="Workspace shortcuts"
          className="px-page-margin pt-gutter-sm pb-safe border-t border-outline-variant/50 bg-obsidian/70 grid grid-cols-4 gap-gutter-xs shrink-0"
        >
          {[
            { tab: 'project' as WorkspacePage, label: 'Project', icon: 'folder_open', color: 'text-primary' },
            { tab: 'artifacts' as WorkspacePage, label: 'Artifacts', icon: 'perm_media', color: 'text-secondary' },
            { tab: 'saved' as WorkspacePage, label: 'Saved', icon: 'bookmark', color: 'text-primary' },
            { tab: 'memory' as WorkspacePage, label: 'Memory', icon: 'psychology', color: 'text-success' },
          ].map((item) => (
            <button
              key={item.tab}
              type="button"
              onClick={() => onOpenWorkspacePage(item.tab)}
              className="min-h-[52px] min-w-[44px] flex flex-col items-center justify-center gap-1 p-1.5 rounded-DEFAULT border bg-surface-container-low/75 border-outline-variant/40 active:scale-95 transition-transform text-center cursor-pointer"
            >
              <Icon name={item.icon} className={`text-title-md ${item.color}`} />
              <span className="font-label text-label-sm text-on-surface leading-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          ))}
        </nav>
      </aside>

      <button
        type="button"
        aria-label="Close drawer backdrop"
        onClick={onClose}
        className="flex-1 bg-obsidian/70 backdrop-blur-sm cursor-pointer"
      />
    </div>
  );
}
