import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Send,
  Trash2,
  Edit3,
  MessageSquarePlus,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, copyTextToClipboard, formatBritishDateTime } from '../lib/api';
import type {
  AutomationGlobalSettings,
  CommentQueueItem,
  IncomingReply,
  PostItem,
  ReplyMode,
  TeamMember,
} from '../types';

interface CommentsRepliesViewProps {
  comments: CommentQueueItem[];
  replies: IncomingReply[];
  posts: PostItem[];
  globalSettings: AutomationGlobalSettings | null;
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
}

export function CommentsRepliesView({
  comments,
  replies,
  posts,
  globalSettings,
  currentUser,
  onRefresh,
}: CommentsRepliesViewProps) {
  const [activeTab, setActiveTab] = useState<'comments' | 'replies'>('comments');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Incoming comment analysis tester
  const [simPostId, setSimPostId] = useState(posts[0]?.id ?? '');
  const [simAuthor, setSimAuthor] = useState('');
  const [simArea, setSimArea] = useState('Camberley');
  const [simText, setSimText] = useState('');
  const [simSubmitting, setSimSubmitting] = useState(false);

  useEffect(() => {
    if (posts.length > 0 && !posts.some((p) => p.id === simPostId)) {
      setSimPostId(posts[0].id);
    }
  }, [posts, simPostId]);

  async function handleCopy(id: string, text: string) {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  }

  async function handleSaveCommentEdit(id: string) {
    try {
      await apiFetch(`/api/comments/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ commentText: editingCommentText }),
      });
      setEditingCommentId(null);
      await onRefresh();
      setFeedback({ type: 'success', message: 'Comment text updated.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  async function handleApproveComment(id: string, publishImmediately: boolean) {
    try {
      await apiFetch(`/api/comments/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ publishImmediately }),
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: publishImmediately ? 'Comment approved and published.' : 'Comment approved and scheduled.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Approval failed' });
    }
  }

  async function handleMarkCommentManual(id: string) {
    try {
      await apiFetch(`/api/comments/${id}/mark-manual`, { method: 'POST' });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Marked comment as manually published.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Action failed' });
    }
  }

  async function handleDeleteComment(id: string) {
    try {
      await apiFetch(`/api/comments/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Delete failed' });
    }
  }

  async function handleGlobalReplyModeChange(mode: ReplyMode) {
    try {
      await apiFetch('/api/automations/settings', {
        method: 'PUT',
        body: JSON.stringify({ defaultReplyMode: mode }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `Global default reply mode set to ${mode}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to update reply mode' });
    }
  }

  async function handleThreadReplyModeChange(replyId: string, mode: ReplyMode) {
    try {
      await apiFetch(`/api/replies/${replyId}/mode`, {
        method: 'PUT',
        body: JSON.stringify({ replyMode: mode }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `Updated thread reply mode to ${mode}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to update thread mode' });
    }
  }

  async function handleIngestReply(e: React.FormEvent) {
    e.preventDefault();
    if (!simText.trim()) return;
    setSimSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/replies/ingest', {
        method: 'POST',
        body: JSON.stringify({
          postId: simPostId || undefined,
          authorName: simAuthor || 'Local Resident',
          neighbourhood: simArea,
          commentText: simText,
          replyMode: globalSettings?.defaultReplyMode ?? 'approval',
        }),
      });
      setSimAuthor('');
      setSimText('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Comment analysed for intent, sentiment, pricing match, and escalation.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Analysis failed' });
    } finally {
      setSimSubmitting(false);
    }
  }

  async function handleSendReply(rep: IncomingReply, manual: boolean) {
    const text = (replyDrafts[rep.id] ?? rep.aiSuggestedReply).trim();
    if (!text) return;
    try {
      await apiFetch(`/api/replies/${rep.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ replyText: text, manual }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `Reply recorded for ${rep.authorName}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to send reply' });
    }
  }

  const currentReplyMode = globalSettings?.defaultReplyMode ?? 'approval';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Comments &amp; AI Reply Management</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Policy-compliant thread comments and contextual replies grounded in approved business pricing data.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            onClick={() => setActiveTab('comments')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'comments'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Smart Comments ({comments.length})
          </button>
          <button
            onClick={() => setActiveTab('replies')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'replies'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Incoming Replies ({replies.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {activeTab === 'comments' ? (
        <div className="space-y-4">
          {comments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No comments queued yet. Visit Community Monitoring to evaluate discussions and draft compliant comments.
            </div>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-medium ${
                        c.status === 'published' || c.status === 'manually_published'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : c.status === 'awaiting_approval'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-sky-700 dark:text-sky-400'
                      }`}
                    >
                      {c.status.replace(/_/g, ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{c.category}</span>
                    {c.neighbourhood && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{c.neighbourhood}</span>
                      </>
                    )}
                  </div>
                  <span className="font-mono tabular-nums">{formatBritishDateTime(c.publishedAt ?? c.createdAt)}</span>
                </div>

                {c.discussionTitle && (
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Thread: {c.discussionTitle}
                  </div>
                )}

                {editingCommentId === c.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={editingCommentText}
                      onChange={(e) => setEditingCommentText(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleSaveCommentEdit(c.id)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditingCommentId(null)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">{c.commentText}</p>
                )}

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Relevance: {c.relevanceCheckPassed ? 'Verified' : 'Review'}
                  </span>
                  <span>Uniqueness: {c.repetitionCheckPassed ? 'Original phrasing' : 'Check similarity'}</span>
                  <span className="truncate">{c.complianceNotes}</span>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleCopy(c.id, c.commentText)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {copiedId === c.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === c.id ? 'Copied' : 'Copy Comment'}</span>
                    </button>

                    {currentUser.permissions.canGenerateAI && (
                      <button
                        onClick={() => {
                          setEditingCommentId(c.id);
                          setEditingCommentText(c.commentText);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    )}

                    {c.status === 'awaiting_approval' && currentUser.permissions.canApprove && (
                      <>
                        <button
                          onClick={() => handleApproveComment(c.id, false)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
                        >
                          Approve &amp; Schedule
                        </button>
                        <button
                          onClick={() => handleApproveComment(c.id, true)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-700/30 text-emerald-700 dark:text-emerald-400"
                        >
                          Publish Now
                        </button>
                      </>
                    )}

                    {(c.status === 'awaiting_approval' || c.status === 'scheduled') && currentUser.permissions.canPublish && (
                      <button
                        onClick={() => handleMarkCommentManual(c.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                      >
                        Mark Manually Published
                      </button>
                    )}
                  </div>

                  {currentUser.permissions.canApprove && (
                    <button
                      onClick={() => handleDeleteComment(c.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                      title="Delete comment"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Reply Automation Mode Switch */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Default Reply Automation Mode</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Automatic Mode replies to approved low-risk questions; Approval Mode queues drafts; Manual Mode leaves replies to your team.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['automatic', 'approval', 'manual'] as ReplyMode[]).map((m) => (
                <button
                  key={m}
                  disabled={!currentUser.permissions.canManageAutomations}
                  onClick={() => handleGlobalReplyModeChange(m)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                    currentReplyMode === m
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {m} Mode
                </button>
              ))}
            </div>
          </div>

          {/* Analyse / Ingest New Incoming Comment */}
          <form
            onSubmit={handleIngestReply}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <MessageSquarePlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Analyse Incoming Post Comment &amp; Draft Contextual Reply</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={simPostId}
                onChange={(e) => setSimPostId(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {posts.length === 0 ? (
                  <option value="">General Business Thread</option>
                ) : (
                  posts.map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))
                )}
              </select>
              <input
                type="text"
                value={simAuthor}
                onChange={(e) => setSimAuthor(e.target.value)}
                placeholder="Resident name (e.g. Sarah Jenkins)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={simArea}
                onChange={(e) => setSimArea(e.target.value)}
                placeholder="Neighbourhood"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                required
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="Paste incoming Nextdoor comment (e.g. Could you survey our Camberley garden for a porcelain patio?)"
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={simSubmitting || !currentUser.permissions.canGenerateAI}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap disabled:opacity-50"
              >
                {simSubmitting ? 'Analysing...' : 'Analyse & Draft Reply'}
              </button>
            </div>
          </form>

          {/* Replies List */}
          <div className="space-y-4">
            {replies.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No incoming replies logged for this business profile yet.
              </div>
            ) : (
              replies.map((rep) => {
                const draftText = replyDrafts[rep.id] ?? rep.finalReply ?? rep.aiSuggestedReply;
                return (
                  <div key={rep.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{rep.authorName}</span>
                        <span>({rep.neighbourhood})</span>
                        <span aria-hidden="true">·</span>
                        <span>Intent: {rep.intent.replace(/_/g, ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            rep.sentiment === 'negative'
                              ? 'text-red-600 dark:text-red-400 font-medium'
                              : 'text-emerald-700 dark:text-emerald-400 font-medium'
                          }
                        >
                          {rep.sentiment} sentiment
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={rep.replyMode}
                          disabled={!currentUser.permissions.canManageAutomations}
                          onChange={(e) => handleThreadReplyModeChange(rep.id, e.target.value as ReplyMode)}
                          aria-label="Thread reply mode"
                          className="px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 capitalize"
                        >
                          <option value="automatic">Automatic mode</option>
                          <option value="approval">Approval mode</option>
                          <option value="manual">Manual mode</option>
                        </select>
                        <span className="font-mono tabular-nums">{formatBritishDateTime(rep.receivedAt)}</span>
                      </div>
                    </div>

                    {rep.escalated && (
                      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Negative feedback detected — escalated to administrator. Automatic replying is disabled for this thread.</span>
                      </div>
                    )}

                    <div className="space-y-2">
                      {rep.conversationHistory.map((msg) => (
                        <div
                          key={msg.id}
                          className={`px-3.5 py-2.5 rounded-lg text-sm ${
                            msg.sender === 'resident'
                              ? 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                              : 'bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-900 dark:text-emerald-100 border border-emerald-200/70 dark:border-emerald-900/60'
                          }`}
                        >
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                            {msg.authorName} · {formatBritishDateTime(msg.timestamp)}
                          </div>
                          <p>{msg.message}</p>
                        </div>
                      ))}
                    </div>

                    {rep.status !== 'replied' && rep.status !== 'manually_replied' ? (
                      <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          AI Suggested Reply (grounded in approved pricing &amp; service info)
                        </label>
                        <textarea
                          rows={3}
                          value={draftText}
                          onChange={(e) => setReplyDrafts({ ...replyDrafts, [rep.id]: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          {currentUser.permissions.canPublish && (
                            <>
                              <button
                                onClick={() => handleSendReply(rep, false)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Approve &amp; Send Reply</span>
                              </button>
                              <button
                                onClick={() => handleSendReply(rep, true)}
                                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                              >
                                Mark Manually Replied
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {rep.status === 'manually_replied' ? 'Manually replied' : 'AI reply sent'} on {formatBritishDateTime(rep.repliedAt)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
