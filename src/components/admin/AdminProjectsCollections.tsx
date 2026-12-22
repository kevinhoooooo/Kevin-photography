import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Search, Trash2, X } from 'lucide-react';
import { apiFetch, withPreviewToken } from '../../lib/api';
import type { Category, Collection, Photo, Project } from '../../types';

interface AdminProjectsProps {
  mode: 'projects' | 'collections';
}

export function AdminProjectsCollections({ mode }: AdminProjectsProps) {
  const isProjects = mode === 'projects';
  const [projects, setProjects] = useState<Project[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');

  // Visual Photo Picker modal
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerStatus, setPickerStatus] = useState('');
  const [pickerSelected, setPickerSelected] = useState<string[]>([]);

  // Draft fields
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [year, setYear] = useState(new Date().getFullYear());
  const [categoryId, setCategoryId] = useState('');

  const loadAll = async () => {
    const [catRes, phRes, prRes, coRes] = await Promise.all([
      apiFetch<{ categories: Category[] }>('/api/categories'),
      apiFetch<{ photos: Photo[] }>('/api/photos'),
      apiFetch<{ projects: Project[] }>('/api/projects'),
      apiFetch<{ collections: Collection[] }>('/api/collections'),
    ]);
    setCategories(catRes.categories);
    setPhotos(phRes.photos);
    setProjects(prRes.projects);
    setCollections(coRes.collections);
    if (!newCategoryId && catRes.categories[0]) setNewCategoryId(catRes.categories[0].id);

    const list = isProjects ? prRes.projects : coRes.collections;
    setActiveId((prev) => (prev && list.some((i) => i.id === prev) ? prev : list[0]?.id ?? null));
  };

  useEffect(() => {
    loadAll();
  }, [mode]);

  const activeProject = isProjects ? projects.find((p) => p.id === activeId) ?? null : null;
  const activeCollection = !isProjects ? collections.find((c) => c.id === activeId) ?? null : null;
  const activeItem = isProjects ? activeProject : activeCollection;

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

  const notify = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  const photoMap = new Map(photos.map((p) => [p.id, p]));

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
    await loadAll();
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
    await loadAll();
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
    await loadAll();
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
    await loadAll();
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
    await loadAll();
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
    await loadAll();
    notify('Record removed. Original NAS files remain untouched.');
  };

  const list = isProjects ? projects : collections;
  const availableToAdd = activeItem
    ? photos.filter((p) => !activeItem.photoIds.includes(p.id))
    : [];

  return (
    <div className="space-y-6 animate-fade-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-5">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">
            {isProjects ? 'Projects' : 'Collections'}
          </h1>
          <p className="mt-1 text-xs text-[#999999]">
            {isProjects
              ? 'Decoupled from NAS folder names. Editing titles never modifies disk directories.'
              : 'Assemble cross-project sequences with independent cover, order, and publication state.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New {isProjects ? 'Project' : 'Collection'}
        </button>
      </div>

      {notice && (
        <p className="text-xs text-[#F2F2F2] border border-[#333333] bg-[#141414] px-4 py-2.5">
          {notice}
        </p>
      )}

      {showCreate && (
        <div className="flex flex-wrap items-end gap-3 border border-[#333333] bg-[#111111] p-4 text-xs">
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 border border-[#262626] divide-y divide-[#1F1F1F] bg-[#0E0E0E]">
          {list.map((item) => {
            const cover = item.coverPhotoId ? photoMap.get(item.coverPhotoId) : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveId(item.id)}
                className={`w-full text-left p-3.5 flex items-center gap-3.5 transition-colors cursor-pointer ${
                  activeId === item.id ? 'bg-[#1A1A1A]' : 'hover:bg-[#141414]'
                }`}
              >
                <div className="h-14 w-16 shrink-0 bg-[#181818] overflow-hidden">
                  {cover && (
                    <img
                      src={withPreviewToken(cover.previewUrl)}
                      alt={item.title}
                      referrerPolicy="no-referrer"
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
            );
          })}
        </div>

        {/* Right Editor */}
        {activeItem && (
          <div className="lg:col-span-8 border border-[#262626] bg-[#0E0E0E] p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1F1F1F] pb-4">
              <div>
                <p className="font-mono text-[11px] text-[#8E8E8E]">
                  {isProjects && activeProject?.folderName
                    ? `Source folder: ${activeProject.folderName}`
                    : `Slug: ${activeItem.slug}`}
                </p>
                <h2 className="font-editorial text-2xl text-[#F2F2F2] mt-1">{activeItem.title}</h2>
              </div>
              <div className="flex items-center gap-2">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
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

              <div className="sm:col-span-2">
                <label htmlFor="edit-desc" className="block text-[#8E8E8E] mb-1">Description</label>
                <textarea
                  id="edit-desc"
                  rows={3}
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
            <div className="border-t border-[#1F1F1F] pt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xs font-medium text-[#F2F2F2]">
                  Sequence ({activeItem.photoIds.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setPickerSelected([]);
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
                {activeItem.photoIds.length === 0 ? (
                  <p className="p-6 text-xs text-[#777777] text-center">No photographs linked yet.</p>
                ) : (
                  activeItem.photoIds.map((pid, idx) => {
                    const photo = photoMap.get(pid);
                    if (!photo) return null;
                    const isCover = activeItem.coverPhotoId === pid;
                    return (
                      <div key={pid} className="p-3 flex items-center gap-3.5 text-xs">
                        <span className="font-mono text-[11px] text-[#777777] w-6 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <img
                          src={withPreviewToken(photo.previewUrl)}
                          alt={photo.fileName}
                          referrerPolicy="no-referrer"
                          className="h-12 w-16 object-cover bg-[#141414] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[#F2F2F2] truncate">{photo.title || photo.fileName}</p>
                          <p className="font-mono text-[10px] text-[#8E8E8E]">
                            {photo.fileName} · {photo.status}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCover(pid)}
                          className={`px-2.5 py-1 text-[10px] font-mono cursor-pointer ${
                            isCover
                              ? 'bg-[#F2F2F2] text-[#0A0A0A]'
                              : 'border border-[#262626] text-[#999999] hover:text-[#F2F2F2]'
                          }`}
                        >
                          {isCover ? 'COVER' : 'Set Cover'}
                        </button>
                        <div className="flex items-center gap-1">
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
        )}
      </div>

      {/* Visual Thumbnail Multi-Select Picker Modal */}
      {showPicker && activeItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Pick photos from Library"
        >
          <div className="flex max-h-[88vh] w-full max-w-5xl flex-col border border-[#333333] bg-[#0C0C0C]">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#222222] px-6 py-4">
              <div>
                <h2 className="font-editorial text-2xl text-[#F2F2F2]">
                  Add Photos to {activeItem.title}
                </h2>
                <p className="mt-0.5 text-xs text-[#8E8E8E]">
                  Click thumbnails to select multiple frames at once. Already included items are dimmed.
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
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-3.5 w-3.5 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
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
                  const visibleIds = availableToAdd
                    .filter((p) => {
                      const q = pickerQuery.trim().toLowerCase();
                      const matchQ =
                        !q ||
                        p.fileName.toLowerCase().includes(q) ||
                        (p.title || '').toLowerCase().includes(q) ||
                        (p.cameraModel || '').toLowerCase().includes(q);
                      const matchSt = !pickerStatus || p.status === pickerStatus;
                      return matchQ && matchSt;
                    })
                    .map((p) => p.id);
                  setPickerSelected(
                    visibleIds.length > 0 && visibleIds.every((id) => pickerSelected.includes(id))
                      ? []
                      : visibleIds
                  );
                }}
                className="h-9 px-3 border border-[#2A2A2A] text-[#CCCCCC] hover:text-[#F2F2F2] cursor-pointer whitespace-nowrap"
              >
                Select All Available
              </button>
            </div>

            {/* Thumbnail Grid */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {photos
                  .filter((p) => {
                    const q = pickerQuery.trim().toLowerCase();
                    const matchQ =
                      !q ||
                      p.fileName.toLowerCase().includes(q) ||
                      (p.title || '').toLowerCase().includes(q) ||
                      (p.cameraModel || '').toLowerCase().includes(q);
                    const matchSt = !pickerStatus || p.status === pickerStatus;
                    return matchQ && matchSt;
                  })
                  .map((photo) => {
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
                            src={withPreviewToken(photo.previewUrl)}
                            alt={photo.title || photo.fileName}
                            referrerPolicy="no-referrer"
                            loading="lazy"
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

