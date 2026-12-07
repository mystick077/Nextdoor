import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Copy,
  Check,
  CalendarClock,
  Send,
  Trash2,
  Edit3,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  BarChart2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  CONTENT_TONES,
  copyTextToClipboard,
  formatBritishDateTime,
  POST_CATEGORIES,
  SURREY_OAK_PROFILE_ID,
  SURREY_OAK_SERVICE_CATEGORIES,
  toLocalDatetimeInput,
} from '../lib/api';
import type {
  BusinessKnowledgeBase,
  BusinessProfile,
  ContentTone,
  NextdoorAccount,
  PortfolioImageItem,
  PostCategory,
  PostItem,
  PublishStatus,
  TeamMember,
} from '../types';
import { AccountStatusIndicator, getAccountStatusMeta } from './AccountStatusIndicator';

interface GeneratedVariation {
  title: string;
  body: string;
  cta: string;
  hashtags: string;
  imagePrompt: string;
  qualityScore: number;
  duplicateCheckPassed: boolean;
  validationPassed: boolean;
  rejectionReasons: string[];
  hallucinatedServices: string[];
  hallucinatedTestimonials: string[];
  unverifiedClaims: string[];
  matchedKbServices: string[];
  brandCheckNotes: string;
  imageUrl?: string;
  validationStale?: boolean;
  validating?: boolean;
}

interface PostsAndGeneratorViewProps {
  mode: 'posts' | 'generator';
  posts: PostItem[];
  accounts: NextdoorAccount[];
  activeProfile: BusinessProfile | null;
  knowledgeBase?: BusinessKnowledgeBase | null;
  images?: PortfolioImageItem[];
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
  onOpenConnectNextdoor?: () => void;
}

