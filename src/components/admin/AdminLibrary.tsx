import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, Search, Square, CheckSquare, X, RotateCcw } from 'lucide-react';
import { apiFetch, formatBytes, formatDate, formatGps, withPreviewToken } from '../../lib/api';
import type { Category, Collection, Photo, PhotoStatus, Project, Tag } from '../../types';

interface AdminLibraryProps {
  initialStatus?: string;
}

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All Photos' },
  { value: 'NEW', label: 'New' },
  { value: 'SELECTED', label: 'Selected' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'ARCHIVED', label: 'Archived' },
  { value: 'MISSING', label: 'Missing' },
];

const PAGE_SIZE = 120;

export function AdminLibrary({ initialStatus = '' }: AdminLibraryProps) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failedPreviewIds, setFailedPreviewIds] = useState<Record<string, boolean>>({});
  const [categories, setCategories] = useState<Category[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [facets, setFacets] = useState<{ cameras: string[]; lenses: string[]; years: string[] }>({
    cameras: [],
    lenses: [],
    years: [],
  });

  // Filters
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [cameraFilter, setCameraFilter] = useState('');
  const [lensFilter, setLensFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');

  // Selection & Inspector
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [batchTagInput, setBatchTagInput] = useState('');
  const [batchProjectId, setBatchProjectId] = useState('');
  const [batchCollectionId, setBatchCollectionId] = useState('');
  const [confirmPublishBatch, setConfirmPublishBatch] = useState<PhotoStatus | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Editable inspector draft
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCaption, setDraftCaption] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [newTagText, setNewTagText] = useState('');
  const [saving, setSaving] = useState(false);

  const gridScrollRef = useRef<HTMLDivElement>(null);

  // Debounce search input so typing stays instant without hammering server
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput), 220);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const loadMetadata = async () => {
    try {
      const [c, p, co, t] = await Promise.all([
        apiFetch<{ categories: Category[] }>('/api/categories'),
        apiFetch<{ projects: Project[] }>('/api/projects'),
        apiFetch<{ collections: Collection[] }>('/api/collections'),
        apiFetch<{ tags: Tag[] }>('/api/tags'),
      ]);
      setCategories(c.categories);
      setProjects(p.projects);
      setCollections(co.collections);
      setTags(t.tags);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load categories and filters.');
    }
  };

  const buildFilterParams = (offset = 0) => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (statusFilter) params.set('status', statusFilter);
    if (categoryFilter) params.set('categoryId', categoryFilter);
    if (projectFilter) params.set('projectId', projectFilter);
    if (cameraFilter) params.set('camera', cameraFilter);
    if (lensFilter) params.set('lens', lensFilter);
    if (yearFilter) params.set('year', yearFilter);
    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(offset));
    return params;
  };

  const loadPhotos = async (append = false) => {
    setLoading(true);
    setError(null);
    try {
      const offset = append ? photos.length : 0;
      const params = buildFilterParams(offset);
      const data = await apiFetch<{
        photos: Photo[];
        facets: { cameras: string[]; lenses: string[]; years: string[] };
        total: number;
        hasMore?: boolean;
      }>(`/api/photos?${params.toString()}`);
      setPhotos((prev) => (append ? [...prev, ...data.photos] : data.photos));
      setTotalPhotos(typeof data.total === 'number' ? data.total : data.photos.length);
      setHasMore(Boolean(data.hasMore));
      setFacets(data.facets);
      if (!append) {
        setActivePhotoId((prev) =>
          prev && data.photos.some((p) => p.id === prev) ? prev : data.photos[0]?.id ?? null
        );
        if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load photos from server.');
    } finally {
      setLoading(false);
    }
  };

  const hasActiveFilters = Boolean(
    query.trim() || statusFilter || categoryFilter || projectFilter || cameraFilter || lensFilter || yearFilter
  );

  const clearAllFilters = () => {
    setQueryInput('');
    setQuery('');
    setStatusFilter('');
    setCategoryFilter('');
    setProjectFilter('');
    setCameraFilter('');
    setLensFilter('');
    setYearFilter('');
  };

  useEffect(() => {
    loadMetadata();
  }, []);

  useEffect(() => {
    loadPhotos(false);
  }, [query, statusFilter, categoryFilter, projectFilter, cameraFilter, lensFilter, yearFilter]);

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === activePhotoId) ?? null,
    [photos, activePhotoId]
  );

  useEffect(() => {
    if (activePhoto) {
      setDraftTitle(activePhoto.title || '');
      setDraftCaption(activePhoto.caption || '');
      setDraftNotes(activePhoto.notes || '');
    }
  }, [activePhoto?.id]);

  // Keyboard navigation in Library (arrow keys to step, Space to toggle select)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || confirmPublishBatch) return;
      if (photos.length === 0) return;

      const idx = photos.findIndex((p) => p.id === activePhotoId);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = idx < 0 ? 0 : Math.min(photos.length - 1, idx + 1);
        setActivePhotoId(photos[nextIdx].id);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = idx <= 0 ? 0 : idx - 1;
        setActivePhotoId(photos[prevIdx].id);
      } else if (e.key === ' ' && activePhotoId) {
        e.preventDefault();
        setSelectedIds((prev) =>
          prev.includes(activePhotoId) ? prev.filter((id) => id !== activePhotoId) : [...prev, activePhotoId]
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photos, activePhotoId, confirmPublishBatch]);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };

  const selectAllVisible = () => {
    if (selectedIds.length === photos.length && photos.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(photos.map((p) => p.id));
    }
  };

  // Instant optimistic single-photo update without reloading the entire photo grid
  const savePhotoPatch = async (patch: Record<string, unknown>, message: string) => {
    if (!activePhoto) return;
    setSaving(true);
    try {
      const updated = await apiFetch<Photo>(`/api/photos/${encodeURIComponent(activePhoto.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (statusFilter && updated.status !== statusFilter && statusFilter !== 'MISSING') {
        // Photo moved out of current status filter
        setPhotos((prev) => {
          const remaining = prev.filter((p) => p.id !== updated.id);
          if (activePhotoId === updated.id) {
            setActivePhotoId(remaining[0]?.id ?? null);
          }
          return remaining;
        });
        setTotalPhotos((prev) => Math.max(0, prev - 1));
      } else {
        setPhotos((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
      }
      if ('collectionIds' in patch) {
        loadMetadata().catch(() => {});
      }
      notify(message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTag = async () => {
    if (!activePhoto || !newTagText.trim()) return;
    const tag = await apiFetch<Tag>('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name: newTagText.trim() }),
    });
    if (!tags.some((t) => t.id === tag.id)) setTags((prev) => [...prev, tag]);
    const nextIds = Array.from(new Set([...activePhoto.tagIds, tag.id]));
    setNewTagText('');
    await savePhotoPatch({ tagIds: nextIds }, `Added tag "${tag.name}"`);
  };

  const executeBatch = async (payload: Record<string, unknown>, label: string) => {
    if (selectedIds.length === 0) return;
    try {
      await apiFetch('/api/photos/batch', {
        method: 'POST',
        body: JSON.stringify({ photoIds: selectedIds, ...payload }),
      });
      setConfirmPublishBatch(null);
      setSelectedIds([]);
      setBatchTagInput('');
      await Promise.all([loadMetadata(), loadPhotos(false)]);
      notify(label);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Batch action failed.');
    }
  };

  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  return (
    <div className="xl:flex xl:flex-col xl:h-full xl:min-h-0 xl:overflow-hidden space-y-4 xl:space-y-3 animate-fade-rise">
      {/* Compact Sticky Top Toolbar */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#222222] pb-3.5">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-editorial text-2xl sm:text-3xl font-normal text-[#F2F2F2] whitespace-nowrap">
            Library
          </h1>
          <p className="text-xs text-[#999999] font-mono tabular-nums truncate">
            {totalPhotos} indexed {totalPhotos === 1 ? 'frame' : 'frames'}
            {photos.length < totalPhotos ? ` · showing ${photos.length}` : ''}
            {selectedIds.length > 0 ? ` · ${selectedIds.length} selected` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              loadMetadata();
              loadPhotos(false);
            }}
            className="h-9 px-3 border border-[#262626] bg-[#111111] text-xs text-[#CCCCCC] hover:text-[#F2F2F2] hover:border-[#555555] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <div className="relative flex-1 sm:w-80 2xl:w-96">
            <Search className="h-3.5 w-3.5 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search filename, title, camera, path..."
              className="w-full h-9 pl-9 pr-8 bg-[#111111] border border-[#262626] text-xs text-[#F2F2F2] placeholder:text-[#666666] focus:outline-none focus:border-[#F2F2F2]"
            />
            {queryInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQueryInput('');
                  setQuery('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#777777] hover:text-[#F2F2F2] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="shrink-0 text-xs text-[#E5A3A3] border border-[#4A2525] bg-[#1C1111] px-4 py-2.5">
          {error}
        </div>
      )}

      {toast && (
        <div className="shrink-0 text-xs text-[#F2F2F2] border border-[#404040] bg-[#161616] px-4 py-2">
          {toast}
        </div>
      )}

      {/* Batch Action Bar */}
      {selectedIds.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-2.5 border border-[#333333] bg-[#121212] px-3 py-2.5 text-xs">
          <span className="font-mono text-[#F2F2F2] mr-1 tabular-nums whitespace-nowrap">
            {selectedIds.length} selected
          </span>
          <button
            type="button"
            onClick={() => executeBatch({ action: 'SET_STATUS', status: 'SELECTED' }, `Marked ${selectedIds.length} as Selected`)}
            className="h-8 px-2.5 border border-[#333333] text-[#F2F2F2] hover:border-[#F2F2F2] cursor-pointer whitespace-nowrap"
          >
            Mark Selected
          </button>
          <button
            type="button"
            onClick={() => setConfirmPublishBatch('PUBLISHED')}
            className="h-8 px-3 bg-[#F2F2F2] text-[#0A0A0A] font-medium hover:bg-white cursor-pointer whitespace-nowrap"
          >
            Publish
          </button>
          <button
            type="button"
            onClick={() => setConfirmPublishBatch('ARCHIVED')}
            className="h-8 px-2.5 border border-[#333333] text-[#CCCCCC] hover:border-[#888888] cursor-pointer whitespace-nowrap"
          >
            Archive
          </button>
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={batchTagInput}
              onChange={(e) => setBatchTagInput(e.target.value)}
              placeholder="Add tag..."
              className="h-8 w-28 px-2 bg-[#0A0A0A] border border-[#262626] text-[#F2F2F2] focus:outline-none"
            />
            <button
              type="button"
              disabled={!batchTagInput.trim()}
              onClick={() => executeBatch({ action: 'ADD_TAG', tagName: batchTagInput.trim() }, `Tagged ${selectedIds.length} photos`)}
              className="h-8 px-2.5 border border-[#333333] text-[#CCCCCC] hover:text-[#F2F2F2] disabled:opacity-40 cursor-pointer"
            >
              Apply
            </button>
          </div>
          <div className="flex items-center gap-1">
            <select
              value={batchProjectId}
              onChange={(e) => setBatchProjectId(e.target.value)}
              className="h-8 px-2 bg-[#0A0A0A] border border-[#262626] text-[#F2F2F2] focus:outline-none max-w-[160px]"
            >
              <option value="">Assign project...</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!batchProjectId}
              onClick={() => {
                executeBatch({ action: 'ADD_TO_PROJECT', projectId: batchProjectId }, `Assigned ${selectedIds.length} photos to project`);
                setBatchProjectId('');
              }}
              className="h-8 px-2.5 border border-[#333333] text-[#CCCCCC] hover:text-[#F2F2F2] disabled:opacity-40 cursor-pointer"
            >
              Add
            </button>
          </div>
          <div className="flex items-center gap-1">
            <select
              value={batchCollectionId}
              onChange={(e) => setBatchCollectionId(e.target.value)}
              className="h-8 px-2 bg-[#0A0A0A] border border-[#262626] text-[#F2F2F2] focus:outline-none max-w-[175px]"
            >
              <option value="">Add to collection...</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!batchCollectionId}
              onClick={() => {
                const target = collections.find((c) => c.id === batchCollectionId);
                executeBatch(
                  { action: 'ADD_TO_COLLECTION', collectionId: batchCollectionId },
                  `Added ${selectedIds.length} photos to ${target?.title || 'collection'}`
                );
                setBatchCollectionId('');
              }}
              className="h-8 px-2.5 bg-[#F2F2F2] text-[#0A0A0A] font-medium hover:bg-white disabled:opacity-40 cursor-pointer"
            >
              Add
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="ml-auto text-[#999999] hover:text-[#F2F2F2] cursor-pointer whitespace-nowrap"
          >
            Clear
          </button>
        </div>
      )}

      {/* Full-Height Split-Pane 3-Column Workstation */}
      <div className="xl:flex-1 xl:min-h-0 grid grid-cols-1 xl:grid-cols-[210px_minmax(0,1fr)_350px] 2xl:grid-cols-[232px_minmax(0,1fr)_400px] gap-5 items-stretch xl:overflow-hidden">
        {/* Left: Pinned Facet Filters */}
        <aside className="xl:h-full xl:overflow-y-auto space-y-5 text-xs border-b xl:border-b-0 xl:border-r border-[#1F1F1F] pb-5 xl:pb-6 xl:pr-4">
          <div>
            <p className="text-[#8E8E8E] mb-2">Status</p>
            <div className="flex flex-wrap xl:flex-col gap-1">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`text-left px-2.5 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === opt.value
                      ? 'bg-[#1C1C1C] text-[#F2F2F2] font-medium'
                      : 'text-[#999999] hover:text-[#F2F2F2] hover:bg-[#121212]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3.5">
            <div>
              <label htmlFor="lib-cat" className="block text-[#8E8E8E] mb-1.5">Category</label>
              <select
                id="lib-cat"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full h-9 px-2 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#666666]"
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lib-proj" className="block text-[#8E8E8E] mb-1.5">Project</label>
              <select
                id="lib-proj"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="w-full h-9 px-2 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#666666]"
              >
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lib-year" className="block text-[#8E8E8E] mb-1.5">Year</label>
              <select
                id="lib-year"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full h-9 px-2 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#666666]"
              >
                <option value="">All years</option>
                {facets.years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lib-cam" className="block text-[#8E8E8E] mb-1.5">Camera</label>
              <select
                id="lib-cam"
                value={cameraFilter}
                onChange={(e) => setCameraFilter(e.target.value)}
                className="w-full h-9 px-2 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#666666]"
              >
                <option value="">
                  {facets.cameras.length > 0 ? 'All cameras' : 'No camera EXIF yet'}
                </option>
                {facets.cameras.map((cam) => (
                  <option key={cam} value={cam}>{cam}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lib-lens" className="block text-[#8E8E8E] mb-1.5">Lens</label>
              <select
                id="lib-lens"
                value={lensFilter}
                onChange={(e) => setLensFilter(e.target.value)}
                className="w-full h-9 px-2 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#666666]"
              >
                <option value="">
                  {facets.lenses.length > 0 ? 'All lenses' : 'No lens EXIF yet'}
                </option>
                {facets.lenses.map((lens) => (
                  <option key={lens} value={lens}>{lens}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="w-full h-9 border border-[#333333] text-[#F2F2F2] hover:border-[#F2F2F2] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Filters
              </button>
            )}
            <button
              type="button"
              onClick={selectAllVisible}
              className="w-full h-9 border border-[#262626] text-[#CCCCCC] hover:border-[#666666] cursor-pointer"
            >
              {selectedIds.length === photos.length && photos.length > 0 ? 'Deselect All' : 'Select All Visible'}
            </button>
          </div>
          <p className="hidden xl:block text-[11px] text-[#666666] leading-relaxed">
            Shortcuts: Arrows navigate · Space selects.
          </p>
        </aside>

        {/* Center: Independently Scrollable Thumbnail Grid */}
        <div
          ref={gridScrollRef}
          className="xl:h-full xl:overflow-y-auto xl:pr-2 space-y-4 min-h-0"
        >
          {loading && photos.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-5 min-[2000px]:grid-cols-6 gap-3.5">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div key={idx} className="border border-[#1A1A1A] bg-[#0E0E0E]">
                  <div className="aspect-[4/3] bg-[#141414] animate-pulse" />
                  <div className="p-2.5 space-y-1.5">
                    <div className="h-3 w-2/3 bg-[#181818] animate-pulse" />
                    <div className="h-2.5 w-1/2 bg-[#141414] animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : photos.length === 0 ? (
            <div className="border border-[#1F1F1F] p-16 text-center space-y-3">
              <p className="text-sm text-[#CCCCCC]">
                {hasActiveFilters
                  ? 'No photographs match the current filters.'
                  : 'No photographs indexed yet.'}
              </p>
              <p className="text-xs text-[#777777]">
                {hasActiveFilters
                  ? 'Clear active filters to inspect all indexed frames.'
                  : 'Open NAS Sync to verify the /source mount path and run an incremental scan.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-2 px-4 py-2 border border-[#333333] text-xs text-[#F2F2F2] hover:border-[#F2F2F2] cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-5 min-[2000px]:grid-cols-6 gap-3.5 pb-4">
                {photos.map((photo) => {
                  const isSelected = selectedIds.includes(photo.id);
                  const isActive = activePhotoId === photo.id;
                  const primaryProject = photo.projectIds[0] ? projectMap.get(photo.projectIds[0])?.title : null;
                  const showFallback = photo.isRaw || failedPreviewIds[photo.id];
                  return (
                    <div
                      key={photo.id}
                      className={`group border transition-colors ${
                        isActive
                          ? 'border-[#F2F2F2] bg-[#141414]'
                          : 'border-[#1F1F1F] hover:border-[#4A4A4A] bg-[#0E0E0E]'
                      }`}
                    >
                      <div
                        className="relative aspect-[4/3] bg-[#141414] overflow-hidden cursor-pointer flex items-center justify-center"
                        onClick={() => setActivePhotoId(photo.id)}
                      >
                        {showFallback ? (
                          <div className="text-center px-3">
                            <p className="font-mono text-xs text-[#CCCCCC]">{photo.format}</p>
                            <p className="mt-1 text-[10px] text-[#777777]">
                              {photo.isRaw ? 'RAW original' : 'Preview unavailable'}
                            </p>
                          </div>
                        ) : (
                          <img
                            src={withPreviewToken(photo.previewUrl, 'thumb')}
                            alt={photo.title || photo.fileName}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            onError={() =>
                              setFailedPreviewIds((prev) => ({ ...prev, [photo.id]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        )}
                        <button
                          type="button"
                          aria-label={`Select ${photo.fileName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(photo.id);
                          }}
                          className={`absolute top-2 left-2 h-7 w-7 flex items-center justify-center transition-opacity cursor-pointer ${
                            isSelected
                              ? 'bg-[#F2F2F2] text-[#0A0A0A] opacity-100'
                              : 'bg-[#0A0A0A]/75 text-[#F2F2F2] opacity-80 group-hover:opacity-100'
                          }`}
                        >
                          {isSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                        </button>
                      </div>
                      <div
                        className="p-2.5 cursor-pointer"
                        onClick={() => setActivePhotoId(photo.id)}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="font-mono text-[11px] text-[#F2F2F2] truncate">{photo.fileName}</p>
                          <span className="font-mono text-[10px] text-[#999999] shrink-0">
                            {photo.isMissing ? 'MISSING' : photo.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#777777] truncate">
                          {primaryProject || photo.title || 'Unassigned'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
              {hasMore && (
                <div className="pb-6 text-center">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => loadPhotos(true)}
                    className="px-5 py-2.5 border border-[#333333] text-xs text-[#F2F2F2] hover:border-[#F2F2F2] disabled:opacity-50 cursor-pointer"
                  >
                    {loading ? 'Loading...' : `Load More (${totalPhotos - photos.length} remaining)`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right: Pinned, Independently Scrollable Inspector */}
        <aside className="xl:h-full xl:overflow-y-auto border border-[#242424] bg-[#0E0E0E] p-4 2xl:p-5 space-y-5">
          {!activePhoto ? (
            <p className="text-xs text-[#8E8E8E] py-16 text-center">
              Select a photograph to inspect metadata and curation controls.
            </p>
          ) : (
            <>
              <div className="aspect-[4/3] bg-[#141414] overflow-hidden flex items-center justify-center">
                {activePhoto.isRaw || failedPreviewIds[activePhoto.id] ? (
                  <div className="text-center px-4">
                    <p className="font-mono text-xs text-[#CCCCCC]">{activePhoto.format}</p>
                    <p className="mt-1 text-[11px] text-[#777777]">
                      {activePhoto.isRaw ? 'RAW file preserved read-only on NAS' : 'Browser preview unavailable'}
                    </p>
                  </div>
                ) : (
                  <img
                    src={withPreviewToken(activePhoto.previewUrl, 'preview')}
                    alt={activePhoto.title || activePhoto.fileName}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={() =>
                      setFailedPreviewIds((prev) => ({ ...prev, [activePhoto.id]: true }))
                    }
                    className="h-full w-full object-contain"
                  />
                )}
              </div>

              <div className="flex items-start justify-between gap-2 border-b border-[#1F1F1F] pb-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-[#F2F2F2] truncate">{activePhoto.fileName}</p>
                  <p className="text-[11px] text-[#8E8E8E] font-mono tabular-nums mt-0.5">
                    {activePhoto.width > 0 ? `${activePhoto.width} × ${activePhoto.height} · ` : ''}
                    {formatBytes(activePhoto.fileSize)} · {activePhoto.format}
                  </p>
                </div>
                <span className="text-[10px] font-mono text-[#CCCCCC] shrink-0">
                  {activePhoto.isMissing ? 'MISSING' : activePhoto.status}
                </span>
              </div>

              {/* Status Switcher */}
              <div>
                <p className="text-[11px] text-[#8E8E8E] mb-2">Publication Status</p>
                <div className="grid grid-cols-4 gap-1">
                  {(['NEW', 'SELECTED', 'PUBLISHED', 'ARCHIVED'] as PhotoStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={saving}
                      onClick={() => savePhotoPatch({ status: st }, `${activePhoto.fileName} → ${st}`)}
                      className={`py-2 text-[10px] font-mono transition-colors cursor-pointer ${
                        activePhoto.status === st
                          ? 'bg-[#F2F2F2] text-[#0A0A0A] font-medium'
                          : 'border border-[#262626] text-[#999999] hover:text-[#F2F2F2]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Title / Caption / Notes */}
              <div className="space-y-3 text-xs">
                <div>
                  <label htmlFor="insp-title" className="block text-[#8E8E8E] mb-1">Display Title</label>
                  <input
                    id="insp-title"
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full h-9 px-2.5 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
                  />
                </div>
                <div>
                  <label htmlFor="insp-caption" className="block text-[#8E8E8E] mb-1">Public Caption</label>
                  <textarea
                    id="insp-caption"
                    rows={2}
                    value={draftCaption}
                    onChange={(e) => setDraftCaption(e.target.value)}
                    className="w-full p-2.5 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
                  />
                </div>
                <div>
                  <label htmlFor="insp-notes" className="block text-[#8E8E8E] mb-1">Private Archive Note</label>
                  <textarea
                    id="insp-notes"
                    rows={2}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    className="w-full p-2.5 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
                  />
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    savePhotoPatch(
                      { title: draftTitle, caption: draftCaption, notes: draftNotes },
                      'Saved photo metadata.'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-medium hover:bg-white cursor-pointer disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Details'}
                </button>
              </div>

              {/* Tags */}
              <div className="border-t border-[#1F1F1F] pt-4 text-xs">
                <p className="text-[#8E8E8E] mb-2">Tags</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 mb-2.5">
                  {activePhoto.tagIds.length === 0 && (
                    <span className="text-[#666666]">No tags assigned</span>
                  )}
                  {activePhoto.tagIds.map((tid) => {
                    const tag = tagMap.get(tid);
                    if (!tag) return null;
                    return (
                      <button
                        key={tid}
                        type="button"
                        onClick={() =>
                          savePhotoPatch(
                            { tagIds: activePhoto.tagIds.filter((id) => id !== tid) },
                            `Removed tag "${tag.name}"`
                          )
                        }
                        className="inline-flex items-center gap-1 text-[#CCCCCC] hover:text-[#F2F2F2] cursor-pointer"
                      >
                        <span>{tag.name}</span>
                        <X className="h-3 w-3 opacity-60" />
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTagText}
                    onChange={(e) => setNewTagText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="New tag..."
                    className="flex-1 h-8 px-2 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="h-8 px-3 border border-[#333333] text-[#F2F2F2] hover:border-[#F2F2F2] cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Collections quick toggle */}
              <div className="border-t border-[#1F1F1F] pt-4 text-xs">
                <p className="text-[#8E8E8E] mb-2">Collections</p>
                {collections.length === 0 ? (
                  <p className="text-[#666666]">No collections created yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {collections.map((col) => {
                      const inCol = activePhoto.collectionIds.includes(col.id);
                      return (
                        <label
                          key={col.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 border border-[#222222] bg-[#121212] hover:border-[#444444] transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={inCol}
                              disabled={saving}
                              onChange={() => {
                                const nextIds = inCol
                                  ? activePhoto.collectionIds.filter((id) => id !== col.id)
                                  : [...activePhoto.collectionIds, col.id];
                                savePhotoPatch(
                                  { collectionIds: nextIds },
                                  inCol
                                    ? `Removed from "${col.title}"`
                                    : `Added to "${col.title}"`
                                );
                              }}
                              className="accent-[#F2F2F2]"
                            />
                            <span className="text-[#E5E5E5] truncate">{col.title}</span>
                          </span>
                          <span className="font-mono text-[10px] text-[#777777] shrink-0">
                            {col.isPublished ? 'PUBLIC' : 'DRAFT'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* EXIF & Private NAS Fields */}
              <dl className="border-t border-[#1F1F1F] pt-4 space-y-2 text-[11px] font-mono tabular-nums pb-2">
                <div className="flex justify-between gap-4">
                  <dt className="text-[#777777]">Captured</dt>
                  <dd className="text-[#D6D6D6] text-right">{formatDate(activePhoto.dateTaken, true)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#777777]">Camera</dt>
                  <dd className="text-[#D6D6D6] text-right">{activePhoto.cameraModel || '—'}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#777777]">Lens</dt>
                  <dd className="text-[#D6D6D6] text-right">{activePhoto.lensModel || '—'}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#777777]">Exposure</dt>
                  <dd className="text-[#D6D6D6] text-right">
                    {[activePhoto.focalLength, activePhoto.aperture, activePhoto.shutterSpeed, activePhoto.iso ? `ISO ${activePhoto.iso}` : null]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#777777]">GPS (Private)</dt>
                  <dd className="text-[#D6D6D6] text-right">
                    {formatGps(activePhoto.gpsLatitude, activePhoto.gpsLongitude)}
                  </dd>
                </div>
                <div className="pt-2 border-t border-[#1A1A1A]">
                  <dt className="text-[#777777] mb-1">Original Path (Read-Only)</dt>
                  <dd className="text-[#999999] break-all leading-relaxed">{activePhoto.relativePath || '—'}</dd>
                </div>
              </dl>
            </>
          )}
        </aside>
      </div>

      {/* Confirmation Modal for Batch Publish / Archive */}
      {confirmPublishBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md border border-[#333333] bg-[#0E0E0E] p-6 space-y-5">
            <h2 className="font-editorial text-2xl text-[#F2F2F2]">
              Confirm Batch {confirmPublishBatch === 'PUBLISHED' ? 'Publish' : 'Archive'}
            </h2>
            <p className="text-sm text-[#A5A5A5] leading-relaxed">
              {confirmPublishBatch === 'PUBLISHED'
                ? `Publish ${selectedIds.length} selected photograph(s) to the public portfolio API? GPS data and original NAS paths remain strictly private.`
                : `Move ${selectedIds.length} selected photograph(s) to Archived? Public links to these photographs will immediately stop serving.`}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmPublishBatch(null)}
                className="px-4 py-2 border border-[#333333] text-xs text-[#CCCCCC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  executeBatch(
                    { action: 'SET_STATUS', status: confirmPublishBatch },
                    `Updated ${selectedIds.length} photo(s) to ${confirmPublishBatch}.`
                  )
                }
                className="px-4 py-2 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
