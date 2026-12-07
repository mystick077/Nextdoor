import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { toLocalDateKey } from '../lib/api';
import type { DashboardSummary, LeadItem, PostItem } from '../types';
import { InteractiveAreaChart, InteractiveDualBarChart } from './Charts';

interface AnalyticsReportsViewProps {
  summary: DashboardSummary | null;
  posts: PostItem[];
  leads: LeadItem[];
}

export function AnalyticsReportsView({ summary, posts, leads }: AnalyticsReportsViewProps) {
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  if (!summary) return null;

  const todayKey = toLocalDateKey(new Date());
  const weekCutoff = toLocalDateKey(new Date(Date.now() - 6 * 86400000));
  const monthCutoff = toLocalDateKey(new Date(Date.now() - 29 * 86400000));

  const slice =
    reportPeriod === 'daily'
      ? summary.dailyMetrics.filter((m) => m.date === todayKey)
      : reportPeriod === 'weekly'
        ? summary.dailyMetrics.filter((m) => m.date >= weekCutoff)
        : summary.dailyMetrics.filter((m) => m.date >= monthCutoff);

  const totalPosts = slice.reduce((s, m) => s + m.postsPublished, 0);
  const totalComments = slice.reduce((s, m) => s + m.commentsPublished, 0);
  const totalReplies = slice.reduce((s, m) => s + m.repliesReceived, 0);
  const totalLikes = slice.reduce((s, m) => s + m.likesAndRecs, 0);
  const totalLeads = slice.reduce((s, m) => s + m.leadsGenerated, 0);
  const avgEngagement = slice.length > 0 ? (slice.reduce((s, m) => s + m.engagementRate, 0) / slice.length).toFixed(1) : '0.0';

  function exportCsvReport() {
    const header = 'Date,Posts Published,Comments Published,Replies Received,Likes & Recommendations,Leads Generated,Engagement Rate (%)\n';
    const rows = slice
      .map((m) => `${m.date},${m.postsPublished},${m.commentsPublished},${m.repliesReceived},${m.likesAndRecs},${m.leadsGenerated},${m.engagementRate}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surrey-oak-landscapes-${reportPeriod}-report-${todayKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportJsonReport() {
    const payload = {
      generatedAt: new Date().toISOString(),
      period: reportPeriod,
      summaryStats: summary!.stats,
      periodTotals: {
        postsPublished: totalPosts,
        commentsPublished: totalComments,
        repliesReceived: totalReplies,
        likesAndRecommendations: totalLikes,
        leadsGenerated: totalLeads,
        averageEngagementRate: Number(avgEngagement),
      },
      categoryPerformance: summary!.categoryPerformance,
      dailyMetrics: slice,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surrey-oak-landscapes-${reportPeriod}-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const convertedLeads = leads.filter((l) => l.status === 'Converted').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Analytics &amp; Performance Reports</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Generate daily, weekly, and monthly Nextdoor engagement and lead conversion reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setReportPeriod(p)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                  reportPeriod === p
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {p} Report
              </button>
            ))}
          </div>

          <button
            onClick={exportCsvReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            onClick={exportJsonReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Posts Published', val: totalPosts },
          { label: 'Comments Published', val: totalComments },
          { label: 'Replies Received', val: totalReplies },
          { label: 'Likes & Recs', val: totalLikes },
          { label: 'Leads Generated', val: totalLeads },
          { label: 'Avg Engagement', val: `${avgEngagement}%` },
        ].map((k) => (
          <div key={k.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">{k.val}</div>
          </div>
        ))}
      </div>

      {/* 3 Core Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">Monthly Audience Engagement Trend</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">30-day engagement rate trajectory (%)</p>
          <InteractiveAreaChart data={summary.dailyMetrics} valueKey="engagementRate" unit="%" strokeColor="#15803d" />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">Comments vs Replies Performance</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Outgoing helpful comments against neighbour replies</p>
          <InteractiveDualBarChart
            data={summary.dailyMetrics}
            primaryKey="commentsPublished"
            secondaryKey="repliesReceived"
            primaryLabel="Comments Published"
            secondaryLabel="Replies Received"
            primaryColor="#0284c7"
            secondaryColor="#94a3b8"
          />
        </div>
      </div>

      {/* Category Breakdown Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Content Category Performance Matrix</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {posts.length} tracked posts · {convertedLeads} converted CRM leads
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6">Category</th>
                <th className="py-3 px-6 text-right">Posts</th>
                <th className="py-3 px-6 text-right">Engagement Score</th>
                <th className="py-3 px-6 text-right">Attributed Enquiries</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {summary.categoryPerformance.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 px-6 text-center text-slate-500 dark:text-slate-400">
                    No category performance records yet for Surrey OAK Landscapes.
                  </td>
                </tr>
              ) : (
                summary.categoryPerformance.map((cat) => (
                  <tr key={cat.category} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-6 font-medium text-slate-900 dark:text-white">{cat.category}</td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">{cat.posts}</td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">{cat.engagement}</td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">{cat.leads}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
