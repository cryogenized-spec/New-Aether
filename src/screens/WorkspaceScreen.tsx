import { WorkspaceRail } from '../components/WorkspaceRail';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { VENDOR_MODELS } from '../data/seedData';
import { artifactBlob, downloadArtifact, isTextArtifact } from '../services/workspace';
import { searchMemoryVault, type LibrarianSearchResult } from '../services/memory/librarian';
import {
  deriveTagsFromText,
  deriveTitleFromText,
  normalizeMemoryNote,
  VALID_MEMORY_CATEGORIES,
} from '../services/memory/memoryVault';
import type {
  ArtifactItem,
  EffortLevel,
  InferenceSelection,
  LastRetrievalTrace,
  MemoryCategory,
  MemoryEntry,
  MemoryPreferences,
  ProjectConfig,
  SavedMessage,
  VendorId,
  WorkspacePage,
} from '../types';

const input =
  'w-full min-h-[44px] rounded-md bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 text-base text-on-surface font-body focus:outline-none focus:border-sapphire';
const btn =
  'min-h-[44px] px-3 rounded-md bg-surface-container-low/85 border border-outline-variant/60 font-label text-label-sm text-on-surface inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer';
const card =
  'rounded-md border border-outline-variant/60 bg-surface/75 p-3.5 flex flex-col gap-3 min-w-0';
const titles: Record<WorkspacePage, string> = {
  project: 'New Project',
  artifacts: 'Artifacts',
  saved: 'Saved',
  memory: 'Memory Vault',
};
const vendors = (Object.keys(VENDOR_MODELS) as VendorId[]).filter(id => VENDOR_MODELS[id].length > 0);

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  fact: 'Fact',
  project: 'Project',
  workflow: 'Workflow',
  contact: 'Contact',
};

type MemoryFilter = 'all' | MemoryCategory | 'agent' | 'pinned';

