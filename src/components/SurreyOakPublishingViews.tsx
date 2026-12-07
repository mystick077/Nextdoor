import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Edit3,
  ExternalLink,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  copyTextToClipboard,
  DEFAULT_SURREY_LOCATIONS,
  formatBritishDateTime,
  formatPostStatusLabel,
  SURREY_OAK_SERVICE_CATEGORIES,
  SURREY_OAK_VARIATION_TYPES,
  toLocalDatetimeInput,
} from '../lib/api';
import type {
  AutomationGlobalSettings,
  BusinessKnowledgeBase,
  BusinessProfile,
  NextdoorAccount,
  PortfolioImageItem,
  PostItem,
  PublishingMode,
  SurreyOakServiceCategory,
  SurreyOakVariationType,
  TeamMember,
} from '../types';

export type SurreyOakPublishingSectionKey =
  | 'ai-generator'
  | 'auto-publishing'
  | 'approval-centre'
  | 'publishing-history';

interface GeneratedVariationItem {
  title: string;
  body: string;
  cta: string;
  hashtags: string;
  variationType: string;
  recommendedImageCategory: string;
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
  serviceCategory: string;
  specificService?: string;
  targetLocation: string;
  matchedImage: PortfolioImageItem | null;
  selectedImageUrl?: string;
  scheduledFor?: string;
  validationStale?: boolean;
  validating?: boolean;
}

interface SurreyOakPublishingViewsProps {
  section: SurreyOakPublishingSectionKey;
  profile: BusinessProfile | null;
  knowledgeBase: BusinessKnowledgeBase | null;
  accounts: NextdoorAccount[];
  posts: PostItem[];
  images: PortfolioImageItem[];
  globalSettings: AutomationGlobalSettings | null;
  currentUser: TeamMember;
  preselectedImage: PortfolioImageItem | null;
  onClearPreselectedImage: () => void;
  onRefresh: () => Promise<void>;
  onNavigate: (nav: string) => void;
}

function getStatusTextClass(status: PostItem['status']): string {
  switch (status) {
    case 'published':
    case 'manually_published':
      return 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800';
    case 'approved':
    case 'scheduled':
    case 'publishing':
      return 'text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800';
    case 'awaiting_approval':
    case 'ai_generated':
      return 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800';
    case 'failed':
      return 'text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800';
    case 'cancelled':
      return 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700';
    default:
      return 'text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800';
  }
}

