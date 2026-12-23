import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Search, Trash2, X } from 'lucide-react';
import { apiFetch, withPreviewToken } from '../../lib/api';
import type { Category, Collection, Photo, Project } from '../../types';

interface AdminProjectsProps {
  mode: 'projects' | 'collections';
}

const PICKER_PAGE_SIZE = 60;

export function AdminProjectsCollections({ mode }: AdminProjectsProps) {
  const isProjects = mode === 'projects';
  const [projects, setProjects] = useState<Project[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activePhotosMap, setActivePhotosMap] = useState<Map<string, Photo>>(new Map());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');

  // Visual Photo Picker modal (server-side filtered & paginated)
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQueryInput, setPickerQueryInput] = useState('');
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerStatus, setPickerStatus] = useState('');
  const [pickerPhotos, setPickerPhotos] = useState<Photo[]>([]);
  const [pickerTotal, setPickerTotal] = useState(0);
  const [pickerHasMore, setPickerHasMore] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerSelected, setPickerSelected] = useState<string[]>([]);

  // Draft fields
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [year, setYear] = useState(new Date().getFullYear());
  const [categoryId, setCategoryId] = useState('');

  // Debounce picker search
  useEffect(() => {
    const timer = window.setTimeout(() => setPickerQuery(pickerQueryInput), 220);
    return () => window.clearTimeout(timer);
  }, [pickerQueryInput]);

  // Fast metadata-only load: never downloads the whole photo library
  const loadLists = async () => {
    setLoadingList(true);
    try {
      const [catRes, prRes, coRes] = await Promise.all([
        apiFetch<{ categories: Category[] }>('/api/categories'),
        apiFetch<{ projects: Project[] }>('/api/projects'),
        apiFetch<{ collections: Collection[] }>('/api/collections'),
      ]);
      setCategories(catRes.categories);
      setProjects(prRes.projects);
      setCollections(coRes.collections);
      if (!newCategoryId && catRes.categories[0]) setNewCategoryId(catRes.categories[0].id);

      const list = isProjects ? prRes.projects : coRes.collections;
      setActiveId((prev) => (prev && list.some((i) => i.id === prev) ? prev : list[0]?.id ?? null));
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadLists();
  }, [mode]);

  const activeProject = isProjects ? projects.find((p) => p.id === activeId) ?? null : null;
  const activeCollection = !isProjects ? collections.find((c) => c.id === activeId) ?? null : null;
  const activeItem = isProjects ? activeProject : activeCollection;

  // Fetch only the photos linked to the active project/collection
  useEffect(() => {
    if (!activeItem || activeItem.photoIds.length === 0) {
      setActivePhotosMap(new Map());
      return;
    }
    let cancelled = false;
    setLoadingPhotos(true);
    const idsParam = encodeURIComponent(activeItem.photoIds.join(','));
    apiFetch<{ photos: Photo[] }>(`/api/photos?ids=${idsParam}`)
      .then((res) => {
        if (cancelled) return;
        setActivePhotosMap(new Map(res.photos.map((p) => [p.id, p])));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPhotos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, mode, activeItem?.photoIds.join(',')]);

  useEffect(() => {
    if (!activeItem) return;
    setTitle(activeItem.title);
    setSlug(activeItem.slug);
    setDescription(activeItem.description);
    if (isProjects && activeProject) {
      setLocation(activeProject.location);
      setYear(activeProject.year);
      setCategoryId(activeProject.categoryId);
    }
  }, [activeId, mode, projects.length, collections.length]);

  const loadPickerPhotos = async (append = false) => {
    setPickerLoading(true);
    try {
      const offset = append ? pickerPhotos.length : 0;
      const params = new URLSearchParams();
      if (pickerQuery.trim()) params.set('q', pickerQuery.trim());
      if (pickerStatus) params.set('status', pickerStatus);
      params.set('limit', String(PICKER_PAGE_SIZE));
      params.set('offset', String(offset));
      const res = await apiFetch<{ photos: Photo[]; total: number; hasMore?: boolean }>(
        `/api/photos?${params.toString()}`
      );
      setPickerPhotos((prev) => (append ? [...prev, ...res.photos] : res.photos));
      setPickerTotal(res.total);
      setPickerHasMore(Boolean(res.hasMore));
    } finally {
      setPickerLoading(false);
    }
  };

  useEffect(() => {
    if (!showPicker) return;
    loadPickerPhotos(false);
  }, [showPicker, pickerQuery, pickerStatus]);

  const notify = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const handleCreate = async () => {
    if (!newTitle.trim()) return;
    const endpoint = isProjects ? '/api/projects' : '/api/collections';
    const created = await apiFetch<{ id: string }>(endpoint, {
      method: 'POST',
      body: JSON.stringify(
        isProjects
          ? { title: newTitle.trim(), categoryId: newCategoryId }
          : { title: newTitle.trim() }
      ),
    });
    setNewTitle('');
    setShowCreate(false);
    await loadLists();
    setActiveId(created.id);
    notify(`Created ${isProjects ? 'project' : 'collection'}.`);
  };

  const handleSave = async () => {
    if (!activeItem) return;
    const endpoint = isProjects
      ? `/api/projects/${encodeURIComponent(activeItem.id)}`
      : `/api/collections/${encodeURIComponent(activeItem.id)}`;
    await apiFetch(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(
        isProjects
          ? { title, slug, description, location, year: Number(year), categoryId }
          : { title, slug, description }
      ),
    });
    await loadLists();
    notify('Changes saved.');
  };

  const handleTogglePublish = async () => {
    if (!activeItem) return;
    const next = !activeItem.isPublished;
    if (isProjects) {
      await apiFetch(`/api/projects/${encodeURIComponent(activeItem.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished: next }),
      });
    } else {
      await apiFetch(`/api/collections/${encodeURIComponent(activeItem.id)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ isPublished: next }),
      });
    }
    await loadLists();
    notify(next ? 'Published to public site.' : 'Unpublished from public site.');
  };

  const updateOrder = async (nextIds: string[]) => {
    if (!activeItem) return;
    if (isProjects) {
      await apiFetch(`/api/projects/${encodeURIComponent(activeItem.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ photoIds: nextIds }),
      });
    } else {
      await apiFetch(`/api/collections/${encodeURIComponent(activeItem.id)}/photos/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ photoIds: nextIds }),
      });
    }
    await loadLists();
  };

  const setCover = async (photoId: string) => {
    if (!activeItem) return;
    const endpoint = isProjects
      ? `/api/projects/${encodeURIComponent(activeItem.id)}`
      : `/api/collections/${encodeURIComponent(activeItem.id)}`;
    await apiFetch(endpoint, {
      method: 'PATCH',
      body: JSON.stringify({ coverPhotoId: photoId }),
    });
    await loadLists();
    notify('Cover photograph updated.');
  };

  const handleDelete = async () => {
    if (!activeItem) return;
    if (activeItem.isPublished) {
      notify('Unpublish before removing this record.');
      return;
    }
    const endpoint = isProjects
      ? `/api/projects/${encodeURIComponent(activeItem.id)}`
      : `/api/collections/${encodeURIComponent(activeItem.id)}`;
    await apiFetch(endpoint, { method: 'DELETE' });
    setActiveId(null);
    await loadLists();
    notify('Record removed. Original NAS files remain untouched.');
  };

  const list = isProjects ? projects : collections;
  const availablePickerIds = useMemo(() => {
    if (!activeItem) return [];
    return pickerPhotos.filter((p) => !activeItem.photoIds.includes(p.id)).map((p) => p.id);
  }, [pickerPhotos, activeItem]);

  return (
    <div className="xl:flex xl:flex-col xl:h-full xl:min-h-0 xl:overflow-hidden space-y-4 xl:space-y-3 animate-fade-rise">
      {/* Compact Header */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#222222] pb-3.5">
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <h1 className="font-editorial text-2xl sm:text-3xl font-normal text-[#F2F2F2]">
              {isProjects ? 'Projects' : 'Collections'}
            </h1>
            <span className="font-mono text-xs text-[#8E8E8E] tabular-nums">{list.length} total</span>
          </div>
          <p className="mt-0.5 text-xs text-[#8E8E8E]">
            {isProjects
              ? 'Decoupled from NAS folder names. Editing titles never modifies disk directories.'
              : 'Assemble cross-project sequences with independent cover, order, and publication state.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New {isProjects ? 'Project' : 'Collection'}
        </button>
      </div>

      {notice && (
        <p className="shrink-0 text-xs text-[#F2F2F2] border border-[#333333] bg-[#141414] px-4 py-2">
          {notice}
        </p>
      )}

      {showCreate && (
        <div className="shrink-0 flex flex-wrap items-end gap-3 border border-[#333333] bg-[#111111] p-4 text-xs">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="new-item-title" className="block text-[#8E8E8E] mb-1">Title</label>
            <input
              id="new-item-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={isProjects ? 'e.g. Autumn in Hokkaido' : 'e.g. Monochrome Studies'}
              className="w-full h-9 px-3 bg-[#0A0A0A] border border-[#262626] text-[#F2F2F2] focus:outline-none"
            />
          </div>
          {isProjects && (
            <div className="w-48">
              <label htmlFor="new-item-cat" className="block text-[#8E8E8E] mb-1">Category</label>
              <select
                id="new-item-cat"
                value={newCategoryId}
                onChange={(e) => setNewCategoryId(e.target.value)}
                className="w-full h-9 px-2 bg-[#0A0A0A] border border-[#262626] text-[#F2F2F2] focus:outline-none"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            onClick={handleCreate}
            className="h-9 px-4 bg-[#F2F2F2] text-[#0A0A0A] font-semibold cursor-pointer"
          >
            Create
          </button>
        </div>
      )}

      {/* Full-Height Split-Pane 2-Column Editor */}
      <div className="xl:flex-1 xl:min-h-0 grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] 2xl:grid-cols-[360px_minmax(0,1fr)] gap-5 items-stretch xl:overflow-hidden">
        {/* Left List (Independently Scrollable & Pinned) */}
        <div className="xl:h-full xl:overflow-y-auto border border-[#242424] divide-y divide-[#1C1C1C] bg-[#0E0E0E]">
          {loadingList && list.length === 0 ? (
            <div className="p-4 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="h-14 w-16 bg-[#161616] animate-pulse shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-3/4 bg-[#181818] animate-pulse" />
                    <div className="h-2.5 w-1/2 bg-[#141414] animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : list.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#777777]">
              No {isProjects ? 'projects' : 'collections'} yet.
            </div>
          ) : (
            list.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveId(item.id)}
                className={`w-full text-left p-3 flex items-center gap-3.5 transition-colors cursor-pointer ${
                  activeId === item.id ? 'bg-[#1A1A1A]' : 'hover:bg-[#141414]'
                }`}
              >
                <div className="h-14 w-16 shrink-0 bg-[#181818] overflow-hidden">
                  {item.coverPreviewUrl && (
                    <img
                      src={withPreviewToken(item.coverPreviewUrl, 'thumb')}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-[#F2F2F2] truncate">{item.title}</p>
                  <p className="text-[11px] font-mono text-[#8E8E8E] mt-0.5 tabular-nums">
                    {item.photoIds.length} {item.photoIds.length === 1 ? 'photo' : 'photos'} · {item.isPublished ? 'PUBLISHED' : 'DRAFT'}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Right Editor (Independently Scrollable) */}
        {activeItem ? (
          <div className="xl:h-full xl:overflow-y-auto border border-[#242424] bg-[#0E0E0E] p-5 2xl:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1F1F1F] pb-4">
              <div className="min-w-0">
                <p className="font-mono text-[11px] text-[#8E8E8E] truncate">
                  {isProjects && activeProject?.folderName
                    ? `Source folder: ${activeProject.folderName}`
                    : `Slug: ${activeItem.slug}`}
                </p>
                <h2 className="font-editorial text-2xl text-[#F2F2F2] mt-1">{activeItem.title}</h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleTogglePublish}
                  className={`px-4 py-2 text-xs font-medium cursor-pointer ${
                    activeItem.isPublished
                      ? 'border border-[#444444] text-[#F2F2F2] hover:border-[#F2F2F2]'
                      : 'bg-[#F2F2F2] text-[#0A0A0A] hover:bg-white'
                  }`}
                >
                  {activeItem.isPublished ? 'Unpublish' : 'Publish'}
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  aria-label="Delete record"
                  className="h-9 w-9 flex items-center justify-center border border-[#262626] text-[#999999] hover:text-[#E5A3A3] hover:border-[#4A2525] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-4 text-xs">
              <div>
                <label htmlFor="edit-title" className="block text-[#8E8E8E] mb-1">Display Title</label>
                <input
                  id="edit-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-9 px-3 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
                />
              </div>
              <div>
                <label htmlFor="edit-slug" className="block text-[#8E8E8E] mb-1">URL Slug</label>
                <input
                  id="edit-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full h-9 px-3 bg-[#141414] border border-[#262626] font-mono text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
                />
              </div>

              {isProjects && (
                <>
                  <div>
                    <label htmlFor="edit-cat" className="block text-[#8E8E8E] mb-1">Category</label>
                    <select
                      id="edit-cat"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full h-9 px-2 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="edit-loc" className="block text-[#8E8E8E] mb-1">Location</label>
                      <input
                        id="edit-loc"
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        className="w-full h-9 px-3 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-year" className="block text-[#8E8E8E] mb-1">Year</label>
                      <input
                        id="edit-year"
                        type="number"
                        value={year}
                        onChange={(e) => setYear(Number(e.target.value))}
                        className="w-full h-9 px-3 bg-[#141414] border border-[#262626] font-mono text-[#F2F2F2] tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="sm:col-span-2 2xl:col-span-4">
                <label htmlFor="edit-desc" className="block text-[#8E8E8E] mb-1">Description</label>
                <textarea
                  id="edit-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-3 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white cursor-pointer"
            >
              Save Changes
            </button>

            {/* Photo Sequencing */}
            <div className="border-t border-[#1F1F1F] pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xs font-medium text-[#F2F2F2]">
                  Sequence ({activeItem.photoIds.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setPickerSelected([]);
                    setPickerQueryInput('');
                    setPickerQuery('');
                    setPickerStatus('');
                    setShowPicker(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-medium hover:bg-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Pick Photos from Library
                </button>
              </div>

              <div className="divide-y divide-[#1A1A1A] border border-[#1F1F1F]">
                {loadingPhotos && activePhotosMap.size === 0 ? (
                  <p className="p-6 text-xs text-[#777777] text-center">Loading sequence thumbnails...</p>
                ) : activeItem.photoIds.length === 0 ? (
                  <p className="p-6 text-xs text-[#777777] text-center">No photographs linked yet.</p>
                ) : (
                  activeItem.photoIds.map((pid, idx) => {
                    const photo = activePhotosMap.get(pid);
                    if (!photo) return null;
                    const isCover = activeItem.coverPhotoId === pid;
                    return (
                      <div key={pid} className="p-3 flex items-center gap-3.5 text-xs hover:bg-[#121212]">
                        <span className="font-mono text-[11px] text-[#777777] w-6 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <img
                          src={withPreviewToken(photo.previewUrl, 'thumb')}
                          alt={photo.fileName}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          className="h-12 w-16 object-cover bg-[#141414] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[#F2F2F2] truncate">{photo.title || photo.fileName}</p>
                          <p className="font-mono text-[10px] text-[#8E8E8E] truncate">
                            {photo.fileName} · {photo.status}
                            {photo.cameraModel ? ` · ${photo.cameraModel}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCover(pid)}
                          className={`px-2.5 py-1 text-[10px] font-mono cursor-pointer shrink-0 ${
                            isCover
                              ? 'bg-[#F2F2F2] text-[#0A0A0A]'
                              : 'border border-[#262626] text-[#999999] hover:text-[#F2F2F2]'
                          }`}
                        >
                          {isCover ? 'COVER' : 'Set Cover'}
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const next = [...activeItem.photoIds];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              updateOrder(next);
                            }}
                            className="h-7 w-7 flex items-center justify-center border border-[#262626] text-[#999999] disabled:opacity-30 cursor-pointer"
                            aria-label="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeItem.photoIds.length - 1}
                            onClick={() => {
                              const next = [...activeItem.photoIds];
                              [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                              updateOrder(next);
                            }}
                            className="h-7 w-7 flex items-center justify-center border border-[#262626] text-[#999999] disabled:opacity-30 cursor-pointer"
                            aria-label="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateOrder(activeItem.photoIds.filter((id) => id !== pid))}
                            className="h-7 w-7 flex items-center justify-center border border-[#262626] text-[#999999] hover:text-[#E5A3A3] cursor-pointer"
                            aria-label="Remove from sequence"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="border border-[#1F1F1F] bg-[#0E0E0E] flex items-center justify-center p-16 text-xs text-[#777777]">
            Select a {isProjects ? 'project' : 'collection'} on the left to edit details and sequence.
          </div>
        )}
      </div>

      {/* Visual Thumbnail Multi-Select Picker Modal (Server-Side Filtered & Paginated) */}
      {showPicker && activeItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Pick photos from Library"
        >
          <div className="flex max-h-[90vh] w-full max-w-[1440px] flex-col border border-[#333333] bg-[#0C0C0C]">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#222222] px-6 py-4">
              <div>
                <h2 className="font-editorial text-2xl text-[#F2F2F2]">
                  Add Photos to {activeItem.title}
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E8E]">
                  {pickerTotal} matching frame(s) in library. Click thumbnails to multi-select.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                className="flex h-9 w-9 items-center justify-center text-[#999999] hover:text-[#F2F2F2] cursor-pointer"
                aria-label="Close picker"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center gap-3 border-b border-[#1E1E1E] px-6 py-3 text-xs">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="h-3.5 w-3.5 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerQueryInput}
                  onChange={(e) => setPickerQueryInput(e.target.value)}
                  placeholder="Filter by title, filename, camera..."
                  className="w-full h-9 pl-9 pr-3 bg-[#141414] border border-[#262626] text-[#F2F2F2] placeholder:text-[#666666] focus:outline-none focus:border-[#F2F2F2]"
                />
              </div>
              <select
                value={pickerStatus}
                onChange={(e) => setPickerStatus(e.target.value)}
                className="h-9 px-3 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none"
              >
                <option value="">All statuses</option>
                <option value="PUBLISHED">Published</option>
                <option value="SELECTED">Selected</option>
                <option value="NEW">New</option>
                <option value="ARCHIVED">Archived</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  const allSelected =
                    availablePickerIds.length > 0 &&
                    availablePickerIds.every((id) => pickerSelected.includes(id));
                  setPickerSelected(allSelected ? [] : availablePickerIds);
                }}
                className="h-9 px-3 border border-[#2A2A2A] text-[#CCCCCC] hover:text-[#F2F2F2] cursor-pointer whitespace-nowrap"
              >
                Select All Loaded
              </button>
            </div>

            {/* Thumbnail Grid */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {pickerLoading && pickerPhotos.length === 0 ? (
                <p className="py-12 text-center text-xs text-[#8E8E8E]">Loading library thumbnails...</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3.5">
                    {pickerPhotos.map((photo) => {
                      const alreadyIn = activeItem.photoIds.includes(photo.id);
                      const checked = pickerSelected.includes(photo.id);
                      return (
                        <button
                          key={photo.id}
                          type="button"
                          disabled={alreadyIn}
                          onClick={() =>
                            setPickerSelected((prev) =>
                              prev.includes(photo.id)
                                ? prev.filter((id) => id !== photo.id)
                                : [...prev, photo.id]
                            )
                          }
                          className={`group text-left border transition-colors ${
                            alreadyIn
                              ? 'border-[#1C1C1C] opacity-40 cursor-not-allowed'
                              : checked
                                ? 'border-[#F2F2F2] bg-[#181818] cursor-pointer'
                                : 'border-[#222222] hover:border-[#666666] cursor-pointer'
                          }`}
                        >
                          <div className="relative aspect-[4/3] bg-[#141414] overflow-hidden">
                            <img
                              src={withPreviewToken(photo.previewUrl, 'thumb')}
                              alt={photo.title || photo.fileName}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                            {checked && (
                              <div className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center bg-[#F2F2F2] text-[#0A0A0A]">
                                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                              </div>
                            )}
                            {alreadyIn && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/55 font-mono text-[10px] tracking-[0.06em] text-[#E5E5E5]">
                                ADDED
                              </div>
                            )}
                          </div>
                          <div className="p-2.5">
                            <p className="text-xs text-[#F2F2F2] truncate">
                              {photo.title || photo.fileName}
                            </p>
                            <p className="mt-0.5 font-mono text-[10px] text-[#8E8E8E] truncate">
                              {photo.fileName} · {photo.status}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {pickerHasMore && (
                    <div className="text-center">
                      <button
                        type="button"
                        disabled={pickerLoading}
                        onClick={() => loadPickerPhotos(true)}
                        className="px-5 py-2 border border-[#333333] text-xs text-[#F2F2F2] hover:border-[#F2F2F2] disabled:opacity-50 cursor-pointer"
                      >
                        {pickerLoading ? 'Loading...' : `Load More (${pickerTotal - pickerPhotos.length} remaining)`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-[#222222] px-6 py-4 text-xs">
              <span className="font-mono text-[#999999] tabular-nums">
                {pickerSelected.length} selected
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowPicker(false)}
                  className="px-4 py-2 border border-[#333333] text-[#CCCCCC] hover:text-[#F2F2F2] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={pickerSelected.length === 0}
                  onClick={async () => {
                    const nextIds = [...activeItem.photoIds, ...pickerSelected];
                    await updateOrder(nextIds);
                    setShowPicker(false);
                    notify(`Added ${pickerSelected.length} photo(s) to "${activeItem.title}".`);
                    setPickerSelected([]);
                  }}
                  className="px-5 py-2 bg-[#F2F2F2] text-[#0A0A0A] font-semibold hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  Add Selected ({pickerSelected.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
