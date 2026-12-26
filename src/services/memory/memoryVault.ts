import { apiFetch } from '../apiFetch';
import type {
  MemoryCategory,
  MemoryPreferences,
  MemoryWriteReceipt,
  VaultMemoryNote,
} from '../../types';

const DB_NAME = 'aether_memory_vault_db';
const DB_VERSION = 1;
const STORE_NAME = 'notes';

export const DEFAULT_MEMORY_PREFS: MemoryPreferences = {
  enabled: true,
  includeGlobal: true,
  autoWrite: true,
  semanticEmbeddings: false,
  maxNotes: 80,
};

export const VALID_MEMORY_CATEGORIES: MemoryCategory[] = [
  'preference',
  'fact',
  'project',
  'workflow',
  'contact',
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'been', 'were',
  'will', 'would', 'could', 'should', 'about', 'into', 'over', 'after', 'before',
  'your', 'their', 'them', 'then', 'than', 'when', 'where', 'what', 'which',
  'while', 'just', 'like', 'also', 'very', 'some', 'more', 'most', 'only', 'such',
  'here', 'there', 'they', 'user', 'prefers', 'always', 'never', 'need', 'want',
]);

export function normalizeMemoryPrefs(raw: Partial<MemoryPreferences> | null | undefined): MemoryPreferences {
  return {
    enabled: raw?.enabled ?? DEFAULT_MEMORY_PREFS.enabled,
    includeGlobal: raw?.includeGlobal ?? DEFAULT_MEMORY_PREFS.includeGlobal,
    autoWrite: raw?.autoWrite ?? DEFAULT_MEMORY_PREFS.autoWrite,
    semanticEmbeddings: raw?.semanticEmbeddings ?? DEFAULT_MEMORY_PREFS.semanticEmbeddings,
    maxNotes:
      typeof raw?.maxNotes === 'number' && raw.maxNotes >= 20 && raw.maxNotes <= 200
        ? Math.round(raw.maxNotes)
        : DEFAULT_MEMORY_PREFS.maxNotes,
  };
}

export function deriveTagsFromText(text: string, existingTags: string[] = []): string[] {
  const tokens = (text.toLowerCase().match(/[\p{L}\p{N}][-\p{L}\p{N}_]{2,}/gu) ?? [])
    .filter((w) => !STOP_WORDS.has(w))
    .slice(0, 14);
  const merged = new Set<string>();
  for (const t of existingTags) {
    const clean = t.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (clean.length >= 2) merged.add(clean);
  }
  for (const w of tokens) {
    if (merged.size >= 6) break;
    merged.add(w);
  }
  return Array.from(merged).slice(0, 6);
}

export function deriveTitleFromText(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Untitled note';
  const firstClause = cleaned.split(/[.!?\n;]/)[0]?.trim() || cleaned;
  return firstClause.length > 54 ? `${firstClause.slice(0, 51).trim()}…` : firstClause;
}

export function normalizeMemoryNote(raw: Partial<VaultMemoryNote> & { text?: string }): VaultMemoryNote {
  const now = Date.now();
  const text = (raw.text ?? '').trim().slice(0, 2400);
  const title = (raw.title ?? '').trim().slice(0, 72) || deriveTitleFromText(text);
  const category: MemoryCategory =
    raw.category && VALID_MEMORY_CATEGORIES.includes(raw.category) ? raw.category : 'fact';
  const tags = deriveTagsFromText(`${title} ${text}`, Array.isArray(raw.tags) ? raw.tags : []);
  const createdAt = typeof raw.createdAt === 'number' && raw.createdAt > 0 ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'number' && raw.updatedAt > 0 ? raw.updatedAt : createdAt;
  const lastAccessedAt =
    typeof raw.lastAccessedAt === 'number' && raw.lastAccessedAt > 0 ? raw.lastAccessedAt : updatedAt;

  return {
    id: raw.id || crypto.randomUUID(),
    projectId: raw.projectId === undefined ? null : raw.projectId,
    title,
    text,
    category,
    tags,
    author: raw.author === 'agent' ? 'agent' : 'user',
    pinned: Boolean(raw.pinned),
    enabled: raw.enabled !== false,
    confidence:
      typeof raw.confidence === 'number' && raw.confidence >= 0 && raw.confidence <= 1
        ? raw.confidence
        : raw.author === 'agent'
        ? 0.85
        : 1,
    accessCount: typeof raw.accessCount === 'number' && raw.accessCount >= 0 ? raw.accessCount : 0,
    createdAt,
    updatedAt,
    lastAccessedAt,
    ...(Array.isArray(raw.embedding) && raw.embedding.length > 0
      ? { embedding: raw.embedding, embeddingModel: raw.embeddingModel || 'gemini-embedding-2' }
      : {}),
  };
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('projectId', 'projectId', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadVaultMemories(
  legacyEntries: Array<Partial<VaultMemoryNote>> = []
): Promise<VaultMemoryNote[]> {
  const db = await openVaultDb();
  let stored: VaultMemoryNote[] = [];

  if (db) {
    stored = await new Promise<VaultMemoryNote[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          resolve(rows.map((r) => normalizeMemoryNote(r)));
        };
        req.onerror = () => resolve([]);
        tx.oncomplete = () => db.close();
        tx.onabort = () => db.close();
      } catch {
        db.close();
        resolve([]);
      }
    });
  }

  // Migrate any legacy localStorage entries that aren't in IndexedDB yet
  const byId = new Map<string, VaultMemoryNote>();
  for (const note of stored) {
    if (note.text.trim()) byId.set(note.id, note);
  }
  let migrated = false;
  for (const raw of legacyEntries) {
    if (!raw?.text?.trim()) continue;
    const normalized = normalizeMemoryNote(raw);
    if (!byId.has(normalized.id)) {
      byId.set(normalized.id, normalized);
      migrated = true;
    }
  }

  const all = Array.from(byId.values()).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  if (migrated && all.length > 0) {
    await saveVaultMemories(all);
  }

  return all;
}

