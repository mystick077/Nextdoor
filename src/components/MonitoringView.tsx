import React, { useEffect, useState } from 'react';
import {
  Radar,
  Sparkles,
  ShieldAlert,
  CheckCircle2,
  Settings2,
  RefreshCw,
  MessageSquarePlus,
  ExternalLink,
  XCircle,
} from 'lucide-react';
import { apiFetch, COMMENT_CATEGORIES, formatBritishDateTime } from '../lib/api';
import type {
  BusinessProfile,
  CommentCategory,
  MonitoredDiscussion,
  MonitoringConfig,
  OpportunityPriority,
  TeamMember,
} from '../types';

interface MonitoringViewProps {
  config: MonitoringConfig | null;
  discussions: MonitoredDiscussion[];
  activeProfile: BusinessProfile | null;
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
}

export function MonitoringView({
  config,
  discussions,
  activeProfile,
  currentUser,
  onRefresh,
}: MonitoringViewProps) {
  const [priorityFilter, setPriorityFilter] = useState<'all' | OpportunityPriority>('all');
  const [selectedCommentCategory, setSelectedCommentCategory] = useState<CommentCategory>(
    'Responses to recommendations requests'
  );
  const [showConfigEditor, setShowConfigEditor] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add / Score new discussion form
  const [title, setTitle] = useState('');
  const [snippet, setSnippet] = useState('');
  const [neighbourhood, setNeighbourhood] = useState(config?.neighbourhoods[0] ?? 'Camberley');
  const [postcode, setPostcode] = useState(config?.postcodes[0] ?? 'GU16 7ER');
  const [authorDisplay, setAuthorDisplay] = useState('');
  const [discussionUrl, setDiscussionUrl] = useState('');
  const [scoring, setScoring] = useState(false);

  // Manual comment modal
  const [manualDiscussion, setManualDiscussion] = useState<MonitoredDiscussion | null>(null);
  const [manualCommentText, setManualCommentText] = useState('');
  const [manualCategory, setManualCategory] = useState<CommentCategory>('Helpful community advice');

  // Config draft state synced via useEffect
  const [citiesText, setCitiesText] = useState(config?.targetCities.join(', ') ?? '');
  const [neighbourhoodsText, setNeighbourhoodsText] = useState(config?.neighbourhoods.join(', ') ?? '');
  const [postcodesText, setPostcodesText] = useState(config?.postcodes.join(', ') ?? '');
  const [keywordsText, setKeywordsText] = useState(config?.discussionKeywords.join(', ') ?? '');
  const [competitorsText, setCompetitorsText] = useState(config?.competitorNames.join(', ') ?? '');
  const [industryText, setIndustryText] = useState(config?.industryKeywords.join(', ') ?? '');

  useEffect(() => {
    setCitiesText(config?.targetCities.join(', ') ?? '');
    setNeighbourhoodsText(config?.neighbourhoods.join(', ') ?? '');
    setPostcodesText(config?.postcodes.join(', ') ?? '');
    setKeywordsText(config?.discussionKeywords.join(', ') ?? '');
    setCompetitorsText(config?.competitorNames.join(', ') ?? '');
    setIndustryText(config?.industryKeywords.join(', ') ?? '');
    if (config?.neighbourhoods[0]) setNeighbourhood(config.neighbourhoods[0]);
    if (config?.postcodes[0]) setPostcode(config.postcodes[0]);
  }, [config]);

  function parseCsv(val: string): string[] {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/monitoring/config', {
        method: 'PUT',
        body: JSON.stringify({
          businessProfileId: activeProfile?.id ?? config?.businessProfileId,
          targetCities: parseCsv(citiesText),
          serviceAreas: parseCsv(citiesText),
          neighbourhoods: parseCsv(neighbourhoodsText),
          postcodes: parseCsv(postcodesText),
          discussionKeywords: parseCsv(keywordsText),
          competitorNames: parseCsv(competitorsText),
          industryKeywords: parseCsv(industryText),
        }),
      });
      setShowConfigEditor(false);
      await onRefresh();
      setFeedback({ type: 'success', message: 'Monitoring areas and keywords updated.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to save config' });
    }
  }

  async function handleRunAiScan() {
    setScanning(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ scannedCount: number }>('/api/monitoring/scan', { method: 'POST' });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `AI relevance scan completed across ${res.scannedCount} active neighbourhood discussion(s).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Scan failed' });
    } finally {
      setScanning(false);
    }
  }

  async function handleAnalyseDiscussion(e: React.FormEvent) {
    e.preventDefault();
    setScoring(true);
    setFeedback(null);
    try {
      await apiFetch('/api/monitoring/discussions', {
        method: 'POST',
        body: JSON.stringify({
          authorDisplay: authorDisplay || 'Local Resident',
          neighbourhood,
          city: config?.targetCities[0] ?? 'Camberley',
          postcode,
          title,
          snippet,
          discussionUrl: discussionUrl.trim() || undefined,
        }),
      });
      setTitle('');
      setSnippet('');
      setAuthorDisplay('');
      setDiscussionUrl('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Discussion scored by AI against your service areas and keywords.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Scoring failed' });
    } finally {
      setScoring(false);
    }
  }

  async function handleDismissDiscussion(discussionId: string) {
    setBusyId(discussionId);
    setFeedback(null);
    try {
      await apiFetch(`/api/monitoring/${discussionId}/dismiss`, { method: 'POST' });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Discussion dismissed from active opportunities.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to dismiss discussion.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDraftComment(discussionId: string) {
    setBusyId(discussionId);
    setFeedback(null);
    try {
      const res = await apiFetch<{ skipped: boolean; evaluation: { reasoning: string } }>(
        `/api/monitoring/${discussionId}/draft-comment`,
        {
          method: 'POST',
          body: JSON.stringify({ category: selectedCommentCategory }),
        }
      );
      await onRefresh();
      setFeedback({
        type: res.skipped ? 'error' : 'success',
        message: res.skipped
          ? `Policy guard declined commenting: ${res.evaluation.reasoning}`
          : 'Compliant comment drafted and added to the Comments Queue for approval.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Drafting failed' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveManualComment(e: React.FormEvent) {
    e.preventDefault();
    if (!manualDiscussion || !manualCommentText.trim()) return;
    setFeedback(null);
    try {
      await apiFetch('/api/comments', {
        method: 'POST',
        body: JSON.stringify({
          discussionId: manualDiscussion.id,
          category: manualCategory,
          commentText: manualCommentText,
        }),
      });
      setManualDiscussion(null);
      setManualCommentText('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Manual comment added to the Comments Queue.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to save manual comment' });
    }
  }

  const filtered = discussions.filter((d) => (priorityFilter === 'all' ? true : d.priority === priorityFilter));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Local Discussion Monitoring</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Monitors authorised neighbourhood discussions by postcode, city, and service keywords. No unsolicited private messages are ever sent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentUser.permissions.canGenerateAI && (
            <button
              onClick={handleRunAiScan}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>{scanning ? 'Scanning...' : 'Run AI Relevance Scan'}</span>
            </button>
          )}

          {currentUser.permissions.canManageAutomations && (
            <button
              onClick={() => setShowConfigEditor(!showConfigEditor)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>{showConfigEditor ? 'Hide Area & Keyword Rules' : 'Configure Areas & Keywords'}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <ShieldAlert className="w-4 h-4 shrink-0" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {showConfigEditor && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Target Locations &amp; Keyword Rules</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Target Cities</label>
              <input
                type="text"
                value={citiesText}
                onChange={(e) => setCitiesText(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Neighbourhoods</label>
              <input
                type="text"
                value={neighbourhoodsText}
                onChange={(e) => setNeighbourhoodsText(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Postcodes</label>
              <input
                type="text"
                value={postcodesText}
                onChange={(e) => setPostcodesText(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Discussion Keywords</label>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Competitor Names</label>
              <input
                type="text"
                value={competitorsText}
                onChange={(e) => setCompetitorsText(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Industry Keywords</label>
              <input
                type="text"
                value={industryText}
                onChange={(e) => setIndustryText(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white">
              Save Monitoring Rules
            </button>
          </div>
        </form>
      )}

      {/* Score / Evaluate New Discussion */}
      <form
        onSubmit={handleAnalyseDiscussion}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Radar className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <span>Evaluate &amp; Score a Nextdoor Thread</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Discussion headline (e.g. Quote needed for garden wall)"
            className="md:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={neighbourhood}
            onChange={(e) => setNeighbourhood(e.target.value)}
            placeholder="Neighbourhood"
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={postcode}
            onChange={(e) => setPostcode(e.target.value)}
            placeholder="Postcode (e.g. GU16 7ER)"
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={authorDisplay}
            onChange={(e) => setAuthorDisplay(e.target.value)}
            placeholder="Resident name (optional)"
            className="sm:w-44 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <input
            type="url"
            value={discussionUrl}
            onChange={(e) => setDiscussionUrl(e.target.value)}
            placeholder="Nextdoor thread URL (optional)"
            className="sm:w-56 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            required
            value={snippet}
            onChange={(e) => setSnippet(e.target.value)}
            placeholder="Paste thread excerpt to calculate AI relevance score and opportunity tier..."
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={scoring || !currentUser.permissions.canGenerateAI}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap disabled:opacity-50"
          >
            {scoring ? 'Scoring...' : 'Score Opportunity'}
          </button>
        </div>
      </form>

      {/* Filter & Comment Category Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['all', 'High Priority', 'Medium Priority', 'Low Priority', 'Not Relevant'] as const).map((tier) => (
            <button
              key={tier}
              onClick={() => setPriorityFilter(tier)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                priorityFilter === tier
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tier === 'all' ? `All Opportunities (${discussions.length})` : tier}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Draft as:</span>
          <select
            value={selectedCommentCategory}
            onChange={(e) => setSelectedCommentCategory(e.target.value as CommentCategory)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            {COMMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Discussions List */}
      <div className="space-y-4">
        {filtered.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No monitored discussions match this filter.
          </div>
        ) : (
          filtered.map((d) => (
            <div key={d.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`font-semibold ${
                      d.priority === 'High Priority'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : d.priority === 'Medium Priority'
                          ? 'text-amber-700 dark:text-amber-400'
                          : d.priority === 'Not Relevant'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {d.priority}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Relevance {d.relevanceScore}/100</span>
                  <span aria-hidden="true">·</span>
                  <span>{d.neighbourhood} ({d.postcode})</span>
                  <span aria-hidden="true">·</span>
                  <span>{d.authorDisplay}</span>
                </div>
                <span className="font-mono tabular-nums">{formatBritishDateTime(d.detectedAt)}</span>
              </div>

              <h3 className="text-base font-semibold text-slate-900 dark:text-white">{d.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{d.snippet}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                AI Assessment: {d.aiReasoning}
                {d.matchedKeywords.length > 0 && ` · Matched: ${d.matchedKeywords.join(', ')}`}
              </p>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span className="capitalize">Status: {d.status.replace(/_/g, ' ')}</span>
                  {d.discussionUrl && (
                    <a
                      href={d.discussionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      <span>Open Thread</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {d.priority !== 'Not Relevant' && d.status !== 'dismissed' && currentUser.permissions.canGenerateAI && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDismissDiscussion(d.id)}
                      disabled={busyId === d.id}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Dismiss</span>
                    </button>

                    <button
                      onClick={() => {
                        setManualDiscussion(d);
                        setManualCommentText('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>Write Manual Comment</span>
                    </button>

                    <button
                      onClick={() => handleDraftComment(d.id)}
                      disabled={busyId === d.id}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{busyId === d.id ? 'Drafting Comment...' : 'Draft Compliant Comment'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Write Manual Comment Modal */}
      {manualDiscussion && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveManualComment}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Write Manual Comment</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{manualDiscussion.title}</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Comment Category</label>
              <select
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value as CommentCategory)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {COMMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Helpful Community Comment</label>
              <textarea
                rows={4}
                required
                placeholder="Share transparent, helpful advice identifying your business honestly..."
                value={manualCommentText}
                onChange={(e) => setManualCommentText(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualDiscussion(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Queue for Approval
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
