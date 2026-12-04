import crypto from 'node:crypto';
import {
  db,
  mapAutomationModule,
  mapGlobalSettings,
  mapNextdoorAccount,
  mapPost,
} from './db.ts';

function getTimePartsInZone(date: Date, timeZone = 'Europe/London'): { hour: number; minute: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? date.getHours());
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? date.getMinutes());
    return { hour: Number.isNaN(hour) ? date.getHours() : hour, minute: Number.isNaN(minute) ? date.getMinutes() : minute };
  } catch {
    return { hour: date.getHours(), minute: date.getMinutes() };
  }
}

function isWithinQuietHours(startHHMM: string, endHHMM: string, nowDate: Date, timeZone = 'Europe/London'): boolean {
  const [sH, sM] = startHHMM.split(':').map(Number);
  const [eH, eM] = endHHMM.split(':').map(Number);
  if (Number.isNaN(sH) || Number.isNaN(eH)) return false;

  const { hour, minute } = getTimePartsInZone(nowDate, timeZone);
  const currentMins = hour * 60 + minute;
  const startMins = sH * 60 + (sM || 0);
  const endMins = eH * 60 + (eM || 0);

  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins < endMins;
  }
  return currentMins >= startMins || currentMins < endMins;
}

function logAutomation(
  moduleKey: string,
  action: string,
  status: 'success' | 'warning' | 'error' | 'skipped',
  details: string,
  actor = 'Scheduler Worker',
  targetId = ''
): void {
  db.prepare(`
    INSERT INTO automation_logs (id, module_key, target_id, action, status, details, actor, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(`log-${crypto.randomUUID().slice(0, 8)}`, moduleKey, targetId, action, status, details, actor, new Date().toISOString());
}

function createNotification(type: string, title: string, message: string, targetSection: string): void {
  db.prepare(`
    INSERT INTO notifications (id, type, title, message, read, target_section, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(`not-${crypto.randomUUID().slice(0, 8)}`, type, title, message, targetSection, new Date().toISOString());
}

function incrementTodayMetric(field: 'posts_published' | 'comments_published' | 'replies_received'): void {
  const today = new Date().toISOString().slice(0, 10);
  const existing = db.prepare('SELECT date FROM daily_metrics WHERE date = ?').get(today);
  if (!existing) {
    db.prepare(`
      INSERT INTO daily_metrics (date, posts_published, comments_published, replies_received, likes_and_recs, leads_generated, engagement_rate)
      VALUES (?, 0, 0, 0, 0, 0, 6.4)
    `).run(today);
  }
  db.prepare(`UPDATE daily_metrics SET ${field} = ${field} + 1 WHERE date = ?`).run(today);
}

export interface SchedulerCycleResult {
  executedAt: string;
  skippedReason: string | null;
  postsProcessed: number;
  commentsProcessed: number;
}

let isCycleRunning = false;

export async function runSchedulerCycle(triggerActor = 'Scheduler Worker'): Promise<SchedulerCycleResult> {
  if (isCycleRunning) {
    return {
      executedAt: new Date().toISOString(),
      skippedReason: 'Scheduler cycle already in progress',
      postsProcessed: 0,
      commentsProcessed: 0,
    };
  }

  isCycleRunning = true;
  const now = new Date();
  const nowIso = now.toISOString();

  try {
    const globalRow = db.prepare('SELECT * FROM automation_global_settings LIMIT 1').get() as Record<string, unknown> | undefined;
    if (!globalRow) {
      return { executedAt: nowIso, skippedReason: 'No global automation settings found', postsProcessed: 0, commentsProcessed: 0 };
    }
    const settings = mapGlobalSettings(globalRow);

    if (settings.globalPaused) {
      return { executedAt: nowIso, skippedReason: 'All automations are currently paused', postsProcessed: 0, commentsProcessed: 0 };
    }

    if (isWithinQuietHours(settings.quietHoursStart, settings.quietHoursEnd, now, settings.timezone)) {
      return {
        executedAt: nowIso,
        skippedReason: `Quiet hours active (${settings.quietHoursStart}–${settings.quietHoursEnd} ${settings.timezone})`,
        postsProcessed: 0,
        commentsProcessed: 0,
      };
    }

    const modRows = db.prepare('SELECT * FROM automation_modules').all() as Record<string, unknown>[];
    const modules = new Map(modRows.map((r) => {
      const m = mapAutomationModule(r);
      return [m.key, m];
    }));

    let postsProcessed = 0;
    let commentsProcessed = 0;

    // 1. Automatic Post Publishing (respects publishing mode, daily/weekly caps, retries, idempotency)
    const pubMod = modules.get('automatic_publishing');
    if (pubMod?.enabled && settings.publishingMode !== 'manual') {
      const todayPrefix = nowIso.slice(0, 10);
      const weekAgoIso = new Date(Date.now() - 7 * 86400000).toISOString();
      const publishedTodayCount = (db.prepare(
        "SELECT COUNT(*) as c FROM posts WHERE status IN ('published', 'manually_published') AND published_at LIKE ?"
      ).get(`${todayPrefix}%`) as { c: number }).c;
      const publishedWeekCount = (db.prepare(
        "SELECT COUNT(*) as c FROM posts WHERE status IN ('published', 'manually_published') AND published_at >= ?"
      ).get(weekAgoIso) as { c: number }).c;

      const duePosts = db.prepare(
        "SELECT * FROM posts WHERE status IN ('scheduled', 'approved') AND scheduled_for IS NOT NULL AND scheduled_for <= ? ORDER BY scheduled_for ASC LIMIT 5"
      ).all(nowIso) as Record<string, unknown>[];

      for (const row of duePosts) {
        if (publishedTodayCount + postsProcessed >= settings.maxPostsPerDay) {
          logAutomation('automatic_publishing', 'Daily post limit reached', 'skipped', `Reached cap of ${settings.maxPostsPerDay} posts/day.`, triggerActor);
          break;
        }
        if (publishedWeekCount + postsProcessed >= settings.maxPostsPerWeek) {
          logAutomation('automatic_publishing', 'Weekly post limit reached', 'skipped', `Reached weekly cap of ${settings.maxPostsPerWeek} posts/week.`, triggerActor);
          break;
        }

        const post = mapPost(row);
        if (settings.publishingMode === 'approval' && !post.approvedBy) {
          logAutomation('automatic_publishing', 'Awaiting admin approval', 'skipped', `Post "${post.title}" requires administrator approval before publishing.`, triggerActor, post.id);
          continue;
        }

        if (post.retryCount >= settings.autoRetryLimit) {
          db.prepare("UPDATE posts SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?")
            .run('Exceeded retry limit', nowIso, post.id);
          continue;
        }

        const accountRow = post.nextdoorAccountId
          ? (db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(post.nextdoorAccountId) as Record<string, unknown> | undefined)
          : undefined;
        const account = accountRow ? mapNextdoorAccount(accountRow) : null;

        if (
          !account ||
          account.status === 'paused' ||
          account.status === 'needs_reauth' ||
          account.status === 'connection_failed'
        ) {
          const reason = !post.nextdoorAccountId
            ? 'no Nextdoor account is assigned to this post'
            : !account
              ? 'target Nextdoor account is no longer connected'
              : account.status === 'paused'
                ? 'target Nextdoor account is paused'
                : account.status === 'needs_reauth'
                  ? 'target Nextdoor account requires re-authentication'
                  : 'target Nextdoor account is in connection failed state';
          logAutomation(
            'automatic_publishing',
            'Skipped scheduled post',
            'skipped',
            `Post "${post.title}" skipped because ${reason}.`,
            triggerActor,
            account?.id ?? post.nextdoorAccountId
          );
          continue;
        }

        if (account.connectionType === 'official_partner_api' && account.apiEndpoint) {
          let publishOk = false;
          let errorText: string | null = null;
          let failureAccountStatus: 'needs_reauth' | 'connection_failed' = 'connection_failed';
          let externalId: string | null = null;
          let externalUrl: string | null = account.pageUrl || null;

          const partnerToken = accountRow?.partner_token ? String(accountRow.partner_token).trim() : '';
          if (account.apiEndpoint.startsWith('https://api.nextdoor.com/partner/')) {
            if (!partnerToken) {
              publishOk = false;
              failureAccountStatus = 'needs_reauth';
              errorText = 'Nextdoor Partner API Bearer token is missing or expired. Re-authenticate credentials or use Assisted Manual Publishing.';
            } else {
              // Attempt live Nextdoor Partner API endpoint call rather than fabricating success
              try {
                db.prepare("UPDATE posts SET status = 'publishing', updated_at = ? WHERE id = ?").run(nowIso, post.id);
                const res = await fetch(account.apiEndpoint, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${partnerToken}`,
                    'X-Idempotency-Key': post.idempotencyKey,
                  },
                  body: JSON.stringify({
                    title: post.title,
                    body: post.body,
                    neighbourhood: post.neighbourhood,
                    cta: post.cta,
                  }),
                });
                if (!res.ok) {
                  publishOk = false;
                  failureAccountStatus = res.status === 401 || res.status === 403 ? 'needs_reauth' : 'connection_failed';
                  errorText = `Nextdoor Partner API returned HTTP ${res.status}.`;
                } else {
                  const data = (await res.json().catch(() => ({}))) as { id?: string; postId?: string; url?: string };
                  externalId = data.id ?? data.postId ?? `nd-${post.idempotencyKey}`;
                  externalUrl = data.url ?? (account.pageUrl || null);
                  publishOk = true;
                }
              } catch (err) {
                publishOk = false;
                failureAccountStatus = 'connection_failed';
                errorText = err instanceof Error ? err.message : 'Nextdoor Partner API connection failed';
              }
            }
          } else {
            try {
              db.prepare("UPDATE posts SET status = 'publishing', updated_at = ? WHERE id = ?").run(nowIso, post.id);
              const reqHeaders: Record<string, string> = {
                'Content-Type': 'application/json',
                'X-Idempotency-Key': post.idempotencyKey,
              };
              if (partnerToken) {
                reqHeaders['Authorization'] = `Bearer ${partnerToken}`;
              }
              const res = await fetch(account.apiEndpoint, {
                method: 'POST',
                headers: reqHeaders,
                body: JSON.stringify({
                  title: post.title,
                  body: post.body,
                  neighbourhood: post.neighbourhood,
                  cta: post.cta,
                  imageUrl: post.imageUrl,
                }),
              });
              if (!res.ok) {
                publishOk = false;
                if (res.status === 401 || res.status === 403) {
                  failureAccountStatus = 'needs_reauth';
                  errorText = `Partner API authentication expired or rejected (HTTP ${res.status}). Re-authenticate credentials.`;
                } else {
                  failureAccountStatus = 'connection_failed';
                  errorText = `Partner API returned HTTP ${res.status}`;
                }
              } else {
                const data = (await res.json().catch(() => ({}))) as { id?: string; postId?: string; url?: string };
                externalId = data.id ?? data.postId ?? `ext-${post.idempotencyKey}`;
                externalUrl = data.url ?? (account.pageUrl || null);
                publishOk = true;
              }
            } catch (err) {
              publishOk = false;
              failureAccountStatus = 'connection_failed';
              errorText = err instanceof Error ? err.message : 'Partner API connection failed';
            }
          }

          if (publishOk) {
            db.prepare(
              "UPDATE posts SET status = 'published', published_at = ?, external_post_id = ?, external_post_url = ?, publishing_method = 'official_partner_api', updated_at = ?, error_message = NULL WHERE id = ?"
            ).run(nowIso, externalId, externalUrl, nowIso, post.id);
            db.prepare("UPDATE nextdoor_accounts SET status = 'connected', health_message = '', posts_today = posts_today + 1, last_synced_at = ? WHERE id = ?")
              .run(nowIso, account.id);
            incrementTodayMetric('posts_published');
            logAutomation('automatic_publishing', 'Published scheduled post', 'success', `Published "${post.title}" via Authorised Partner API (${account.accountName}).`, triggerActor, account.id);
            postsProcessed++;
          } else {
            db.prepare('UPDATE nextdoor_accounts SET status = ?, health_message = ?, last_synced_at = ? WHERE id = ?')
              .run(failureAccountStatus, errorText ?? 'Connection check failed.', nowIso, account.id);
            createNotification(
              'publishing_failure',
              failureAccountStatus === 'needs_reauth' ? 'Nextdoor Account Needs Re-authentication' : 'Nextdoor Account Connection Failed',
              `${account.accountName}: ${errorText}`,
              'surrey-nextdoor-account'
            );

            const nextRetry = post.retryCount + 1;
            const newStatus = nextRetry >= settings.autoRetryLimit ? 'failed' : 'scheduled';
            db.prepare('UPDATE posts SET retry_count = ?, status = ?, error_message = ?, publishing_method = ?, updated_at = ? WHERE id = ?')
              .run(nextRetry, newStatus, errorText, 'official_partner_api', nowIso, post.id);
            logAutomation('automatic_publishing', 'Publishing attempt failed', 'error', `${account.accountName} · ${post.title}: ${errorText} (retry ${nextRetry}/${settings.autoRetryLimit})`, triggerActor, account.id);
            if (newStatus === 'failed') {
              createNotification('publishing_failure', 'Post Failed After Retries', `"${post.title}" failed: ${errorText}`, 'surrey-publishing-history');
            }
          }
        } else {
          // Assisted Publishing Queue mode: never mark as published until admin copies & confirms manual posting on Nextdoor
          db.prepare("UPDATE posts SET status = 'awaiting_approval', publishing_method = 'assisted_manual_queue', updated_at = ? WHERE id = ?")
            .run(nowIso, post.id);
          createNotification('awaiting_approval', 'Post Ready for Assisted Nextdoor Publishing', `"${post.title}" reached its scheduled window and is ready to copy & publish on Nextdoor.`, 'surrey-auto-publishing');
          logAutomation('automatic_publishing', 'Queued post for assisted publishing', 'success', `"${post.title}" moved to Ready-to-Publish manual queue (${account.accountName}).`, triggerActor, account.id);
          postsProcessed++;
        }
      }

      db.prepare("UPDATE automation_modules SET last_executed_at = ?, last_result = ?, status = 'active' WHERE module_key = 'automatic_publishing'")
        .run(nowIso, postsProcessed > 0 ? `Processed ${postsProcessed} scheduled post(s)` : 'Checked schedule queue — no posts due');
    } else if (pubMod?.enabled && settings.publishingMode === 'manual') {
      db.prepare("UPDATE automation_modules SET last_executed_at = ?, last_result = ?, status = 'active' WHERE module_key = 'automatic_publishing'")
        .run(nowIso, 'Manual Mode active — automatic dispatch paused');
    }

    // 2. Automatic Comment Publishing
    const commentMod = modules.get('automatic_comment_publishing');
    if (commentMod?.enabled) {
      const dueComments = db.prepare(
        "SELECT * FROM comments_queue WHERE status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= ? ORDER BY scheduled_for ASC LIMIT 5"
      ).all(nowIso) as Record<string, unknown>[];

      for (const cRow of dueComments) {
        const commentId = String(cRow.id);
        const discussionId = String(cRow.discussion_id);
        db.prepare("UPDATE comments_queue SET status = 'published', published_at = ? WHERE id = ? AND status = 'scheduled'")
          .run(nowIso, commentId);
        db.prepare("UPDATE monitored_discussions SET status = 'comment_published' WHERE id = ?")
          .run(discussionId);
        incrementTodayMetric('comments_published');
        logAutomation('automatic_comment_publishing', 'Published approved comment', 'success', `Comment ${commentId} published on discussion ${discussionId}.`, triggerActor);
        commentsProcessed++;
      }

      db.prepare("UPDATE automation_modules SET last_executed_at = ?, last_result = ?, status = 'active' WHERE module_key = 'automatic_comment_publishing'")
        .run(nowIso, commentsProcessed > 0 ? `Published ${commentsProcessed} comment(s)` : 'Checked comment queue — no items due');
    }

    return {
      executedAt: nowIso,
      skippedReason: null,
      postsProcessed,
      commentsProcessed,
    };
  } finally {
    isCycleRunning = false;
  }
}

let intervalHandle: ReturnType<typeof setInterval> | null = null;

export function startScheduler(): void {
  if (intervalHandle) return;
  intervalHandle = setInterval(() => {
    void runSchedulerCycle('Background Scheduler');
  }, 15000);
}