const STATUS_FILTERS: Array<{ key: 'all' | PublishStatus; label: string }> = [
  { key: 'all', label: 'All Posts' },
  { key: 'awaiting_approval', label: 'Awaiting Approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'draft', label: 'Drafts' },
  { key: 'published', label: 'Published' },
  { key: 'manually_published', label: 'Manually Published' },
  { key: 'failed', label: 'Failed' },
];

const FALLBACK_GALLERY_IMAGES = [
  { label: 'Porcelain Patio Showcase', url: '/src/assets/images/surrey_oak_porcelain_patio_1796382778337.jpg' },
  { label: 'Garden Design Showcase', url: '/src/assets/images/surrey_oak_garden_design_1796382769506.jpg' },
  { label: 'Outdoor Living & Pergola', url: '/src/assets/images/surrey_oak_outdoor_living_1796382770125.jpg' },
  { label: 'Surrey OAK Emblem', url: '/src/assets/images/surrey_oak_logo_1796382768769.jpg' },
];

export function PostsAndGeneratorView({
  mode,
  posts,
  accounts,
  activeProfile,
  knowledgeBase,
  images = [],
  currentUser,
  onRefresh,
  onOpenConnectNextdoor,
}: PostsAndGeneratorViewProps) {
  const approvedLibraryOptions = images
    .filter((img) => img.approved)
    .map((img) => ({ label: `${img.title} (${img.category})`, url: img.imageUrl }));
  const galleryImages = [
    { label: 'None', url: '' },
    ...(approvedLibraryOptions.length > 0 ? approvedLibraryOptions : FALLBACK_GALLERY_IMAGES),
  ];
  const [statusFilter, setStatusFilter] = useState<'all' | PublishStatus>('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'ai_generated' | 'manual'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<PostItem | null>(null);
  const [engagementPost, setEngagementPost] = useState<PostItem | null>(null);
  const [engViews, setEngViews] = useState(0);
  const [engLikes, setEngLikes] = useState(0);
  const [engRecs, setEngRecs] = useState(0);
  const [engComments, setEngComments] = useState(0);
  const [engShares, setEngShares] = useState(0);
  const [engClicks, setEngClicks] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // AI Generator State
  const [category, setCategory] = useState<PostCategory>('Helpful tips and recommendations');
  const [tone, setTone] = useState<ContentTone>('Community-focused');
  const [neighbourhood, setNeighbourhood] = useState(activeProfile?.serviceAreas[0] ?? 'Camberley');
  const [targetAccountId, setTargetAccountId] = useState(accounts[0]?.id ?? '');
  const [topicPrompt, setTopicPrompt] = useState('');
  const [includeContact, setIncludeContact] = useState(true);
  const [includeHashtags, setIncludeHashtags] = useState(true);
  const [variationCount, setVariationCount] = useState(2);
  const [selectedImageUrl, setSelectedImageUrl] = useState('');
  const [generating, setGenerating] = useState(false);
  const [variations, setVariations] = useState<GeneratedVariation[]>([]);

  // Manual Compose State
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualBody, setManualBody] = useState('');
  const [manualCta, setManualCta] = useState('');
  const [manualCategory, setManualCategory] = useState<PostCategory>('Local community updates');
  const [manualAccountId, setManualAccountId] = useState(accounts[0]?.id ?? '');
  const [manualSchedule, setManualSchedule] = useState('');

  useEffect(() => {
    if (activeProfile?.serviceAreas[0]) {
      setNeighbourhood(activeProfile.serviceAreas[0]);
    }
  }, [activeProfile?.id, activeProfile?.serviceAreas]);

  useEffect(() => {
    if (accounts.length === 0) {
      if (targetAccountId !== '') setTargetAccountId('');
      if (manualAccountId !== '') setManualAccountId('');
    } else {
      if (!accounts.some((a) => a.id === targetAccountId)) {
        setTargetAccountId(accounts[0].id);
      }
      if (!accounts.some((a) => a.id === manualAccountId)) {
        setManualAccountId(accounts[0].id);
      }
    }
  }, [accounts, targetAccountId, manualAccountId]);

  async function runGenerateAI() {
    setFeedback(null);
    setGenerating(true);
    try {
      const res = await apiFetch<{ variations: GeneratedVariation[] }>('/api/posts/generate-ai', {
        method: 'POST',
        body: JSON.stringify({
          businessProfileId: activeProfile?.id,
          category,
          tone,
          neighbourhood,
          topicPrompt,
          includeContact,
          includeHashtags,
          variationCount,
        }),
      });
      const normalised = res.variations.map((v) => ({
        ...v,
        rejectionReasons: v.rejectionReasons ?? [],
        hallucinatedServices: v.hallucinatedServices ?? [],
        hallucinatedTestimonials: v.hallucinatedTestimonials ?? [],
        unverifiedClaims: v.unverifiedClaims ?? [],
        matchedKbServices: v.matchedKbServices ?? [],
        imageUrl: selectedImageUrl,
        validationStale: false,
      }));
      setVariations(normalised);
      const passedCount = normalised.filter((v) => v.validationPassed).length;
      setFeedback({
        type: 'success',
        message: `Generated ${normalised.length} variation(s); ${passedCount}/${normalised.length} passed the Surrey OAK Knowledge Base validation gate.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'AI generation failed' });
    } finally {
      setGenerating(false);
    }
  }

  function handleGenerateAI(e: React.FormEvent) {
    e.preventDefault();
    void runGenerateAI();
  }

  async function validateVariation(idx: number) {
    const v = variations[idx];
    if (!v) return;
    setFeedback(null);
    setVariations((prev) => prev.map((item, i) => (i === idx ? { ...item, validating: true } : item)));
    try {
      const result = await apiFetch<{
        passed: boolean;
        qualityScore: number;
        duplicateCheckPassed: boolean;
        rejectionReasons: string[];
        hallucinatedServices: string[];
        hallucinatedTestimonials: string[];
        unverifiedClaims: string[];
        matchedKbServices: string[];
        notes: string;
      }>('/api/surrey-oak/posts/validate', {
        method: 'POST',
        body: JSON.stringify({
          title: v.title,
          body: v.body,
          cta: v.cta,
          serviceCategory: v.matchedKbServices[0] ?? '',
          targetLocation: neighbourhood,
        }),
      });
      setVariations((prev) =>
        prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                validating: false,
                validationStale: false,
                validationPassed: result.passed,
                qualityScore: result.qualityScore,
                duplicateCheckPassed: result.duplicateCheckPassed,
                rejectionReasons: result.rejectionReasons ?? [],
                hallucinatedServices: result.hallucinatedServices ?? [],
                hallucinatedTestimonials: result.hallucinatedTestimonials ?? [],
                unverifiedClaims: result.unverifiedClaims ?? [],
                matchedKbServices: result.matchedKbServices ?? [],
                brandCheckNotes: result.notes,
              }
            : item
        )
      );
    } catch (err) {
      setVariations((prev) => prev.map((item, i) => (i === idx ? { ...item, validating: false } : item)));
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Validation check failed' });
    }
  }

  async function saveVariation(
    idx: number,
    targetStatus: 'draft' | 'awaiting_approval' | 'scheduled',
    scheduleOffsetHours = 4
  ) {
    const v = variations[idx];
    if (!v) return;
    setFeedback(null);
    if (targetStatus !== 'draft' && (!v.validationPassed || v.validationStale)) {
      setFeedback({
        type: 'error',
        message: 'Post must pass the Surrey OAK Knowledge Base validation gate before entering approval or scheduling.',
      });
      return;
    }
    if (targetStatus === 'scheduled' && !targetAccountId) {
      setFeedback({ type: 'error', message: 'Connect a Nextdoor account first before scheduling posts.' });
      return;
    }
    try {
      const scheduledFor =
        targetStatus === 'scheduled' ? new Date(Date.now() + scheduleOffsetHours * 3600000).toISOString() : null;
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          businessProfileId: activeProfile?.id ?? SURREY_OAK_PROFILE_ID,
          nextdoorAccountId: targetAccountId,
          title: v.title,
          body: v.body,
          category,
          serviceCategory: v.matchedKbServices[0] ?? '',
          tone,
          neighbourhood,
          hashtags: v.hashtags,
          cta: v.cta,
          imageUrl: v.imageUrl !== undefined ? v.imageUrl : selectedImageUrl,
          imagePrompt: v.imagePrompt,
          origin: 'ai_generated',
          status: targetStatus,
          qualityScore: v.qualityScore,
          duplicateCheckPassed: v.duplicateCheckPassed,
          brandCheckNotes: v.brandCheckNotes,
          scheduledFor,
        }),
      });
      setVariations((prev) => prev.filter((_, i) => i !== idx));
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Saved "${v.title}" as ${targetStatus.replace(/_/g, ' ')}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to save post' });
    }
  }

  async function handleCreateManualPost(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const chosenAcc = accounts.find((a) => a.id === manualAccountId);
    try {
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          businessProfileId: activeProfile?.id ?? SURREY_OAK_PROFILE_ID,
          nextdoorAccountId: manualAccountId,
          title: manualTitle,
          body: manualBody,
          category: manualCategory,
          tone,
          neighbourhood: chosenAcc?.neighbourhood ?? neighbourhood,
          hashtags: '',
          cta: manualCta,
          imageUrl: selectedImageUrl,
          imagePrompt: '',
          origin: 'manual',
          status: manualSchedule ? 'scheduled' : 'draft',
          scheduledFor: manualSchedule ? new Date(manualSchedule).toISOString() : null,
        }),
      });
      setManualTitle('');
      setManualBody('');
      setManualCta('');
      setManualSchedule('');
      setShowManualModal(false);
      await onRefresh();
      setFeedback({ type: 'success', message: 'Manual post saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save manual post' });
    }
  }

  async function handleApprove(post: PostItem) {
    setFeedback(null);
    try {
      await apiFetch(`/api/posts/${post.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ scheduledFor: post.scheduledFor ?? new Date(Date.now() + 3600000).toISOString() }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `Approved and scheduled "${post.title}".` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Approval failed' });
    }
  }

  async function handlePublishNow(post: PostItem, pubMode: 'published' | 'manually_published') {
    setFeedback(null);
    try {
      await apiFetch(`/api/posts/${post.id}/publish-now`, {
        method: 'POST',
        body: JSON.stringify({ mode: pubMode }),
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: pubMode === 'manually_published' ? `Marked "${post.title}" as manually published.` : `Published "${post.title}".`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Publishing failed' });
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/posts/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Delete failed' });
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPost) return;
    try {
      await apiFetch(`/api/posts/${editingPost.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingPost),
      });
      setEditingPost(null);
      await onRefresh();
      setFeedback({ type: 'success', message: 'Post updated.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  async function handleSaveEngagement(e: React.FormEvent) {
    e.preventDefault();
    if (!engagementPost) return;
    try {
      await apiFetch(`/api/posts/${engagementPost.id}/engagement`, {
        method: 'POST',
        body: JSON.stringify({
          viewsCount: engViews,
          likesCount: engLikes,
          recommendationsCount: engRecs,
          commentsCount: engComments,
          sharesCount: engShares,
          websiteClicksCount: engClicks,
        }),
      });
      setEngagementPost(null);
      await onRefresh();
      setFeedback({ type: 'success', message: `Updated engagement metrics for "${engagementPost.title}".` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to update engagement' });
    }
  }

  async function handleCopyPost(post: PostItem) {
    const fullCopy = [post.title, '', post.body, post.cta, post.hashtags].filter(Boolean).join('\n');
    const ok = await copyTextToClipboard(fullCopy);
    if (ok) {
      setCopiedId(post.id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  }

  const filteredPosts = posts.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (originFilter !== 'all' && p.origin !== originFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.neighbourhood.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  function renderStatusLabel(status: PublishStatus) {
    switch (status) {
      case 'published':
        return <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Published (Automated)</span>;
      case 'manually_published':
        return <span className="text-xs font-medium text-teal-700 dark:text-teal-400">Manually Published</span>;
      case 'approved':
        return <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Approved (Queue)</span>;
      case 'scheduled':
        return <span className="text-xs font-medium text-sky-700 dark:text-sky-400">Scheduled</span>;
      case 'awaiting_approval':
        return <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Awaiting Approval</span>;
      case 'failed':
        return <span className="text-xs font-medium text-red-700 dark:text-red-400">Failed Attempt</span>;
      default:
        return <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Draft</span>;
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{feedback.message}</span>
          </div>
          {feedback.type === 'error' && mode === 'generator' && (
            <button
              type="button"
              disabled={generating || !currentUser.permissions.canGenerateAI}
              onClick={() => void runGenerateAI()}
              className="px-2.5 py-1 rounded-md border border-red-300 dark:border-red-800 bg-white/80 dark:bg-slate-900 font-semibold text-red-800 dark:text-red-200 hover:bg-white disabled:opacity-50"
            >
              {generating ? 'Retrying...' : 'Try Again'}
            </button>
          )}
        </div>
      )}

      {mode === 'generator' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* AI Generator Configuration Form */}
          <form
            onSubmit={handleGenerateAI}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">AI Content Generator</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Produces unique, natural British-English Nextdoor posts checked against previously published history.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Post Category (12 supported types)
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PostCategory)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {POST_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Tone</label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as ContentTone)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {CONTENT_TONES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Variations</label>
                <select
                  value={variationCount}
                  onChange={(e) => setVariationCount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value={1}>1 Unique Version</option>
                  <option value={2}>2 Variations</option>
                  <option value={3}>3 Variations</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Target Neighbourhood</label>
                <input
                  type="text"
                  list="surrey-service-areas"
                  value={neighbourhood}
                  onChange={(e) => setNeighbourhood(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <datalist id="surrey-service-areas">
                  {(activeProfile?.serviceAreas ?? []).map((area) => (
                    <option key={area} value={area} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Nextdoor Page</label>
                {accounts.length === 0 ? (
                  <div className="px-3 py-2 text-xs rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span>No account connected</span>
                    {currentUser.permissions.canEditProfile && onOpenConnectNextdoor && (
                      <button
                        type="button"
                        onClick={onOpenConnectNextdoor}
                        className="font-semibold underline underline-offset-2 shrink-0"
                      >
                        Connect
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <select
                      value={targetAccountId}
                      onChange={(e) => setTargetAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.neighbourhood} ({a.postcode}) — {getAccountStatusMeta(a).shortLabel}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const selectedAcc = accounts.find((a) => a.id === targetAccountId);
                      return selectedAcc ? (
                        <div className="mt-1.5">
                          <AccountStatusIndicator account={selectedAcc} />
                        </div>
                      ) : null;
                    })()}
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Topic, Project Details, or Offer Brief
              </label>
              <textarea
                rows={3}
                value={topicPrompt}
                onChange={(e) => setTopicPrompt(e.target.value)}
                placeholder="e.g. Share winter drainage care tips for porcelain and sandstone patios across Camberley and Guildford..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Attach Project Image (Optional)</label>
              <select
                value={selectedImageUrl}
                onChange={(e) => setSelectedImageUrl(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {galleryImages.map((img, i) => (
                  <option key={`${img.url}-${i}`} value={img.url}>{img.label}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={includeContact} onChange={(e) => setIncludeContact(e.target.checked)} className="rounded text-emerald-700" />
                Include business phone &amp; email
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={includeHashtags} onChange={(e) => setIncludeHashtags(e.target.checked)} className="rounded text-emerald-700" />
                Include local hashtags
              </label>
            </div>

            <button
              type="submit"
              disabled={generating || !currentUser.permissions.canGenerateAI}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generating ? 'Generating with Gemini...' : 'Generate Post Variations'}</span>
            </button>
          </form>

          {/* Generated Output Variations */}
          <div className="lg:col-span-7 space-y-4">
            {variations.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">Ready to Craft Local Posts</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Select a category, neighbourhood, and brief on the left to generate original British-English Nextdoor posts with headlines, CTAs, and image prompts.
                </p>
              </div>
            ) : (
              variations.map((v, idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Variation {idx + 1} · {category} · {tone} · {neighbourhood}</span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono tabular-nums font-semibold ${
                        v.validationStale
                          ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          : v.validationPassed
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'
                      }`}
                    >
                      {v.validationStale
                        ? 'Re-validation Required'
                        : v.validationPassed
                        ? `KB Gate Passed · ${v.qualityScore}/100`
                        : `Gate Blocked · ${v.qualityScore}/100`}
                    </span>
                  </div>

                  {/* Knowledge Base Validation Gate Diagnostics */}
                  <div
                    className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                      v.validationStale
                        ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                        : v.validationPassed
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-red-200 bg-red-50/80 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      {v.validationStale ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      ) : v.validationPassed ? (
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {v.validationStale
                          ? 'Post edited — validate against Surrey OAK Knowledge Base before sending for approval'
                          : v.validationPassed
                          ? `Verified against ${knowledgeBase ? 'Surrey OAK Knowledge Base' : 'Brand Rules'} (Zero hallucinated services or testimonials)`
                          : 'Blocked from Awaiting Approval by Knowledge Base Validation Gate'}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90">{v.brandCheckNotes}</p>
                    {v.matchedKbServices.length > 0 && (
                      <div className="text-[11px]">
                        <span className="font-semibold">Matched KB Services:</span> {v.matchedKbServices.join(', ')}
                      </div>
                    )}
                    {v.hallucinatedServices.length > 0 && (
                      <div className="text-[11px] text-red-800 dark:text-red-300">
                        <span className="font-semibold">Unconfirmed / Hallucinated Services:</span>{' '}
                        {v.hallucinatedServices.join('; ')}
                      </div>
                    )}
                    {v.hallucinatedTestimonials.length > 0 && (
                      <div className="text-[11px] text-red-800 dark:text-red-300">
                        <span className="font-semibold">Unverified Testimonials / Reviews:</span>{' '}
                        {v.hallucinatedTestimonials.join('; ')}
                      </div>
                    )}
                    {v.unverifiedClaims.length > 0 && (
                      <div className="text-[11px] text-red-800 dark:text-red-300">
                        <span className="font-semibold">Unverified Claims:</span> {v.unverifiedClaims.join('; ')}
                      </div>
                    )}
                    {!v.validationPassed && !v.validationStale && v.rejectionReasons.length > 0 && (
                      <ul className="list-disc list-inside text-[11px] space-y-0.5 pt-0.5">
                        {v.rejectionReasons.map((reason, rIdx) => (
                          <li key={rIdx}>{reason}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <input
                      value={v.title}
                      onChange={(e) =>
                        setVariations((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  title: e.target.value,
                                  validationStale: true,
                                  validationPassed: false,
                                  brandCheckNotes: 'Edited — run Knowledge Base validation before approval.',
                                }
                              : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                    <textarea
                      rows={5}
                      value={v.body}
                      onChange={(e) =>
                        setVariations((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  body: e.target.value,
                                  validationStale: true,
                                  validationPassed: false,
                                  brandCheckNotes: 'Edited — run Knowledge Base validation before approval.',
                                }
                              : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 leading-relaxed"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={v.cta}
                        onChange={(e) =>
                          setVariations((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    cta: e.target.value,
                                    validationStale: true,
                                    validationPassed: false,
                                    brandCheckNotes: 'Edited — run Knowledge Base validation before approval.',
                                  }
                                : item
                            )
                          )
                        }
                        placeholder="Consultation CTA"
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400"
                      />
                      <input
                        value={v.hashtags}
                        onChange={(e) =>
                          setVariations((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, hashtags: e.target.value } : item
                            )
                          )
                        }
                        placeholder="#SurreyGardens"
                        className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Attached Portfolio Visual
                      </label>
                      <select
                        value={v.imageUrl ?? selectedImageUrl}
                        onChange={(e) =>
                          setVariations((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, imageUrl: e.target.value } : item
                            )
                          )
                        }
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                      >
                        {galleryImages.map((img, gi) => (
                          <option key={`${img.url}-${gi}`} value={img.url}>{img.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Suggested Image Prompt:</span> {v.imagePrompt}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <button
                      type="button"
                      disabled={Boolean(v.validating)}
                      onClick={() => validateVariation(idx)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-emerald-700/40 text-emerald-800 dark:text-lime-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{v.validating ? 'Validating...' : 'Validate Against Knowledge Base'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => saveVariation(idx, 'draft')}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      Save as Draft
                    </button>
                    <button
                      type="button"
                      disabled={!v.validationPassed || Boolean(v.validationStale)}
                      title={
                        !v.validationPassed || v.validationStale
                          ? 'Post must pass Knowledge Base validation before entering Awaiting Approval'
                          : undefined
                      }
                      onClick={() => saveVariation(idx, 'awaiting_approval')}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Send for Approval
                    </button>
                    {currentUser.permissions.canApprove && (
                      <button
                        type="button"
                        disabled={!v.validationPassed || Boolean(v.validationStale)}
                        onClick={() => saveVariation(idx, 'scheduled', 4 + idx * 12)}
                        className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors"
                      >
                        Approve &amp; Auto-Schedule
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        /* Posts Management View */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Posts &amp; Publishing Queue</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage AI-generated drafts, awaiting approvals, scheduled posts, failed retries, live engagement, and manual Nextdoor publishing.
              </p>
            </div>
            {currentUser.permissions.canGenerateAI && (
              <button
                onClick={() => setShowManualModal(true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Create Manual Post
              </button>
            )}
          </div>

          {/* Segmented Filters & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setStatusFilter(f.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === f.key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value as 'all' | 'ai_generated' | 'manual')}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Origins</option>
                <option value="ai_generated">AI-Generated Only</option>
                <option value="manual">Manual Only</option>
              </select>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search posts or areas..."
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-52"
              />
            </div>
          </div>

          {filteredPosts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No posts match the current filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPosts.map((post) => {
                const linkedAccount = accounts.find((a) => a.id === post.nextdoorAccountId);
                const pageUrl = linkedAccount?.pageUrl || activeProfile?.socialLinks.nextdoor || 'https://nextdoor.co.uk';
                const canAutoPublish = linkedAccount?.connectionType === 'official_partner_api' && linkedAccount.status === 'connected';
                return (
                  <article
                    key={post.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
                  >
                    <div className="flex flex-col md:flex-row gap-5">
                      {post.imageUrl && (
                        <div className="w-full md:w-44 h-32 shrink-0 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
                          <img
                            src={post.imageUrl}
                            alt={post.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            {renderStatusLabel(post.status)}
                            <span aria-hidden="true">·</span>
                            <span>{post.origin === 'ai_generated' ? 'AI-Generated' : 'Manual'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{post.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{post.neighbourhood}</span>
                            {linkedAccount ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <AccountStatusIndicator account={linkedAccount} compact />
                              </>
                            ) : (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-slate-400 dark:text-slate-500">No account linked</span>
                              </>
                            )}
                          </div>
                          <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                            {post.publishedAt
                              ? `Published ${formatBritishDateTime(post.publishedAt)}`
                              : post.scheduledFor
                                ? `Scheduled ${formatBritishDateTime(post.scheduledFor)}`
                                : `Updated ${formatBritishDateTime(post.updatedAt)}`}
                          </span>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-2">{post.title}</h3>
                        <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed line-clamp-3">
                          {post.body}
                        </p>

                        {post.errorMessage && (
                          <div className="mt-2.5 text-xs text-red-700 dark:text-red-400">
                            Error: {post.errorMessage}
                          </div>
                        )}

                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>
                              {post.likesCount} likes · {post.recommendationsCount} recommendations · {post.commentsCount} comments
                            </span>
                            {(post.status === 'published' || post.status === 'manually_published') &&
                              currentUser.permissions.canPublish && (
                                <button
                                  onClick={() => {
                                    setEngagementPost(post);
                                    setEngViews(post.viewsCount);
                                    setEngLikes(post.likesCount);
                                    setEngRecs(post.recommendationsCount);
                                    setEngComments(post.commentsCount);
                                    setEngShares(post.sharesCount);
                                    setEngClicks(post.websiteClicksCount);
                                  }}
                                  className="inline-flex items-center gap-1 font-sans text-emerald-700 dark:text-emerald-400 hover:underline"
                                >
                                  <BarChart2 className="w-3 h-3" />
                                  <span>Update Stats</span>
                                </button>
                              )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => handleCopyPost(post)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                            >
                              {copiedId === post.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedId === post.id ? 'Copied' : 'Copy Post'}</span>
                            </button>

                            <a
                              href={pageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                            >
                              <span>Open Nextdoor</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>

                            {currentUser.permissions.canGenerateAI && (
                              <button
                                onClick={() => setEditingPost(post)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                            )}

                            {(post.status === 'draft' || post.status === 'awaiting_approval' || post.status === 'failed') &&
                              currentUser.permissions.canApprove && (
                                <button
                                  onClick={() => handleApprove(post)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white transition-colors"
                                >
                                  <CalendarClock className="w-3.5 h-3.5" />
                                  <span>{post.status === 'failed' ? 'Retry Schedule' : 'Approve & Schedule'}</span>
                                </button>
                              )}

                            {(post.status === 'approved' || post.status === 'awaiting_approval' || post.status === 'scheduled' || post.status === 'draft') &&
                              currentUser.permissions.canPublish && (
                                <>
                                  {canAutoPublish && (
                                    <button
                                      onClick={() => handlePublishNow(post, 'published')}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 text-white transition-colors"
                                    >
                                      <Send className="w-3.5 h-3.5" />
                                      <span>Publish via API</span>
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handlePublishNow(post, 'manually_published')}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-700/30 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                    <span>Mark Manually Published</span>
                                  </button>
                                </>
                              )}

                            {currentUser.permissions.canGenerateAI && (
                              <button
                                onClick={() => handleDelete(post.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                                title="Delete post"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Update Engagement Modal */}
      {engagementPost && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEngagement}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Update Post Engagement</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{engagementPost.title}</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Views</label>
                <input
                  type="number"
                  min={0}
                  value={engViews}
                  onChange={(e) => setEngViews(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Likes</label>
                <input
                  type="number"
                  min={0}
                  value={engLikes}
                  onChange={(e) => setEngLikes(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Recs</label>
                <input
                  type="number"
                  min={0}
                  value={engRecs}
                  onChange={(e) => setEngRecs(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Comments</label>
                <input
                  type="number"
                  min={0}
                  value={engComments}
                  onChange={(e) => setEngComments(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Shares</label>
                <input
                  type="number"
                  min={0}
                  value={engShares}
                  onChange={(e) => setEngShares(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Site Clicks</label>
                <input
                  type="number"
                  min={0}
                  value={engClicks}
                  onChange={(e) => setEngClicks(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEngagementPost(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Save Metrics
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Post Modal */}
      {editingPost && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Edit Post</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Headline</label>
              <input
                type="text"
                value={editingPost.title}
                onChange={(e) => setEditingPost({ ...editingPost, title: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Post Body</label>
              <textarea
                rows={5}
                value={editingPost.body}
                onChange={(e) => setEditingPost({ ...editingPost, body: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Category</label>
                <select
                  value={editingPost.category}
                  onChange={(e) => setEditingPost({ ...editingPost, category: e.target.value as PostCategory })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {POST_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nextdoor Account</label>
                {accounts.length === 0 ? (
                  <div className="px-3 py-2 text-xs rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span>No Nextdoor accounts connected</span>
                    {currentUser.permissions.canEditProfile && onOpenConnectNextdoor && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPost(null);
                          onOpenConnectNextdoor();
                        }}
                        className="font-semibold underline underline-offset-2 shrink-0"
                      >
                        Connect
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <select
                      value={editingPost.nextdoorAccountId}
                      onChange={(e) => setEditingPost({ ...editingPost, nextdoorAccountId: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Unassigned</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.accountName} — {getAccountStatusMeta(a).shortLabel}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const selectedAcc = accounts.find((a) => a.id === editingPost.nextdoorAccountId);
                      return selectedAcc ? (
                        <div className="mt-1.5">
                          <AccountStatusIndicator account={selectedAcc} />
                        </div>
                      ) : null;
                    })()}
                  </>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Neighbourhood</label>
                <input
                  type="text"
                  list="surrey-service-areas-edit"
                  value={editingPost.neighbourhood}
                  onChange={(e) => setEditingPost({ ...editingPost, neighbourhood: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <datalist id="surrey-service-areas-edit">
                  {(activeProfile?.serviceAreas ?? []).map((area) => (
                    <option key={area} value={area} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Service Category</label>
                <select
                  value={editingPost.serviceCategory || ''}
                  onChange={(e) => setEditingPost({ ...editingPost, serviceCategory: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">General Landscaping</option>
                  {SURREY_OAK_SERVICE_CATEGORIES.map((sc) => (
                    <option key={sc} value={sc}>{sc}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Call to Action</label>
                <input
                  type="text"
                  value={editingPost.cta}
                  onChange={(e) => setEditingPost({ ...editingPost, cta: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Hashtags</label>
                <input
                  type="text"
                  value={editingPost.hashtags}
                  onChange={(e) => setEditingPost({ ...editingPost, hashtags: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editingPost.status}
                  onChange={(e) => {
                    const nextStatus = e.target.value as PublishStatus;
                    setEditingPost({
                      ...editingPost,
                      status: nextStatus,
                      scheduledFor:
                        nextStatus === 'scheduled' && !editingPost.scheduledFor
                          ? new Date(Date.now() + 3600000).toISOString()
                          : editingPost.scheduledFor,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="draft">Draft</option>
                  <option value="awaiting_approval">Awaiting Approval</option>
                  <option value="approved">Approved</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="manually_published">Manually Published</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Scheduled Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={toLocalDatetimeInput(editingPost.scheduledFor)}
                  onChange={(e) =>
                    setEditingPost({
                      ...editingPost,
                      scheduledFor: e.target.value ? new Date(e.target.value).toISOString() : null,
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Post Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateManualPost}
            className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Create Manual Post</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Headline</label>
              <input
                type="text"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Category</label>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as PostCategory)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {POST_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nextdoor Account</label>
                {accounts.length === 0 ? (
                  <div className="px-3 py-2 text-xs rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span>No Nextdoor accounts connected</span>
                    {currentUser.permissions.canEditProfile && onOpenConnectNextdoor && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowManualModal(false);
                          onOpenConnectNextdoor();
                        }}
                        className="font-semibold underline underline-offset-2 shrink-0"
                      >
                        Connect
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <select
                      value={manualAccountId}
                      onChange={(e) => setManualAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.neighbourhood} ({a.postcode}) — {getAccountStatusMeta(a).shortLabel}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const selectedAcc = accounts.find((a) => a.id === manualAccountId);
                      return selectedAcc ? (
                        <div className="mt-1.5">
                          <AccountStatusIndicator account={selectedAcc} />
                        </div>
                      ) : null;
                    })()}
                  </>
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Body</label>
              <textarea
                rows={4}
                required
                value={manualBody}
                onChange={(e) => setManualBody(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Call to Action</label>
                <input
                  type="text"
                  value={manualCta}
                  onChange={(e) => setManualCta(e.target.value)}
                  placeholder="Optional phone or link"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Schedule (Optional)</label>
                <input
                  type="datetime-local"
                  value={manualSchedule}
                  onChange={(e) => setManualSchedule(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
              >
                Save Post
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
