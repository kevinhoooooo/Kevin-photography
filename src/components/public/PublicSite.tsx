import { useEffect, useState } from 'react';
import { ChevronRight, Menu, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { Category, PublicCollection, PublicHomeResponse, PublicPhoto, PublicProject } from '../../types';
import { JustifiedMosaic } from '../shared/JustifiedMosaic';
import { Lightbox } from '../shared/Lightbox';
import { SafeImage } from '../shared/SafeImage';

export type PublicRoute =
  | { view: 'home' }
  | { view: 'works'; category?: string }
  | { view: 'project'; slug: string }
  | { view: 'collections' }
  | { view: 'collection'; slug: string };

interface PublicSiteProps {
  route: PublicRoute;
  onNavigate: (route: PublicRoute) => void;
  onOpenAdmin: () => void;
}

export function PublicSite({ route, onNavigate, onOpenAdmin }: PublicSiteProps) {
  const [home, setHome] = useState<PublicHomeResponse | null>(null);
  const [works, setWorks] = useState<PublicProject[]>([]);
  const [workCategories, setWorkCategories] = useState<Category[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>(route.view === 'works' ? route.category || 'all' : 'all');
  const [collections, setCollections] = useState<PublicCollection[]>([]);
  const [activeProject, setActiveProject] = useState<PublicProject | null>(null);
  const [activeCollection, setActiveCollection] = useState<PublicCollection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const [lightboxState, setLightboxState] = useState<{ photos: PublicPhoto[]; index: number } | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setMobileMenuOpen(false);
  }, [route]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    const loadHome = async () => {
      try {
        const data = await apiFetch<PublicHomeResponse>('/api/public/home');
        if (!active) return;
        setHome(data);
        if (data.config.seoTitle) document.title = data.config.seoTitle;
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load portfolio.');
      }
    };
    loadHome();
    return () => {
      active = false;
    };
  }, [route.view]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const run = async () => {
      try {
        if (route.view === 'home') {
          if (!home) {
            const data = await apiFetch<PublicHomeResponse>('/api/public/home');
            if (active) setHome(data);
          }
        } else if (route.view === 'works') {
          const cat = activeCategory || 'all';
          const data = await apiFetch<{ categories: Category[]; projects: PublicProject[] }>(
            `/api/public/projects?category=${encodeURIComponent(cat)}`
          );
          if (!active) return;
          setWorkCategories(data.categories);
          setWorks(data.projects);
        } else if (route.view === 'project') {
          const proj = await apiFetch<PublicProject>(`/api/public/projects/${encodeURIComponent(route.slug)}`);
          if (active) setActiveProject(proj);
        } else if (route.view === 'collections') {
          const data = await apiFetch<{ collections: PublicCollection[] }>('/api/public/collections');
          if (active) setCollections(data.collections);
        } else if (route.view === 'collection') {
          const col = await apiFetch<PublicCollection>(`/api/public/collections/${encodeURIComponent(route.slug)}`);
          if (active) setActiveCollection(col);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load content.');
      } finally {
        if (active) setLoading(false);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [route, activeCategory]);

  const navItems: Array<{ label: string; target: PublicRoute; active: boolean }> = [
    { label: 'Home', target: { view: 'home' }, active: route.view === 'home' },
    { label: 'Works', target: { view: 'works' }, active: route.view === 'works' || route.view === 'project' },
    { label: 'Collections', target: { view: 'collections' }, active: route.view === 'collections' || route.view === 'collection' },
  ];

  const isHomeHero = route.view === 'home' && !scrolled && !mobileMenuOpen;
  const openLightbox = (photos: PublicPhoto[], index: number) => {
    setLightboxState({ photos, index });
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F2F2F2] flex flex-col">
      {/* Floating Header — completely transparent over Home Hero, solid frosted obsidian on scroll / subpages */}
      <header
        className={`fixed inset-x-0 top-0 z-40 h-16 transition-colors duration-300 ${
          isHomeHero
            ? 'bg-gradient-to-b from-black/55 via-black/20 to-transparent'
            : 'bg-[#0A0A0A]/90 backdrop-blur-md border-b border-[#1E1E1E]'
        }`}
      >
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-8 px-6 lg:px-12">
          {/* Zone 1: Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate({ view: 'home' })}
            className="text-sm font-semibold tracking-[0.14em] text-[#F2F2F2] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
          >
            {home?.config.siteTitle || 'KEVIN / PHOTOGRAPHY'}
          </button>

          {/* Zone 2: Clean nav links without bottom line */}
          <nav className="hidden md:flex items-center gap-8">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.target)}
                className={`text-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  item.active
                    ? 'text-[#F2F2F2] font-medium'
                    : isHomeHero
                      ? 'text-[#E0E0E0]/75 hover:text-[#F2F2F2]'
                      : 'text-[#999999] hover:text-[#F2F2F2]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Admin action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenAdmin}
              className={`hidden md:inline-flex items-center px-4 py-2 text-xs font-medium tracking-[0.04em] text-[#F2F2F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                isHomeHero
                  ? 'border-white/30 bg-black/20 hover:bg-black/40 hover:border-white/70'
                  : 'border-[#333333] hover:border-[#F2F2F2]'
              }`}
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation"
              className="md:hidden flex h-10 w-10 items-center justify-center text-[#F2F2F2] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#0A0A0A]/98 backdrop-blur-md border-b border-[#262626] px-6 py-5 flex flex-col gap-4">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.target)}
                className={`text-left text-base py-1 cursor-pointer ${
                  item.active ? 'text-[#F2F2F2] font-medium' : 'text-[#999999]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-3 border-t border-[#262626]">
              <button
                type="button"
                onClick={onOpenAdmin}
                className="w-full py-2.5 text-sm text-[#F2F2F2] border border-[#333333] cursor-pointer"
              >
                Admin CMS
              </button>
            </div>
          </div>
        )}
      </header>

      <main className={`flex-1 ${route.view === 'home' ? '' : 'pt-16'}`}>
        {error && (
          <div className="mx-auto max-w-[1440px] px-6 lg:px-12 py-12">
            <p className="text-sm text-[#B8B8B8] border border-[#262626] p-6">{error}</p>
          </div>
        )}

        {/* HOME */}
        {route.view === 'home' && home && (
          <div className="animate-fade-rise">
            {/* Full-bleed Hero reaching the very top of the viewport */}
            <section className="relative h-[92vh] min-h-[600px] w-full flex items-end overflow-hidden border-b border-[#1E1E1E]">
              {home.config.heroPhoto && (
                <img
                  src={home.config.heroPhoto.imageUrl}
                  alt={home.config.heroPhoto.title || home.config.siteTitle}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0A] via-[#0A0A0A]/30 to-black/35" />

              <div className="relative z-10 mx-auto w-full max-w-[1440px] px-6 lg:px-12 pb-16 pt-32">
                <div className="max-w-2xl">
                  <h1 className="font-editorial text-[clamp(2.8rem,5.8vw,4.9rem)] leading-[1.03] font-normal tracking-[-0.02em] text-[#F2F2F2]">
                    {home.config.heroTitle}
                  </h1>
                  <p className="mt-5 text-sm sm:text-base text-[#D6D6D6] leading-relaxed max-w-xl">
                    {home.config.heroSubtitle}
                  </p>
                </div>
              </div>
            </section>

            {/* Featured Works — Clean, unified 3-column grid matching Selected Collections */}
            <section className="mx-auto max-w-[1440px] px-6 lg:px-12 py-24">
              <div className="flex items-end justify-between border-b border-[#262626] pb-6 mb-12 gap-6">
                <div>
                  <h2 className="font-editorial text-3xl sm:text-4xl font-normal tracking-[-0.01em] text-[#F2F2F2]">
                    Featured Works
                  </h2>
                  <p className="mt-2 text-sm text-[#999999]">
                    Published series curated from the private archive.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'works' })}
                  className="text-xs tracking-[0.08em] text-[#F2F2F2] hover:text-[#999999] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View all projects
                </button>
              </div>

              {home.featuredProjects.length === 0 ? (
                <p className="text-sm text-[#999999] py-16">No projects have been published yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                  {home.featuredProjects.map((project) => (
                    <article
                      key={project.id}
                      onClick={() => onNavigate({ view: 'project', slug: project.slug })}
                      className="group cursor-pointer flex flex-col"
                    >
                      <SafeImage
                        src={project.coverPhoto?.imageUrl}
                        alt={project.title}
                        aspectRatio={4 / 3}
                        imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                      />
                      <div className="mt-4 flex items-baseline justify-between gap-4">
                        <h3 className="font-editorial text-2xl font-normal text-[#F2F2F2] group-hover:opacity-80 transition-opacity">
                          {project.title}
                        </h3>
                        <span className="font-mono text-xs text-[#999999] tabular-nums shrink-0">
                          {project.year}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-[#999999]">
                        <span>{project.categoryName}</span>
                        {project.location && (
                          <>
                            <span className="mx-2" aria-hidden="true">·</span>
                            <span>{project.location}</span>
                          </>
                        )}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Selected Collections */}
            {home.featuredCollections.length > 0 && (
              <section className="border-t border-[#1E1E1E] mx-auto max-w-[1440px] px-6 lg:px-12 py-24">
                <div className="flex items-end justify-between border-b border-[#262626] pb-6 mb-12 gap-6">
                  <div>
                    <h2 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">
                      Selected Collections
                    </h2>
                    <p className="mt-2 text-sm text-[#999999]">
                      Cross-project sequences grouped by tone, atmosphere, and form.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'collections' })}
                    className="text-xs tracking-[0.08em] text-[#F2F2F2] hover:text-[#999999] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Browse collections
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                  {home.featuredCollections.map((col) => (
                    <article
                      key={col.id}
                      onClick={() => onNavigate({ view: 'collection', slug: col.slug })}
                      className="group cursor-pointer flex flex-col"
                    >
                      <SafeImage
                        src={col.coverPhoto?.imageUrl}
                        alt={col.title}
                        aspectRatio={4 / 3}
                        imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                      />
                      <div className="mt-4 flex items-baseline justify-between gap-4">
                        <h3 className="font-editorial text-2xl font-normal text-[#F2F2F2] group-hover:opacity-80 transition-opacity">
                          {col.title}
                        </h3>
                        <span className="font-mono text-xs text-[#999999] tabular-nums shrink-0">
                          {col.photoCount} {col.photoCount === 1 ? 'plate' : 'plates'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-[#999999] leading-relaxed line-clamp-2">
                        {col.description}
                      </p>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* WORKS */}
        {route.view === 'works' && (
          <section className="mx-auto max-w-[1440px] px-6 lg:px-12 py-16 animate-fade-rise">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#262626] pb-8 mb-12">
              <div>
                <h1 className="font-editorial text-4xl sm:text-5xl font-normal text-[#F2F2F2]">Works</h1>
                <p className="mt-2 text-sm text-[#999999]">
                  Selected published series arranged by category.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`px-3.5 py-2 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeCategory === 'all'
                      ? 'bg-[#F2F2F2] text-[#0A0A0A] font-medium'
                      : 'text-[#999999] hover:text-[#F2F2F2] border border-[#262626]'
                  }`}
                >
                  All
                </button>
                {workCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.slug)}
                    className={`px-3.5 py-2 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeCategory === cat.slug
                        ? 'bg-[#F2F2F2] text-[#0A0A0A] font-medium'
                        : 'text-[#999999] hover:text-[#F2F2F2] border border-[#262626]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="aspect-[4/3] bg-[#141414] animate-pulse" />
                ))}
              </div>
            ) : works.length === 0 ? (
              <p className="text-sm text-[#999999] py-20">No published projects in this category.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                {works.map((project) => (
                  <article
                    key={project.id}
                    onClick={() => onNavigate({ view: 'project', slug: project.slug })}
                    className="group cursor-pointer flex flex-col"
                  >
                    <SafeImage
                      src={project.coverPhoto?.imageUrl}
                      alt={project.title}
                      aspectRatio={4 / 3}
                      imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                    />
                    <div className="mt-4 flex items-baseline justify-between gap-4">
                      <h2 className="font-editorial text-2xl font-normal text-[#F2F2F2] group-hover:opacity-80 transition-opacity">
                        {project.title}
                      </h2>
                      <span className="font-mono text-xs text-[#999999] tabular-nums shrink-0">
                        {project.year}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-[#999999]">
                      {project.categoryName}
                      {project.location ? ` · ${project.location}` : ''}
                      {` · ${project.photoCount} ${project.photoCount === 1 ? 'plate' : 'plates'}`}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* PROJECT DETAIL — Reference tight darkroom mosaic layout */}
        {route.view === 'project' && activeProject && (
          <article className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-10 py-10 sm:py-14 animate-fade-rise">
            <header className="text-center max-w-2xl mx-auto mb-10 space-y-3">
              <div className="flex items-center justify-center gap-1.5 text-lg sm:text-2xl tracking-[-0.01em]">
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'works' })}
                  className="text-[#8E8E8E] hover:text-[#F2F2F2] transition-colors cursor-pointer"
                >
                  Works
                </button>
                <ChevronRight className="h-4 w-4 text-[#666666]" />
                <h1 className="font-medium text-[#F2F2F2]">{activeProject.title}</h1>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#999999]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveCategory(activeProject.categorySlug);
                    onNavigate({ view: 'works', category: activeProject.categorySlug });
                  }}
                  className="text-[#CCCCCC] hover:text-[#F2F2F2] underline-offset-4 hover:underline transition-colors cursor-pointer"
                >
                  {activeProject.categoryName}
                </button>
                {activeProject.location && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeProject.location}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{activeProject.year}</span>
              </div>

              {activeProject.description && (
                <p className="text-xs sm:text-sm text-[#999999] leading-relaxed pt-1">
                  {activeProject.description}
                </p>
              )}
            </header>

            {activeProject.photos.length === 0 ? (
              <p className="text-sm text-[#999999] py-20 text-center">No published photographs in this project yet.</p>
            ) : (
              <JustifiedMosaic
                photos={activeProject.photos}
                onSelect={(idx) => openLightbox(activeProject.photos, idx)}
                gap={10}
                targetRowHeight={380}
              />
            )}
          </article>
        )}

        {/* COLLECTIONS */}
        {route.view === 'collections' && (
          <section className="mx-auto max-w-[1440px] px-6 lg:px-12 py-16 animate-fade-rise">
            <div className="border-b border-[#262626] pb-8 mb-14">
              <h1 className="font-editorial text-4xl sm:text-5xl font-normal text-[#F2F2F2]">Collections</h1>
              <p className="mt-2 text-sm text-[#999999]">
                Curated cross-project selections assembled independently from archive folders.
              </p>
            </div>
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="aspect-[4/3] bg-[#141414] animate-pulse" />
                ))}
              </div>
            ) : collections.length === 0 ? (
              <p className="text-sm text-[#999999] py-20">No published collections yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                {collections.map((col) => (
                  <article
                    key={col.id}
                    onClick={() => onNavigate({ view: 'collection', slug: col.slug })}
                    className="group cursor-pointer flex flex-col"
                  >
                    <SafeImage
                      src={col.coverPhoto?.imageUrl}
                      alt={col.title}
                      aspectRatio={4 / 3}
                      imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                    />
                    <div className="mt-4 flex items-baseline justify-between gap-4">
                      <h2 className="font-editorial text-2xl font-normal text-[#F2F2F2] group-hover:opacity-80 transition-opacity">
                        {col.title}
                      </h2>
                      <span className="font-mono text-xs text-[#999999] tabular-nums shrink-0">
                        {col.photoCount} {col.photoCount === 1 ? 'plate' : 'plates'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-[#999999] leading-relaxed">{col.description}</p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* COLLECTION DETAIL — Reference tight darkroom mosaic layout */}
        {route.view === 'collection' && activeCollection && (
          <section className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-10 py-10 sm:py-14 animate-fade-rise">
            <header className="text-center max-w-2xl mx-auto mb-10 space-y-3">
              <div className="flex items-center justify-center gap-1.5 text-lg sm:text-2xl tracking-[-0.01em]">
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'collections' })}
                  className="text-[#8E8E8E] hover:text-[#F2F2F2] transition-colors cursor-pointer"
                >
                  Collections
                </button>
                <ChevronRight className="h-4 w-4 text-[#666666]" />
                <h1 className="font-medium text-[#F2F2F2]">{activeCollection.title}</h1>
              </div>

              <p className="text-xs text-[#999999] font-mono tabular-nums">
                {activeCollection.photoCount} {activeCollection.photoCount === 1 ? 'plate' : 'plates'}
              </p>

              {activeCollection.description && (
                <p className="text-xs sm:text-sm text-[#999999] leading-relaxed pt-1">
                  {activeCollection.description}
                </p>
              )}
            </header>

            {activeCollection.photos.length === 0 ? (
              <p className="text-sm text-[#999999] py-20 text-center">No published photographs in this collection yet.</p>
            ) : (
              <JustifiedMosaic
                photos={activeCollection.photos}
                onSelect={(idx) => openLightbox(activeCollection.photos, idx)}
                gap={10}
                targetRowHeight={380}
              />
            )}
          </section>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#1E1E1E] mt-16">
        <div className="mx-auto max-w-[1440px] px-6 lg:px-12 py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#8E8E8E]">
          <span>{home?.config.footerText || '© 2026 KEVIN / PHOTOGRAPHY.'}</span>
          <div className="flex items-center gap-6">
            {home?.config.socialLinks.map((l) => (
              <a
                key={l.label}
                href={l.url}
                target={l.url.startsWith('http') ? '_blank' : undefined}
                rel={l.url.startsWith('http') ? 'noreferrer' : undefined}
                className="hover:text-[#F2F2F2] transition-colors"
              >
                {l.label}
              </a>
            ))}
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hover:text-[#F2F2F2] transition-colors cursor-pointer"
            >
              Admin
            </button>
          </div>
        </div>
      </footer>

      {lightboxState && (
        <Lightbox
          photos={lightboxState.photos}
          index={lightboxState.index}
          onClose={() => setLightboxState(null)}
          onChangeIndex={(next) => setLightboxState((prev) => (prev ? { ...prev, index: next } : null))}
        />
      )}
    </div>
  );
}