export function InferenceOverride({
  value,
  onChange,
}: {
  value: InferenceSelection | undefined;
  onChange: (v: InferenceSelection | undefined) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
        Project inference
        <select
          aria-label="Project provider"
          className={input}
          value={value?.provider || ''}
          onChange={(e) => {
            const provider = e.target.value as VendorId;
            if (!provider) onChange(undefined);
            else
              onChange({
                provider,
                model: VENDOR_MODELS[provider][0].id,
                reasoningEffort: 'Auto',
              });
          }}
        >
          <option value="">Inherit global settings</option>
          {vendors.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <>
          <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
            Model
            <select
              aria-label="Project model"
              className={input}
              value={value.model}
              onChange={(e) => onChange({ ...value, model: e.target.value })}
            >
              {VENDOR_MODELS[value.provider].map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
            Reasoning effort
            <select
              aria-label="Project reasoning effort"
              className={input}
              value={value.reasoningEffort}
              onChange={(e) =>
                onChange({ ...value, reasoningEffort: e.target.value as EffortLevel })
              }
            >
              {['Auto', 'Off', 'Low', 'Med', 'High'].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}

interface Props {
  page: WorkspacePage;
  onSelectPage: (page: WorkspacePage) => void;
  projects: ProjectConfig[];
  activeProjectId: string;
  artifacts: ArtifactItem[];
  saved: SavedMessage[];
  memories: MemoryEntry[];
  memoryPrefs: MemoryPreferences;
  lastContext: LastRetrievalTrace | null;
  onBack: () => void;
  onCreateProject: (
    name: string,
    description: string,
    prompt: string,
    icon: string,
    override: InferenceSelection | undefined
  ) => void;
  onUpload: (f: File) => Promise<void>;
  onRemoveArtifact: (id: string) => void;
  onReuse: (text: string) => void;
  onOpenThread: (id: string) => void;
  onSavedChange: (items: SavedMessage[]) => void;
  onMemoryChange: (items: MemoryEntry[]) => void;
  onMemoryPrefs: (v: MemoryPreferences) => void;
  onConsolidateMemory: () => Promise<void>;
  onToast: (text: string) => void;
}

function formatRelativeDate(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function WorkspaceScreen(p: Props) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [preview, setPreview] = useState<ArtifactItem | null>(null);
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);

  // Project form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [icon, setIcon] = useState('folder_open');
  const [override, setOverride] = useState<InferenceSelection>();

  // Saved filter state
  const [collection, setCollection] = useState('all');

  // Memory Vault state
  const [memFilter, setMemFilter] = useState<MemoryFilter>('all');
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [note, setNote] = useState('');
  const [noteCategory, setNoteCategory] = useState<MemoryCategory>('fact');
  const [noteTags, setNoteTags] = useState('');
  const [scope, setScope] = useState('global');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [consolidating, setConsolidating] = useState(false);
  const [rawPromptOpen, setRawPromptOpen] = useState(false);
  const [librarianResult, setLibrarianResult] = useState<LibrarianSearchResult | null>(null);
  const [searchingVault, setSearchingVault] = useState(false);

  useEffect(() => {
    setQ('');
    setPreview(null);
    setFilter('all');
    setEditingId(null);
    setLibrarianResult(null);
  }, [p.page]);

  useEffect(() => {
    let active = true;
    let u = '';
    setUrl('');
    if (preview?.blobStored && ['image', 'gif', 'audio'].includes(preview.type)) {
      void artifactBlob(preview)
        .then((b) => {
          if (active) {
            u = URL.createObjectURL(b);
            setUrl(u);
          }
        })
        .catch(() => p.onToast('Original file unavailable'));
    }
    return () => {
      active = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [preview, p]);

  // Run the REAL Deterministic Hybrid Librarian whenever the user tests a search query in Memory Vault
  useEffect(() => {
    if (p.page !== 'memory') return;
    const trimmed = q.trim();
    if (!trimmed) {
      setLibrarianResult(null);
      setSearchingVault(false);
      return;
    }

    const controller = new AbortController();
    setSearchingVault(true);
    const timer = window.setTimeout(() => {
      void searchMemoryVault({
        entries: p.memories,
        prefs: { ...p.memoryPrefs, enabled: true, includeGlobal: true },
        projectId: p.activeProjectId,
        query: trimmed,
        maxResults: 20,
        maxChars: 12000,
        allowSemanticApi: p.memoryPrefs.semanticEmbeddings,
        signal: controller.signal,
      })
        .then((res) => {
          if (!controller.signal.aborted) {
            setLibrarianResult(res);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearchingVault(false);
          }
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [p.page, q, p.memories, p.memoryPrefs, p.activeProjectId]);

  const matches = (...s: string[]) => s.join(' ').toLowerCase().includes(q.trim().toLowerCase());

  const reuse = async (a: ArtifactItem) => {
    try {
      const b = await artifactBlob(a);
      p.onReuse(
        'File: ' +
          a.filename +
          (b.size > 16384 ? ' (first 16 KiB)' : '') +
          '\n' +
          (await b.slice(0, 16384).text())
      );
    } catch {
      p.onToast('Original file unavailable');
    }
  };

  const embeddedCount = useMemo(
    () => p.memories.filter((m) => Array.isArray(m.embedding) && m.embedding.length > 0).length,
    [p.memories]
  );

  const displayedMemories = useMemo(() => {
    const scoreMap = new Map(
      (librarianResult?.matches ?? []).map((m) => [m.note.id, m])
    );

    let list = q.trim() && librarianResult
      ? librarianResult.matches.map((m) => m.note)
      : p.memories;

    if (memFilter === 'agent') {
      list = list.filter((m) => m.author === 'agent');
    } else if (memFilter === 'pinned') {
      list = list.filter((m) => m.pinned);
    } else if (memFilter !== 'all') {
      list = list.filter((m) => m.category === memFilter);
    }

    return list.map((noteItem) => ({
      note: noteItem,
      match: scoreMap.get(noteItem.id) ?? null,
    }));
  }, [p.memories, memFilter, q, librarianResult]);

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = note.trim();
    if (!cleanText) return;
    const rawTagList = noteTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const created = normalizeMemoryNote({
      id: crypto.randomUUID(),
      projectId: scope === 'global' ? null : scope,
      title: noteTitle.trim() || deriveTitleFromText(cleanText),
      text: cleanText,
      category: noteCategory,
      tags: deriveTagsFromText(`${noteTitle} ${cleanText}`, rawTagList),
      author: 'user',
      pinned: false,
      enabled: true,
    });
    p.onMemoryChange([created, ...p.memories]);
    setNoteTitle('');
    setNote('');
    setNoteTags('');
    setAddFormOpen(false);
    p.onToast(`Added "${created.title}" to Memory Vault`);
  };

  const handleConsolidateClick = async () => {
    setConsolidating(true);
    try {
      await p.onConsolidateMemory();
    } finally {
      setConsolidating(false);
    }
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <header className="shrink-0 px-3 pt-safe pb-2 bg-obsidian/80 backdrop-blur-xl border-b border-outline-variant/40 flex items-center gap-3">
        <button onClick={p.onBack} aria-label="Back to workspace" className={btn}>
          <Icon name="arrow_back" className="text-title-md" />
        </button>
        <h1 className="font-headline text-headline-md truncate">{titles[p.page]}</h1>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto px-3.5 py-4 pb-safe flex flex-col gap-3">
        {p.page === 'project' && (
          <form
            className={card}
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim())
                p.onCreateProject(name.trim(), description.trim(), prompt, icon, override);
            }}
          >
            <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
              Project name
              <input
                className={input}
                aria-label="New project name"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
              Description
              <input
                className={input}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <div className="flex gap-2 flex-wrap">
              {['folder_open', 'terminal', 'dns', 'psychology', 'bolt', 'shield'].map((i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={'Project icon ' + i}
                  aria-pressed={icon === i}
                  onClick={() => setIcon(i)}
                  className={btn + (icon === i ? ' border-sapphire text-primary' : '')}
                >
                  <Icon name={i} className="text-title-md" />
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
              System instructions
              <textarea
                aria-label="New project system instructions"
                className={input}
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            <InferenceOverride value={override} onChange={setOverride} />
            <button
              className="min-h-[44px] rounded-md bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              type="submit"
            >
              <Icon name="folder_open" className="text-title-md" />
              Create Project
            </button>
          </form>
        )}

        {p.page === 'artifacts' && (
          <>
            <input
              type="search"
              className={input}
              aria-label="Search artifacts"
              placeholder="Search files..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <label className={btn + ' flex items-center justify-center gap-2 cursor-pointer'}>
              <Icon name="upload_file" />
              {loading ? 'Saving file…' : 'Add local file'}
              <input
                type="file"
                aria-label="Add local file"
                className="sr-only"
                disabled={loading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  setLoading(true);
                  try {
                    await p.onUpload(f);
                  } catch {
                    /* Error surfaced by the app */
                  } finally {
                    setLoading(false);
                  }
                }}
              />
            </label>
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {['all', 'image', 'doc', 'data', 'script', 'audio', 'file'].map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={
                    btn +
                    ' shrink-0 whitespace-nowrap ' +
                    (filter === f ? 'border-sapphire text-primary' : '')
                  }
                >
                  <Icon
                    name={
                      (
                        {
                          all: 'files',
                          image: 'perm_media',
                          doc: 'description',
                          data: 'table_chart',
                          script: 'terminal',
                          audio: 'graphic_eq',
                          file: 'file',
                        } as Record<string, string>
                      )[f]
                    }
                    className="text-title-md"
                  />
                  <span>{f === 'image' ? 'Media' : f[0].toUpperCase() + f.slice(1)}</span>
                </button>
              ))}
            </div>
            {preview && (
              <section className={card} aria-label="Artifact preview">
                <div className="flex justify-between items-center gap-2">
                  <h2 className="font-title break-all">{preview.filename}</h2>
                  <button
                    className={btn}
                    onClick={() => setPreview(null)}
                    aria-label="Close artifact preview"
                  >
                    <Icon name="close" />
                  </button>
                </div>
                {url && preview.type === 'audio' ? (
                  <audio controls src={url} />
                ) : url ? (
                  <img
                    src={url}
                    alt={preview.filename}
                    className="max-h-72 object-contain"
                  />
                ) : preview.previewContent ? (
                  <pre className="whitespace-pre-wrap break-words text-mono-sm font-mono max-h-72 overflow-auto">
                    {preview.previewContent}
                  </pre>
                ) : (
                  <p className="text-outline">Preview unavailable; download original.</p>
                )}
              </section>
            )}
            {p.artifacts
              .filter(
                (a) =>
                  matches(a.filename, a.project, a.subtitle) &&
                  (filter === 'all' ||
                    a.type === filter ||
                    (filter === 'image' && a.type === 'gif'))
              )
              .map((a) => (
                <article className={card} key={a.id}>
                  <button
                    className="text-left break-all font-title cursor-pointer"
                    onClick={() => setPreview(a)}
                  >
                    {a.filename}
                  </button>
                  <p className="text-mono-sm text-outline">
                    {a.type} · {a.project} · {a.subtitle}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={btn}
                      onClick={() =>
                        void downloadArtifact(a).catch(() => p.onToast('File unavailable'))
                      }
                    >
                      <Icon name="download" className="text-title-md" />
                      Download
                    </button>
                    {isTextArtifact(a) && (
                      <button className={btn} onClick={() => void reuse(a)}>
                        <Icon name="content_paste" className="text-title-md" />
                        Insert text in chat
                      </button>
                    )}
                    <button
                      className={btn}
                      onClick={() => {
                        if (preview?.id === a.id) setPreview(null);
                        p.onRemoveArtifact(a.id);
                      }}
                    >
                      <Icon name="delete" className="text-title-md" />
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            {p.artifacts.length === 0 && <p className="text-outline">No artifacts yet.</p>}
            <p className="text-outline text-body-sm">
              Local files remain on this device. Text can be inserted in a chat draft; binary files
              are not sent to models by this PWA.
            </p>
          </>
        )}

        {p.page === 'saved' && (
          <>
            <input
              className={input}
              type="search"
              placeholder="Search saved messages..."
              aria-label="Search saved messages"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className={input}
              aria-label="Filter saved collection"
              value={collection}
              onChange={(e) => setCollection(e.target.value)}
            >
              <option value="all">All collections</option>
              {Array.from(new Set(p.saved.map((s) => s.collection))).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            {p.saved
              .filter(
                (s) =>
                  (collection === 'all' || collection === s.collection) &&
                  matches(s.content, s.collection)
              )
              .map((s) => (
                <article className={card} key={s.id}>
                  <p className="text-mono-sm text-outline">
                    {s.role} · {s.createdAt}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{s.content}</p>
                  <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                    Collection
                    <input
                      aria-label="Saved collection"
                      className={input}
                      value={s.collection}
                      onChange={(e) =>
                        p.onSavedChange(
                          p.saved.map((x) =>
                            x.id === s.id ? { ...x, collection: e.target.value } : x
                          )
                        )
                      }
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button className={btn} onClick={() => p.onOpenThread(s.threadId)}>
                      <Icon name="open_in_new" className="text-title-md" />
                      Open thread
                    </button>
                    <button className={btn} onClick={() => p.onReuse(s.content)}>
                      <Icon name="content_paste" className="text-title-md" />
                      Insert in chat
                    </button>
                    <button
                      className={btn}
                      onClick={() => p.onSavedChange(p.saved.filter((x) => x.id !== s.id))}
                    >
                      <Icon name="delete" className="text-title-md" />
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            {p.saved.length === 0 && (
              <p className="text-outline">Bookmark a message in chat to save it here.</p>
            )}
          </>
        )}

        {p.page === 'memory' && (
          <>
            {/* Vault Health & Governance Controls */}
            <section className={card} aria-label="Memory Vault controls">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <h2 className="font-title text-title-sm text-on-surface">
                    Indexed Local Vault
                  </h2>
                  <p className="font-mono text-mono-sm text-outline tabular-nums">
                    {p.memories.length} / {p.memoryPrefs.maxNotes} notes · {embeddedCount} vectors
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={consolidating || p.memories.length < 2}
                    onClick={() => void handleConsolidateClick()}
                    className={`${btn} ${
                      p.memories.length < 2 ? 'opacity-50 cursor-not-allowed' : 'border-sapphire/50 text-primary'
                    }`}
                  >
                    <Icon name="refresh" className="text-body-md" />
                    <span>{consolidating ? 'Merging…' : 'Consolidate'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddFormOpen((v) => !v)}
                    className={`${btn} ${addFormOpen ? 'border-sapphire text-primary' : ''}`}
                  >
                    <Icon name={addFormOpen ? 'close' : 'add'} className="text-body-md" />
                    <span>{addFormOpen ? 'Close' : 'New Note'}</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-outline-variant/40 flex flex-col gap-1">
                <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
                  <span className="font-body text-body-md text-on-surface">
                    Enable Librarian retrieval
                  </span>
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-sapphire shrink-0"
                    checked={p.memoryPrefs.enabled}
                    onChange={(e) =>
                      p.onMemoryPrefs({ ...p.memoryPrefs, enabled: e.target.checked })
                    }
                  />
                </label>
                <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
                  <span className="font-body text-body-md text-on-surface">
                    Auto-save agent memories (dedup + Undo)
                  </span>
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-sapphire shrink-0"
                    checked={p.memoryPrefs.autoWrite}
                    onChange={(e) =>
                      p.onMemoryPrefs({ ...p.memoryPrefs, autoWrite: e.target.checked })
                    }
                  />
                </label>
                <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
                  <span className="font-body text-body-md text-on-surface">
                    Include global notes in project chats
                  </span>
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-sapphire shrink-0"
                    checked={p.memoryPrefs.includeGlobal}
                    onChange={(e) =>
                      p.onMemoryPrefs({ ...p.memoryPrefs, includeGlobal: e.target.checked })
                    }
                  />
                </label>
                <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
                  <span className="font-body text-body-md text-on-surface">
                    Semantic embeddings boost (online)
                  </span>
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-sapphire shrink-0"
                    checked={p.memoryPrefs.semanticEmbeddings}
                    onChange={(e) =>
                      p.onMemoryPrefs({
                        ...p.memoryPrefs,
                        semanticEmbeddings: e.target.checked,
                      })
                    }
                  />
                </label>
              </div>
              <p className="text-body-sm text-outline">
                Deterministic Librarian retrieves up to 5 compact notes (1,800 chars max) per turn
                using local BM25, tags, and optional Gemini embeddings. Pinned notes are exempt from
                capacity pruning.
              </p>
            </section>

            {/* Collapsible Add Atomic Note Form */}
            {addFormOpen && (
              <form className={card} onSubmit={handleAddMemory}>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                    Scope
                    <select
                      className={input}
                      aria-label="Memory scope"
                      value={scope}
                      onChange={(e) => setScope(e.target.value)}
                    >
                      <option value="global">Global</option>
                      {p.projects.map((x) => (
                        <option value={x.id} key={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                    Category
                    <select
                      className={input}
                      aria-label="Memory category"
                      value={noteCategory}
                      onChange={(e) => setNoteCategory(e.target.value as MemoryCategory)}
                    >
                      {VALID_MEMORY_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                  Title
                  <input
                    className={input}
                    aria-label="Memory title"
                    maxLength={72}
                    placeholder="Short atomic title (optional)"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                  Fact, preference, or workflow rule
                  <textarea
                    className={input}
                    aria-label="Memory entry"
                    rows={3}
                    required
                    maxLength={600}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Keep each note concise and self-contained…"
                  />
                </label>
                <label className="flex flex-col gap-1 text-body-sm text-on-surface-variant">
                  Tags (comma-separated)
                  <input
                    className={input}
                    aria-label="Memory tags"
                    placeholder="e.g. android, workflow, email"
                    value={noteTags}
                    onChange={(e) => setNoteTags(e.target.value)}
                  />
                </label>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-md bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Icon name="add" className="text-title-md" />
                  Save Note to Vault
                </button>
              </form>
            )}

            {/* Live Deterministic Librarian Search Tester */}
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <input
                  className={`${input} pl-10`}
                  type="search"
                  aria-label="Test Librarian hybrid search"
                  placeholder="Test Librarian search (keywords or concept)…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="search" className="text-body-lg" />
                </span>
              </div>

              {q.trim() && (
                <div className="px-1 flex items-center justify-between gap-2 flex-wrap font-mono text-mono-sm text-outline tabular-nums">
                  <span>
                    {searchingVault
                      ? 'Searching hybrid index…'
                      : librarianResult
                      ? `${
                          librarianResult.searchMode === 'hybrid'
                            ? 'Hybrid (BM25 + Semantic)'
                            : 'Local BM25'
                        } · ${librarianResult.matches.length} matches · ${
                          librarianResult.durationMs
                        }ms`
                      : 'Local BM25'}
                  </span>
                  {librarianResult && librarianResult.keywords.length > 0 && (
                    <span className="text-electric-blue truncate">
                      {librarianResult.keywords.join(' · ')}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Interactive Category Filter Buttons */}
            <div
              role="tablist"
              aria-label="Filter memory notes"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'preference', label: 'Preferences' },
                  { id: 'fact', label: 'Facts' },
                  { id: 'project', label: 'Projects' },
                  { id: 'workflow', label: 'Workflows' },
                  { id: 'contact', label: 'Contacts' },
                  { id: 'agent', label: 'Agent' },
                  { id: 'pinned', label: 'Pinned' },
                ] as Array<{ id: MemoryFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={memFilter === tab.id}
                  onClick={() => setMemFilter(tab.id)}
                  className={`${btn} shrink-0 whitespace-nowrap ${
                    memFilter === tab.id
                      ? 'border-sapphire text-primary bg-sapphire/15'
                      : ''
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Indexed Atomic Notes */}
            {displayedMemories.map(({ note: m, match }) => {
              const isEditing = editingId === m.id;
              const scopeName =
                p.projects.find((x) => x.id === m.projectId)?.name || 'Global';
              return (
                <article key={m.id} className={card}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-title text-title-sm text-on-surface break-words">
                        {m.title}
                      </h3>
                      <div className="mt-0.5 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-outline tabular-nums">
                        <span className="text-primary">{scopeName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{CATEGORY_LABELS[m.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{m.author === 'agent' ? 'Agent-saved' : 'Manual'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeDate(m.updatedAt)}</span>
                        {m.accessCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Used {m.accessCount}×</span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        p.onMemoryChange(
                          p.memories.map((x) =>
                            x.id === m.id ? { ...x, pinned: !x.pinned } : x
                          )
                        )
                      }
                      aria-label={m.pinned ? 'Unpin memory note' : 'Pin memory note'}
                      aria-pressed={m.pinned}
                      className={`min-w-[44px] min-h-[44px] rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${
                        m.pinned
                          ? 'border-sapphire bg-sapphire/15 text-primary'
                          : 'border-outline-variant/50 text-outline'
                      }`}
                    >
                      <Icon name="pin" className="text-body-lg" />
                    </button>
                  </div>

                  {match && (
                    <div className="font-mono text-mono-sm text-electric-blue tabular-nums">
                      Score {match.score.toFixed(2)} · BM25 {match.bm25Score.toFixed(2)}
                      {match.semanticScore !== undefined
                        ? ` · Semantic ${match.semanticScore.toFixed(2)}`
                        : ''}
                    </div>
                  )}

                  {isEditing ? (
                    <div className="flex flex-col gap-2">
                      <input
                        aria-label="Edit memory title"
                        className={input}
                        maxLength={72}
                        value={m.title}
                        onChange={(e) =>
                          p.onMemoryChange(
                            p.memories.map((x) =>
                              x.id === m.id
                                ? { ...x, title: e.target.value, updatedAt: Date.now() }
                                : x
                            )
                          )
                        }
                      />
                      <textarea
                        aria-label="Edit memory entry"
                        className={input}
                        rows={3}
                        maxLength={600}
                        value={m.text}
                        onChange={(e) =>
                          p.onMemoryChange(
                            p.memories.map((x) =>
                              x.id === m.id
                                ? {
                                    ...x,
                                    text: e.target.value,
                                    embedding: undefined,
                                    updatedAt: Date.now(),
                                  }
                                : x
                            )
                          )
                        }
                      />
                      <input
                        aria-label="Edit memory tags"
                        className={input}
                        value={m.tags.join(', ')}
                        placeholder="comma-separated tags"
                        onChange={(e) =>
                          p.onMemoryChange(
                            p.memories.map((x) =>
                              x.id === m.id
                                ? {
                                    ...x,
                                    tags: e.target.value
                                      .split(',')
                                      .map((t) => t.trim().toLowerCase())
                                      .filter(Boolean)
                                      .slice(0, 6),
                                    updatedAt: Date.now(),
                                  }
                                : x
                            )
                          )
                        }
                      />
                    </div>
                  ) : (
                    <>
                      <p className="font-body text-body-md text-on-surface-variant whitespace-pre-wrap break-words">
                        {m.text}
                      </p>
                      {m.tags.length > 0 && (
                        <p className="font-mono text-[11px] text-outline truncate">
                          {m.tags.map((t) => `#${t}`).join(' · ')}
                        </p>
                      )}
                    </>
                  )}

                  <div className="pt-2 border-t border-outline-variant/35 flex items-center justify-between gap-2 flex-wrap">
                    <label className="min-h-[44px] inline-flex items-center gap-2 text-body-sm text-on-surface-variant cursor-pointer">
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-sapphire"
                        checked={m.enabled}
                        onChange={(e) =>
                          p.onMemoryChange(
                            p.memories.map((x) =>
                              x.id === m.id ? { ...x, enabled: e.target.checked } : x
                            )
                          )
                        }
                      />
                      <span>Active</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={btn}
                        onClick={() => setEditingId(isEditing ? null : m.id)}
                      >
                        <Icon name={isEditing ? 'check' : 'edit'} className="text-body-md" />
                        <span>{isEditing ? 'Done' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        className={btn}
                        onClick={() =>
                          p.onMemoryChange(p.memories.filter((x) => x.id !== m.id))
                        }
                      >
                        <Icon name="delete" className="text-body-md" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}

            {displayedMemories.length === 0 && (
              <section className={card}>
                <p className="font-body text-body-md text-outline">
                  {q.trim()
                    ? 'No indexed memories matched that query.'
                    : 'No memories in this filter yet. Chat naturally with Aether to auto-learn durable facts, or tap New Note above.'}
                </p>
              </section>
            )}

            {/* Last Chat Turn Retrieval Inspector */}
            <section className={card} aria-label="Last chat retrieval inspector">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-title-sm text-on-surface">
                  Last Turn Librarian Trace
                </h2>
                {p.lastContext && (
                  <button
                    type="button"
                    className={btn}
                    onClick={() => setRawPromptOpen((v) => !v)}
                  >
                    {rawPromptOpen ? 'Hide prompt' : 'Raw prompt'}
                  </button>
                )}
              </div>

              {!p.lastContext ? (
                <p className="text-outline text-body-sm">
                  Send a message in chat to inspect extracted keywords, hybrid scores, and tool
                  preflight checks here.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="font-mono text-mono-sm text-outline tabular-nums">
                    {p.projects.find((x) => x.id === p.lastContext?.projectId)?.name || 'Project'} ·{' '}
                    {p.lastContext.searchMode === 'hybrid' ? 'Hybrid search' : 'Local BM25'} ·{' '}
                    {p.lastContext.matchedNotes.length} recalled · {p.lastContext.timestamp}
                  </p>
                  {p.lastContext.keywords.length > 0 && (
                    <p className="font-mono text-mono-sm text-electric-blue break-words">
                      Keywords: {p.lastContext.keywords.join(' · ')}
                    </p>
                  )}
                  {p.lastContext.matchedNotes.length > 0 && (
                    <div className="flex flex-col gap-1 pt-1 border-t border-outline-variant/35">
                      {p.lastContext.matchedNotes.map((mn) => (
                        <div
                          key={mn.id}
                          className="flex items-center justify-between gap-2 font-mono text-[12px] text-on-surface-variant tabular-nums"
                        >
                          <span className="truncate">{mn.title}</span>
                          <span className="shrink-0 text-primary">
                            {mn.score.toFixed(2)}
                            {mn.semanticScore !== undefined
                              ? ` (sem ${mn.semanticScore.toFixed(2)})`
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {p.lastContext.preflightNotes.length > 0 && (
                    <p className="font-body text-body-sm text-warning">
                      Preflight: {p.lastContext.preflightNotes.join(' · ')}
                    </p>
                  )}
                  {rawPromptOpen && (
                    <pre className="p-2.5 rounded-DEFAULT bg-surface-container-lowest/85 border border-outline-variant/50 font-mono text-mono-sm whitespace-pre-wrap break-words max-h-64 overflow-auto">
                      {p.lastContext.text || '(No system context)'}
                    </pre>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>
      <WorkspaceRail active={p.page} onSelect={p.onSelectPage} />
    </div>
  );
}
