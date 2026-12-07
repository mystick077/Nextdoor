import React, { useState } from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, Download, Edit3 } from 'lucide-react';
import { apiFetch, formatBritishDateTime, toLocalDateKey } from '../lib/api';
import type { DashboardSummary, LeadItem, PostItem, TeamMember } from '../types';

interface SurreyOakAnalyticsViewProps {
  summary: DashboardSummary | null;
  posts: PostItem[];
  leads: LeadItem[];
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
}

export function SurreyOakAnalyticsView({
  summary,
  posts,
  leads,
  currentUser,
  onRefresh,
}: SurreyOakAnalyticsViewProps) {
  const [editingMetricsPost, setEditingMetricsPost] = useState<PostItem | null>(null);
  const [metricsForm, setMetricsForm] = useState({
    viewsCount: 0,
    likesCount: 0,
    recommendationsCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    websiteClicksCount: 0,
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const publishedPosts = posts.filter(
    (p) => p.status === 'published' || p.status === 'manually_published'
  );

  // Compute strictly verified totals from actual published posts & CRM leads
  const totalViews = publishedPosts.reduce((s, p) => s + p.viewsCount, 0);
  const totalLikesAndRecs = publishedPosts.reduce(
    (s, p) => s + p.likesCount + p.recommendationsCount,
    0
  );
  const totalComments = publishedPosts.reduce((s, p) => s + p.commentsCount, 0);
  const totalShares = publishedPosts.reduce((s, p) => s + p.sharesCount, 0);
  const totalWebsiteClicks = publishedPosts.reduce((s, p) => s + p.websiteClicksCount, 0);
  const totalEngagements =
    totalLikesAndRecs + totalComments + totalShares + totalWebsiteClicks;
  const engagementRate =
    totalViews > 0 ? Number(((totalEngagements / totalViews) * 100).toFixed(1)) : 0.0;

  // Best-performing Service Category
  const categoryBuckets = new Map<string, { posts: number; engagement: number }>();
  for (const p of publishedPosts) {
    const key = p.serviceCategory || p.category;
    const prev = categoryBuckets.get(key) ?? { posts: 0, engagement: 0 };
    prev.posts += 1;
    prev.engagement +=
      p.likesCount + p.recommendationsCount + p.commentsCount + p.sharesCount + p.websiteClicksCount;
    categoryBuckets.set(key, prev);
  }
  const topCategories = Array.from(categoryBuckets.entries())
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.engagement - a.engagement);

  // Best-performing Surrey Location
  const locationBuckets = new Map<string, { posts: number; engagement: number }>();
  for (const p of publishedPosts) {
    const key = p.neighbourhood || 'Surrey';
    const prev = locationBuckets.get(key) ?? { posts: 0, engagement: 0 };
    prev.posts += 1;
    prev.engagement +=
      p.likesCount + p.recommendationsCount + p.commentsCount + p.sharesCount + p.websiteClicksCount;
    locationBuckets.set(key, prev);
  }
  const topLocations = Array.from(locationBuckets.entries())
    .map(([location, v]) => ({ location, ...v }))
    .sort((a, b) => b.engagement - a.engagement);

  // Best-performing Post
  const bestPost = [...publishedPosts].sort(
    (a, b) =>
      b.likesCount +
      b.recommendationsCount +
      b.commentsCount +
      b.websiteClicksCount -
      (a.likesCount + a.recommendationsCount + a.commentsCount + a.websiteClicksCount)
  )[0];

  const dailyMetrics = summary?.dailyMetrics ?? [];

  function handleExportCsv() {
    const headers = [
      'Title',
      'Service Category',
      'Surrey Location',
      'Status',
      'Published At',
      'Views',
      'Likes',
      'Recommendations',
      'Comments',
      'Shares',
      'Website Clicks',
    ];
    const rows = publishedPosts.map((p) => [
      `"${p.title.replace(/"/g, '""')}"`,
      `"${(p.serviceCategory || p.category).replace(/"/g, '""')}"`,
      `"${p.neighbourhood.replace(/"/g, '""')}"`,
      p.status,
      p.publishedAt ?? '',
      p.viewsCount,
      p.likesCount,
      p.recommendationsCount,
      p.commentsCount,
      p.sharesCount,
      p.websiteClicksCount,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surrey-oak-nextdoor-analytics-${toLocalDateKey(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportJson() {
    const payload = {
      business: 'Surrey OAK Landscapes',
      exportedAt: new Date().toISOString(),
      verifiedTotals: {
        postsPublished: publishedPosts.length,
        views: totalViews,
        likesAndRecommendations: totalLikesAndRecs,
        comments: totalComments,
        shares: totalShares,
        websiteClicks: totalWebsiteClicks,
        engagementRate,
        enquiriesAndLeads: leads.length,
      },
      publishedPosts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surrey-oak-nextdoor-report-${toLocalDateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveVerifiedMetrics(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMetricsPost) return;
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/posts/${editingMetricsPost.id}/engagement`, {
        method: 'POST',
        body: JSON.stringify(metricsForm),
      });
      setEditingMetricsPost(null);
      await onRefresh();
      setFeedback('Saved verified Nextdoor engagement metrics.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save verified engagement metrics.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Surrey OAK Landscapes — Nextdoor Analytics &amp; Reports
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Displays strictly real, verified performance data recorded from connected Nextdoor posts. Zero fabricated numbers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 8 Verified Analytics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: 'Posts Published', value: publishedPosts.length },
          { label: 'Post Views', value: totalViews },
          { label: 'Likes & Recommendations', value: totalLikesAndRecs },
          { label: 'Comments & Shares', value: totalComments + totalShares },
          { label: 'Engagement Rate', value: `${engagementRate}%` },
          { label: 'Website Clicks', value: totalWebsiteClicks },
          { label: 'Customer Enquiries', value: summary?.stats.repliesReceived ?? 0 },
          { label: 'Leads Generated', value: leads.length },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{card.label}</div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Top Service, Post & Surrey Location */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Best-Performing Service Category
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {topCategories[0]?.category ?? 'No published data yet'}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {topCategories[0]
              ? `${topCategories[0].posts} post(s) · ${topCategories[0].engagement} total interactions`
              : 'Publish posts to track category engagement'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Best-Performing Post
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            {bestPost ? bestPost.title : 'No published posts yet'}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {bestPost
              ? `${bestPost.viewsCount} views · ${bestPost.likesCount + bestPost.recommendationsCount} likes/recs · ${bestPost.websiteClicksCount} clicks`
              : 'Metrics update automatically or via verified entry'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Best-Performing Surrey Location
          </div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {topLocations[0]?.location ?? 'No location metrics yet'}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {topLocations[0]
              ? `${topLocations[0].posts} post(s) · ${topLocations[0].engagement} total interactions`
              : 'Target towns tracked upon publishing'}
          </div>
        </div>
      </div>

      {/* Recorded Activity Timeline Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Weekly &amp; Monthly Recorded Activity
          </h3>
          <BarChart3 className="w-4 h-4 text-slate-400" />
        </div>

        {dailyMetrics.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Zero published Nextdoor activity recorded yet for Surrey OAK Landscapes. Verified charts will populate automatically once posts are published.
          </div>
        ) : (
          <div className="space-y-2">
            {dailyMetrics.map((m) => (
              <div key={m.date} className="flex items-center gap-3 text-xs">
                <span className="w-24 font-mono tabular-nums text-slate-500 shrink-0">{m.date}</span>
                <div className="flex-1 bg-slate-100 dark:bg-slate-800 rounded h-3 overflow-hidden">
                  <div
                    className="bg-emerald-800 dark:bg-lime-500 h-full"
                    style={{
                      width: `${Math.min(100, Math.max(8, (m.postsPublished * 25) + m.likesAndRecs * 4))}%`,
                    }}
                  />
                </div>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                  {m.postsPublished} post · {m.likesAndRecs} likes/recs · {m.leadsGenerated} leads
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Published Posts Table with Verified Metrics Entry */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Published Posts — Verified Metrics Log ({publishedPosts.length})
          </h3>
        </div>
        {publishedPosts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No published Surrey OAK posts yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4">Post Title</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Published</th>
                  <th className="py-3 px-4">Views</th>
                  <th className="py-3 px-4">Likes &amp; Recs</th>
                  <th className="py-3 px-4">Comments</th>
                  <th className="py-3 px-4">Clicks</th>
                  <th className="py-3 px-4 text-right">Record Verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {publishedPosts.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{p.title}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{p.neighbourhood}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-slate-500">
                      {formatBritishDateTime(p.publishedAt)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{p.viewsCount}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {p.likesCount + p.recommendationsCount}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{p.commentsCount}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{p.websiteClicksCount}</td>
                    <td className="py-3 px-4 text-right">
                      {currentUser.permissions.canPublish && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMetricsPost(p);
                            setMetricsForm({
                              viewsCount: p.viewsCount,
                              likesCount: p.likesCount,
                              recommendationsCount: p.recommendationsCount,
                              commentsCount: p.commentsCount,
                              sharesCount: p.sharesCount,
                              websiteClicksCount: p.websiteClicksCount,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Update</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record Verified Metrics Modal */}
      {editingMetricsPost && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveVerifiedMetrics}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Record Verified Nextdoor Metrics
            </h3>
            <p className="text-xs text-slate-500">{editingMetricsPost.title}</p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Views</label>
                <input
                  type="number"
                  min={0}
                  value={metricsForm.viewsCount}
                  onChange={(e) => setMetricsForm({ ...metricsForm, viewsCount: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Likes</label>
                <input
                  type="number"
                  min={0}
                  value={metricsForm.likesCount}
                  onChange={(e) => setMetricsForm({ ...metricsForm, likesCount: Number(e.target.value) })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Recommendations</label>
                <input
                  type="number"
                  min={0}
                  value={metricsForm.recommendationsCount}
                  onChange={(e) =>
                    setMetricsForm({ ...metricsForm, recommendationsCount: Number(e.target.value) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Comments</label>
                <input
                  type="number"
                  min={0}
                  value={metricsForm.commentsCount}
                  onChange={(e) =>
                    setMetricsForm({ ...metricsForm, commentsCount: Number(e.target.value) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Shares</label>
                <input
                  type="number"
                  min={0}
                  value={metricsForm.sharesCount}
                  onChange={(e) =>
                    setMetricsForm({ ...metricsForm, sharesCount: Number(e.target.value) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Website Clicks</label>
                <input
                  type="number"
                  min={0}
                  value={metricsForm.websiteClicksCount}
                  onChange={(e) =>
                    setMetricsForm({ ...metricsForm, websiteClicksCount: Number(e.target.value) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMetricsPost(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 text-white"
              >
                Save Verified Metrics
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
