import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * EditableContentProvider – adapter-driven content editing context.
 *
 * Wraps a content region (page, module, section) and provides:
 * - Read: blocks fetched via persistenceAdapter.fetchBlocks(scope)
 * - Stage: local edits held in a dirty map (no network until saveAll)
 * - Flush: single upsert of all dirty blocks via persistenceAdapter.upsertBlocks
 * - Clear: remove a saved override via persistenceAdapter.deleteBlock
 *
 * If no provider wraps a component, useEditableContent/useEditableBlock
 * return the fallback – graceful degradation by design.
 *
 * @param {Object} props
 * @param {Object} props.scope – opaque scope object passed to the persistence adapter
 *   (e.g. { pageSlug: 'X' } for Engage, { projectId, moduleId } for Learn)
 * @param {string} props.scopeLabel – human-readable label shown in the EditorTray
 * @param {import('../core/types').AuthAdapter} props.authAdapter
 * @param {import('../core/types').PersistenceAdapter} props.persistenceAdapter
 * @param {import('../core/types').StorageAdapter} [props.storageAdapter]
 * @param {React.ReactNode} props.children
 */

const EditableContentContext = createContext(null);

const STALE_MS = 5 * 60 * 1000; // 5 minutes

// Text nobody has saved yet is held in this tab (sessionStorage) until it is saved or thrown away, so a reload, the
// back button or a followed link costs a writer nothing (0.11.0, 14 December 2026). It goes when the tab closes.
function readStash(key) {
  try { return (key && JSON.parse(sessionStorage.getItem(key))) || {}; } catch { return {}; }
}
function writeStash(key, blockKey, entry) {
  if (!key) return;
  try {
    const all = readStash(key);
    if (entry) all[blockKey] = entry; else delete all[blockKey];
    if (Object.keys(all).length) sessionStorage.setItem(key, JSON.stringify(all)); else sessionStorage.removeItem(key);
  } catch { /* a full or blocked store leaves the tab as it was */ }
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function EditableContentProvider({
  scope,
  scopeLabel,
  authAdapter,
  persistenceAdapter,
  storageAdapter,
  children,
}) {
  const [saved, setSaved] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setEditing] = useState(false);
  const [dirty, setDirty] = useState({});
  const [lastError, setLastError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [openDrafts, setOpenDrafts] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [restoredCount, setRestoredCount] = useState(0);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const draftsRef = useRef({});
  const restoredRef = useRef(null);
  const fetchedAtRef = useRef(0);
  const scopeKeyRef = useRef(null);

  // Live register of the editable blocks currently mounted under this
  // provider. Without it the tray can see the scope and the staged
  // count but has no way to know whether the page carries a single
  // editable field, so its empty state has to guess. On a site where
  // most routes carry no instrumented text, that guess reads as a
  // broken editor: the tray says "look for the pencil" on a page that
  // has no pencil to find. Each primitive registers on mount through
  // useEditableContent and drops out on unmount.
  //
  // Keys are refcounted because a wrapper component may read the same
  // block twice (once to decide how to render, once inside the shared
  // primitive it delegates to), and both reads are legitimate.
  const registryRef = useRef(new Map());
  const [registryVersion, setRegistryVersion] = useState(0);

  const registerBlock = useCallback((key, type) => {
    const reg = registryRef.current;
    const existing = reg.get(key);
    if (existing) existing.count += 1;
    else reg.set(key, { type, count: 1 });
    setRegistryVersion((v) => v + 1);

    return () => {
      const entry = reg.get(key);
      if (!entry) return;
      entry.count -= 1;
      if (entry.count <= 0) reg.delete(key);
      setRegistryVersion((v) => v + 1);
    };
  }, []);

  const registeredBlocks = useMemo(
    () => Array.from(registryRef.current.entries())
      .map(([key, entry]) => ({ key, type: entry.type }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    [registryVersion],
  );

  // Stable scope key for dependency tracking
  const scopeKey = JSON.stringify(scope);

  // Fetch blocks on mount and when scope changes
  useEffect(() => {
    if (!scope) return;
    // Reset on scope change
    if (scopeKeyRef.current !== scopeKey) {
      scopeKeyRef.current = scopeKey;
      setDirty({});
      setLastError(null);
      setConflicts([]);
      setRestoredCount(0);
      setOpenDrafts([]);
      draftsRef.current = {};
      restoredRef.current = null;
    }

    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const blocks = await persistenceAdapter.fetchBlocks(scope);
        if (!cancelled) {
          setSaved(blocks || {});
          fetchedAtRef.current = Date.now();
        }
      } catch {
        if (!cancelled) {
          setSaved({});
          setLastError('The saved text of this page could not be read. Reload the page before you write.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();

    return () => { cancelled = true; };
  }, [scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refetch if data is stale on window focus
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - fetchedAtRef.current > STALE_MS && scope) {
        persistenceAdapter.fetchBlocks(scope).then((blocks) => {
          setSaved(blocks || {});
          fetchedAtRef.current = Date.now();
        }).catch(() => {});
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const user = authAdapter.getUser();
  const canEdit = !!(user && authAdapter.canEdit());

  const who = user?.id || user?.email;
  const stashKey = who ? `wysiwyg:${scopeKey}:${who}` : null;

  // Bring back what this tab was holding for this person on this page.
  useEffect(() => {
    if (!stashKey || !canEdit || isLoading || restoredRef.current === stashKey) return;
    restoredRef.current = stashKey;
    const held = Object.fromEntries(Object.entries(readStash(stashKey)).filter(([k, e]) => !same(e?.value, saved[k]?.value)));
    const n = Object.keys(held).length;
    if (!n) return;
    setDirty((d) => ({ ...held, ...d }));
    setRestoredCount(n);
  }, [stashKey, canEdit, isLoading, saved]);

  // An editor still open counts as unsaved work.
  const holdDraft = useCallback((key, type, value) => {
    const entry = { type, value };
    draftsRef.current[key] = entry;
    setOpenDrafts((k) => (k.includes(key) ? k : [...k, key]));
    writeStash(stashKey, key, entry);
  }, [stashKey]);

  const forgetDraft = useCallback((key) => {
    delete draftsRef.current[key];
    setOpenDrafts((k) => (k.includes(key) ? k.filter((x) => x !== key) : k));
  }, []);

  const pendingCount = useMemo(() => new Set([...Object.keys(dirty), ...openDrafts]).size, [dirty, openDrafts]);

  useEffect(() => {
    if (!pendingCount) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pendingCount]);

  const saveAll = useCallback(async () => {
    const mine = { ...dirty, ...draftsRef.current };
    if (Object.keys(mine).length === 0) return;
    setIsSaving(true);
    setLastError(null);
    try {
      // Two people can hold the same page open. A passage somebody else saved after this one was opened is left alone,
      // and the writer is asked which text to keep.
      const now = await persistenceAdapter.fetchBlocks(scope);
      const clash = Object.keys(mine).filter((k) => now?.[k]
        && !same(now[k].value, saved[k]?.value) && !same(now[k].value, mine[k].value));
      const send = Object.fromEntries(Object.entries(mine).filter(([k]) => !clash.includes(k)));
      if (Object.keys(send).length) await persistenceAdapter.upsertBlocks(scope, user?.email, send);
      setSaved((prev) => ({ ...prev, ...send }));
      for (const [k, entry] of Object.entries(send)) {
        if (draftsRef.current[k] === entry) forgetDraft(k);
        if (!draftsRef.current[k]) writeStash(stashKey, k, null);
      }
      // What was written while the save was on its way stays unsaved.
      setDirty((d) => Object.fromEntries(Object.entries(d).filter(([k, e]) => !(k in send) || (dirty[k] !== e))));
      setConflicts(clash.map((k) => ({ key: k, theirs: now[k] })));
    } catch (err) {
      setLastError(err.message || String(err));
    } finally {
      setIsSaving(false);
    }
  }, [dirty, saved, scope, user?.email, persistenceAdapter, stashKey, forgetDraft]);

  // keep 'both' puts the writer's text under the other person's; keep 'mine' replaces it. Either way nothing is
  // published until the next save.
  const resolveConflicts = useCallback((keep) => {
    const mine = { ...dirty, ...draftsRef.current };
    const next = {};
    const base = {};
    for (const { key, theirs } of conflicts) {
      const m = mine[key];
      if (!m) continue;
      base[key] = theirs;
      const texts = typeof m.value === 'string' && typeof theirs.value === 'string';
      next[key] = keep === 'both' && texts ? { ...m, value: `${theirs.value.trimEnd()}\n\n${m.value}` } : m;
      forgetDraft(key);
      writeStash(stashKey, key, next[key]);
    }
    setSaved((s) => ({ ...s, ...base }));
    setDirty((d) => ({ ...d, ...next }));
    setConflicts([]);
    setEditorEpoch((n) => n + 1);
  }, [conflicts, dirty, stashKey, forgetDraft]);

  const clearOverride = useCallback(async (key) => {
    try {
      await persistenceAdapter.deleteBlock(scope, key);
      setSaved((prev) => {
        const { [key]: _gone, ...rest } = prev;
        return rest;
      });
      writeStash(stashKey, key, null);
      // Also drop from dirty if staged
      setDirty((d) => {
        const { [key]: _gone, ...rest } = d;
        return rest;
      });
    } catch (err) {
      setLastError(err.message || String(err));
    }
  }, [scope, persistenceAdapter, stashKey]);

  const value = useMemo(() => ({
    scope,
    scopeLabel: scopeLabel || JSON.stringify(scope),
    canEdit,
    isEditing: canEdit && isEditing,
    setEditing,
    isLoading,
    saved,
    dirty,
    lastError,
    dirtyCount: pendingCount,
    openDrafts,
    conflicts,
    resolveConflicts,
    restoredCount,
    editorEpoch,
    storageAdapter: storageAdapter || null,

    registerBlock,
    registeredBlocks,
    registeredCount: registeredBlocks.length,

    stageBlock: (key, type, value) => {
      const entry = { type, value };
      forgetDraft(key);
      setDirty((d) => ({ ...d, [key]: entry }));
      writeStash(stashKey, key, entry);
    },
    holdDraft,
    releaseDraft: (key) => {
      forgetDraft(key);
      writeStash(stashKey, key, dirty[key] || null);
    },

    dropStaged: (key) => {
      forgetDraft(key);
      writeStash(stashKey, key, null);
      setDirty((d) => {
        const { [key]: _gone, ...rest } = d;
        return rest;
      });
    },

    clearOverride,
    saveAll,
    isSaving,
  }), [scope, scopeLabel, canEdit, isEditing, isLoading, saved, dirty, lastError, isSaving, storageAdapter, saveAll, clearOverride, registerBlock, registeredBlocks,
    pendingCount, openDrafts, conflicts, resolveConflicts, restoredCount, editorEpoch, holdDraft, forgetDraft, stashKey]);

  return (
    <EditableContentContext.Provider value={value}>
      {children}
    </EditableContentContext.Provider>
  );
}

/**
 * useEditableContent – read a single block with fallback.
 * Returns the saved/staged override if one exists, otherwise the fallback.
 */
export function useEditableContent(blockKey, fallback, type = 'text') {
  const ctx = useContext(EditableContentContext);

  // Announce this block to the provider for as long as it is mounted,
  // so the tray can report what the page actually offers. The effect
  // runs unconditionally to keep hook order stable; the guards live
  // inside it, since a component may render without a provider or
  // without a key.
  const registerBlock = ctx?.registerBlock;
  useEffect(() => {
    if (!registerBlock || !blockKey) return undefined;
    return registerBlock(blockKey, type);
  }, [registerBlock, blockKey, type]);

  if (!ctx || !blockKey) return { value: fallback, isEditing: false, canEdit: false };

  const staged = ctx.dirty[blockKey];
  if (staged) return { value: staged.value, isEditing: ctx.isEditing, canEdit: ctx.canEdit, isDirty: true, type };

  const savedEntry = ctx.saved[blockKey];
  if (savedEntry) return { value: savedEntry.value, isEditing: ctx.isEditing, canEdit: ctx.canEdit, isDirty: false, type };

  return { value: fallback, isEditing: ctx.isEditing, canEdit: ctx.canEdit, isDirty: false, type };
}

/**
 * useEditableBlock – read + write mutators for a single block.
 */
export function useEditableBlock(blockKey, fallback, type = 'text') {
  const ctx = useContext(EditableContentContext);
  const read = useEditableContent(blockKey, fallback, type);

  const setValue = useCallback((next) => {
    if (!ctx || !blockKey) return;
    ctx.stageBlock(blockKey, type, next);
  }, [ctx, blockKey, type]);

  const drop = useCallback(() => {
    if (!ctx || !blockKey) return;
    ctx.dropStaged(blockKey);
  }, [ctx, blockKey]);

  const clear = useCallback(() => {
    if (!ctx || !blockKey) return;
    ctx.clearOverride(blockKey);
  }, [ctx, blockKey]);

  const hold = useCallback((next) => {
    if (!ctx || !blockKey) return;
    ctx.holdDraft(blockKey, type, next);
  }, [ctx, blockKey, type]);

  const release = useCallback(() => {
    if (!ctx || !blockKey) return;
    ctx.releaseDraft(blockKey);
  }, [ctx, blockKey]);

  return { ...read, setValue, drop, clear, hold, release };
}

/**
 * useEditorTray – access full context for the EditorTray component.
 */
export function useEditorTray() {
  return useContext(EditableContentContext);
}

export { EditableContentContext };
