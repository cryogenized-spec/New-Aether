import { InferenceOverride } from './WorkspaceScreen';
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { ANDROID_TOOL_CATALOG } from '../data/seedData';
import type { ChatThread, McpServerConfig, ProjectConfig } from '../types';

interface ProjectsScreenProps {
  projects: ProjectConfig[];
  activeProjectId: string;
  mcpServers: McpServerConfig[];
  threads: ChatThread[];
  onBack: () => void;
  onSelectProject: (projectId: string) => void;
  onSaveProject: (updated: ProjectConfig) => void;
  onDeleteProject: (id: string) => void;
  deletionDisabled: boolean;
  onOpenThread: (threadId: string) => void;
}

const ICON_OPTIONS = ['terminal', 'dns', 'memory', 'bolt', 'shield'];

export function ProjectsScreen({
  projects,
  activeProjectId,
  mcpServers,
  threads,
  onBack,
  onSelectProject,
  onSaveProject,
  onDeleteProject,
  deletionDisabled,
  onOpenThread,
}: ProjectsScreenProps) {
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const [draftOverride,setDraftOverride]=useState(activeProject.inferenceOverride);
  const [draftMemory,setDraftMemory]=useState(activeProject.useMemory!==false);
  const [draftDescription,setDraftDescription]=useState(activeProject.description??"");
  const [draftName, setDraftName] = useState(activeProject.name);
  const [draftIcon, setDraftIcon] = useState(activeProject.icon);
  const [draftPrompt, setDraftPrompt] = useState(activeProject.systemPrompt);
  const [draftMcpIds, setDraftMcpIds] = useState<string[]>(activeProject.defaultMcpIds);
  const [draftPython, setDraftPython] = useState<boolean>(activeProject.pythonEnabled);
  const [draftAndroidIds, setDraftAndroidIds] = useState<string[]>(activeProject.androidToolIds);
  const [editingIcon, setEditingIcon] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDraftOverride(activeProject.inferenceOverride);setDraftMemory(activeProject.useMemory!==false);setDraftDescription(activeProject.description??"");
    setDraftName(activeProject.name);
    setDraftIcon(activeProject.icon);
    setDraftPrompt(activeProject.systemPrompt);
    setDraftMcpIds(activeProject.defaultMcpIds);
    setDraftPython(activeProject.pythonEnabled);
    setDraftAndroidIds(activeProject.androidToolIds);
    setEditingIcon(false);
    setConfirmDelete(false);
  }, [activeProject]);

  const chars = draftPrompt.length;
  const tokens = Math.max(1, Math.round(chars / 4));
  const projectThreads = threads.filter((t) => t.projectId === activeProject.id);

  const toggleId = (list: string[], id: string, enabled: boolean) =>
    enabled ? Array.from(new Set([...list, id])) : list.filter((x) => x !== id);

  const handleSave = () => {
    onSaveProject({
      ...activeProject,
      name: draftName.trim() || activeProject.name,
      icon: draftIcon,
      systemPrompt: draftPrompt,
      inferenceOverride:draftOverride,useMemory:draftMemory,description:draftDescription,
      defaultMcpIds: draftMcpIds,
      pythonEnabled: draftPython,
      androidToolIds: draftAndroidIds,
    });
  };

  const handleSwitchProject = () => {
    const idx = projects.findIndex((p) => p.id === activeProject.id);
    onSelectProject(projects[(idx + 1) % projects.length].id);
  };

  const fsServer = mcpServers[0];
  const shizukuMeta = ANDROID_TOOL_CATALOG.find((t) => t.id === 'shizuku-adb')!;
  const notifMeta = ANDROID_TOOL_CATALOG.find((t) => t.id === 'notif-listener')!;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <header className="shrink-0 z-20 px-3 pt-safe pb-2 bg-obsidian/80 backdrop-blur-xl border-b border-outline-variant/40 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chat"
            className="min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full bg-surface/80 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer"
          >
            <Icon name="arrow_back" className="text-title-md" />
          </button>
          <h1 className="font-headline text-headline-md text-on-surface truncate">
            Project Settings
          </h1>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="min-h-[44px] inline-flex items-center justify-center px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold active:scale-95 transition-transform cursor-pointer shrink-0"
        >
          Save
        </button>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3.5 py-4 pb-safe">
        <div className="w-full flex flex-col gap-5">
          {activeProject.id !== 'general' && <section className="flex flex-col gap-2 rounded-md border border-outline-variant/60 p-3">
            {confirmDelete ? <>
              <p className="text-body-sm">Delete {activeProject.name}? Its {projectThreads.length} chat thread(s) will move to General. Project instructions and overrides will be removed.</p>
              <div className="flex gap-2">
                <button type="button" className="flex-1 min-h-[44px] rounded-full border border-outline-variant" onClick={() => setConfirmDelete(false)}>Cancel</button>
                <button type="button" disabled={deletionDisabled} className="flex-1 min-h-[44px] rounded-full border border-error text-error" onClick={() => onDeleteProject(activeProject.id)}>Delete project</button>
              </div>
            </> : <button type="button" disabled={deletionDisabled} onClick={() => setConfirmDelete(true)} className="min-h-[44px] rounded-full border border-error/60 text-error disabled:opacity-40">Delete project</button>}
          </section>}
          {/* Project Header Card */}
          <section className="p-gutter-md rounded-md bg-surface/75 backdrop-blur-xl border border-outline-variant/60 flex flex-col gap-gutter-md aether-glass">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setEditingIcon((prev) => !prev)}
                  aria-label="Edit project icon"
                  className="relative w-13 h-13 shrink-0 rounded-lg bg-gradient-to-br from-sapphire to-amethyst flex items-center justify-center text-obsidian shadow-lg shadow-cosmic-indigo/40 cursor-pointer"
                >
                  <Icon name={draftIcon} className="text-headline-lg" />
                  <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center text-on-surface">
                    <Icon name="edit" className="text-body-sm" />
                  </span>
                </button>
                <div className="min-w-0 flex flex-col gap-0.5 flex-1">
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    aria-label="Project name"
                    className="w-full min-h-[44px] bg-transparent border-0 p-0 font-headline text-base text-on-surface focus:outline-none focus:ring-0 truncate"
                  />
                  <span className="font-mono text-mono-sm text-primary truncate">
                    {activeProject.gradientLabel}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSwitchProject}
                aria-label="Switch project"
                className="min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 rounded-full bg-surface-container-low border border-outline-variant/60 flex items-center justify-center text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="swap_horiz" className="text-title-md" />
              </button>
            </div>

            {editingIcon && (
              <div className="pt-gutter-sm border-t border-outline-variant/40 flex items-center gap-2 flex-wrap">
                {ICON_OPTIONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => {
                      setDraftIcon(ic);
                      setEditingIcon(false);
                    }}
                    className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-DEFAULT border flex items-center justify-center transition-colors cursor-pointer ${
                      draftIcon === ic
                        ? 'bg-gradient-to-br from-sapphire/30 to-amethyst/30 border-sapphire text-primary'
                        : 'bg-surface-container-lowest/80 border-outline-variant/60 text-on-surface-variant'
                    }`}
                  >
                    <Icon name={ic} className="text-title-md" />
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Contained System Prompt Editor */}
          <section className="rounded-md border border-outline-variant/60 bg-surface/75 p-3 flex flex-col gap-3"><label>Description<input className="w-full min-h-[44px] bg-surface-container-lowest border border-outline-variant rounded-md px-3" value={draftDescription} onChange={e=>setDraftDescription(e.target.value)}/></label><InferenceOverride value={draftOverride} onChange={setDraftOverride}/><label className="flex items-center gap-2"><input type="checkbox" checked={draftMemory} onChange={e=>setDraftMemory(e.target.checked)}/> Allow relevant memory in chat</label></section>
          <section className="p-gutter-md rounded-md bg-surface/75 backdrop-blur-xl border border-outline-variant/60 flex flex-col gap-gutter-sm aether-glass">
            <header className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <Icon name="psychology" className="text-title-md text-secondary shrink-0" />
                <h2 className="font-title text-label-md text-on-surface whitespace-nowrap">
                  System Prompt
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-outline tabular-nums whitespace-nowrap shrink-0">
                {chars} chars · ~{tokens} tok
              </span>
            </header>
            <textarea
              rows={6}
              value={draftPrompt}
              onChange={(e) => setDraftPrompt(e.target.value)}
              className="w-full rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 p-gutter-md font-mono text-base text-on-surface focus:border-sapphire focus:ring-1 focus:ring-sapphire focus:outline-none leading-relaxed"
            />
            <p className="font-body text-body-sm text-on-surface-variant">
              Injected at turn 0 for all threads in this project.
            </p>
          </section>

          {/* Default Project Capabilities */}
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-title text-title-md text-on-surface">
              Default Capabilities
            </h2>

            <div className="p-gutter-md rounded-md bg-surface/75 backdrop-blur-xl border border-outline-variant/60 flex flex-col gap-gutter-md aether-glass">
              {fsServer && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-label text-label-lg text-on-surface truncate">
                        {fsServer.name} MCP
                      </span>
                      <span className="font-mono text-mono-sm text-on-surface-variant truncate">
                        {fsServer.url}
                      </span>
                    </div>
                    <ToggleSwitch
                      checked={draftMcpIds.includes(fsServer.id)}
                      onChange={(next) => setDraftMcpIds((prev) => toggleId(prev, fsServer.id, next))}
                      ariaLabel="Toggle Local Filesystem MCP"
                    />
                  </div>
                  <div className="h-px bg-outline-variant/40" />
                </>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="font-label text-label-lg text-on-surface">
                    Python 3.12 Sandbox
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant break-words">
                    Pillow · fpdf2 · matplotlib · openpyxl · qrcode · sqlite3
                  </span>
                </div>
                <ToggleSwitch
                  checked={draftPython}
                  onChange={setDraftPython}
                  ariaLabel="Toggle Python 3.12 Sandbox"
                />
              </div>

              <div className="h-px bg-outline-variant/40" />

              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="font-label text-label-lg text-on-surface">
                    {shizukuMeta.name}
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Allow dumpsys &amp; appops queries
                  </span>
                </div>
                <ToggleSwitch
                  checked={draftAndroidIds.includes(shizukuMeta.id)}
                  onChange={(next) =>
                    setDraftAndroidIds((prev) => toggleId(prev, shizukuMeta.id, next))
                  }
                  ariaLabel="Toggle Shizuku / ADB Shell"
                />
              </div>

              <div className="h-px bg-outline-variant/40" />

              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="font-label text-label-lg text-on-surface">
                    {notifMeta.name}
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Read active system notifications
                  </span>
                </div>
                <ToggleSwitch
                  checked={draftAndroidIds.includes(notifMeta.id)}
                  onChange={(next) =>
                    setDraftAndroidIds((prev) => toggleId(prev, notifMeta.id, next))
                  }
                  ariaLabel="Toggle Notification Listener"
                />
              </div>
            </div>
          </section>

          {/* Project Threads */}
          <section className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-md text-on-surface">Project Threads</h2>
              <span className="font-mono text-mono-sm text-outline tabular-nums">
                {activeProject.threadCount} total
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {projectThreads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onOpenThread(t.id)}
                  className="w-full min-h-[56px] text-left p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 active:scale-[0.99] transition-transform flex items-center justify-between gap-2 cursor-pointer aether-glass"
                >
                  <div className="min-w-0">
                    <h3 className="font-label text-label-lg text-on-surface truncate">{t.title}</h3>
                    <p className="font-mono text-mono-sm text-outline tabular-nums truncate">
                      {t.subtitle}
                    </p>
                  </div>
                  <Icon name="chevron_right" className="text-outline text-title-md shrink-0" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
