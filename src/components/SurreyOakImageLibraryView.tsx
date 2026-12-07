import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  Download,
  Edit3,
  ImagePlus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  apiFetch,
  DEFAULT_SURREY_LOCATIONS,
  SURREY_OAK_IMAGE_CATEGORIES,
} from '../lib/api';
import type { PortfolioImageItem, SurreyOakImageCategory, TeamMember } from '../types';

interface SurreyOakImageLibraryViewProps {
  images: PortfolioImageItem[];
  locations: string[];
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
  onUseInGenerator: (img: PortfolioImageItem) => void;
}

const SOURCE_LABELS: Record<PortfolioImageItem['source'], string> = {
  website_portfolio: 'Website Portfolio',
  uploaded_photo: 'Uploaded Photo',
  approved_company: 'Approved Company Visual',
  ai_generated: 'AI-Generated (Review Only)',
};

const FOCUS_POSITION_CLASS: Record<PortfolioImageItem['cropFocus'], string> = {
  center: 'object-center',
  top: 'object-top',
  bottom: 'object-bottom',
  left: 'object-left',
  right: 'object-right',
};

const ASPECT_CLASS: Record<PortfolioImageItem['cropAspect'], string> = {
  '4:3': 'aspect-[4/3]',
  '16:9': 'aspect-video',
  '1:1': 'aspect-square',
};