export async function saveVaultMemories(notes: VaultMemoryNote[]): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const note of notes) {
        store.put(normalizeMemoryNote(note));
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function putVaultNote(note: VaultMemoryNote): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(normalizeMemoryNote(note));
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function deleteVaultNote(id: string): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function requestTextEmbeddings(
  texts: string[],
  signal?: AbortSignal
): Promise<{ model: string; embeddings: number[][] } | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const cleaned = texts.map((t) => t.trim().slice(0, 1500)).filter(Boolean).slice(0, 8);
  if (cleaned.length === 0) return null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3200);
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const res = await apiFetch('/api/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: cleaned }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { model?: string; embeddings?: number[][] };
    if (!Array.isArray(data.embeddings) || data.embeddings.length === 0) return null;
    return {
      model: data.model || 'gemini-embedding-2',
      embeddings: data.embeddings,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

export function cosineSimilarity(a?: number[], b?: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function stemToken(token: string): string {
  if (token.length > 5 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && token.endsWith('ed')) return token.slice(0, -2);
  if (token.length > 4 && token.endsWith('es')) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

export function lexicalSimilarity(a: string, b: string): number {
  const tokensA = new Set(
    (a.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((w) => !STOP_WORDS.has(w))
      .map(stemToken)
  );
  const tokensB = new Set(
    (b.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((w) => !STOP_WORDS.has(w))
      .map(stemToken)
  );
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const w of tokensA) {
    if (tokensB.has(w)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

const TRIVIAL_PATTERNS = [
  /^(hi|hello|hey|thanks|thank you|ok|okay|sure|got it|cool|great|nice)\b/i,
  /^user (said|asked|greeted|thanked)\b/i,
];

export function isTrivialMemoryCandidate(title: string, body: string): boolean {
  const cleanBody = body.replace(/\s+/g, ' ').trim();
  if (cleanBody.length < 14) return true;
  if (TRIVIAL_PATTERNS.some((re) => re.test(cleanBody))) return true;
  const meaningfulWords = (cleanBody.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(
    (w) => !STOP_WORDS.has(w)
  );
  if (meaningfulWords.length < 3 && title.trim().length < 6) return true;
  return false;
}

function enforceVaultCapacity(notes: VaultMemoryNote[], maxNotes: number): {
  kept: VaultMemoryNote[];
  prunedCount: number;
} {
  const pinned = notes.filter((n) => n.pinned || n.author === 'user' || !n.enabled);
  const unpinned = notes.filter((n) => !n.pinned && n.author === 'agent' && n.enabled);
  if (unpinned.length <= maxNotes) {
    return { kept: notes, prunedCount: 0 };
  }

  // Retain highest-utility unpinned notes: manual user notes and frequently/recently accessed notes rank higher
  const now = Date.now();
  const scored = unpinned.map((note) => {
    const ageDays = Math.max(0, (now - note.lastAccessedAt) / (1000 * 60 * 60 * 24));
    const recencyScore = Math.exp(-ageDays / 30);
    const usageScore = Math.min(2.5, Math.log1p(note.accessCount));
    const authorBonus = note.author === 'user' ? 1.5 : 0;
    return { note, utility: authorBonus + usageScore + recencyScore };
  });

  scored.sort((a, b) => b.utility - a.utility);
  const retainedUnpinned = scored.slice(0, maxNotes).map((s) => s.note);
  const kept = [...pinned, ...retainedUnpinned].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  return { kept, prunedCount: unpinned.length - retainedUnpinned.length };
}

export interface AgentMemoryCandidate {
  title: string;
  body: string;
  category: MemoryCategory;
  tags: string[];
  projectId: string | null;
}

export async function upsertAgentMemoryNote(
  candidate: AgentMemoryCandidate,
  existingNotes: VaultMemoryNote[],
  prefs: MemoryPreferences
): Promise<{ notes: VaultMemoryNote[]; receipt: MemoryWriteReceipt | null }> {
  if (!prefs.enabled || !prefs.autoWrite) return { notes: existingNotes, receipt: null };
  const cleanBody = candidate.body.replace(/\s+/g, ' ').trim().slice(0, 600);
  const cleanTitle = (candidate.title || '').replace(/\s+/g, ' ').trim().slice(0, 72) || deriveTitleFromText(cleanBody);

  if (isTrivialMemoryCandidate(cleanTitle, cleanBody)) {
    return { notes: existingNotes, receipt: null };
  }

  let candidateEmbedding: number[] | undefined;
  let embeddingModel: string | undefined;
  if (prefs.semanticEmbeddings) {
    const embedRes = await requestTextEmbeddings([`${cleanTitle}. ${cleanBody}`]);
    if (embedRes?.embeddings[0]) {
      candidateEmbedding = embedRes.embeddings[0];
      embeddingModel = embedRes.model;
    }
  }

  const normalizedTitle = cleanTitle.toLowerCase();
  let bestMatch: { note: VaultMemoryNote; score: number } | null = null;

  for (const existing of existingNotes) {
    if (existing.projectId !== candidate.projectId) continue;
    const exactTitle = existing.title.trim().toLowerCase() === normalizedTitle;
    const lexSim = lexicalSimilarity(`${cleanTitle} ${cleanBody}`, `${existing.title} ${existing.text}`);
    const semSim =
      candidateEmbedding && existing.embedding && embeddingModel === existing.embeddingModel
        ? cosineSimilarity(candidateEmbedding, existing.embedding)
        : 0;
    const combined = exactTitle ? 1 : Math.max(lexSim, semSim);
    const isDuplicate = exactTitle || lexSim >= 0.62 || semSim >= 0.84;
    if (isDuplicate && (!bestMatch || combined > bestMatch.score)) {
      bestMatch = { note: existing, score: combined };
    }
  }

  const now = Date.now();
  let nextNotes: VaultMemoryNote[];
  let receipt: MemoryWriteReceipt;

  if (bestMatch) {
    const prev = bestMatch.note;
    if (prev.pinned || prev.author === 'user' || !prev.enabled) return { notes: existingNotes, receipt: null };
    // Skip redundant write if content is practically identical
    if (prev.text.trim().toLowerCase() === cleanBody.toLowerCase()) {
      return { notes: existingNotes, receipt: null };
    }
    const mergedTags = deriveTagsFromText(
      `${cleanTitle} ${cleanBody}`,
      [...prev.tags, ...candidate.tags]
    );
    const mergedText =
      cleanBody.length >= prev.text.length * 0.75
        ? cleanBody
        : `${prev.text.trim()} ${cleanBody}`.slice(0, 600);

    const updatedNote: VaultMemoryNote = {
      ...prev,
      title: cleanTitle || prev.title,
      text: mergedText,
      category: candidate.category || prev.category,
      tags: mergedTags,
      updatedAt: now,
      lastAccessedAt: now,
      ...(candidateEmbedding ? { embedding: candidateEmbedding, embeddingModel } : {}),
    };

    nextNotes = existingNotes.map((n) => (n.id === prev.id ? updatedNote : n));
    receipt = {
      id: `mw-${now}-${Math.random().toString(36).slice(2, 6)}`,
      action: 'merged',
      noteId: prev.id,
      title: updatedNote.title,
      bodyPreview: updatedNote.text.slice(0, 120),
      category: updatedNote.category,
      previousSnapshot: { ...prev },
      undone: false,
    };
  } else {
    const newNote = normalizeMemoryNote({
      id: crypto.randomUUID(),
      projectId: candidate.projectId,
      title: cleanTitle,
      text: cleanBody,
      category: candidate.category,
      tags: deriveTagsFromText(`${cleanTitle} ${cleanBody}`, candidate.tags),
      author: 'agent',
      pinned: false,
      enabled: true,
      confidence: 0.88,
      accessCount: 1,
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: now,
      embedding: candidateEmbedding,
      embeddingModel,
    });

    const capped = enforceVaultCapacity([newNote, ...existingNotes], prefs.maxNotes);
    nextNotes = capped.kept;
    receipt = {
      id: `mw-${now}-${Math.random().toString(36).slice(2, 6)}`,
      action: 'created',
      noteId: newNote.id,
      title: newNote.title,
      bodyPreview: newNote.text.slice(0, 120),
      category: newNote.category,
      previousSnapshot: null,
      undone: false,
    };
  }

  await saveVaultMemories(nextNotes);
  return { notes: nextNotes, receipt };
}

export async function revertMemoryWriteReceipt(
  receipt: MemoryWriteReceipt,
  currentNotes: VaultMemoryNote[]
): Promise<VaultMemoryNote[]> {
  let nextNotes: VaultMemoryNote[];
  if (receipt.action === 'created') {
    nextNotes = currentNotes.filter((n) => n.id !== receipt.noteId);
    await deleteVaultNote(receipt.noteId);
  } else if (receipt.previousSnapshot) {
    const exists = currentNotes.some((n) => n.id === receipt.noteId);
    nextNotes = exists
      ? currentNotes.map((n) => (n.id === receipt.noteId ? receipt.previousSnapshot! : n))
      : [receipt.previousSnapshot, ...currentNotes];
    await putVaultNote(receipt.previousSnapshot);
  } else {
    nextNotes = currentNotes;
  }
  return nextNotes;
}

export async function consolidateVaultMemories(
  notes: VaultMemoryNote[],
  maxNotes: number
): Promise<{ notes: VaultMemoryNote[]; mergedCount: number; prunedCount: number }> {
  const ordered = [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  const survivors: VaultMemoryNote[] = [];
  let mergedCount = 0;

  for (const candidate of ordered) {
    const matchIdx = survivors.findIndex((existing) => {
      if (existing.projectId !== candidate.projectId || existing.pinned || candidate.pinned || existing.author === 'user' || candidate.author === 'user' || !existing.enabled || !candidate.enabled) return false;
      if (existing.title.trim().toLowerCase() === candidate.title.trim().toLowerCase()) return true;
      const lex = lexicalSimilarity(
        `${existing.title} ${existing.text}`,
        `${candidate.title} ${candidate.text}`
      );
      if (lex >= 0.62) return true;
      if (existing.embedding && candidate.embedding && existing.embeddingModel === candidate.embeddingModel) {
        return cosineSimilarity(existing.embedding, candidate.embedding) >= 0.85;
      }
      return false;
    });

    if (matchIdx >= 0) {
      const target = survivors[matchIdx];
      const mergedTags = deriveTagsFromText(
        `${target.title} ${target.text} ${candidate.text}`,
        [...target.tags, ...candidate.tags]
      );
      survivors[matchIdx] = {
        ...target,
        pinned: target.pinned || candidate.pinned,
        tags: mergedTags,
        accessCount: target.accessCount + candidate.accessCount,
        text:
          candidate.text.length > target.text.length && !target.text.includes(candidate.text)
            ? candidate.text
            : target.text,
        updatedAt: Math.max(target.updatedAt, candidate.updatedAt),
        lastAccessedAt: Math.max(target.lastAccessedAt, candidate.lastAccessedAt),
      };
      mergedCount++;
    } else {
      survivors.push(candidate);
    }
  }

  const { kept, prunedCount } = enforceVaultCapacity(survivors, maxNotes);
  await saveVaultMemories(kept);
  return { notes: kept, mergedCount, prunedCount };
}

export function bumpAccessedMemories(
  notes: VaultMemoryNote[],
  accessedIds: string[]
): VaultMemoryNote[] {
  if (accessedIds.length === 0) return notes;
  const set = new Set(accessedIds);
  const now = Date.now();
  return notes.map((n) =>
    set.has(n.id)
      ? { ...n, accessCount: n.accessCount + 1, lastAccessedAt: now }
      : n
  );
}