export function SurreyOakPublishingViews({
  section,
  profile,
  knowledgeBase,
  accounts,
  posts,
  images,
  globalSettings,
  currentUser,
  preselectedImage,
  onClearPreselectedImage,
  onRefresh,
  onNavigate,
}: SurreyOakPublishingViewsProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // AI Generator state
  const [serviceCategory, setServiceCategory] = useState<SurreyOakServiceCategory>('Garden Design');
  const [specificService, setSpecificService] = useState('');
  const [targetLocation, setTargetLocation] = useState<string>(
    profile?.serviceAreas[0] ?? DEFAULT_SURREY_LOCATIONS[0]
  );
  const [variationType, setVariationType] = useState<SurreyOakVariationType>('Educational');
  const [topicBrief, setTopicBrief] = useState('');
  const [includeWebsiteLink, setIncludeWebsiteLink] = useState(true);
  const [variationCount, setVariationCount] = useState(2);
  const [generating, setGenerating] = useState(false);
  const [variations, setVariations] = useState<GeneratedVariationItem[]>([]);
  const [savingIdx, setSavingIdx] = useState<number | null>(null);

  // Approval Centre state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkTargetMode, setBulkTargetMode] = useState<'approved' | 'scheduled'>('approved');
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<PostItem | null>(null);
  const [editDraft, setEditDraft] = useState({
    title: '',
    body: '',
    cta: '',
    hashtags: '',
    neighbourhood: '',
    serviceCategory: '',
    imageUrl: '',
    scheduledFor: '',
  });
  const [manualPublishModalPost, setManualPublishModalPost] = useState<PostItem | null>(null);
  const [manualExternalUrl, setManualExternalUrl] = useState('');

  // History filter
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [runningCycle, setRunningCycle] = useState(false);

  const locations = profile?.serviceAreas?.length ? profile.serviceAreas : [...DEFAULT_SURREY_LOCATIONS];
  const approvedImages = images.filter((i) => i.approved);
  const selectedGroup = knowledgeBase?.serviceGroups.find((g) => g.category === serviceCategory);
  const confirmedSubServices = (selectedGroup?.items ?? []).filter((i) => i.confirmed);
  const canGenerate = currentUser.permissions.canGenerateAI;
  const canApprove = currentUser.permissions.canApprove;
  const canPublish = currentUser.permissions.canPublish;
  const canManageAuto = currentUser.permissions.canManageAutomations;

  useEffect(() => {
    if (preselectedImage) {
      setVariations((prev) =>
        prev.map((v) => ({ ...v, selectedImageUrl: preselectedImage.imageUrl }))
      );
      setTopicBrief((b) => b || `Feature visual: ${preselectedImage.title} (${preselectedImage.location})`);
      setTargetLocation(preselectedImage.location || targetLocation);
    }
  }, [preselectedImage]);

  const statusFeedbackBar = (
    <>
      {feedback && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          {section === 'ai-generator' && (
            <button
              type="button"
              disabled={generating || confirmedSubServices.length === 0}
              onClick={() => void runSurreyPostGeneration()}
              className="px-2.5 py-1 rounded-md border border-red-300 dark:border-red-800 bg-white/80 dark:bg-slate-900 font-semibold text-red-800 dark:text-red-200 hover:bg-white disabled:opacity-50"
            >
              {generating ? 'Retrying...' : 'Try Again'}
            </button>
          )}
        </div>
      )}
    </>
  );

  // --- GENERATOR HANDLERS ---
  async function runSurreyPostGeneration() {
    setGenerating(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ variations: GeneratedVariationItem[] }>('/api/surrey-oak/posts/generate', {
        method: 'POST',
        body: JSON.stringify({
          serviceCategory,
          specificService,
          targetLocation,
          variationType,
          topicBrief,
          includeWebsiteLink,
          variationCount,
        }),
      });
      const withDefaults = res.variations.map((v) => ({
        ...v,
        hallucinatedServices: v.hallucinatedServices ?? [],
        hallucinatedTestimonials: v.hallucinatedTestimonials ?? [],
        unverifiedClaims: v.unverifiedClaims ?? [],
        matchedKbServices: v.matchedKbServices ?? [],
        selectedImageUrl: preselectedImage?.imageUrl ?? v.matchedImage?.imageUrl ?? approvedImages[0]?.imageUrl ?? '',
        scheduledFor: toLocalDatetimeInput(new Date(Date.now() + 86400000).toISOString()),
        validationStale: false,
      }));
      setVariations(withDefaults);
      if (preselectedImage) onClearPreselectedImage();
      const passedCount = withDefaults.filter((v) => v.validationPassed).length;
      setFeedback(
        `Generated ${withDefaults.length} Surrey OAK Landscapes post variation(s); ${passedCount}/${withDefaults.length} passed the Knowledge Base validation gate.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate Surrey OAK posts.');
    } finally {
      setGenerating(false);
    }
  }

  function handleGenerateSurreyPosts(e: React.FormEvent) {
    e.preventDefault();
    void runSurreyPostGeneration();
  }

  async function handleValidateVariation(idx: number) {
    const v = variations[idx];
    if (!v) return;
    setErrorMsg(null);
    setVariations((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, validating: true } : item))
    );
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
          serviceCategory: v.serviceCategory,
          specificService: v.specificService ?? '',
          targetLocation: v.targetLocation,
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
      setVariations((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, validating: false } : item))
      );
      setErrorMsg(err instanceof Error ? err.message : 'Knowledge Base validation check failed.');
    }
  }

  async function handleSaveVariation(
    idx: number,
    targetStatus: 'draft' | 'awaiting_approval' | 'approved' | 'scheduled'
  ) {
    const v = variations[idx];
    if (!v) return;
    if (targetStatus !== 'draft' && (!v.validationPassed || v.validationStale)) {
      setErrorMsg('Post must pass the Surrey OAK Knowledge Base validation gate before entering approval or scheduling.');
      return;
    }
    setSavingIdx(idx);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const preferredAcc = accounts.find((a) => a.status !== 'paused' && a.status !== 'connection_failed') ?? accounts[0];
      await apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          businessProfileId: profile?.id ?? 'bp-surrey-oak',
          nextdoorAccountId: targetStatus === 'scheduled' ? (preferredAcc?.id ?? '') : (preferredAcc?.id ?? ''),
          title: v.title,
          body: v.body,
          category: 'Helpful tips and recommendations',
          serviceCategory: v.serviceCategory,
          specificService: v.specificService ?? '',
          variationType: v.variationType,
          tone: 'Professional',
          neighbourhood: v.targetLocation,
          hashtags: v.hashtags,
          cta: v.cta,
          imageUrl: v.selectedImageUrl ?? '',
          imagePrompt: v.imagePrompt,
          origin: 'ai_generated',
          status: targetStatus,
          qualityScore: v.qualityScore,
          duplicateCheckPassed: v.duplicateCheckPassed,
          brandCheckNotes: v.brandCheckNotes,
          scheduledFor: targetStatus === 'scheduled' && v.scheduledFor ? new Date(v.scheduledFor).toISOString() : null,
        }),
      });
      setVariations((prev) => prev.filter((_, i) => i !== idx));
      await onRefresh();
      setFeedback(`Saved "${v.title}" (${formatPostStatusLabel(targetStatus)}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save generated post.');
    } finally {
      setSavingIdx(null);
    }
  }

  // --- APPROVAL CENTRE HANDLERS ---
  async function handleApproveSingle(post: PostItem, targetStatus: 'approved' | 'scheduled') {
    setBusyPostId(post.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/posts/${post.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          targetStatus,
          scheduledFor: post.scheduledFor ?? new Date(Date.now() + 3600000).toISOString(),
        }),
      });
      await onRefresh();
      setFeedback(`Approved "${post.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleBulkApproveConfirm() {
    if (selectedIds.length === 0) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ approved: PostItem[] }>('/api/posts/bulk-approve', {
        method: 'POST',
        body: JSON.stringify({
          postIds: selectedIds,
          targetStatus: bulkTargetMode,
        }),
      });
      setSelectedIds([]);
      setBulkConfirmOpen(false);
      await onRefresh();
      setFeedback(`Bulk approved ${res.approved.length} post(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk approval failed.');
    }
  }

  async function handleRejectPost(post: PostItem) {
    setBusyPostId(post.id);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/posts/${post.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Rejected in Post Approval Centre.' }),
      });
      await onRefresh();
      setFeedback(`Rejected "${post.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reject post.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleRegeneratePost(post: PostItem) {
    setBusyPostId(post.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const updated = await apiFetch<PostItem>(`/api/posts/${post.id}/regenerate`, { method: 'POST' });
      await onRefresh();
      setFeedback(`Regenerated "${updated.title}" (Quality Score: ${updated.qualityScore}/100).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI regeneration failed.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleSavePostEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPost) return;
    setBusyPostId(editingPost.id);
    setErrorMsg(null);
    try {
      const validation = await apiFetch<{
        qualityScore: number;
        duplicateCheckPassed: boolean;
        notes: string;
      }>('/api/surrey-oak/posts/validate', {
        method: 'POST',
        body: JSON.stringify({
          title: editDraft.title,
          body: editDraft.body,
          cta: editDraft.cta,
          serviceCategory: editDraft.serviceCategory,
          targetLocation: editDraft.neighbourhood,
          currentPostId: editingPost.id,
        }),
      });

      await apiFetch(`/api/posts/${editingPost.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editDraft,
          scheduledFor: editDraft.scheduledFor ? new Date(editDraft.scheduledFor).toISOString() : null,
          qualityScore: validation.qualityScore,
          duplicateCheckPassed: validation.duplicateCheckPassed,
          brandCheckNotes: validation.notes,
        }),
      });
      setEditingPost(null);
      await onRefresh();
      setFeedback(`Saved edits to "${editDraft.title}" (${validation.qualityScore}/100).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handlePublishNowPartner(post: PostItem) {
    setBusyPostId(post.id);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const updated = await apiFetch<PostItem>(`/api/posts/${post.id}/publish-now`, {
        method: 'POST',
        body: JSON.stringify({ mode: 'published' }),
      });
      await onRefresh();
      setFeedback(`Published "${updated.title}" via Nextdoor Partner API.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Direct API publishing failed.');
      await onRefresh();
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleConfirmManualPublish(e: React.FormEvent) {
    e.preventDefault();
    if (!manualPublishModalPost) return;
    setBusyPostId(manualPublishModalPost.id);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/posts/${manualPublishModalPost.id}/publish-now`, {
        method: 'POST',
        body: JSON.stringify({
          mode: 'manually_published',
          externalPostUrl: manualExternalUrl.trim() || undefined,
        }),
      });
      setManualPublishModalPost(null);
      setManualExternalUrl('');
      await onRefresh();
      setFeedback('Confirmed manual Nextdoor publish and logged to Publishing History.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to confirm manual publish.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleUpdatePublishingMode(mode: PublishingMode) {
    setErrorMsg(null);
    try {
      await apiFetch('/api/automations/settings', {
        method: 'PUT',
        body: JSON.stringify({
          publishingMode: mode,
          requireApprovalForPosts: mode !== 'automatic',
        }),
      });
      await onRefresh();
      setFeedback(`Switched Surrey OAK publishing workflow to ${mode} mode.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch publishing mode.');
    }
  }

  async function handleRunSchedulerCycle() {
    setRunningCycle(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ skippedReason: string | null; postsProcessed: number }>(
        '/api/automations/run-cycle',
        { method: 'POST' }
      );
      await onRefresh();
      setFeedback(
        res.skippedReason
          ? `Scheduler skipped: ${res.skippedReason}`
          : `Scheduler dispatched ${res.postsProcessed} scheduled post(s).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to run scheduled dispatch.');
    } finally {
      setRunningCycle(false);
    }
  }

  // --- SECTION 1: AI POST GENERATOR ---
  if (section === 'ai-generator') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Surrey OAK Landscapes — AI Post Generator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generates British English Nextdoor posts exclusively from Surrey OAK&apos;s verified Knowledge Base, active services A–F, and Surrey locations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('surrey-knowledge-base')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            View Knowledge Base
          </button>
        </div>

        {statusFeedbackBar}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenerateSurreyPosts}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 h-fit"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Post Brief &amp; Brand Grounding</h3>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirmed Service Category (A–F)
              </label>
              <select
                value={serviceCategory}
                onChange={(e) => {
                  setServiceCategory(e.target.value as SurreyOakServiceCategory);
                  setSpecificService('');
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {SURREY_OAK_SERVICE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirmed Sub-Service Focus ({confirmedSubServices.length} confirmed)
              </label>
              <select
                value={specificService}
                onChange={(e) => setSpecificService(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Any confirmed service in {serviceCategory}</option>
                {confirmedSubServices.map((item) => (
                  <option key={item.id} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Target Surrey Location
                </label>
                <select
                  value={targetLocation}
                  onChange={(e) => setTargetLocation(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Content Variation Type
                </label>
                <select
                  value={variationType}
                  onChange={(e) => setVariationType(e.target.value as SurreyOakVariationType)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {SURREY_OAK_VARIATION_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Optional Garden Topic or Seasonal Brief
              </label>
              <textarea
                rows={3}
                value={topicBrief}
                onChange={(e) => setTopicBrief(e.target.value)}
                placeholder="e.g. How vitrified porcelain paving resists British frost and algae in shaded Camberley gardens"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeWebsiteLink}
                  onChange={(e) => setIncludeWebsiteLink(e.target.checked)}
                  className="rounded text-emerald-700"
                />
                <span>Include website consultation link</span>
              </label>
              <div className="flex items-center gap-2 text-xs">
                <span>Variations:</span>
                <select
                  value={variationCount}
                  onChange={(e) => setVariationCount(Number(e.target.value))}
                  className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                </select>
              </div>
            </div>

            {preselectedImage && (
              <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-emerald-900 dark:text-emerald-200">
                  Attached Image: {preselectedImage.title}
                </span>
                <button
                  type="button"
                  onClick={onClearPreselectedImage}
                  className="text-[11px] underline shrink-0"
                >
                  Clear
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={!canGenerate || generating || confirmedSubServices.length === 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 disabled:opacity-50 text-white"
            >
              <Sparkles className={`w-4 h-4 text-lime-400 ${generating ? 'animate-spin' : ''}`} />
              <span>{generating ? 'Generating & Validating...' : 'Generate Brand-Checked Variations'}</span>
            </button>
          </form>

          {/* Generated Variations Panel */}
          <div className="lg:col-span-7 space-y-4">
            {variations.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
                <Sparkles className="w-7 h-7 text-emerald-700 dark:text-lime-400 mx-auto" />
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Ready to draft authentic Surrey OAK Nextdoor posts
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Every generated post is scored against Surrey OAK Landscapes brand guidelines, duplicate post history, and confirmed Knowledge Base offerings before reaching your Approval Centre.
                </p>
              </div>
            ) : (
              variations.map((v, idx) => (
                <div
                  key={`${idx}-${v.title.slice(0, 12)}`}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-emerald-800 dark:text-lime-400">
                        {v.serviceCategory} · {v.variationType}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{v.targetLocation}</span>
                    </div>
                    <div className="flex items-center gap-2">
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
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        {v.validationStale ? (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        ) : v.validationPassed ? (
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {v.validationStale
                            ? 'Post edited — re-validate against Surrey OAK Knowledge Base before Approval'
                            : v.validationPassed
                            ? 'Verified against Surrey OAK Knowledge Base (No hallucinated services or testimonials)'
                            : 'Blocked from Awaiting Approval by Knowledge Base Gate'}
                        </span>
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
                                  brandCheckNotes:
                                    'Post edited — run Knowledge Base validation before submitting for approval.',
                                }
                              : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                                  brandCheckNotes:
                                    'Post edited — run Knowledge Base validation before submitting for approval.',
                                }
                              : item
                          )
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 leading-relaxed"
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
                                    brandCheckNotes:
                                      'Post edited — run Knowledge Base validation before submitting for approval.',
                                  }
                                : item
                            )
                          )
                        }
                        placeholder="Consultation CTA"
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>

                  {/* Portfolio Image Picker + Preview */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="sm:col-span-4">
                      {v.selectedImageUrl ? (
                        <img
                          src={v.selectedImageUrl}
                          alt={v.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-24 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <div className="w-full h-24 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-[11px] text-slate-400">
                          No image
                        </div>
                      )}
                    </div>
                    <div className="sm:col-span-8 space-y-2">
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Attached Portfolio Visual (Suggested: {v.recommendedImageCategory})
                      </label>
                      <select
                        value={v.selectedImageUrl ?? ''}
                        onChange={(e) =>
                          setVariations((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, selectedImageUrl: e.target.value } : item
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">No image attached</option>
                        {approvedImages.map((img) => (
                          <option key={img.id} value={img.imageUrl}>
                            {img.title} ({img.category})
                          </option>
                        ))}
                      </select>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Optional Schedule Date/Time</label>
                        <input
                          type="datetime-local"
                          value={v.scheduledFor ?? ''}
                          onChange={(e) =>
                            setVariations((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, scheduledFor: e.target.value } : item
                              )
                            )
                          }
                          className="w-full px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={Boolean(v.validating)}
                      onClick={() => handleValidateVariation(idx)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-700/40 text-emerald-800 dark:text-lime-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50"
                    >
                      <ShieldCheck className={`w-3.5 h-3.5 ${v.validating ? 'animate-pulse' : ''}`} />
                      <span>{v.validating ? 'Validating...' : 'Validate Against Knowledge Base'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingIdx === idx}
                      onClick={() => handleSaveVariation(idx, 'draft')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      Save as Draft
                    </button>
                    <button
                      type="button"
                      disabled={savingIdx === idx || !v.validationPassed || Boolean(v.validationStale)}
                      title={
                        !v.validationPassed || v.validationStale
                          ? 'Post must pass Knowledge Base validation before entering Approval Centre'
                          : undefined
                      }
                      onClick={() => handleSaveVariation(idx, 'awaiting_approval')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white"
                    >
                      Submit to Approval Centre
                    </button>
                    {canApprove && (
                      <button
                        type="button"
                        disabled={savingIdx === idx || !v.validationPassed || Boolean(v.validationStale)}
                        onClick={() =>
                          handleSaveVariation(idx, accounts.length > 0 ? 'scheduled' : 'approved')
                        }
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white"
                      >
                        {accounts.length > 0 ? 'Approve & Schedule' : 'Approve to Queue'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- SECTION 2: AUTOMATIC PUBLISHING & ASSISTED QUEUE ---
  if (section === 'auto-publishing') {
    const mode = globalSettings?.publishingMode ?? 'approval';
    const readyQueue = posts.filter((p) => p.status === 'approved' || p.status === 'scheduled');
    const partnerAccount = accounts.find((a) => a.connectionType === 'official_partner_api');

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Surrey OAK Landscapes — Publishing Workflow &amp; Queue
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select Manual, Approval, or Automatic publishing mode and dispatch approved posts through Nextdoor.
            </p>
          </div>
          {canManageAuto && (
            <button
              type="button"
              onClick={handleRunSchedulerCycle}
              disabled={runningCycle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-lime-400 ${runningCycle ? 'animate-spin' : ''}`} />
              <span>{runningCycle ? 'Dispatching...' : 'Run Scheduled Dispatch'}</span>
            </button>
          )}
        </div>

        {statusFeedbackBar}

        {/* 3 Publishing Mode Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              {
                key: 'manual' as PublishingMode,
                title: 'Manual Mode',
                desc: 'AI generates drafts only. Nothing is published automatically; team members review, copy, or manually dispatch every post.',
              },
              {
                key: 'approval' as PublishingMode,
                title: 'Approval Mode',
                desc: 'Recommended safeguard. Posts require explicit human approval in the Post Approval Centre before entering publishing or scheduling.',
              },
              {
                key: 'automatic' as PublishingMode,
                title: 'Automatic Mode',
                desc: 'Scheduled Surrey OAK posts dispatch automatically on Europe/London cadence via your Official Nextdoor Partner API account.',
              },
            ] as const
          ).map((m) => {
            const active = mode === m.key;
            return (
              <button
                key={m.key}
                type="button"
                disabled={!canManageAuto}
                onClick={() => handleUpdatePublishingMode(m.key)}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  active
                    ? 'border-emerald-800 dark:border-lime-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">{m.title}</span>
                  {active && <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-lime-400" />}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">{m.desc}</p>
              </button>
            );
          })}
        </div>

        {!partnerAccount && (
          <div className="px-4 py-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
            <span>
              Direct Nextdoor Partner API is not connected. Approved posts below enter the <strong>Ready-to-Publish Assisted Queue</strong> — copy the post, download its image, post directly to Nextdoor, and confirm live status.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('surrey-nextdoor-account')}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-700 text-white shrink-0"
            >
              Configure Nextdoor Account
            </button>
          </div>
        )}

        {/* Ready-to-Publish & Scheduled Queue */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Ready-to-Publish &amp; Scheduled Queue ({readyQueue.length})
            </h3>
            <span className="text-xs text-slate-400 font-mono">{globalSettings?.timezone ?? 'Europe/London'}</span>
          </div>

          {readyQueue.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No approved or scheduled Surrey OAK posts waiting in the queue. Approve posts in the Approval Centre first.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {readyQueue.map((post) => {
                const fullCopy = `${post.title}\n\n${post.body}\n\n${post.cta}\n${post.hashtags}`.trim();
                const busy = busyPostId === post.id;
                return (
                  <div key={post.id} className="py-4 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      {post.imageUrl && (
                        <img
                          src={post.imageUrl}
                          alt={post.title}
                          referrerPolicy="no-referrer"
                          className="w-20 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${getStatusTextClass(post.status)}`}>
                            {formatPostStatusLabel(post.status)}
                          </span>
                          <span className="text-emerald-800 dark:text-lime-400 font-medium">
                            {post.serviceCategory || post.category} · {post.neighbourhood}
                          </span>
                          {post.scheduledFor && (
                            <span className="font-mono tabular-nums text-[11px] text-slate-500">
                              Scheduled: {formatBritishDateTime(post.scheduledFor)}
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">{post.title}</div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{post.body}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await copyTextToClipboard(fullCopy);
                          setFeedback(`Copied full Nextdoor post text for "${post.title}".`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        <span>Copy Text</span>
                      </button>

                      {post.imageUrl && (
                        <a
                          href={post.imageUrl}
                          download={`${post.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Image</span>
                        </a>
                      )}

                      <a
                        href={accounts[0]?.pageUrl || 'https://nextdoor.co.uk/'}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Nextdoor</span>
                      </a>

                      {canPublish && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setManualPublishModalPost(post);
                              setManualExternalUrl('');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                          >
                            <Check className="w-3.5 h-3.5 text-lime-400" />
                            <span>Confirm Manual Publish</span>
                          </button>

                          {partnerAccount && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handlePublishNowPartner(post)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-700 text-emerald-800 dark:text-lime-400"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Publish via API</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Confirm Manual Publish Modal */}
        {manualPublishModalPost && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={handleConfirmManualPublish}
              className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Confirm Manual Nextdoor Publish
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Confirm that &ldquo;{manualPublishModalPost.title}&rdquo; has been posted directly on Nextdoor. Optionally paste the live Nextdoor post URL for Publishing History tracking.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Live Nextdoor Post URL (Optional)
                </label>
                <input
                  type="url"
                  value={manualExternalUrl}
                  onChange={(e) => setManualExternalUrl(e.target.value)}
                  placeholder="https://nextdoor.co.uk/p/..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setManualPublishModalPost(null)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                >
                  Confirm Published
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- SECTION 3: POST APPROVAL CENTRE ---
  if (section === 'approval-centre') {
    const pendingPosts = posts.filter((p) =>
      ['awaiting_approval', 'ai_generated', 'draft', 'failed'].includes(p.status)
    );
    const allPendingSelected =
      pendingPosts.length > 0 && pendingPosts.every((p) => selectedIds.includes(p.id));

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Surrey OAK Landscapes — Post Approval Centre
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Review AI quality score, duplicate-history check, service alignment, and attached image before approval or scheduling.
            </p>
          </div>

          {canApprove && pendingPosts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(allPendingSelected ? [] : pendingPosts.map((p) => p.id))
                }
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {allPendingSelected ? 'Clear Selection' : `Select All (${pendingPosts.length})`}
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => setBulkConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 disabled:opacity-50 text-white"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-lime-400" />
                <span>Bulk Approve ({selectedIds.length})</span>
              </button>
            </div>
          )}
        </div>

        {statusFeedbackBar}

        {pendingPosts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-700 dark:text-lime-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              All Surrey OAK posts have been reviewed
            </div>
            <p className="text-xs text-slate-500">
              Generate fresh posts in the AI Post Generator whenever you are ready.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {pendingPosts.map((post) => {
              const checked = selectedIds.includes(post.id);
              const busy = busyPostId === post.id;
              return (
                <div
                  key={post.id}
                  className={`bg-white dark:bg-slate-900 border rounded-xl p-5 space-y-4 ${
                    checked
                      ? 'border-emerald-700 dark:border-lime-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {canApprove && (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(post.id)
                                ? prev.filter((id) => id !== post.id)
                                : [...prev, post.id]
                            )
                          }
                          aria-label={`Select ${post.title}`}
                          className="mt-1 rounded text-emerald-700"
                        />
                      )}

                      {post.imageUrl && (
                        <img
                          src={post.imageUrl}
                          alt={post.title}
                          referrerPolicy="no-referrer"
                          className="w-24 h-20 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      )}

                      <div className="min-w-0 space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${getStatusTextClass(post.status)}`}>
                            {formatPostStatusLabel(post.status)}
                          </span>
                          <span className="font-semibold text-emerald-800 dark:text-lime-400">
                            {post.serviceCategory || post.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600 dark:text-slate-300">{post.neighbourhood}</span>
                          {post.qualityScore > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                Quality: {post.qualityScore}/100
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className={post.duplicateCheckPassed ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>
                            {post.duplicateCheckPassed ? 'Unique Copy Verified' : 'Near-Duplicate Flagged'}
                          </span>
                        </div>

                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{post.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                          {post.body}
                        </p>
                        {(post.cta || post.hashtags) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {post.cta} {post.hashtags}
                          </div>
                        )}
                        {post.scheduledFor && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 flex items-center gap-1">
                            <CalendarClock className="w-3 h-3" />
                            <span>Target Date/Time: {formatBritishDateTime(post.scheduledFor)}</span>
                          </div>
                        )}
                        {post.errorMessage && (
                          <div className="text-xs text-red-700 dark:text-red-400">{post.errorMessage}</div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditingPost(post);
                        setEditDraft({
                          title: post.title,
                          body: post.body,
                          cta: post.cta,
                          hashtags: post.hashtags,
                          neighbourhood: post.neighbourhood,
                          serviceCategory: post.serviceCategory || 'Garden Design',
                          imageUrl: post.imageUrl,
                          scheduledFor: toLocalDatetimeInput(post.scheduledFor),
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit / Reschedule</span>
                    </button>

                    {canGenerate && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRegeneratePost(post)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        <span>Regenerate</span>
                      </button>
                    )}

                    {canApprove && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRejectPost(post)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApproveSingle(post, 'approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-800 text-emerald-900 dark:text-lime-400"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        {accounts.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApproveSingle(post, 'scheduled')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                          >
                            <CalendarClock className="w-3.5 h-3.5 text-lime-400" />
                            <span>Approve &amp; Schedule</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Final Bulk Approval Confirmation Modal */}
        {bulkConfirmOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Confirm Bulk Approval ({selectedIds.length} Posts)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                You are approving {selectedIds.length} selected Surrey OAK Landscapes post(s). Choose whether to move them to the Ready-to-Publish queue or schedule them on your Surrey Nextdoor cadence.
              </p>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="bulkTargetMode"
                    checked={bulkTargetMode === 'approved'}
                    onChange={() => setBulkTargetMode('approved')}
                  />
                  <span>Approve to Ready-to-Publish Assisted Queue</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="bulkTargetMode"
                    checked={bulkTargetMode === 'scheduled'}
                    onChange={() => setBulkTargetMode('scheduled')}
                  />
                  <span>Approve &amp; Schedule onto Content Calendar</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBulkConfirmOpen(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBulkApproveConfirm}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                >
                  Confirm &amp; Approve
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Edit / Reschedule Post Modal */}
        {editingPost && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={handleSavePostEdit}
              className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Edit &amp; Reschedule Post</h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                  <input
                    required
                    value={editDraft.title}
                    onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Post Copy</label>
                  <textarea
                    required
                    rows={5}
                    value={editDraft.body}
                    onChange={(e) => setEditDraft({ ...editDraft, body: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Service Category (A–F)
                    </label>
                    <select
                      value={editDraft.serviceCategory}
                      onChange={(e) => setEditDraft({ ...editDraft, serviceCategory: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {SURREY_OAK_SERVICE_CATEGORIES.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Target Surrey Town
                    </label>
                    <select
                      value={editDraft.neighbourhood}
                      onChange={(e) => setEditDraft({ ...editDraft, neighbourhood: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {locations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Call to Action
                    </label>
                    <input
                      value={editDraft.cta}
                      onChange={(e) => setEditDraft({ ...editDraft, cta: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Hashtags
                    </label>
                    <input
                      value={editDraft.hashtags}
                      onChange={(e) => setEditDraft({ ...editDraft, hashtags: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Scheduled Date &amp; Time
                    </label>
                    <input
                      type="datetime-local"
                      value={editDraft.scheduledFor}
                      onChange={(e) => setEditDraft({ ...editDraft, scheduledFor: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Attached Portfolio Visual
                    </label>
                    <select
                      value={editDraft.imageUrl}
                      onChange={(e) => setEditDraft({ ...editDraft, imageUrl: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">No image attached</option>
                      {approvedImages.map((img) => (
                        <option key={img.id} value={img.imageUrl}>
                          {img.title} ({img.category})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPost(null)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                >
                  Save &amp; Validate
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- SECTION 4: PUBLISHING HISTORY ---
  const filteredHistory = posts.filter((p) => {
    const matchesStatus =
      historyStatusFilter === 'all' ||
      (historyStatusFilter === 'published_all'
        ? p.status === 'published' || p.status === 'manually_published'
        : p.status === historyStatusFilter);
    const matchesSearch =
      !historySearch.trim() ||
      p.title.toLowerCase().includes(historySearch.toLowerCase()) ||
      p.neighbourhood.toLowerCase().includes(historySearch.toLowerCase()) ||
      p.serviceCategory.toLowerCase().includes(historySearch.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Surrey OAK Landscapes — Publishing History
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Complete audit trail from AI generation and approval through Partner API or confirmed Nextdoor publishing.
          </p>
        </div>
      </div>

      {statusFeedbackBar}

      {/* Filter Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <input
          value={historySearch}
          onChange={(e) => setHistorySearch(e.target.value)}
          placeholder="Search title, Surrey town, or service..."
          className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
        <select
          value={historyStatusFilter}
          onChange={(e) => setHistoryStatusFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
        >
          <option value="all">All Lifecycle Statuses</option>
          <option value="ai_generated">AI Generated</option>
          <option value="draft">Draft</option>
          <option value="awaiting_approval">Awaiting Approval</option>
          <option value="approved">Approved</option>
          <option value="scheduled">Scheduled</option>
          <option value="publishing">Publishing</option>
          <option value="published_all">Published Successfully</option>
          <option value="failed">Publishing Failed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredHistory.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No Surrey OAK posts recorded for this status filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4">Post &amp; Service</th>
                  <th className="py-3 px-4">Target Account &amp; Town</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Timestamps</th>
                  <th className="py-3 px-4">Approval &amp; Method</th>
                  <th className="py-3 px-4">External Reference / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredHistory.map((p) => {
                  const targetAcc = accounts.find((a) => a.id === p.nextdoorAccountId);
                  return (
                    <tr key={p.id} className="align-top">
                      <td className="py-3 px-4 max-w-[260px]">
                        <div className="font-semibold text-slate-900 dark:text-white">{p.title}</div>
                        <div className="text-[11px] text-emerald-800 dark:text-lime-400">
                          {p.serviceCategory || p.category}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800 dark:text-slate-200">
                          {targetAcc?.accountName || 'Not assigned'}
                        </div>
                        <div className="text-[11px] text-slate-500">{p.neighbourhood}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${getStatusTextClass(p.status)}`}>
                          {formatPostStatusLabel(p.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-slate-500 space-y-0.5">
                        <div>Sched: {formatBritishDateTime(p.scheduledFor)}</div>
                        <div>Pub: {formatBritishDateTime(p.publishedAt)}</div>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                        <div>By: {p.approvedBy || 'Pending'}</div>
                        <div>Method: {p.publishingMethod || 'Queue'}</div>
                      </td>
                      <td className="py-3 px-4 text-[11px] max-w-[220px]">
                        {p.externalPostId && (
                          <div className="font-mono text-slate-600 dark:text-slate-300">ID: {p.externalPostId}</div>
                        )}
                        {p.externalPostUrl && (
                          <a
                            href={p.externalPostUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-800 dark:text-lime-400 hover:underline"
                          >
                            <span>View Nextdoor Post</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {p.errorMessage && (
                          <div className="text-red-700 dark:text-red-400">{p.errorMessage}</div>
                        )}
                        {!p.externalPostId && !p.externalPostUrl && !p.errorMessage && (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