export function SurreyOakImageLibraryView({
  images,
  locations,
  currentUser,
  onRefresh,
  onUseInGenerator,
}: SurreyOakImageLibraryViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingImage, setEditingImage] = useState<PortfolioImageItem | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [formState, setFormState] = useState<{
    title: string;
    category: SurreyOakImageCategory;
    source: PortfolioImageItem['source'];
    imageUrl: string;
    altText: string;
    location: string;
    cropAspect: PortfolioImageItem['cropAspect'];
    cropFocus: PortfolioImageItem['cropFocus'];
    approved: boolean;
    notes: string;
  }>({
    title: '',
    category: 'Porcelain patios',
    source: 'uploaded_photo',
    imageUrl: '',
    altText: '',
    location: locations[0] ?? 'Camberley',
    cropAspect: '4:3',
    cropFocus: 'center',
    approved: true,
    notes: '',
  });

  const canManage = currentUser.permissions.canGenerateAI;
  const canDelete = currentUser.permissions.canEditProfile;

  const filtered = images.filter((img) => {
    const matchesCat = categoryFilter === 'all' || img.category === categoryFilter;
    const matchesSrc = sourceFilter === 'all' || img.source === sourceFilter;
    const matchesQuery =
      !searchQuery.trim() ||
      img.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      img.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
      img.category.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSrc && matchesQuery;
  });

  function openAddModal() {
    setEditingImage(null);
    setFormState({
      title: '',
      category: 'Porcelain patios',
      source: 'uploaded_photo',
      imageUrl: '',
      altText: '',
      location: locations[0] ?? DEFAULT_SURREY_LOCATIONS[0],
      cropAspect: '4:3',
      cropFocus: 'center',
      approved: true,
      notes: '',
    });
    setModalOpen(true);
  }

  function openEditModal(img: PortfolioImageItem) {
    setEditingImage(img);
    setFormState({
      title: img.title,
      category: img.category,
      source: img.source,
      imageUrl: img.imageUrl,
      altText: img.altText,
      location: img.location,
      cropAspect: img.cropAspect,
      cropFocus: img.cropFocus,
      approved: img.approved,
      notes: img.notes,
    });
    setModalOpen(true);
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please upload a PNG, JPEG, or WEBP photo.');
      return;
    }
    if (file.size > 3_000_000) {
      setErrorMsg('Photo must be under 3 MB for storage in the Image Library.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setErrorMsg(null);
        setFormState((prev) => ({
          ...prev,
          imageUrl: reader.result as string,
          title: prev.title || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
        }));
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveImage(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      if (editingImage) {
        await apiFetch(`/api/surrey-oak/images/${editingImage.id}`, {
          method: 'PUT',
          body: JSON.stringify(formState),
        });
        setFeedback(`Updated visual "${formState.title}".`);
      } else {
        await apiFetch('/api/surrey-oak/images', {
          method: 'POST',
          body: JSON.stringify(formState),
        });
        setFeedback(`Added "${formState.title}" to Surrey OAK Image Library.`);
      }
      setModalOpen(false);
      setEditingImage(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save image.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleApproved(img: PortfolioImageItem) {
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/surrey-oak/images/${img.id}`, {
        method: 'PUT',
        body: JSON.stringify({ approved: !img.approved }),
      });
      await onRefresh();
      setFeedback(`${img.title} marked ${!img.approved ? 'Approved' : 'Unapproved'}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update image approval.');
    }
  }

  async function handleDelete(img: PortfolioImageItem) {
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/surrey-oak/images/${img.id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback(`Removed "${img.title}" from library.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete image.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Surrey OAK Landscapes — Image Library
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Realistic UK Surrey garden transformation photography, aspect-ratio cropping, approval controls, and post attachment.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5 text-lime-400" />
            <span>Upload / Add Photo</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}
      {errorMsg && !modalOpen && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, Surrey town, or category..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
        >
          <option value="all">All 13 Landscaping Categories</option>
          {SURREY_OAK_IMAGE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
        >
          <option value="all">All Image Sources</option>
          <option value="approved_company">Approved Company Visuals</option>
          <option value="website_portfolio">Website Portfolio</option>
          <option value="uploaded_photo">Uploaded Photos</option>
          <option value="ai_generated">AI-Generated</option>
        </select>
      </div>

      {/* Image Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
          No portfolio images match the current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((img) => (
            <div
              key={img.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className={`w-full overflow-hidden bg-slate-100 dark:bg-slate-950 ${ASPECT_CLASS[img.cropAspect]}`}>
                  {brokenImages[img.id] ? (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 p-4 text-center">
                      Preview unavailable — click Edit to replace image URL.
                    </div>
                  ) : (
                    <img
                      src={img.imageUrl}
                      alt={img.altText || img.title}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((p) => ({ ...p, [img.id]: true }))}
                      className={`w-full h-full object-cover ${FOCUS_POSITION_CLASS[img.cropFocus]}`}
                    />
                  )}
                </div>

                <div className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">{img.title}</h3>
                      <div className="text-[11px] text-emerald-800 dark:text-lime-400 font-medium">
                        {img.category} · {img.location}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded border shrink-0 ${
                        img.approved
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {img.approved ? 'Approved' : 'Review'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{SOURCE_LABELS[img.source]}</span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Crop className="w-3 h-3" />
                      {img.cropAspect} ({img.cropFocus})
                    </span>
                  </div>

                  {img.notes && <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{img.notes}</p>}
                </div>
              </div>

              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUseInGenerator(img)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-emerald-900 text-white hover:bg-emerald-800"
                  >
                    <Sparkles className="w-3 h-3 text-lime-400" />
                    <span>Use in Post</span>
                  </button>
                  <a
                    href={img.imageUrl}
                    download={`${img.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    title="Download image for Nextdoor"
                  >
                    <Download className="w-3 h-3" />
                  </a>
                </div>

                <div className="flex items-center gap-1.5">
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleApproved(img)}
                        className="px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      >
                        {img.approved ? 'Unapprove' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(img)}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        title="Edit & crop settings"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(img)}
                      className="p-1 text-slate-400 hover:text-red-600"
                      title="Delete image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Upload / Edit / Crop Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveImage}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {editingImage ? 'Edit Image & Cropping' : 'Add Photo to Surrey OAK Image Library'}
            </h3>

            {errorMsg && (
              <div className="p-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Image Title
                </label>
                <input
                  required
                  value={formState.title}
                  onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                  placeholder="e.g. Bespoke Indian Sandstone Terrace in Cobham"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Landscaping Image Category
                </label>
                <select
                  value={formState.category}
                  onChange={(e) =>
                    setFormState({ ...formState, category: e.target.value as SurreyOakImageCategory })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {SURREY_OAK_IMAGE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Image Source
                </label>
                <select
                  value={formState.source}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      source: e.target.value as PortfolioImageItem['source'],
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="uploaded_photo">Uploaded Photo</option>
                  <option value="website_portfolio">Website Portfolio</option>
                  <option value="approved_company">Approved Company Visual</option>
                  <option value="ai_generated">AI-Generated</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Surrey Location
                </label>
                <select
                  value={formState.location}
                  onChange={(e) => setFormState({ ...formState, location: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {(locations.length > 0 ? locations : DEFAULT_SURREY_LOCATIONS).map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Crop Aspect
                  </label>
                  <select
                    value={formState.cropAspect}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        cropAspect: e.target.value as PortfolioImageItem['cropAspect'],
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="4:3">4:3 Standard</option>
                    <option value="16:9">16:9 Wide</option>
                    <option value="1:1">1:1 Square</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Focal Point
                  </label>
                  <select
                    value={formState.cropFocus}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        cropFocus: e.target.value as PortfolioImageItem['cropFocus'],
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="center">Centre</option>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                  </select>
                </div>
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Upload Real Photo (PNG/JPEG/WEBP) or Paste HTTPS URL
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose Photo File</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  <input
                    value={formState.imageUrl}
                    onChange={(e) => setFormState({ ...formState, imageUrl: e.target.value })}
                    placeholder="https://surreyoaklandscapes.co.uk/wp-content/..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {formState.imageUrl && (
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-500 mb-1">Live Crop Preview ({formState.cropAspect})</div>
                  <div className={`w-full max-h-56 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 ${ASPECT_CLASS[formState.cropAspect]}`}>
                    <img
                      src={formState.imageUrl}
                      alt="Crop preview"
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover ${FOCUS_POSITION_CLASS[formState.cropFocus]}`}
                    />
                  </div>
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
                <input
                  value={formState.notes}
                  onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
                  placeholder="Optional usage notes or site context"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.approved}
                  onChange={(e) => setFormState({ ...formState, approved: e.target.checked })}
                  className="rounded text-emerald-700"
                />
                <span>Approved for Surrey OAK Landscapes Nextdoor publishing</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
              >
                {saving ? 'Saving...' : 'Save Image'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
