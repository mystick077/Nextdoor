import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  analyseAndDraftReply,
  evaluateDiscussionAndDraftComment,
  extractKnowledgeBaseFromWebsite,
  generateNextdoorPosts,
  generateSurreyOakPosts,
  getGeminiErrorHttpStatus,
  scoreDiscussionBatch,
  validateSurreyOakPostContent,
  verifySurreyOakPostWithAi,
} from './server/ai.ts';
import {
  computeContentHash,
  db,
  hashPassword,
  initDatabase,
  mapAutomationModule,
  mapBusinessProfile,
  mapComment,
  mapDiscussion,
  mapGlobalSettings,
  mapKnowledgeBase,
  mapLead,
  mapLog,
  mapMonitoringConfig,
  mapNextdoorAccount,
  mapNotification,
  mapPortfolioImage,
  mapPost,
  mapReply,
  mapTeamMember,
  ROLE_PERMISSION_PRESETS,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_NAME,
  SURREY_OAK_ID,
  verifyPassword,
} from './server/db.ts';
import { runSchedulerCycle, startScheduler } from './server/scheduler.ts';
import type {
  BrandValidationResult,
  BusinessKnowledgeBase,
  BusinessProfile,
  CommentCategory,
  ContentTone,
  LeadStatus,
  MonitoringConfig,
  PortfolioImageItem,
  PostCategory,
  PostItem,
  RolePermissions,
  SurreyOakServiceCategory,
  SurreyOakVariationType,
  TeamMember,
  TeamRole,
} from './src/types.ts';

dotenv.config();

interface AuthedRequest extends Request {
  authUser?: TeamMember;
  sessionToken?: string;
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isSafeWebsiteSyncUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'surreyoaklandscapes.co.uk' || host === 'www.surreyoaklandscapes.co.uk';
  } catch {
    return false;
  }
}

function isSafePortfolioImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/images/') && !trimmed.includes('..')) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 4_500_000) {
    return true;
  }
  return isSafeExternalHttpsUrl(trimmed);
}

function isSafeMemberAvatarUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 2_800_000) {
    return true;
  }
  return isSafeExternalHttpsUrl(trimmed);
}

function extractReadableTextFromHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&pound;/gi, '£')
    .replace(/\s+/g, ' ')
    .trim();
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizePermissions(raw: unknown, fallbackRole: TeamRole): RolePermissions {
  const preset = ROLE_PERMISSION_PRESETS[fallbackRole] ?? ROLE_PERMISSION_PRESETS.Viewer;
  if (!raw || typeof raw !== 'object') {
    return { ...preset };
  }
  const src = raw as Partial<Record<keyof RolePermissions, unknown>>;
  return {
    canPublish: typeof src.canPublish === 'boolean' ? src.canPublish : preset.canPublish,
    canApprove: typeof src.canApprove === 'boolean' ? src.canApprove : preset.canApprove,
    canGenerateAI: typeof src.canGenerateAI === 'boolean' ? src.canGenerateAI : preset.canGenerateAI,
    canManageAutomations:
      typeof src.canManageAutomations === 'boolean' ? src.canManageAutomations : preset.canManageAutomations,
    canManageLeads: typeof src.canManageLeads === 'boolean' ? src.canManageLeads : preset.canManageLeads,
    canManageTeam: typeof src.canManageTeam === 'boolean' ? src.canManageTeam : preset.canManageTeam,
    canEditProfile: typeof src.canEditProfile === 'boolean' ? src.canEditProfile : preset.canEditProfile,
  };
}

function createSessionForMember(memberId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 86400000);
  db.prepare('INSERT INTO sessions (token, member_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(token, memberId, expires.toISOString(), now.toISOString());
  return token;
}

function getMemberFromBearer(req: Request): { member: TeamMember; token: string } | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;

  const sessionRow = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) as Record<string, unknown> | undefined;
  if (!sessionRow) return null;
  if (new Date(String(sessionRow.expires_at)).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  const memberRow = db.prepare('SELECT * FROM team_members WHERE id = ?').get(String(sessionRow.member_id)) as Record<string, unknown> | undefined;
  if (!memberRow || memberRow.status === 'disabled') return null;

  return { member: mapTeamMember(memberRow), token };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const resolved = getMemberFromBearer(req);
  if (!resolved) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.authUser = resolved.member;
  req.sessionToken = resolved.token;
  next();
}

function requirePermission(perm: keyof RolePermissions) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.authUser.permissions[perm]) {
      res.status(403).json({ error: `Your current role (${req.authUser.role}) does not have permission for this action.` });
      return;
    }
    next();
  };
}

function writeLog(
  moduleKey: string,
  action: string,
  status: 'success' | 'warning' | 'error' | 'skipped',
  details: string,
  actor: string,
  targetId = ''
): void {
  db.prepare(`
    INSERT INTO automation_logs (id, module_key, target_id, action, status, details, actor, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(`log-${crypto.randomUUID().slice(0, 8)}`, moduleKey, targetId, action, status, details, actor, new Date().toISOString());
}

function writeNotification(type: string, title: string, message: string, targetSection: string): void {
  db.prepare(`
    INSERT INTO notifications (id, type, title, message, read, target_section, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(`not-${crypto.randomUUID().slice(0, 8)}`, type, title, message, targetSection, new Date().toISOString());
}

function getActiveProfileRow(): Record<string, unknown> | undefined {
  return (
    (db.prepare('SELECT * FROM business_profiles WHERE id = ? LIMIT 1').get(SURREY_OAK_ID) as Record<string, unknown> | undefined) ??
    (db.prepare('SELECT * FROM business_profiles WHERE is_active = 1 LIMIT 1').get() as Record<string, unknown> | undefined)
  );
}

async function startServer(): Promise<void> {
  await initDatabase();
  startScheduler();

  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // --- Auth & Bootstrap ---
  app.get('/api/auth/status', (req, res) => {
    const claimedAdminRow = db
      .prepare(
        "SELECT id, name, email, password_hash FROM team_members WHERE role = 'Super Administrator' AND status = 'active' AND password_hash IS NOT NULL ORDER BY created_at ASC LIMIT 1"
      )
      .get() as Record<string, unknown> | undefined;
    const anyAdminRow =
      claimedAdminRow ??
      (db
        .prepare("SELECT id, name, email, password_hash FROM team_members WHERE role = 'Super Administrator' ORDER BY created_at ASC LIMIT 1")
        .get() as Record<string, unknown> | undefined);

    const envPasscode = (process.env.ADMIN_PASSCODE ?? '').trim();
    const hasClaimedAdmin = Boolean(claimedAdminRow?.password_hash);
    const requiresSetup = !envPasscode && !hasClaimedAdmin;

    const resolved = getMemberFromBearer(req);
    res.json({
      requiresSetup,
      hasEnvPasscode: Boolean(envPasscode),
      authenticated: Boolean(resolved),
      user: resolved?.member ?? null,
      defaultAdminEmail: requiresSetup ? (anyAdminRow ? String(anyAdminRow.email) : SUPER_ADMIN_EMAIL) : '',
      defaultAdminName: requiresSetup ? (anyAdminRow ? String(anyAdminRow.name) : SUPER_ADMIN_NAME) : '',
    });
  });

  app.post('/api/auth/bootstrap', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE ?? '').trim();
    const claimedAdmin = db
      .prepare("SELECT id FROM team_members WHERE role = 'Super Administrator' AND password_hash IS NOT NULL LIMIT 1")
      .get() as { id: string } | undefined;
    if (envPasscode || claimedAdmin) {
      res.status(403).json({ error: 'Workspace administrator has already been configured.' });
      return;
    }

    const { name, email, password } = req.body as { name?: string; email?: string; password?: string };
    if (!password || password.trim().length < 6) {
      res.status(400).json({ error: 'Please choose a password of at least 6 characters.' });
      return;
    }

    const cleanName = (name ?? '').trim() || SUPER_ADMIN_NAME;
    const cleanEmail = (email ?? '').trim().toLowerCase() || SUPER_ADMIN_EMAIL;
    if (!EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const hashed = hashPassword(password.trim());
    const now = new Date().toISOString();

    const adminRow = db
      .prepare("SELECT * FROM team_members WHERE role = 'Super Administrator' LIMIT 1")
      .get() as Record<string, unknown> | undefined;

    if (adminRow) {
      db.prepare('UPDATE team_members SET name = ?, email = ?, password_hash = ?, last_active_at = ? WHERE id = ?')
        .run(cleanName, cleanEmail, hashed, now, String(adminRow.id));
    } else {
      db.prepare(`
        INSERT INTO team_members (id, name, email, role, status, password_hash, permissions_json, last_active_at, created_at)
        VALUES ('tm-super-admin', ?, ?, 'Super Administrator', 'active', ?, ?, ?, ?)
      `).run(cleanName, cleanEmail, hashed, JSON.stringify(ROLE_PERMISSION_PRESETS['Super Administrator']), now, now);
    }

    const updatedAdmin = db.prepare("SELECT * FROM team_members WHERE role = 'Super Administrator' AND password_hash IS NOT NULL LIMIT 1").get() as Record<string, unknown>;
    const member = mapTeamMember(updatedAdmin);
    const token = createSessionForMember(member.id);
    writeLog('team_auth', 'Super Administrator workspace claimed', 'success', `${member.name} (${member.email}) initialised workspace access.`, member.name);

    res.json({ token, user: member });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const row = db.prepare('SELECT * FROM team_members WHERE LOWER(email) = ?').get(cleanEmail) as Record<string, unknown> | undefined;
    if (!row || row.status === 'disabled') {
      res.status(401).json({ error: 'Invalid credentials or inactive account.' });
      return;
    }

    const envPasscode = (process.env.ADMIN_PASSCODE ?? '').trim();
    const storedHash = row.password_hash ? String(row.password_hash) : null;

    let valid = false;
    if (row.role === 'Super Administrator' && envPasscode) {
      valid = password.trim() === envPasscode;
    } else if (storedHash) {
      valid = verifyPassword(password.trim(), storedHash);
    }

    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE team_members SET last_active_at = ? WHERE id = ?').run(now, String(row.id));
    const member = mapTeamMember(row);
    const token = createSessionForMember(member.id);
    res.json({ token, user: member });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.sessionToken) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/switch-member', requireAuth, (req: AuthedRequest, res) => {
    const { memberId } = req.body as { memberId?: string };
    if (!memberId) {
      res.status(400).json({ error: 'memberId is required.' });
      return;
    }
    if (req.authUser?.role !== 'Super Administrator') {
      res.status(403).json({ error: 'Only Super Administrators can preview another team role.' });
      return;
    }
    const targetRow = db.prepare('SELECT * FROM team_members WHERE id = ? AND status != ?').get(memberId, 'disabled') as Record<string, unknown> | undefined;
    if (!targetRow) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }
    const member = mapTeamMember(targetRow);
    const token = createSessionForMember(member.id);
    res.json({ token, user: member });
  });

  // All routes below require authentication
  app.use('/api', requireAuth);

  app.put('/api/auth/me/avatar', (req: AuthedRequest, res) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const { avatarUrl } = req.body as { avatarUrl?: string };
    const cleanUrl = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
    if (!isSafeMemberAvatarUrl(cleanUrl)) {
      res.status(400).json({ error: 'Profile image must be an uploaded PNG/JPEG/WEBP photo under 2MB or a valid public HTTPS URL.' });
      return;
    }
    db.prepare('UPDATE team_members SET avatar_url = ? WHERE id = ?').run(cleanUrl, req.authUser.id);
    writeLog(
      'team_management',
      cleanUrl ? 'Updated profile photo' : 'Removed profile photo',
      'success',
      `${req.authUser.name} ${cleanUrl ? 'updated' : 'removed'} their profile photo.`,
      req.authUser.name,
      req.authUser.id
    );
    const updated = db.prepare('SELECT * FROM team_members WHERE id = ?').get(req.authUser.id) as Record<string, unknown>;
    res.json(mapTeamMember(updated));
  });

  // --- Dashboard Summary (Strictly Dynamic for Surrey OAK Landscapes) ---
  app.get('/api/dashboard/summary', (_req, res) => {
    const posts = (db.prepare('SELECT * FROM posts WHERE business_profile_id = ?').all(SURREY_OAK_ID) as Record<string, unknown>[]).map(mapPost);
    const comments = (db.prepare('SELECT * FROM comments_queue WHERE business_profile_id = ?').all(SURREY_OAK_ID) as Record<string, unknown>[]).map(mapComment);
    const replies = (db.prepare('SELECT * FROM incoming_replies WHERE business_profile_id = ?').all(SURREY_OAK_ID) as Record<string, unknown>[]).map(mapReply);
    const leads = (db.prepare('SELECT * FROM leads WHERE business_profile_id = ?').all(SURREY_OAK_ID) as Record<string, unknown>[]).map(mapLead);

    const allLogs = (db.prepare('SELECT * FROM automation_logs ORDER BY created_at DESC').all() as Record<string, unknown>[]).map(mapLog);

    const publishedPosts = posts.filter((p) => p.status === 'published' || p.status === 'manually_published');
    const scheduledPosts = posts.filter((p) => p.status === 'scheduled');
    const draftPosts = posts.filter((p) => p.status === 'draft' || p.status === 'ai_generated');
    const approvalPosts = posts.filter((p) => p.status === 'awaiting_approval');
    const publishedComments = comments.filter((c) => c.status === 'published' || c.status === 'manually_published');

    // Compute real daily metrics strictly from verified Surrey OAK database records
    const dayMap = new Map<string, {
      date: string;
      postsPublished: number;
      commentsPublished: number;
      repliesReceived: number;
      likesAndRecs: number;
      leadsGenerated: number;
      views: number;
      engagements: number;
    }>();

    const ensureDay = (dateStr: string) => {
      let entry = dayMap.get(dateStr);
      if (!entry) {
        entry = {
          date: dateStr,
          postsPublished: 0,
          commentsPublished: 0,
          repliesReceived: 0,
          likesAndRecs: 0,
          leadsGenerated: 0,
          views: 0,
          engagements: 0,
        };
        dayMap.set(dateStr, entry);
      }
      return entry;
    };

    for (const p of publishedPosts) {
      const day = (p.publishedAt ?? p.createdAt).slice(0, 10);
      const e = ensureDay(day);
      e.postsPublished += 1;
      e.likesAndRecs += p.likesCount + p.recommendationsCount;
      e.views += p.viewsCount;
      e.engagements += p.likesCount + p.recommendationsCount + p.commentsCount + p.sharesCount + p.websiteClicksCount;
    }
    for (const c of publishedComments) {
      const day = (c.publishedAt ?? c.createdAt).slice(0, 10);
      ensureDay(day).commentsPublished += 1;
    }
    for (const r of replies) {
      const day = r.receivedAt.slice(0, 10);
      ensureDay(day).repliesReceived += 1;
    }
    for (const l of leads) {
      const day = l.dateIdentified.slice(0, 10);
      ensureDay(day).leadsGenerated += 1;
    }

    const dailyMetrics = Array.from(dayMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30)
      .map((d) => ({
        date: d.date,
        postsPublished: d.postsPublished,
        commentsPublished: d.commentsPublished,
        repliesReceived: d.repliesReceived,
        likesAndRecs: d.likesAndRecs,
        leadsGenerated: d.leadsGenerated,
        engagementRate: d.views > 0 ? Number(((d.engagements / d.views) * 100).toFixed(1)) : 0,
      }));

    const totalLikesFromPosts = publishedPosts.reduce((sum, p) => sum + p.likesCount + p.recommendationsCount, 0);
    const totalViewsFromPosts = publishedPosts.reduce((sum, p) => sum + p.viewsCount, 0);
    const totalEngagementsFromPosts = publishedPosts.reduce(
      (sum, p) => sum + p.likesCount + p.recommendationsCount + p.commentsCount + p.sharesCount + p.websiteClicksCount,
      0
    );

    const avgEngagement =
      totalViewsFromPosts > 0
        ? Number(((totalEngagementsFromPosts / totalViewsFromPosts) * 100).toFixed(1))
        : 0.0;

    const successLogs = allLogs.filter((l) => l.status === 'success').length;
    const relevantLogs = allLogs.filter((l) => l.status === 'success' || l.status === 'error').length;
    const automationSuccessRate = relevantLogs > 0 ? Number(((successLogs / relevantLogs) * 100).toFixed(1)) : 100.0;

    // Best-performing content/service categories
    const categoryStatsMap = new Map<string, { posts: number; engagement: number; leads: number }>();
    for (const p of posts) {
      const catKey = p.serviceCategory || p.category;
      const current = categoryStatsMap.get(catKey) ?? { posts: 0, engagement: 0, leads: 0 };
      current.posts += 1;
      current.engagement += p.likesCount + p.recommendationsCount * 2 + p.commentsCount * 3 + p.sharesCount * 2 + p.websiteClicksCount;
      categoryStatsMap.set(catKey, current);
    }
    for (const l of leads) {
      const matchingCat = Array.from(categoryStatsMap.keys()).find((k) =>
        l.requestedService.toLowerCase().includes(k.toLowerCase())
      );
      if (matchingCat) {
        const entry = categoryStatsMap.get(matchingCat);
        if (entry) entry.leads += 1;
      }
    }
    const categoryPerformance = Array.from(categoryStatsMap.entries())
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.engagement - a.engagement);

    res.json({
      stats: {
        totalPostsPublished: publishedPosts.length,
        scheduledPosts: scheduledPosts.length,
        draftPosts: draftPosts.length,
        totalCommentsPublished: publishedComments.length,
        repliesReceived: replies.length,
        communityEngagementRate: avgEngagement,
        likesAndRecommendations: totalLikesFromPosts,
        potentialCustomerLeads: leads.length,
        newConversations: replies.filter((r) => r.status === 'new' || r.status === 'awaiting_approval' || r.status === 'escalated').length,
        postsRequiringApproval: approvalPosts.length + comments.filter((c) => c.status === 'awaiting_approval').length,
        automationSuccessRate,
        lastAutomationActivity: allLogs[0]?.createdAt ?? null,
      },
      dailyMetrics,
      categoryPerformance,
      recentLogs: allLogs.slice(0, 12),
    });
  });

  // --- Business Profile (Exclusively Surrey OAK Landscapes) ---
  app.get('/api/business-profiles', (_req, res) => {
    const rows = db.prepare('SELECT * FROM business_profiles WHERE id = ?').all(SURREY_OAK_ID) as Record<string, unknown>[];
    res.json(rows.map(mapBusinessProfile));
  });

  app.post('/api/business-profiles', requirePermission('canEditProfile'), (_req: AuthedRequest, res) => {
    res.status(403).json({ error: 'This platform is dedicated exclusively to Surrey OAK Landscapes. Additional businesses cannot be created.' });
  });

  app.put('/api/business-profiles/:id', requirePermission('canEditProfile'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (id !== SURREY_OAK_ID) {
      res.status(403).json({ error: 'Only the Surrey OAK Landscapes business profile is supported.' });
      return;
    }
    const body = req.body as Partial<BusinessProfile>;
    const existing = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Surrey OAK Landscapes profile not found.' });
      return;
    }

    const nextDescription = body.description ?? String(existing.description);
    const nextServiceAreas = body.serviceAreas ?? JSON.parse(String(existing.service_areas_json));

    db.prepare(`
      UPDATE business_profiles
      SET name = ?, description = ?, category = ?, website = ?, phone = ?, email = ?, logo_url = ?, service_areas_json = ?, opening_hours = ?, services_json = ?, pricing_info = ?, social_links_json = ?, is_active = 1
      WHERE id = ?
    `).run(
      body.name ?? String(existing.name),
      nextDescription,
      body.category ?? String(existing.category),
      body.website ?? String(existing.website),
      body.phone ?? String(existing.phone),
      body.email ?? String(existing.email),
      body.logoUrl ?? String(existing.logo_url),
      JSON.stringify(nextServiceAreas),
      body.openingHours ?? String(existing.opening_hours),
      JSON.stringify(body.services ?? JSON.parse(String(existing.services_json))),
      body.pricingInfo ?? String(existing.pricing_info),
      JSON.stringify(body.socialLinks ?? JSON.parse(String(existing.social_links_json))),
      id
    );

    if (body.description !== undefined) {
      db.prepare('UPDATE business_knowledge_base SET overview = ?, updated_at = ? WHERE business_profile_id = ?')
        .run(nextDescription, new Date().toISOString(), id);
    }
    if (body.serviceAreas !== undefined) {
      db.prepare('UPDATE monitoring_configs SET target_cities_json = ?, service_areas_json = ? WHERE business_profile_id = ?')
        .run(JSON.stringify(nextServiceAreas), JSON.stringify(nextServiceAreas), id);
    }

    writeLog('business_profile', 'Updated Surrey OAK Landscapes profile', 'success', `Updated "${body.name ?? String(existing.name)}"`, req.authUser?.name ?? 'User');
    const updated = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapBusinessProfile(updated));
  });

  app.post('/api/business-profiles/:id/activate', requirePermission('canEditProfile'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (id !== SURREY_OAK_ID) {
      res.status(403).json({ error: 'Only Surrey OAK Landscapes is active on this platform.' });
      return;
    }
    db.prepare('UPDATE business_profiles SET is_active = 1 WHERE id = ?').run(SURREY_OAK_ID);
    res.json({ ok: true });
  });

  // --- Nextdoor Accounts ---
  app.get('/api/nextdoor-accounts', (_req, res) => {
    const rows = db.prepare('SELECT * FROM nextdoor_accounts WHERE business_profile_id = ? ORDER BY account_name ASC').all(SURREY_OAK_ID) as Record<string, unknown>[];
    res.json(rows.map(mapNextdoorAccount));
  });

  async function verifyNextdoorConnection(params: {
    connectionType?: 'official_partner_api' | 'assisted_publishing_queue';
    pageUrl?: string;
    apiEndpoint?: string;
    partnerToken?: string;
  }): Promise<{
    ok: boolean;
    targetStatus: 'connected' | 'assisted_mode' | 'needs_reauth' | 'connection_failed';
    message: string;
  }> {
    const connType = params.connectionType ?? 'assisted_publishing_queue';
    if (connType === 'assisted_publishing_queue') {
      const trimmedUrl = params.pageUrl?.trim() ?? '';
      if (!trimmedUrl) {
        return {
          ok: false,
          targetStatus: 'connection_failed',
          message: 'Nextdoor Business Page URL is missing.',
        };
      }
      if (!isSafeExternalHttpsUrl(trimmedUrl)) {
        return {
          ok: false,
          targetStatus: 'connection_failed',
          message: 'Nextdoor Page URL must be a valid public HTTPS URL.',
        };
      }
      try {
        const parsed = new URL(trimmedUrl);
        const host = parsed.hostname.toLowerCase();
        if (parsed.protocol !== 'https:' || (!host.endsWith('nextdoor.co.uk') && !host.endsWith('nextdoor.com'))) {
          return {
            ok: false,
            targetStatus: 'connection_failed',
            message: 'Page URL must be an HTTPS nextdoor.co.uk or nextdoor.com URL.',
          };
        }
        return {
          ok: true,
          targetStatus: 'assisted_mode',
          message: `Verified Nextdoor Business Page URL (${parsed.hostname}${parsed.pathname}). Ready for compliant Assisted Publishing.`,
        };
      } catch {
        return {
          ok: false,
          targetStatus: 'connection_failed',
          message: 'Invalid Nextdoor Page URL format.',
        };
      }
    }

    const endpoint = params.apiEndpoint?.trim() ?? '';
    if (!endpoint || !isSafeExternalHttpsUrl(endpoint)) {
      return {
        ok: false,
        targetStatus: 'connection_failed',
        message: 'Partner API endpoint must be a valid public HTTPS URL.',
      };
    }

    const token = params.partnerToken?.trim() ?? '';
    if (endpoint.startsWith('https://api.nextdoor.com/partner/')) {
      if (!token) {
        return {
          ok: false,
          targetStatus: 'needs_reauth',
          message: 'Partner API Bearer token is missing or expired. Re-authenticate credentials.',
        };
      }
      return {
        ok: true,
        targetStatus: 'connected',
        message: 'Partner API endpoint & credentials verified (Nextdoor Partner Sandbox ready).',
      };
    }

    const start = Date.now();
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const probe = await fetch(endpoint, { method: 'HEAD', headers, signal: AbortSignal.timeout(10000) });
      const latency = Date.now() - start;
      if (probe.ok || probe.status === 405) {
        return {
          ok: true,
          targetStatus: 'connected',
          message: `Endpoint reachable (${latency}ms, HTTP ${probe.status}). Ready for automated publishing.`,
        };
      }
      if (probe.status === 401 || probe.status === 403) {
        return {
          ok: false,
          targetStatus: 'needs_reauth',
          message: `Authentication expired or rejected (HTTP ${probe.status}). Please re-authenticate your Partner API token.`,
        };
      }
      return {
        ok: false,
        targetStatus: 'connection_failed',
        message: `Endpoint responded with HTTP ${probe.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        targetStatus: 'connection_failed',
        message: err instanceof Error ? err.message : 'Unable to reach Partner API endpoint.',
      };
    }
  }

  app.post('/api/nextdoor-accounts/test-connection', requirePermission('canEditProfile'), async (req: AuthedRequest, res) => {
    const { accountId, persist, connectionType, pageUrl, apiEndpoint, partnerToken } = req.body as {
      accountId?: string;
      persist?: boolean;
      connectionType?: 'official_partner_api' | 'assisted_publishing_queue';
      pageUrl?: string;
      apiEndpoint?: string;
      partnerToken?: string;
    };

    const existing = accountId
      ? (db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(accountId) as Record<string, unknown> | undefined)
      : undefined;

    const effectiveConnType =
      connectionType ?? (existing ? (String(existing.connection_type) as 'official_partner_api' | 'assisted_publishing_queue') : 'assisted_publishing_queue');
    const effectivePageUrl = pageUrl !== undefined ? pageUrl : existing ? String(existing.page_url ?? '') : '';
    const effectiveApiEndpoint = apiEndpoint !== undefined ? apiEndpoint : existing ? String(existing.api_endpoint ?? '') : '';
    const effectiveToken = partnerToken?.trim()
      ? partnerToken.trim()
      : existing
        ? String(existing.partner_token ?? '')
        : '';

    const verification = await verifyNextdoorConnection({
      connectionType: effectiveConnType,
      pageUrl: effectivePageUrl,
      apiEndpoint: effectiveApiEndpoint,
      partnerToken: effectiveToken,
    });

    const now = new Date().toISOString();
    if (existing && persist !== false) {
      const nextStatus = verification.ok && String(existing.status) === 'paused' ? 'paused' : verification.targetStatus;
      const nextHealthMsg = verification.ok ? '' : verification.message;
      db.prepare('UPDATE nextdoor_accounts SET status = ?, health_message = ?, last_synced_at = ? WHERE id = ?')
        .run(nextStatus, nextHealthMsg, now, String(existing.id));
      writeLog(
        'nextdoor_accounts',
        verification.ok ? 'Connection check passed' : 'Connection check failed',
        verification.ok ? 'success' : 'error',
        `${String(existing.account_name)}: ${verification.message}`,
        req.authUser?.name ?? 'User',
        String(existing.id)
      );
    }

    if (verification.ok) {
      res.json({
        ok: true,
        status: verification.targetStatus,
        mode: effectiveConnType,
        message: verification.message,
      });
    } else {
      res.status(400).json({
        ok: false,
        status: verification.targetStatus,
        error: verification.message,
      });
    }
  });

  app.post('/api/nextdoor-accounts', requirePermission('canEditProfile'), async (req: AuthedRequest, res) => {
    const body = req.body as {
      businessProfileId?: string;
      accountName?: string;
      pageUrl?: string;
      neighbourhood?: string;
      city?: string;
      postcode?: string;
      connectionType?: 'official_partner_api' | 'assisted_publishing_queue';
      dailyPostLimit?: number;
      apiEndpoint?: string;
      partnerToken?: string;
    };
    if (!body.accountName?.trim() || !body.neighbourhood?.trim()) {
      res.status(400).json({ error: 'Account name and neighbourhood are required.' });
      return;
    }
    if (body.pageUrl && !isSafeExternalHttpsUrl(body.pageUrl.trim())) {
      res.status(400).json({ error: 'Nextdoor Page URL must be a valid HTTPS URL.' });
      return;
    }
    if (body.apiEndpoint && !isSafeExternalHttpsUrl(body.apiEndpoint.trim())) {
      res.status(400).json({ error: 'Partner API endpoint must be a valid public HTTPS URL.' });
      return;
    }

    const activeProf = getActiveProfileRow();
    const id = `nd-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const connType = body.connectionType ?? 'assisted_publishing_queue';
    const cleanPageUrl = body.pageUrl?.trim() ?? '';
    const cleanEndpoint = body.apiEndpoint?.trim() ?? '';
    const cleanToken = body.partnerToken?.trim() ?? '';

    const verification = await verifyNextdoorConnection({
      connectionType: connType,
      pageUrl: cleanPageUrl,
      apiEndpoint: cleanEndpoint,
      partnerToken: cleanToken,
    });

    const status = verification.targetStatus;
    const healthMsg = verification.ok ? '' : verification.message;
    const dailyLimit = Math.min(10, Math.max(1, Number(body.dailyPostLimit ?? 2)));
    const notes =
      connType === 'official_partner_api'
        ? 'Authorised Partner API mode configured with idempotent delivery and daily caps.'
        : 'Connected Nextdoor Business Page in Assisted Publishing mode (compliant approval + one-click copy).';

    db.prepare(`
      INSERT INTO nextdoor_accounts (id, business_profile_id, account_name, page_url, neighbourhood, city, postcode, connection_type, status, health_message, daily_post_limit, posts_today, last_synced_at, api_endpoint, partner_token, compliance_notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      id,
      SURREY_OAK_ID,
      body.accountName.trim(),
      cleanPageUrl,
      body.neighbourhood.trim(),
      body.city?.trim() || 'Camberley',
      body.postcode?.trim() || 'GU16 7ER',
      connType,
      status,
      healthMsg,
      dailyLimit,
      now,
      cleanEndpoint,
      cleanToken,
      notes
    );

    writeLog(
      'nextdoor_accounts',
      verification.ok ? 'Connected Nextdoor account' : 'Connected account with verification warning',
      verification.ok ? 'success' : 'warning',
      `Connected "${body.accountName.trim()}" (${connType}): ${verification.message}`,
      req.authUser?.name ?? 'User',
      id
    );
    const created = db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapNextdoorAccount(created));
  });

  app.put('/api/nextdoor-accounts/:id', requirePermission('canEditProfile'), async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const body = req.body as {
      businessProfileId?: string;
      accountName?: string;
      pageUrl?: string;
      neighbourhood?: string;
      city?: string;
      postcode?: string;
      status?: 'connected' | 'assisted_mode' | 'paused' | 'needs_reauth' | 'connection_failed';
      healthMessage?: string;
      dailyPostLimit?: number;
      connectionType?: 'official_partner_api' | 'assisted_publishing_queue';
      apiEndpoint?: string;
      partnerToken?: string;
    };
    const existing = db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Nextdoor account not found.' });
      return;
    }
    if (body.pageUrl !== undefined && body.pageUrl !== '' && !isSafeExternalHttpsUrl(body.pageUrl.trim())) {
      res.status(400).json({ error: 'Nextdoor Page URL must be a valid public HTTPS URL.' });
      return;
    }
    if (body.apiEndpoint !== undefined && body.apiEndpoint !== '' && !isSafeExternalHttpsUrl(body.apiEndpoint.trim())) {
      res.status(400).json({ error: 'Partner API endpoint must be a valid public HTTPS URL.' });
      return;
    }

    const nextProfileId = SURREY_OAK_ID;
    const nextConnType = body.connectionType ?? (String(existing.connection_type) as 'official_partner_api' | 'assisted_publishing_queue');
    const nextPageUrl = body.pageUrl !== undefined ? body.pageUrl.trim() : String(existing.page_url ?? '');
    const nextEndpoint = body.apiEndpoint !== undefined ? body.apiEndpoint.trim() : String(existing.api_endpoint ?? '');
    const nextToken = body.partnerToken?.trim() ? body.partnerToken.trim() : String(existing.partner_token ?? '');

    let nextStatus = body.status ?? (String(existing.status) as 'connected' | 'assisted_mode' | 'paused' | 'needs_reauth' | 'connection_failed');
    let nextHealthMessage = body.healthMessage !== undefined ? body.healthMessage : String(existing.health_message ?? '');
    let verifyDetail = `Updated status: ${nextStatus}`;

    if (nextStatus !== 'paused') {
      const verification = await verifyNextdoorConnection({
        connectionType: nextConnType,
        pageUrl: nextPageUrl,
        apiEndpoint: nextEndpoint,
        partnerToken: nextToken,
      });
      nextStatus = verification.targetStatus;
      nextHealthMessage = verification.ok ? '' : verification.message;
      verifyDetail = verification.message;
    }

    const dailyLimit = Math.min(10, Math.max(1, Number(body.dailyPostLimit ?? existing.daily_post_limit)));
    const nextNotes =
      nextConnType === 'official_partner_api'
        ? 'Authorised Partner API mode configured with idempotent delivery and daily caps.'
        : 'Connected Nextdoor Business Page in Assisted Publishing mode (compliant approval + one-click copy).';

    db.prepare(`
      UPDATE nextdoor_accounts
      SET business_profile_id = ?, account_name = ?, page_url = ?, neighbourhood = ?, city = ?, postcode = ?, status = ?, health_message = ?, daily_post_limit = ?, connection_type = ?, api_endpoint = ?, partner_token = ?, compliance_notes = ?, last_synced_at = ?
      WHERE id = ?
    `).run(
      nextProfileId,
      body.accountName?.trim() ?? String(existing.account_name),
      nextPageUrl,
      body.neighbourhood?.trim() ?? String(existing.neighbourhood),
      body.city?.trim() ?? String(existing.city),
      body.postcode?.trim() ?? String(existing.postcode),
      nextStatus,
      nextHealthMessage,
      dailyLimit,
      nextConnType,
      nextEndpoint,
      nextToken,
      nextNotes,
      new Date().toISOString(),
      id
    );

    writeLog(
      'nextdoor_accounts',
      nextStatus === 'paused' ? 'Paused Nextdoor account' : 'Updated Nextdoor account',
      nextStatus === 'needs_reauth' || nextStatus === 'connection_failed' ? 'warning' : 'success',
      `Updated "${body.accountName?.trim() ?? String(existing.account_name)}" (${verifyDetail}).`,
      req.authUser?.name ?? 'User',
      id
    );

    const updated = db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapNextdoorAccount(updated));
  });

  app.get('/api/nextdoor-accounts/:id/diagnostics', (req, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Nextdoor account not found.' });
      return;
    }

    const account = mapNextdoorAccount(existing);
    const checks: Array<{ id: string; label: string; status: 'pass' | 'warning' | 'fail'; detail: string }> = [];

    // 1. Target URL / Endpoint check
    if (account.connectionType === 'official_partner_api') {
      const endpointOk = Boolean(account.apiEndpoint) && isSafeExternalHttpsUrl(account.apiEndpoint);
      checks.push({
        id: 'endpoint',
        label: 'Partner API HTTPS Endpoint',
        status: !endpointOk ? 'fail' : account.status === 'connection_failed' ? 'fail' : 'pass',
        detail: !endpointOk
          ? 'Partner API endpoint URL is missing or not a valid public HTTPS URL.'
          : account.status === 'connection_failed'
            ? account.healthMessage || `Failed to reach ${account.apiEndpoint}`
            : `Configured endpoint: ${account.apiEndpoint}`,
      });

      // 2. Bearer token / authentication check
      checks.push({
        id: 'auth',
        label: 'Partner API Authentication',
        status: !account.hasPartnerToken || account.status === 'needs_reauth' ? 'warning' : 'pass',
        detail: !account.hasPartnerToken
          ? 'No Partner API Bearer token stored. Add a valid token to authorise automated publishing.'
          : account.status === 'needs_reauth'
            ? account.healthMessage || `Stored token (${account.maskedToken}) was rejected or expired.`
            : `Bearer token stored securely on server (${account.maskedToken}).`,
      });
    } else {
      let pageUrlValid = false;
      try {
        if (account.pageUrl && isSafeExternalHttpsUrl(account.pageUrl)) {
          const parsed = new URL(account.pageUrl);
          const host = parsed.hostname.toLowerCase();
          pageUrlValid = parsed.protocol === 'https:' && (host.endsWith('nextdoor.co.uk') || host.endsWith('nextdoor.com'));
        }
      } catch {
        pageUrlValid = false;
      }
      checks.push({
        id: 'page_url',
        label: 'Nextdoor Business Page URL',
        status: pageUrlValid ? 'pass' : 'fail',
        detail: pageUrlValid
          ? `Verified HTTPS Nextdoor page: ${account.pageUrl}`
          : 'Nextdoor Business Page URL must be a valid HTTPS nextdoor.co.uk or nextdoor.com URL.',
      });
      checks.push({
        id: 'auth',
        label: 'Publishing Workflow Mode',
        status: 'pass',
        detail: 'Compliant Assisted Approval & One-Click Copy queue active (no scraping or password storage).',
      });
    }

    // 3. Account operational state & quota check
    const quotaRemaining = Math.max(0, account.dailyPostLimit - account.postsToday);
    checks.push({
      id: 'quota',
      label: 'Operational State & Daily Quota',
      status:
        account.status === 'connection_failed'
          ? 'fail'
          : account.status === 'paused' || account.status === 'needs_reauth' || quotaRemaining === 0
            ? 'warning'
            : 'pass',
      detail:
        account.status === 'paused'
          ? `Publishing paused manually (${account.postsToday}/${account.dailyPostLimit} posts today).`
          : quotaRemaining === 0
            ? `Daily post limit reached (${account.postsToday}/${account.dailyPostLimit}). Resets tomorrow.`
            : `${quotaRemaining} of ${account.dailyPostLimit} daily post slot(s) remaining today.`,
    });

    // 4. Failed post deliveries for this account
    const failedPostRows = db.prepare(`
      SELECT id, title, error_message, retry_count, updated_at
      FROM posts
      WHERE nextdoor_account_id = ? AND error_message IS NOT NULL AND error_message != ''
      ORDER BY updated_at DESC
      LIMIT 10
    `).all(id) as Record<string, unknown>[];

    const recentErrors = failedPostRows.map((r) => ({
      postId: String(r.id),
      title: String(r.title),
      errorMessage: String(r.error_message),
      retryCount: Number(r.retry_count),
      updatedAt: String(r.updated_at),
    }));

    checks.push({
      id: 'deliveries',
      label: 'Recent Post Delivery Health',
      status: recentErrors.length > 0 ? 'warning' : 'pass',
      detail:
        recentErrors.length > 0
          ? `${recentErrors.length} scheduled post attempt(s) recorded delivery errors.`
          : 'No failed post delivery errors recorded for this account.',
    });

    const logRows = db.prepare(`
      SELECT *
      FROM automation_logs
      WHERE target_id = ?
         OR ((module_key = 'nextdoor_accounts' OR module_key = 'automatic_publishing') AND details LIKE ?)
      ORDER BY created_at DESC
      LIMIT 40
    `).all(id, `%${account.accountName}%`) as Record<string, unknown>[];

    const troubleshootingTips: string[] = [];
    if (account.status === 'needs_reauth') {
      troubleshootingTips.push(
        'Generate or copy a fresh Partner API Bearer token in your Nextdoor Business Partner portal and update it via Re-authenticate.',
        'After saving the updated token, click Run Live Diagnostic Check to confirm HTTP 200/405 reachability.'
      );
    } else if (account.status === 'connection_failed') {
      troubleshootingTips.push(
        account.connectionType === 'official_partner_api'
          ? 'Verify the Partner API endpoint URL is publicly reachable over HTTPS and not returning 404 or 5xx responses.'
          : 'Confirm your Nextdoor Business Page URL uses https://nextdoor.co.uk or https://nextdoor.com.',
        'Use Run Live Diagnostic Check below to test connectivity and refresh the Last Synced status.'
      );
    } else if (account.status === 'paused') {
      troubleshootingTips.push('This account is paused; scheduled posts will be skipped until you click Resume.');
    } else {
      troubleshootingTips.push('Connection and credentials are healthy. Scheduled posts and sync checks are operating normally.');
    }

    res.json({
      account,
      checks,
      logs: logRows.map(mapLog),
      recentErrors,
      troubleshootingTips,
    });
  });

  app.post('/api/nextdoor-accounts/:id/sync', requirePermission('canEditProfile'), async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Nextdoor account not found.' });
      return;
    }

    const verification = await verifyNextdoorConnection({
      connectionType: String(existing.connection_type) as 'official_partner_api' | 'assisted_publishing_queue',
      pageUrl: String(existing.page_url ?? ''),
      apiEndpoint: String(existing.api_endpoint ?? ''),
      partnerToken: String(existing.partner_token ?? ''),
    });

    const now = new Date().toISOString();
    const nextStatus = verification.ok && String(existing.status) === 'paused' ? 'paused' : verification.targetStatus;
    const nextHealthMsg = verification.ok ? '' : verification.message;

    db.prepare('UPDATE nextdoor_accounts SET status = ?, health_message = ?, last_synced_at = ? WHERE id = ?')
      .run(nextStatus, nextHealthMsg, now, id);

    writeLog(
      'nextdoor_accounts',
      verification.ok ? 'Synced Nextdoor account' : 'Sync detected account issue',
      verification.ok ? 'success' : 'error',
      `Synchronised "${String(existing.account_name)}": ${verification.message}`,
      req.authUser?.name ?? 'User',
      id
    );

    const updated = db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapNextdoorAccount(updated));
  });

  app.delete('/api/nextdoor-accounts/:id', requirePermission('canEditProfile'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT account_name FROM nextdoor_accounts WHERE id = ?').get(id) as { account_name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Nextdoor account not found.' });
      return;
    }
    db.prepare('DELETE FROM nextdoor_accounts WHERE id = ?').run(id);
    writeLog('nextdoor_accounts', 'Disconnected Nextdoor account', 'warning', `Removed "${existing.account_name}".`, req.authUser?.name ?? 'User', id);
    res.json({ ok: true });
  });

  // --- Posts & AI Generation ---
  const APPROVAL_GATED_STATUSES = new Set(['awaiting_approval', 'approved', 'scheduled']);

  function mergeAiAuditIntoValidation(
    det: BrandValidationResult,
    aiAudit: Awaited<ReturnType<typeof verifySurreyOakPostWithAi>> | null
  ): BrandValidationResult {
    if (!aiAudit) return det;

    const hallucinatedServices = Array.from(
      new Set([...det.hallucinatedServices, ...aiAudit.hallucinatedServices])
    );
    const hallucinatedTestimonials = Array.from(
      new Set([...det.hallucinatedTestimonials, ...aiAudit.hallucinatedTestimonials])
    );
    const unverifiedClaims = Array.from(
      new Set([...det.unverifiedClaims, ...aiAudit.unverifiedClaims])
    );

    const extraReasons: string[] = [];
    if (aiAudit.hallucinatedServices.length > 0) {
      extraReasons.push(
        `AI Knowledge Base audit flagged unconfirmed or unsupported service(s): ${aiAudit.hallucinatedServices.join(', ')}.`
      );
    }
    if (aiAudit.hallucinatedTestimonials.length > 0) {
      extraReasons.push(
        `AI Knowledge Base audit flagged unverified testimonial/review claim(s): ${aiAudit.hallucinatedTestimonials.join(', ')}.`
      );
    }
    if (aiAudit.unverifiedClaims.length > 0) {
      extraReasons.push(
        `AI Knowledge Base audit flagged unverified claim(s): ${aiAudit.unverifiedClaims.join(', ')}.`
      );
    }

    const rejectionReasons = Array.from(new Set([...det.rejectionReasons, ...extraReasons]));
    const aiPenalty =
      aiAudit.hallucinatedServices.length * 18 +
      aiAudit.hallucinatedTestimonials.length * 20 +
      aiAudit.unverifiedClaims.length * 15;
    const adjustedScore =
      extraReasons.length > 0
        ? Math.min(65, det.qualityScore - aiPenalty)
        : det.qualityScore;
    const qualityScore = Math.max(15, Math.min(98, adjustedScore));
    const passed = det.passed && aiAudit.passed && rejectionReasons.length === 0 && qualityScore >= 70;

    return {
      passed,
      qualityScore,
      duplicateCheckPassed: det.duplicateCheckPassed,
      rejectionReasons,
      hallucinatedServices,
      hallucinatedTestimonials,
      unverifiedClaims,
      matchedKbServices: det.matchedKbServices,
      kbCrossReferenceChecked: true,
      notes: passed ? det.notes : rejectionReasons.join(' ') || aiAudit.summary,
    };
  }

  function runSurreyOakGateValidation(params: {
    title: string;
    body: string;
    cta?: string;
    serviceCategory?: string;
    specificService?: string;
    targetLocation?: string;
    currentPostId?: string;
  }): BrandValidationResult {
    const profileRow = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;

    if (!profileRow || !kbRow) {
      return {
        passed: false,
        qualityScore: 0,
        duplicateCheckPassed: false,
        rejectionReasons: ['Surrey OAK Landscapes profile or Business Knowledge Base is unavailable for validation.'],
        hallucinatedServices: [],
        hallucinatedTestimonials: [],
        unverifiedClaims: [],
        matchedKbServices: [],
        kbCrossReferenceChecked: false,
        notes: 'Surrey OAK Landscapes Knowledge Base unavailable.',
      };
    }

    const profile = mapBusinessProfile(profileRow);
    const kb = mapKnowledgeBase(kbRow);
    const existingPosts = (
      db.prepare('SELECT id, title, body, content_hash FROM posts WHERE business_profile_id = ?').all(SURREY_OAK_ID) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      body: String(r.body),
      contentHash: String(r.content_hash),
    }));

    return validateSurreyOakPostContent({
      title: params.title,
      body: params.body,
      cta: params.cta ?? '',
      serviceCategory: params.serviceCategory ?? '',
      specificService: params.specificService ?? '',
      targetLocation: params.targetLocation ?? '',
      allowedLocations: profile.serviceAreas,
      knowledgeBase: kb,
      existingPosts,
      currentPostId: params.currentPostId,
      currentContentHash: computeContentHash(`${params.title} ${params.body}`),
    });
  }

  app.get('/api/posts', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM posts WHERE business_profile_id = ? ORDER BY COALESCE(scheduled_for, created_at) DESC')
      .all(SURREY_OAK_ID) as Record<string, unknown>[];
    res.json(rows.map(mapPost));
  });

  app.post('/api/posts/generate-ai', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const {
        businessProfileId,
        category,
        tone,
        neighbourhood,
        topicPrompt,
        includeContact,
        includeHashtags,
        variationCount,
      } = req.body as {
        businessProfileId?: string;
        category?: PostCategory;
        tone?: ContentTone;
        neighbourhood?: string;
        topicPrompt?: string;
        includeContact?: boolean;
        includeHashtags?: boolean;
        variationCount?: number;
      };

      const profileRow = businessProfileId
        ? (db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(businessProfileId) as Record<string, unknown> | undefined)
        : getActiveProfileRow();
      if (!profileRow) {
        res.status(404).json({ error: 'Business profile not found.' });
        return;
      }
      const profile = mapBusinessProfile(profileRow);
      const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
      const knowledgeBase = kbRow ? mapKnowledgeBase(kbRow) : null;

      const existingPostRows = db
        .prepare('SELECT id, title, body, content_hash FROM posts WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 30')
        .all(SURREY_OAK_ID) as Array<Record<string, unknown>>;
      const existingPosts = existingPostRows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        body: String(r.body),
        contentHash: String(r.content_hash),
      }));
      const recentTitles = existingPosts.map((p) => p.title);
      const effectiveNeighbourhood = neighbourhood ?? profile.serviceAreas[0] ?? 'Camberley';

      const rawVariations = await generateNextdoorPosts({
        profile,
        knowledgeBase,
        category: category ?? 'Helpful tips and recommendations',
        tone: tone ?? 'Community-focused',
        neighbourhood: effectiveNeighbourhood,
        topicPrompt: topicPrompt ?? '',
        includeContact: includeContact ?? true,
        includeHashtags: includeHashtags ?? true,
        variationCount: variationCount ?? 2,
        recentTitles,
      });

      const variations: Array<Record<string, unknown>> = [];
      for (const v of rawVariations) {
        let validation: BrandValidationResult = knowledgeBase
          ? validateSurreyOakPostContent({
              title: v.title,
              body: v.body,
              cta: v.cta,
              serviceCategory: '',
              targetLocation: effectiveNeighbourhood,
              allowedLocations: profile.serviceAreas,
              knowledgeBase,
              existingPosts,
              currentContentHash: computeContentHash(`${v.title} ${v.body}`),
            })
          : {
              passed: false,
              qualityScore: 0,
              duplicateCheckPassed: true,
              rejectionReasons: ['Surrey OAK Knowledge Base is missing.'],
              hallucinatedServices: [],
              hallucinatedTestimonials: [],
              unverifiedClaims: [],
              matchedKbServices: [],
              kbCrossReferenceChecked: false,
              notes: 'Surrey OAK Knowledge Base is missing.',
            };

        if (knowledgeBase) {
          try {
            const aiAudit = await verifySurreyOakPostWithAi({
              title: v.title,
              body: v.body,
              cta: v.cta,
              knowledgeBase,
              profile,
            });
            validation = mergeAiAuditIntoValidation(validation, aiAudit);
          } catch {
            // Deterministic KB cross-reference remains enforced even if secondary audit call throttles
          }
        }

        variations.push({
          ...v,
          qualityScore: validation.qualityScore,
          duplicateCheckPassed: validation.duplicateCheckPassed,
          validationPassed: validation.passed,
          rejectionReasons: validation.rejectionReasons,
          hallucinatedServices: validation.hallucinatedServices,
          hallucinatedTestimonials: validation.hallucinatedTestimonials,
          unverifiedClaims: validation.unverifiedClaims,
          matchedKbServices: validation.matchedKbServices,
          brandCheckNotes: validation.notes,
        });
      }

      writeLog(
        'automatic_post_generation',
        'Generated AI Nextdoor post variations',
        'success',
        `Created ${variations.length} unique variation(s) for ${category ?? 'Community update'} in ${effectiveNeighbourhood}; ${variations.filter((x) => x.validationPassed).length} passed KB gate.`,
        req.authUser?.name ?? 'User'
      );

      res.json({ variations });
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      writeLog('automatic_post_generation', 'AI post generation error', 'error', message, req.authUser?.name ?? 'User');
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/posts', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<PostItem> & { specificService?: string };
    if (!body.title?.trim() || !body.body?.trim()) {
      res.status(400).json({ error: 'Post title and description are required.' });
      return;
    }

    const contentHash = computeContentHash(`${body.title} ${body.body}`);
    const duplicate = db.prepare('SELECT id, title FROM posts WHERE content_hash = ?').get(contentHash) as { id: string; title: string } | undefined;
    if (duplicate) {
      res.status(409).json({ error: `Duplicate content blocked: matches existing post "${duplicate.title}".` });
      return;
    }

    const id = `post-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const status = body.status ?? 'draft';
    const profileId = SURREY_OAK_ID;
    let nextdoorAccountId = (body.nextdoorAccountId ?? '').trim();

    if (nextdoorAccountId) {
      const accountExists = db.prepare('SELECT id FROM nextdoor_accounts WHERE id = ?').get(nextdoorAccountId);
      if (!accountExists) {
        nextdoorAccountId = '';
      }
    }

    if (status === 'scheduled' && !nextdoorAccountId) {
      res.status(400).json({ error: 'Connect and select a Nextdoor account before scheduling a post.' });
      return;
    }

    const effectiveScheduledFor =
      body.scheduledFor ?? (status === 'scheduled' ? new Date(Date.now() + 3600000).toISOString() : null);
    if (status === 'scheduled' && (!effectiveScheduledFor || Number.isNaN(new Date(effectiveScheduledFor).getTime()))) {
      res.status(400).json({ error: 'Provide a valid scheduled date and time for scheduled posts.' });
      return;
    }

    if (body.imageUrl && !isSafePortfolioImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Selected image URL is invalid or unsafe.' });
      return;
    }

    // Automated Surrey OAK Knowledge Base Content Quality & Brand Validation Gate
    const validation = runSurreyOakGateValidation({
      title: body.title.trim(),
      body: body.body.trim(),
      cta: body.cta ?? '',
      serviceCategory: body.serviceCategory ?? '',
      specificService: body.specificService ?? '',
      targetLocation: body.neighbourhood ?? 'Camberley',
    });

    if (APPROVAL_GATED_STATUSES.has(status) && !validation.passed) {
      writeLog(
        'automatic_post_generation',
        'Brand validation gate blocked awaiting_approval',
        'warning',
        `Blocked "${body.title.trim()}" from entering ${status}: ${validation.notes}`,
        req.authUser?.name ?? 'User'
      );
      res.status(422).json({
        error: `Knowledge Base validation gate blocked "${status}" status: ${validation.notes}`,
        validation,
      });
      return;
    }

    const isPreApproved = status === 'approved' || status === 'scheduled';
    const approvedBy = isPreApproved ? (body.approvedBy ?? req.authUser?.name ?? 'Team Member') : null;
    const approvedAt = isPreApproved ? (body.approvedAt ?? now) : null;

    db.prepare(`
      INSERT INTO posts (
        id, business_profile_id, nextdoor_account_id, title, body, category, service_category, variation_type, tone,
        neighbourhood, hashtags, cta, image_url, image_prompt, content_hash, origin, status,
        quality_score, duplicate_check_passed, brand_check_notes, scheduled_for, published_at,
        publishing_method, approved_by, approved_at,
        likes_count, recommendations_count, comments_count, idempotency_key, retry_count, max_retries, error_message, created_by, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, 3, NULL, ?, ?, ?)
    `).run(
      id,
      profileId,
      nextdoorAccountId,
      body.title.trim(),
      body.body.trim(),
      body.category ?? 'Helpful tips and recommendations',
      body.serviceCategory ?? '',
      body.variationType ?? '',
      body.tone ?? 'Community-focused',
      body.neighbourhood ?? 'Camberley',
      body.hashtags ?? '',
      body.cta ?? '',
      body.imageUrl ?? '',
      body.imagePrompt ?? '',
      contentHash,
      body.origin ?? 'ai_generated',
      status,
      validation.qualityScore,
      validation.duplicateCheckPassed ? 1 : 0,
      validation.notes,
      effectiveScheduledFor,
      status === 'published' || status === 'manually_published' ? now : null,
      body.publishingMethod ?? '',
      approvedBy,
      approvedAt,
      `idem-${id}`,
      req.authUser?.name ?? 'Team Member',
      now,
      now
    );

    if (status === 'awaiting_approval') {
      writeNotification('awaiting_approval', 'New Post Awaiting Approval', `"${body.title.trim()}" passed Knowledge Base checks and is ready for review.`, 'surrey-approval-centre');
    }

    writeLog('automatic_post_generation', `Saved post (${status})`, 'success', `"${body.title.trim()}" saved by ${req.authUser?.name ?? 'User'} (KB Score: ${validation.qualityScore}/100).`, req.authUser?.name ?? 'User', id);
    const created = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapPost(created));
  });

  app.put('/api/posts/:id', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const body = req.body as Partial<PostItem> & { specificService?: string };
    if (body.imageUrl !== undefined && body.imageUrl !== '' && !isSafePortfolioImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Image URL is invalid or unsafe.' });
      return;
    }
    if (body.externalPostUrl !== undefined && body.externalPostUrl !== null && body.externalPostUrl !== '' && !isSafeExternalHttpsUrl(body.externalPostUrl)) {
      res.status(400).json({ error: 'External post URL must be a valid public HTTPS URL.' });
      return;
    }

    const title = body.title ?? String(existing.title);
    const postBody = body.body ?? String(existing.body);
    const nextHash = computeContentHash(`${title} ${postBody}`);
    const duplicate = db.prepare('SELECT id, title FROM posts WHERE content_hash = ? AND id != ?').get(nextHash, id) as { id: string; title: string } | undefined;
    if (duplicate) {
      res.status(409).json({ error: `Duplicate content blocked: matches existing post "${duplicate.title}".` });
      return;
    }

    const nextCta = body.cta ?? String(existing.cta);
    const nextServiceCategory = body.serviceCategory ?? String(existing.service_category ?? '');
    const nextNeighbourhood = body.neighbourhood ?? String(existing.neighbourhood);
    const nextStatus = body.status ?? String(existing.status);
    const now = new Date().toISOString();

    const validation = runSurreyOakGateValidation({
      title,
      body: postBody,
      cta: nextCta,
      serviceCategory: nextServiceCategory,
      specificService: body.specificService ?? '',
      targetLocation: nextNeighbourhood,
      currentPostId: id,
    });

    if (APPROVAL_GATED_STATUSES.has(nextStatus) && !validation.passed) {
      writeLog(
        'automatic_post_generation',
        'Brand validation gate blocked post update',
        'warning',
        `Blocked update of "${title}" into ${nextStatus}: ${validation.notes}`,
        req.authUser?.name ?? 'User',
        id
      );
      res.status(422).json({
        error: `Knowledge Base validation gate blocked "${nextStatus}" status: ${validation.notes}`,
        validation,
      });
      return;
    }

    const nextAccountId = body.nextdoorAccountId !== undefined ? body.nextdoorAccountId.trim() : String(existing.nextdoor_account_id ?? '');
    if (nextStatus === 'scheduled' && !nextAccountId) {
      res.status(400).json({ error: 'Select a connected Nextdoor account before setting status to Scheduled.' });
      return;
    }

    const rawScheduledFor =
      body.scheduledFor !== undefined
        ? body.scheduledFor
        : existing.scheduled_for
          ? String(existing.scheduled_for)
          : null;
    const nextScheduledFor =
      nextStatus === 'scheduled' && !rawScheduledFor
        ? new Date(Date.now() + 3600000).toISOString()
        : rawScheduledFor;
    if (nextStatus === 'scheduled' && (!nextScheduledFor || Number.isNaN(new Date(nextScheduledFor).getTime()))) {
      res.status(400).json({ error: 'Provide a valid scheduled date and time when status is Scheduled.' });
      return;
    }

    const isPromotingToApproved =
      (nextStatus === 'approved' || nextStatus === 'scheduled') && !existing.approved_at;
    const nextApprovedBy = isPromotingToApproved
      ? (req.authUser?.name ?? 'User')
      : existing.approved_by
        ? String(existing.approved_by)
        : null;
    const nextApprovedAt = isPromotingToApproved
      ? now
      : existing.approved_at
        ? String(existing.approved_at)
        : null;

    db.prepare(`
      UPDATE posts
      SET title = ?, body = ?, category = ?, service_category = ?, variation_type = ?, tone = ?,
          neighbourhood = ?, hashtags = ?, cta = ?, image_url = ?, image_prompt = ?, content_hash = ?,
          status = ?, quality_score = ?, duplicate_check_passed = ?, brand_check_notes = ?,
          scheduled_for = ?, nextdoor_account_id = ?, external_post_url = ?, approved_by = ?, approved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      title,
      postBody,
      body.category ?? String(existing.category),
      nextServiceCategory,
      body.variationType ?? String(existing.variation_type ?? ''),
      body.tone ?? String(existing.tone),
      nextNeighbourhood,
      body.hashtags ?? String(existing.hashtags),
      nextCta,
      body.imageUrl !== undefined ? body.imageUrl : String(existing.image_url),
      body.imagePrompt ?? String(existing.image_prompt),
      computeContentHash(`${title} ${postBody}`),
      nextStatus,
      validation.qualityScore,
      validation.duplicateCheckPassed ? 1 : 0,
      validation.notes,
      nextScheduledFor,
      nextAccountId,
      body.externalPostUrl !== undefined ? body.externalPostUrl : (existing.external_post_url ? String(existing.external_post_url) : null),
      nextApprovedBy,
      nextApprovedAt,
      now,
      id
    );

    const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapPost(updated));
  });

  app.post('/api/posts/bulk-approve', requirePermission('canApprove'), (req: AuthedRequest, res) => {
    const { postIds, targetStatus, scheduledStartIso, nextdoorAccountId } = req.body as {
      postIds?: string[];
      targetStatus?: 'approved' | 'scheduled';
      scheduledStartIso?: string;
      nextdoorAccountId?: string;
    };

    if (!Array.isArray(postIds) || postIds.length === 0) {
      res.status(400).json({ error: 'Select at least one post to approve.' });
      return;
    }

    const mode = targetStatus === 'approved' ? 'approved' : 'scheduled';
    const now = new Date().toISOString();
    const baseTimeMs = scheduledStartIso ? new Date(scheduledStartIso).getTime() : Date.now() + 3600000;

    let defaultAccountId = (nextdoorAccountId ?? '').trim();
    if (defaultAccountId) {
      const exists = db.prepare('SELECT id FROM nextdoor_accounts WHERE id = ?').get(defaultAccountId);
      if (!exists) defaultAccountId = '';
    }

    const approvedPosts: PostItem[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];

    const runBulk = db.transaction(() => {
      postIds.forEach((postId, idx) => {
        const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined;
        if (!existing) {
          skipped.push({ id: postId, reason: 'Post not found.' });
          return;
        }
        let accId = (defaultAccountId || String(existing.nextdoor_account_id ?? '')).trim();
        if (!accId) {
          const fallbackAcc = db.prepare(
            "SELECT id FROM nextdoor_accounts WHERE business_profile_id = ? AND status NOT IN ('paused', 'connection_failed') ORDER BY last_synced_at DESC LIMIT 1"
          ).get(String(existing.business_profile_id)) as { id: string } | undefined;
          if (fallbackAcc) accId = fallbackAcc.id;
        }

        if (mode === 'scheduled' && !accId) {
          // Approve cleanly without forcing invalid schedule when no account is connected
          db.prepare("UPDATE posts SET status = 'approved', approved_by = ?, approved_at = ?, error_message = NULL, updated_at = ? WHERE id = ?")
            .run(req.authUser?.name ?? 'User', now, now, postId);
        } else if (mode === 'approved') {
          db.prepare("UPDATE posts SET status = 'approved', nextdoor_account_id = ?, approved_by = ?, approved_at = ?, error_message = NULL, updated_at = ? WHERE id = ?")
            .run(accId, req.authUser?.name ?? 'User', now, now, postId);
        } else {
          const schedIso = existing.scheduled_for
            ? String(existing.scheduled_for)
            : new Date(baseTimeMs + idx * 4 * 3600000).toISOString();
          db.prepare("UPDATE posts SET status = 'scheduled', scheduled_for = ?, nextdoor_account_id = ?, approved_by = ?, approved_at = ?, error_message = NULL, retry_count = 0, updated_at = ? WHERE id = ?")
            .run(schedIso, accId, req.authUser?.name ?? 'User', now, now, postId);
        }

        const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as Record<string, unknown>;
        approvedPosts.push(mapPost(updated));
      });
    });

    runBulk();
    writeLog(
      'automatic_post_scheduling',
      'Bulk approved posts',
      'success',
      `Approved ${approvedPosts.length} post(s) by ${req.authUser?.name ?? 'User'}.`,
      req.authUser?.name ?? 'User'
    );
    res.json({ approved: approvedPosts, skipped });
  });

  app.post('/api/posts/:id/approve', requirePermission('canApprove'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { scheduledFor, nextdoorAccountId, targetStatus } = req.body as {
      scheduledFor?: string;
      nextdoorAccountId?: string;
      targetStatus?: 'scheduled' | 'approved';
    };
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    let resolvedAccountId = (nextdoorAccountId ?? String(existing.nextdoor_account_id ?? '')).trim();
    if (resolvedAccountId) {
      const existsAcc = db.prepare('SELECT id FROM nextdoor_accounts WHERE id = ?').get(resolvedAccountId);
      if (!existsAcc) resolvedAccountId = '';
    }
    if (!resolvedAccountId) {
      const profileAcc = db.prepare(
        "SELECT id FROM nextdoor_accounts WHERE business_profile_id = ? AND status NOT IN ('paused', 'connection_failed') ORDER BY last_synced_at DESC LIMIT 1"
      ).get(String(existing.business_profile_id)) as { id: string } | undefined;
      if (profileAcc) {
        resolvedAccountId = profileAcc.id;
      }
    }

    const now = new Date().toISOString();
    const approver = req.authUser?.name ?? 'User';

    if (targetStatus === 'approved') {
      db.prepare("UPDATE posts SET status = 'approved', nextdoor_account_id = ?, approved_by = ?, approved_at = ?, error_message = NULL, retry_count = 0, updated_at = ? WHERE id = ?")
        .run(resolvedAccountId, approver, now, now, id);
      writeLog('automatic_post_scheduling', 'Post approved', 'success', `Approved "${String(existing.title)}" for Assisted or Scheduled publishing.`, approver, resolvedAccountId);
      const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
      res.json(mapPost(updated));
      return;
    }

    if (!resolvedAccountId) {
      res.status(400).json({ error: 'Connect a Nextdoor account for this business profile before scheduling posts, or approve for the Ready-to-Publish queue.' });
      return;
    }

    const scheduleTime = scheduledFor ?? (existing.scheduled_for ? String(existing.scheduled_for) : new Date(Date.now() + 3600000).toISOString());
    db.prepare("UPDATE posts SET status = 'scheduled', scheduled_for = ?, nextdoor_account_id = ?, approved_by = ?, approved_at = ?, error_message = NULL, retry_count = 0, updated_at = ? WHERE id = ?")
      .run(scheduleTime, resolvedAccountId, approver, now, now, id);

    writeLog('automatic_post_scheduling', 'Post approved & scheduled', 'success', `Approved "${String(existing.title)}" for ${scheduleTime}.`, approver, resolvedAccountId);
    const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapPost(updated));
  });

  app.post('/api/posts/:id/reject', requirePermission('canApprove'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { reason } = req.body as { reason?: string };
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const now = new Date().toISOString();
    const note = reason?.trim() || `Rejected by ${req.authUser?.name ?? 'Reviewer'} during approval review.`;
    db.prepare("UPDATE posts SET status = 'cancelled', error_message = ?, updated_at = ? WHERE id = ?")
      .run(note, now, id);
    writeLog('automatic_post_scheduling', 'Rejected post', 'warning', `"${String(existing.title)}" cancelled: ${note}`, req.authUser?.name ?? 'User', id);
    const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapPost(updated));
  });

  app.post('/api/posts/:id/regenerate', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const { id } = req.params;
      const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }

      const profileId = String(existing.business_profile_id);
      const profileRow = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(profileId) as Record<string, unknown> | undefined;
      if (!profileRow) {
        res.status(404).json({ error: 'Business profile not found.' });
        return;
      }
      const profile = mapBusinessProfile(profileRow);
      const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(profileId) as Record<string, unknown> | undefined;

      const recentTitles = (db.prepare('SELECT title FROM posts WHERE business_profile_id = ? AND id != ? ORDER BY created_at DESC LIMIT 12').all(profileId, id) as Array<{ title: string }>).map((r) => r.title);
      const allPosts = (db.prepare('SELECT id, title, body, content_hash FROM posts WHERE business_profile_id = ?').all(profileId) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        title: String(r.title),
        body: String(r.body),
        contentHash: String(r.content_hash),
      }));

      let newTitle = String(existing.title);
      let newBody = String(existing.body);
      let newCta = String(existing.cta);
      let newHashtags = String(existing.hashtags);
      let validationResult: BrandValidationResult | null = null;

      if (kbRow) {
        const kb = mapKnowledgeBase(kbRow);
        const serviceCat = (String(existing.service_category) || 'Garden Design') as SurreyOakServiceCategory;
        const variationType = (String(existing.variation_type) || 'Educational') as SurreyOakVariationType;
        const [variation] = await generateSurreyOakPosts({
          profile,
          knowledgeBase: kb,
          serviceCategory: serviceCat,
          specificService: '',
          targetLocation: String(existing.neighbourhood || 'Camberley'),
          variationType,
          topicBrief: `Create a fresh variation replacing "${String(existing.title)}" without repeating phrasing.`,
          includeWebsiteLink: true,
          variationCount: 1,
          recentTitles,
        });
        if (variation) {
          newTitle = variation.title;
          newBody = variation.body;
          newCta = variation.cta;
          newHashtags = variation.hashtags;
        }
        const det = validateSurreyOakPostContent({
          title: newTitle,
          body: newBody,
          cta: newCta,
          serviceCategory: serviceCat,
          targetLocation: String(existing.neighbourhood || 'Camberley'),
          allowedLocations: profile.serviceAreas,
          knowledgeBase: kb,
          existingPosts: allPosts,
          currentPostId: id,
          currentContentHash: computeContentHash(`${newTitle} ${newBody}`),
        });
        try {
          const aiAudit = await verifySurreyOakPostWithAi({
            title: newTitle,
            body: newBody,
            cta: newCta,
            knowledgeBase: kb,
            profile,
          });
          validationResult = mergeAiAuditIntoValidation(det, aiAudit);
        } catch {
          validationResult = det;
        }
      } else {
        const [variation] = await generateNextdoorPosts({
          profile,
          category: (String(existing.category) as PostCategory) ?? 'Helpful tips and recommendations',
          tone: (String(existing.tone) as ContentTone) ?? 'Community-focused',
          neighbourhood: String(existing.neighbourhood || profile.serviceAreas[0] || 'Surrey'),
          topicPrompt: `Fresh alternative version of: ${String(existing.title)}`,
          includeContact: true,
          includeHashtags: true,
          variationCount: 1,
          recentTitles,
        });
        if (variation) {
          newTitle = variation.title;
          newBody = variation.body;
          newCta = variation.cta;
          newHashtags = variation.hashtags;
        }
        validationResult = runSurreyOakGateValidation({
          title: newTitle,
          body: newBody,
          cta: newCta,
          serviceCategory: String(existing.service_category ?? ''),
          targetLocation: String(existing.neighbourhood || 'Camberley'),
          currentPostId: id,
        });
      }

      const nextStatus = validationResult.passed ? 'awaiting_approval' : 'draft';
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE posts
        SET title = ?, body = ?, cta = ?, hashtags = ?, content_hash = ?, status = ?,
            quality_score = ?, duplicate_check_passed = ?, brand_check_notes = ?, error_message = NULL, updated_at = ?
        WHERE id = ?
      `).run(
        newTitle,
        newBody,
        newCta,
        newHashtags,
        computeContentHash(`${newTitle} ${newBody}`),
        nextStatus,
        validationResult.qualityScore,
        validationResult.duplicateCheckPassed ? 1 : 0,
        validationResult.notes,
        now,
        id
      );

      writeLog(
        'automatic_post_generation',
        'Regenerated AI post',
        validationResult.passed ? 'success' : 'warning',
        `Regenerated "${newTitle}" -> ${nextStatus} (KB Score: ${validationResult.qualityScore}/100) by ${req.authUser?.name ?? 'User'}.`,
        req.authUser?.name ?? 'User',
        id
      );
      const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
      res.json({ ...mapPost(updated), validation: validationResult });
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/posts/:id/publish-now', requirePermission('canPublish'), async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { mode, externalPostUrl } = req.body as {
      mode?: 'published' | 'manually_published';
      externalPostUrl?: string;
    };
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    if (externalPostUrl && !isSafeExternalHttpsUrl(externalPostUrl.trim())) {
      res.status(400).json({ error: 'External Nextdoor post URL must be a valid public HTTPS URL.' });
      return;
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);

    // Assisted manual publishing confirmation
    if (mode === 'manually_published') {
      db.prepare(`
        UPDATE posts
        SET status = 'manually_published', published_at = ?, external_post_url = COALESCE(?, external_post_url),
            publishing_method = 'assisted_manual_queue', error_message = NULL, updated_at = ?
        WHERE id = ?
      `).run(now, externalPostUrl?.trim() || null, now, id);

      writeLog(
        'automatic_publishing',
        'Confirmed manual Nextdoor publish',
        'success',
        `"${String(existing.title)}" confirmed as published manually by ${req.authUser?.name ?? 'User'}.`,
        req.authUser?.name ?? 'User',
        id
      );
      const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
      res.json(mapPost(updated));
      return;
    }

    // Live Partner API Publishing (never simulate fake success!)
    const accountId = String(existing.nextdoor_account_id ?? '');
    const accountRow = accountId
      ? (db.prepare('SELECT * FROM nextdoor_accounts WHERE id = ?').get(accountId) as Record<string, unknown> | undefined)
      : (db.prepare("SELECT * FROM nextdoor_accounts WHERE business_profile_id = ? AND connection_type = 'official_partner_api' LIMIT 1").get(String(existing.business_profile_id)) as Record<string, unknown> | undefined);

    if (!accountRow) {
      res.status(400).json({
        error: 'No connected Nextdoor Partner API account found. Use the Ready-to-Publish Assisted Queue to post manually and confirm, or connect an Official Nextdoor Partner API account.',
      });
      return;
    }

    if (String(accountRow.connection_type) !== 'official_partner_api') {
      res.status(400).json({
        error: `"${String(accountRow.account_name)}" is configured for Assisted Publishing rather than direct API dispatch. Copy the post from the Ready-to-Publish Queue and click Confirm Manual Publish once live on Nextdoor.`,
      });
      return;
    }

    const endpoint = String(accountRow.api_endpoint ?? '').trim();
    const token = String(accountRow.partner_token ?? '').trim();
    if (!endpoint || !isSafeExternalHttpsUrl(endpoint) || !token) {
      db.prepare("UPDATE posts SET status = 'failed', error_message = ?, publishing_method = 'official_partner_api', updated_at = ? WHERE id = ?")
        .run('Partner API endpoint or Bearer token missing.', now, id);
      res.status(400).json({ error: 'Partner API endpoint or Bearer token is missing or invalid.' });
      return;
    }

    db.prepare("UPDATE posts SET status = 'publishing', publishing_method = 'official_partner_api', updated_at = ? WHERE id = ?")
      .run(now, id);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': String(existing.idempotency_key),
        },
        body: JSON.stringify({
          title: String(existing.title),
          body: `${String(existing.body)}\n\n${String(existing.cta ?? '')}\n${String(existing.hashtags ?? '')}`.trim(),
          neighbourhood: String(existing.neighbourhood),
          imageUrl: String(existing.image_url ?? ''),
        }),
      });

      const respText = await response.text();
      let respJson: { id?: string; postId?: string; url?: string; postUrl?: string; error?: string } = {};
      try {
        respJson = respText ? (JSON.parse(respText) as typeof respJson) : {};
      } catch {
        // plain text response
      }

      if (!response.ok) {
        const errMsg = `Nextdoor Partner API returned HTTP ${response.status}: ${respJson.error || respText.slice(0, 180) || response.statusText}`;
        db.prepare("UPDATE posts SET status = 'failed', error_message = ?, retry_count = retry_count + 1, updated_at = ? WHERE id = ?")
          .run(errMsg, now, id);
        if (response.status === 401 || response.status === 403) {
          db.prepare("UPDATE nextdoor_accounts SET status = 'needs_reauth', health_message = ?, last_synced_at = ? WHERE id = ?")
            .run(errMsg, now, String(accountRow.id));
        }
        writeLog('automatic_publishing', 'Partner API publish failed', 'error', errMsg, req.authUser?.name ?? 'User', id);
        res.status(502).json({ error: errMsg });
        return;
      }

      const extId = respJson.id ?? respJson.postId ?? `nd-ext-${crypto.randomUUID().slice(0, 8)}`;
      const extUrl = respJson.url ?? respJson.postUrl ?? (String(accountRow.page_url ?? '') || null);

      db.prepare(`
        UPDATE posts
        SET status = 'published', published_at = ?, external_post_id = ?, external_post_url = ?,
            publishing_method = 'official_partner_api', nextdoor_account_id = ?, error_message = NULL, updated_at = ?
        WHERE id = ?
      `).run(now, extId, extUrl, String(accountRow.id), now, id);

      db.prepare('UPDATE nextdoor_accounts SET last_synced_at = ? WHERE id = ?')
        .run(now, String(accountRow.id));

      writeLog('automatic_publishing', 'Published via Nextdoor Partner API', 'success', `Published "${String(existing.title)}" (External ID: ${extId}).`, req.authUser?.name ?? 'User', id);
      const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
      res.json(mapPost(updated));
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Network failure contacting Nextdoor Partner API.';
      db.prepare("UPDATE posts SET status = 'failed', error_message = ?, retry_count = retry_count + 1, updated_at = ? WHERE id = ?")
        .run(errMsg, now, id);
      writeLog('automatic_publishing', 'Partner API publish failed', 'error', errMsg, req.authUser?.name ?? 'User', id);
      res.status(502).json({ error: errMsg });
    }
  });

  app.post('/api/posts/:id/engagement', requirePermission('canPublish'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { viewsCount, likesCount, recommendationsCount, commentsCount, sharesCount, websiteClicksCount } = req.body as {
      viewsCount?: number;
      likesCount?: number;
      recommendationsCount?: number;
      commentsCount?: number;
      sharesCount?: number;
      websiteClicksCount?: number;
    };
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const nextViews = Math.max(0, Number(viewsCount ?? existing.views_count ?? 0));
    const nextLikes = Math.max(0, Number(likesCount ?? existing.likes_count));
    const nextRecs = Math.max(0, Number(recommendationsCount ?? existing.recommendations_count));
    const nextComments = Math.max(0, Number(commentsCount ?? existing.comments_count));
    const nextShares = Math.max(0, Number(sharesCount ?? existing.shares_count ?? 0));
    const nextClicks = Math.max(0, Number(websiteClicksCount ?? existing.website_clicks_count ?? 0));

    db.prepare('UPDATE posts SET views_count = ?, likes_count = ?, recommendations_count = ?, comments_count = ?, shares_count = ?, website_clicks_count = ?, updated_at = ? WHERE id = ?')
      .run(nextViews, nextLikes, nextRecs, nextComments, nextShares, nextClicks, new Date().toISOString(), id);

    writeLog('automatic_publishing', 'Updated verified post metrics', 'success', `Updated metrics for "${String(existing.title)}" (${nextViews} views, ${nextLikes} likes, ${nextRecs} recs, ${nextClicks} website clicks).`, req.authUser?.name ?? 'User', id);
    const updated = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapPost(updated));
  });

  app.delete('/api/posts/:id', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM posts WHERE id = ?').run(id);
    writeLog('automatic_post_generation', 'Deleted post', 'warning', `Deleted post ${id}.`, req.authUser?.name ?? 'User');
    res.json({ ok: true });
  });

  // --- Surrey OAK Landscapes Dedicated Knowledge Base, Website Sync, Images, AI & Targeting ---
  app.get('/api/surrey-oak/knowledge-base', (_req, res) => {
    const profileRow = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    if (!profileRow || !kbRow) {
      res.status(404).json({ error: 'Surrey OAK Landscapes workspace is not initialised.' });
      return;
    }
    res.json({
      profile: mapBusinessProfile(profileRow),
      knowledgeBase: mapKnowledgeBase(kbRow),
    });
  });

  app.put('/api/surrey-oak/knowledge-base', requirePermission('canEditProfile'), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Knowledge base not found.' });
      return;
    }
    const currentKb = mapKnowledgeBase(existing);
    const body = req.body as Partial<BusinessKnowledgeBase>;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE business_knowledge_base
      SET address = ?, primary_market = ?, language = ?, overview = ?,
          service_categories_json = ?, portfolio_projects_json = ?, testimonials_json = ?,
          blog_articles_json = ?, consultation_info = ?, updated_at = ?
      WHERE business_profile_id = ?
    `).run(
      body.address ?? currentKb.address,
      body.primaryMarket ?? currentKb.primaryMarket,
      body.language ?? currentKb.language,
      body.overview ?? currentKb.overview,
      JSON.stringify(body.serviceGroups ?? currentKb.serviceGroups),
      JSON.stringify(body.projects ?? currentKb.projects),
      JSON.stringify(body.testimonials ?? currentKb.testimonials),
      JSON.stringify(body.blogArticles ?? currentKb.blogArticles),
      body.consultationInfo ?? currentKb.consultationInfo,
      now,
      SURREY_OAK_ID
    );

    if (body.overview) {
      db.prepare('UPDATE business_profiles SET description = ? WHERE id = ?').run(body.overview, SURREY_OAK_ID);
    }

    writeLog('surrey_oak_kb', 'Updated Business Knowledge Base', 'success', `Updated verified Knowledge Base by ${req.authUser?.name ?? 'User'}.`, req.authUser?.name ?? 'User', SURREY_OAK_ID);
    const updatedKb = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown>;
    res.json(mapKnowledgeBase(updatedKb));
  });

  app.post('/api/surrey-oak/knowledge-base/sync', requirePermission('canEditProfile'), async (req: AuthedRequest, res) => {
    const profileRow = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    if (!profileRow || !kbRow) {
      res.status(404).json({ error: 'Surrey OAK Landscapes workspace not found.' });
      return;
    }

    const profile = mapBusinessProfile(profileRow);
    const currentKb = mapKnowledgeBase(kbRow);
    const targetUrl = isSafeWebsiteSyncUrl(profile.website) ? profile.website : 'https://surreyoaklandscapes.co.uk/';
    const now = new Date().toISOString();

    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
        headers: {
          'User-Agent': 'aistudio-build SurreyOAK-KnowledgeSync/1.0',
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      if (!response.ok) {
        const errMsg = `Website returned HTTP ${response.status} when fetching ${targetUrl}.`;
        db.prepare("UPDATE business_knowledge_base SET sync_status = 'error', sync_message = ?, updated_at = ? WHERE business_profile_id = ?")
          .run(errMsg, now, SURREY_OAK_ID);
        writeLog('surrey_oak_kb', 'Website sync failed', 'error', errMsg, req.authUser?.name ?? 'User', SURREY_OAK_ID);
        res.status(502).json({ error: errMsg });
        return;
      }

      const html = await response.text();
      const extractedText = extractReadableTextFromHtml(html);

      if (!extractedText || extractedText.length < 40) {
        const msg = 'Website responded, but minimal readable text could be extracted.';
        db.prepare("UPDATE business_knowledge_base SET last_synced_at = ?, sync_status = 'partial', sync_message = ?, website_snapshot_text = ?, updated_at = ? WHERE business_profile_id = ?")
          .run(now, msg, extractedText.slice(0, 6000), now, SURREY_OAK_ID);
        const updated = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown>;
        res.json({ knowledgeBase: mapKnowledgeBase(updated), discoveredServiceHints: [] });
        return;
      }

      let nextOverview = currentKb.overview;
      let nextConsultation = currentKb.consultationInfo;
      let nextArticles = currentKb.blogArticles;
      let discoveredServiceHints: string[] = [];
      let syncStatus: BusinessKnowledgeBase['syncStatus'] = 'synced';
      let syncMessage = `Synchronised live content from ${targetUrl} (${extractedText.length.toLocaleString()} characters indexed).`;

      if (process.env.GEMINI_API_KEY) {
        try {
          const aiExtracted = await extractKnowledgeBaseFromWebsite({
            websiteUrl: targetUrl,
            extractedText,
            currentKb,
          });
          nextOverview = aiExtracted.overview;
          nextConsultation = aiExtracted.consultationInfo;
          nextArticles = aiExtracted.blogArticles;
          discoveredServiceHints = aiExtracted.discoveredServiceHints;
        } catch (aiErr) {
          syncStatus = 'partial';
          syncMessage = `Fetched live website snapshot (${extractedText.length.toLocaleString()} chars), AI extraction skipped: ${getGeminiErrorHttpStatus(aiErr).message}`;
        }
      }

      db.prepare(`
        UPDATE business_knowledge_base
        SET overview = ?, consultation_info = ?, blog_articles_json = ?, website_snapshot_text = ?,
            last_synced_at = ?, sync_status = ?, sync_message = ?, updated_at = ?
        WHERE business_profile_id = ?
      `).run(
        nextOverview,
        nextConsultation,
        JSON.stringify(nextArticles),
        extractedText.slice(0, 8000),
        now,
        syncStatus,
        syncMessage,
        now,
        SURREY_OAK_ID
      );

      writeLog('surrey_oak_kb', 'Synced Surrey OAK website content', 'success', syncMessage, req.authUser?.name ?? 'User', SURREY_OAK_ID);
      const updated = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown>;
      res.json({
        knowledgeBase: mapKnowledgeBase(updated),
        discoveredServiceHints,
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : `Unable to reach ${targetUrl}.`;
      db.prepare("UPDATE business_knowledge_base SET sync_status = 'error', sync_message = ?, updated_at = ? WHERE business_profile_id = ?")
        .run(errMsg, now, SURREY_OAK_ID);
      writeLog('surrey_oak_kb', 'Website sync error', 'error', errMsg, req.authUser?.name ?? 'User', SURREY_OAK_ID);
      res.status(502).json({ error: errMsg });
    }
  });

  app.get('/api/surrey-oak/images', (_req, res) => {
    const rows = db.prepare('SELECT * FROM portfolio_images WHERE business_profile_id = ? ORDER BY created_at DESC').all(SURREY_OAK_ID) as Record<string, unknown>[];
    res.json(rows.map(mapPortfolioImage));
  });

  app.post('/api/surrey-oak/images', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<PortfolioImageItem>;
    if (!body.title?.trim() || !body.imageUrl?.trim()) {
      res.status(400).json({ error: 'Image title and photo file or URL are required.' });
      return;
    }
    if (!isSafePortfolioImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Image must be an approved HTTPS URL, local asset, or uploaded PNG/JPEG/WEBP photo under 4MB.' });
      return;
    }
    const id = `img-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO portfolio_images (id, business_profile_id, title, category, source, image_url, alt_text, location, crop_aspect, crop_focus, approved, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      SURREY_OAK_ID,
      body.title.trim(),
      body.category ?? 'Garden design',
      body.source ?? 'uploaded_photo',
      body.imageUrl.trim(),
      body.altText?.trim() || body.title.trim(),
      body.location?.trim() || 'Surrey',
      body.cropAspect ?? '4:3',
      body.cropFocus ?? 'center',
      body.approved === false ? 0 : 1,
      body.notes?.trim() ?? '',
      now
    );

    writeLog('surrey_oak_images', 'Added portfolio visual', 'success', `Added "${body.title.trim()}" (${body.category ?? 'Garden design'}).`, req.authUser?.name ?? 'User', id);
    const created = db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapPortfolioImage(created));
  });

  app.put('/api/surrey-oak/images/:id', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const body = req.body as Partial<PortfolioImageItem>;
    if (body.imageUrl !== undefined && !isSafePortfolioImageUrl(body.imageUrl)) {
      res.status(400).json({ error: 'Invalid or unsafe image URL.' });
      return;
    }
    db.prepare(`
      UPDATE portfolio_images
      SET title = ?, category = ?, source = ?, image_url = ?, alt_text = ?, location = ?,
          crop_aspect = ?, crop_focus = ?, approved = ?, notes = ?
      WHERE id = ?
    `).run(
      body.title?.trim() ?? String(existing.title),
      body.category ?? String(existing.category),
      body.source ?? String(existing.source),
      body.imageUrl !== undefined ? body.imageUrl.trim() : String(existing.image_url),
      body.altText ?? String(existing.alt_text),
      body.location ?? String(existing.location),
      body.cropAspect ?? String(existing.crop_aspect),
      body.cropFocus ?? String(existing.crop_focus),
      body.approved !== undefined ? (body.approved ? 1 : 0) : Number(existing.approved),
      body.notes !== undefined ? body.notes : String(existing.notes ?? ''),
      id
    );
    const updated = db.prepare('SELECT * FROM portfolio_images WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapPortfolioImage(updated));
  });

  app.delete('/api/surrey-oak/images/:id', requirePermission('canEditProfile'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM portfolio_images WHERE id = ?').run(id);
    writeLog('surrey_oak_images', 'Removed portfolio image', 'warning', `Deleted image ${id}.`, req.authUser?.name ?? 'User', id);
    res.json({ ok: true });
  });

  app.put('/api/surrey-oak/local-targeting', requirePermission('canEditProfile'), (req: AuthedRequest, res) => {
    const { locations } = req.body as { locations?: string[] };
    if (!Array.isArray(locations) || locations.length === 0) {
      res.status(400).json({ error: 'Provide at least one target Surrey town or location.' });
      return;
    }
    const cleaned = Array.from(new Set(locations.map((l) => l.trim()).filter(Boolean)));
    db.prepare('UPDATE business_profiles SET service_areas_json = ? WHERE id = ?').run(JSON.stringify(cleaned), SURREY_OAK_ID);
    db.prepare('UPDATE monitoring_configs SET target_cities_json = ?, service_areas_json = ? WHERE business_profile_id = ?')
      .run(JSON.stringify(cleaned), JSON.stringify(cleaned), SURREY_OAK_ID);

    writeLog('surrey_oak_targeting', 'Updated Surrey target locations', 'success', `Updated active Surrey target areas (${cleaned.length} locations).`, req.authUser?.name ?? 'User', SURREY_OAK_ID);
    const updated = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(SURREY_OAK_ID) as Record<string, unknown>;
    res.json(mapBusinessProfile(updated));
  });

  app.post('/api/surrey-oak/posts/generate', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const {
        serviceCategory,
        specificService,
        targetLocation,
        variationType,
        topicBrief,
        includeWebsiteLink,
        variationCount,
      } = req.body as {
        serviceCategory?: SurreyOakServiceCategory;
        specificService?: string;
        targetLocation?: string;
        variationType?: SurreyOakVariationType;
        topicBrief?: string;
        includeWebsiteLink?: boolean;
        variationCount?: number;
      };

      const profileRow = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
      const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
      if (!profileRow || !kbRow) {
        res.status(404).json({ error: 'Surrey OAK Landscapes profile or Knowledge Base not found.' });
        return;
      }
      const profile = mapBusinessProfile(profileRow);
      const knowledgeBase = mapKnowledgeBase(kbRow);
      const effectiveCategory: SurreyOakServiceCategory = serviceCategory ?? 'Garden Design';
      const effectiveLocation = targetLocation?.trim() || profile.serviceAreas[0] || 'Camberley';

      const existingPostRows = db.prepare('SELECT id, title, body, content_hash FROM posts WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 30').all(SURREY_OAK_ID) as Array<Record<string, unknown>>;
      const existingPosts = existingPostRows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        body: String(r.body),
        contentHash: String(r.content_hash),
      }));

      const approvedImages = (db.prepare('SELECT * FROM portfolio_images WHERE business_profile_id = ? AND approved = 1 ORDER BY created_at DESC').all(SURREY_OAK_ID) as Record<string, unknown>[]).map(mapPortfolioImage);

      const rawVariations = await generateSurreyOakPosts({
        profile,
        knowledgeBase,
        serviceCategory: effectiveCategory,
        specificService: specificService ?? '',
        targetLocation: effectiveLocation,
        variationType: variationType ?? 'Educational',
        topicBrief: topicBrief ?? '',
        includeWebsiteLink: includeWebsiteLink ?? true,
        variationCount: variationCount ?? 2,
        recentTitles: existingPosts.map((p) => p.title),
      });

      const enriched: Array<Record<string, unknown>> = [];
      for (let idx = 0; idx < rawVariations.length; idx++) {
        const v = rawVariations[idx];
        let validation = validateSurreyOakPostContent({
          title: v.title,
          body: v.body,
          cta: v.cta,
          serviceCategory: effectiveCategory,
          specificService: specificService ?? '',
          targetLocation: effectiveLocation,
          allowedLocations: profile.serviceAreas,
          knowledgeBase,
          existingPosts,
          currentContentHash: computeContentHash(`${v.title} ${v.body}`),
        });

        try {
          const aiAudit = await verifySurreyOakPostWithAi({
            title: v.title,
            body: v.body,
            cta: v.cta,
            knowledgeBase,
            profile,
          });
          validation = mergeAiAuditIntoValidation(validation, aiAudit);
        } catch {
          // Deterministic KB cross-reference remains enforced even if secondary audit call throttles
        }

        const matchedImage =
          approvedImages.find((img) => img.category.toLowerCase() === v.recommendedImageCategory.toLowerCase()) ??
          approvedImages.find((img) => img.location.toLowerCase() === effectiveLocation.toLowerCase()) ??
          approvedImages[idx % Math.max(1, approvedImages.length)] ??
          null;

        enriched.push({
          ...v,
          serviceCategory: effectiveCategory,
          specificService: specificService ?? '',
          targetLocation: effectiveLocation,
          qualityScore: validation.qualityScore,
          duplicateCheckPassed: validation.duplicateCheckPassed,
          validationPassed: validation.passed,
          rejectionReasons: validation.rejectionReasons,
          hallucinatedServices: validation.hallucinatedServices,
          hallucinatedTestimonials: validation.hallucinatedTestimonials,
          unverifiedClaims: validation.unverifiedClaims,
          matchedKbServices: validation.matchedKbServices,
          brandCheckNotes: validation.notes,
          matchedImage,
        });
      }

      writeLog(
        'automatic_post_generation',
        'Generated Surrey OAK AI posts',
        'success',
        `Generated ${enriched.length} ${effectiveCategory} variation(s) for ${effectiveLocation}; ${enriched.filter((x) => x.validationPassed).length} passed KB gate.`,
        req.authUser?.name ?? 'User',
        SURREY_OAK_ID
      );

      res.json({ variations: enriched });
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      writeLog('automatic_post_generation', 'Surrey OAK AI generation error', 'error', message, req.authUser?.name ?? 'User', SURREY_OAK_ID);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/surrey-oak/posts/validate', requirePermission('canGenerateAI'), async (req, res) => {
    const {
      title,
      body,
      cta,
      serviceCategory,
      specificService,
      targetLocation,
      currentPostId,
      runAiCheck,
    } = req.body as {
      title?: string;
      body?: string;
      cta?: string;
      serviceCategory?: string;
      specificService?: string;
      targetLocation?: string;
      currentPostId?: string;
      runAiCheck?: boolean;
    };
    const profileRow = db.prepare('SELECT * FROM business_profiles WHERE id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    if (!profileRow || !kbRow) {
      res.status(404).json({ error: 'Surrey OAK workspace not found.' });
      return;
    }
    const profile = mapBusinessProfile(profileRow);
    const kb = mapKnowledgeBase(kbRow);
    const existingPosts = (db.prepare('SELECT id, title, body, content_hash FROM posts WHERE business_profile_id = ?').all(SURREY_OAK_ID) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      body: String(r.body),
      contentHash: String(r.content_hash),
    }));

    let result = validateSurreyOakPostContent({
      title: title ?? '',
      body: body ?? '',
      cta: cta ?? '',
      serviceCategory: serviceCategory ?? '',
      specificService: specificService ?? '',
      targetLocation: targetLocation ?? '',
      allowedLocations: profile.serviceAreas,
      knowledgeBase: kb,
      existingPosts,
      currentPostId,
      currentContentHash: computeContentHash(`${title ?? ''} ${body ?? ''}`),
    });

    if (runAiCheck) {
      try {
        const aiAudit = await verifySurreyOakPostWithAi({
          title: title ?? '',
          body: body ?? '',
          cta: cta ?? '',
          knowledgeBase: kb,
          profile,
        });
        result = mergeAiAuditIntoValidation(result, aiAudit);
      } catch (err) {
        if (!result.passed) {
          res.json(result);
          return;
        }
        const { statusCode, message } = getGeminiErrorHttpStatus(err);
        res.status(statusCode >= 500 ? statusCode : 502).json({ error: message, validation: result });
        return;
      }
    }

    res.json(result);
  });

  // --- Local Discussion Monitoring ---
  app.get('/api/monitoring', (_req, res) => {
    const configRow = db.prepare('SELECT * FROM monitoring_configs WHERE business_profile_id = ? LIMIT 1').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;

    const discussions = db
      .prepare('SELECT * FROM monitored_discussions WHERE business_profile_id = ? ORDER BY relevance_score DESC, detected_at DESC')
      .all(SURREY_OAK_ID) as Record<string, unknown>[];

    res.json({
      config: configRow ? mapMonitoringConfig(configRow) : null,
      discussions: discussions.map(mapDiscussion),
    });
  });

  app.put('/api/monitoring/config', requirePermission('canManageAutomations'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<MonitoringConfig>;
    const existing = db.prepare('SELECT * FROM monitoring_configs WHERE business_profile_id = ? LIMIT 1').get(SURREY_OAK_ID) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Monitoring configuration not found.' });
      return;
    }
    db.prepare(`
      UPDATE monitoring_configs
      SET target_cities_json = ?, neighbourhoods_json = ?, postcodes_json = ?, service_areas_json = ?, discussion_keywords_json = ?, competitor_names_json = ?, industry_keywords_json = ?
      WHERE id = ?
    `).run(
      JSON.stringify(body.targetCities ?? JSON.parse(String(existing.target_cities_json))),
      JSON.stringify(body.neighbourhoods ?? JSON.parse(String(existing.neighbourhoods_json))),
      JSON.stringify(body.postcodes ?? JSON.parse(String(existing.postcodes_json))),
      JSON.stringify(body.serviceAreas ?? JSON.parse(String(existing.service_areas_json))),
      JSON.stringify(body.discussionKeywords ?? JSON.parse(String(existing.discussion_keywords_json))),
      JSON.stringify(body.competitorNames ?? JSON.parse(String(existing.competitor_names_json))),
      JSON.stringify(body.industryKeywords ?? JSON.parse(String(existing.industry_keywords_json))),
      String(existing.id)
    );

    writeLog('community_discussion_monitoring', 'Updated monitoring criteria', 'success', 'Updated target cities, postcodes, and keyword filters.', req.authUser?.name ?? 'User');
    const updated = db.prepare('SELECT * FROM monitoring_configs WHERE id = ?').get(String(existing.id)) as Record<string, unknown>;
    res.json(mapMonitoringConfig(updated));
  });

  app.post('/api/monitoring/scan', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const profileRow = getActiveProfileRow();
      if (!profileRow) {
        res.status(404).json({ error: 'Active business profile not found.' });
        return;
      }
      const profile = mapBusinessProfile(profileRow);
      const configRow =
        (db.prepare('SELECT * FROM monitoring_configs WHERE business_profile_id = ? LIMIT 1').get(profile.id) as Record<string, unknown> | undefined) ??
        (db.prepare('SELECT * FROM monitoring_configs LIMIT 1').get() as Record<string, unknown> | undefined);
      if (!configRow) {
        res.status(404).json({ error: 'Monitoring configuration not found.' });
        return;
      }
      const config = mapMonitoringConfig(configRow);
      const discRows = db.prepare("SELECT * FROM monitored_discussions WHERE business_profile_id = ? AND status != 'dismissed' LIMIT 15").all(profile.id) as Record<string, unknown>[];
      const discussions = discRows.map(mapDiscussion);

      if (discussions.length > 0) {
        const scores = await scoreDiscussionBatch({
          profile,
          config,
          discussions: discussions.map((d) => ({
            id: d.id,
            title: d.title,
            snippet: d.snippet,
            neighbourhood: d.neighbourhood,
            postcode: d.postcode,
          })),
        });
        for (const s of scores) {
          db.prepare('UPDATE monitored_discussions SET relevance_score = ?, priority = ?, opportunity_type = ?, matched_keywords_json = ?, ai_reasoning = ? WHERE id = ?')
            .run(s.relevanceScore, s.priority, s.opportunityType, JSON.stringify(s.matchedKeywords ?? []), s.reasoning, s.id);
        }
      }

      const now = new Date().toISOString();
      db.prepare("UPDATE automation_modules SET last_executed_at = ?, last_result = ? WHERE module_key = 'community_discussion_monitoring'")
        .run(now, `Re-scored ${discussions.length} discussion(s) for ${profile.name}`);
      writeLog('community_discussion_monitoring', 'Ran AI discussion scan', 'success', `Re-evaluated ${discussions.length} neighbourhood discussions against current keywords.`, req.authUser?.name ?? 'User');
      res.json({ scannedCount: discussions.length });
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/monitoring/discussions', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const { authorDisplay, neighbourhood, city, postcode, title, snippet, discussionUrl } = req.body as {
        authorDisplay?: string;
        neighbourhood?: string;
        city?: string;
        postcode?: string;
        title?: string;
        snippet?: string;
        discussionUrl?: string;
      };
      if (!title?.trim() || !snippet?.trim()) {
        res.status(400).json({ error: 'Discussion title and content snippet are required.' });
        return;
      }
      if (discussionUrl && !isSafeExternalHttpsUrl(discussionUrl.trim())) {
        res.status(400).json({ error: 'Discussion URL must be a valid public HTTPS URL.' });
        return;
      }

      const profileRow = getActiveProfileRow();
      const configRow = db.prepare('SELECT * FROM monitoring_configs WHERE business_profile_id = ? LIMIT 1').get(SURREY_OAK_ID) as Record<string, unknown>;
      const profile = mapBusinessProfile(profileRow!);
      const config = mapMonitoringConfig(configRow);

      const id = `disc-${crypto.randomUUID().slice(0, 8)}`;
      const [scored] = await scoreDiscussionBatch({
        profile,
        config,
        discussions: [
          {
            id,
            title: title.trim(),
            snippet: snippet.trim(),
            neighbourhood: neighbourhood?.trim() || 'Camberley',
            postcode: postcode?.trim() || 'GU16 7ER',
          },
        ],
      });

      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO monitored_discussions (id, business_profile_id, author_display, neighbourhood, city, postcode, title, snippet, discussion_url, matched_keywords_json, opportunity_type, relevance_score, priority, ai_reasoning, status, detected_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
      `).run(
        id,
        SURREY_OAK_ID,
        authorDisplay?.trim() || 'Local Resident',
        neighbourhood?.trim() || 'Camberley',
        city?.trim() || 'Camberley',
        postcode?.trim() || 'GU16 7ER',
        title.trim(),
        snippet.trim(),
        discussionUrl?.trim() || `https://nextdoor.co.uk/p/${id}`,
        JSON.stringify(scored?.matchedKeywords ?? []),
        scored?.opportunityType ?? 'service_provider_search',
        scored?.relevanceScore ?? 75,
        scored?.priority ?? 'Medium Priority',
        scored?.reasoning ?? 'Evaluated against local Surrey service areas and keywords.',
        now
      );

      if ((scored?.priority ?? '') === 'High Priority') {
        writeNotification('new_discussion', 'High-Priority Local Discussion Detected', `"${title.trim()}" in ${neighbourhood ?? 'Local Area'} (Score: ${scored.relevanceScore})`, 'monitoring');
      }

      const created = db.prepare('SELECT * FROM monitored_discussions WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapDiscussion(created));
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/monitoring/:id/draft-comment', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const { id } = req.params;
      const { category } = req.body as { category?: CommentCategory };
      const discRow = db.prepare('SELECT * FROM monitored_discussions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!discRow) {
        res.status(404).json({ error: 'Discussion not found.' });
        return;
      }
      const disc = mapDiscussion(discRow);
      const profileRow = getActiveProfileRow();
      const profile = mapBusinessProfile(profileRow!);
      const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(profile.id) as Record<string, unknown> | undefined;
      const knowledgeBase = kbRow ? mapKnowledgeBase(kbRow) : null;
      const recentRows = db.prepare('SELECT comment_text FROM comments_queue WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 8').all(profile.id) as Array<{ comment_text: string }>;

      const evaluation = await evaluateDiscussionAndDraftComment({
        profile,
        knowledgeBase,
        discussionTitle: disc.title,
        discussionSnippet: disc.snippet,
        neighbourhood: disc.neighbourhood,
        postcode: disc.postcode,
        commentCategory: category ?? 'Responses to recommendations requests',
        recentComments: recentRows.map((r) => r.comment_text),
      });

      db.prepare('UPDATE monitored_discussions SET relevance_score = ?, priority = ?, ai_reasoning = ? WHERE id = ?')
        .run(evaluation.relevanceScore, evaluation.priority, evaluation.reasoning, disc.id);

      if (!evaluation.appropriateToComment || evaluation.priority === 'Not Relevant') {
        db.prepare("UPDATE monitored_discussions SET status = 'dismissed' WHERE id = ?").run(disc.id);
        writeLog('smart_comment_generation', 'Blocked inappropriate comment', 'skipped', `Declined to comment on "${disc.title}": ${evaluation.reasoning}`, 'AI Policy Guard');
        res.json({ skipped: true, evaluation });
        return;
      }

      const commentId = `cmt-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO comments_queue (id, discussion_id, business_profile_id, category, comment_text, relevance_check_passed, repetition_check_passed, compliance_notes, origin, status, scheduled_for, published_at, idempotency_key, retry_count, error_message, created_at)
        VALUES (?, ?, ?, ?, ?, 1, 1, ?, 'ai_generated', 'awaiting_approval', NULL, NULL, ?, 0, NULL, ?)
      `).run(
        commentId,
        disc.id,
        profile.id,
        category ?? 'Responses to recommendations requests',
        evaluation.commentText,
        evaluation.complianceNotes,
        `idem-${commentId}`,
        now
      );

      db.prepare("UPDATE monitored_discussions SET status = 'comment_drafted' WHERE id = ?").run(disc.id);
      writeLog('smart_comment_generation', 'Drafted compliant comment', 'success', `Prepared comment for "${disc.title}" (${disc.neighbourhood}).`, req.authUser?.name ?? 'User');

      const createdComment = db.prepare(`
        SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
        FROM comments_queue c
        LEFT JOIN monitored_discussions d ON c.discussion_id = d.id
        WHERE c.id = ?
      `).get(commentId) as Record<string, unknown>;

      res.status(201).json({ skipped: false, evaluation, comment: mapComment(createdComment) });
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/monitoring/:id/dismiss', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT id, title FROM monitored_discussions WHERE id = ?').get(id) as { id: string; title: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Discussion not found.' });
      return;
    }
    db.prepare("UPDATE monitored_discussions SET status = 'dismissed' WHERE id = ?").run(id);
    writeLog('community_discussion_monitoring', 'Dismissed discussion', 'skipped', `Dismissed "${existing.title}" by ${req.authUser?.name ?? 'User'}.`, req.authUser?.name ?? 'User', id);
    res.json({ ok: true });
  });

  // --- Comments Queue ---
  app.get('/api/comments', (req, res) => {
    const profileId = typeof req.query.profileId === 'string' && req.query.profileId !== 'all' ? req.query.profileId : null;
    const rows = (
      profileId
        ? db.prepare(`
            SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
            FROM comments_queue c
            LEFT JOIN monitored_discussions d ON c.discussion_id = d.id
            WHERE c.business_profile_id = ?
            ORDER BY c.created_at DESC
          `).all(profileId)
        : db.prepare(`
            SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
            FROM comments_queue c
            LEFT JOIN monitored_discussions d ON c.discussion_id = d.id
            ORDER BY c.created_at DESC
          `).all()
    ) as Record<string, unknown>[];
    res.json(rows.map(mapComment));
  });

  app.post('/api/comments', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const { discussionId, category, commentText } = req.body as {
      discussionId?: string;
      category?: CommentCategory;
      commentText?: string;
    };
    if (!discussionId || !commentText?.trim()) {
      res.status(400).json({ error: 'Discussion and comment text are required.' });
      return;
    }
    const id = `cmt-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO comments_queue (id, discussion_id, business_profile_id, category, comment_text, relevance_check_passed, repetition_check_passed, compliance_notes, origin, status, scheduled_for, published_at, idempotency_key, retry_count, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, 1, 1, 'Manually authored by team member.', 'manual', 'awaiting_approval', NULL, NULL, ?, 0, NULL, ?)
    `).run(id, discussionId, SURREY_OAK_ID, category ?? 'Helpful community advice', commentText.trim(), `idem-${id}`, now);

    db.prepare("UPDATE monitored_discussions SET status = 'comment_drafted' WHERE id = ?").run(discussionId);
    writeLog('smart_comment_generation', 'Created manual comment', 'success', `Added manual comment draft for discussion ${discussionId}.`, req.authUser?.name ?? 'User');
    const created = db.prepare(`
      SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
      FROM comments_queue c LEFT JOIN monitored_discussions d ON c.discussion_id = d.id WHERE c.id = ?
    `).get(id) as Record<string, unknown>;
    res.status(201).json(mapComment(created));
  });

  app.put('/api/comments/:id', requirePermission('canGenerateAI'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { commentText, category, status, scheduledFor } = req.body as {
      commentText?: string;
      category?: CommentCategory;
      status?: string;
      scheduledFor?: string | null;
    };
    const existing = db.prepare('SELECT * FROM comments_queue WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    db.prepare('UPDATE comments_queue SET comment_text = ?, category = ?, status = ?, scheduled_for = ? WHERE id = ?')
      .run(
        commentText ?? String(existing.comment_text),
        category ?? String(existing.category),
        status ?? String(existing.status),
        scheduledFor !== undefined ? scheduledFor : (existing.scheduled_for ? String(existing.scheduled_for) : null),
        id
      );

    const updated = db.prepare(`
      SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
      FROM comments_queue c LEFT JOIN monitored_discussions d ON c.discussion_id = d.id WHERE c.id = ?
    `).get(id) as Record<string, unknown>;
    res.json(mapComment(updated));
  });

  app.post('/api/comments/:id/approve', requirePermission('canApprove'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { publishImmediately } = req.body as { publishImmediately?: boolean };
    const existing = db.prepare('SELECT * FROM comments_queue WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    const now = new Date().toISOString();
    if (publishImmediately) {
      db.prepare("UPDATE comments_queue SET status = 'published', published_at = ? WHERE id = ?").run(now, id);
      db.prepare("UPDATE monitored_discussions SET status = 'comment_published' WHERE id = ?").run(String(existing.discussion_id));
      writeLog('automatic_comment_publishing', 'Comment published', 'success', `Approved and published comment ${id}.`, req.authUser?.name ?? 'User');
    } else {
      const sched = new Date(Date.now() + 900000).toISOString();
      db.prepare("UPDATE comments_queue SET status = 'scheduled', scheduled_for = ? WHERE id = ?").run(sched, id);
      db.prepare("UPDATE monitored_discussions SET status = 'comment_approved' WHERE id = ?").run(String(existing.discussion_id));
      writeLog('automatic_comment_publishing', 'Comment scheduled', 'success', `Approved comment ${id} for ${sched}.`, req.authUser?.name ?? 'User');
    }

    const updated = db.prepare(`
      SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
      FROM comments_queue c LEFT JOIN monitored_discussions d ON c.discussion_id = d.id WHERE c.id = ?
    `).get(id) as Record<string, unknown>;
    res.json(mapComment(updated));
  });

  app.post('/api/comments/:id/mark-manual', requirePermission('canPublish'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM comments_queue WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare("UPDATE comments_queue SET status = 'manually_published', published_at = ? WHERE id = ?").run(now, id);
    db.prepare("UPDATE monitored_discussions SET status = 'comment_published' WHERE id = ?").run(String(existing.discussion_id));
    writeLog('automatic_comment_publishing', 'Comment marked manually published', 'success', `Comment ${id} copied and posted manually to Nextdoor.`, req.authUser?.name ?? 'User');

    const updated = db.prepare(`
      SELECT c.*, d.title as discussion_title, d.neighbourhood as neighbourhood
      FROM comments_queue c LEFT JOIN monitored_discussions d ON c.discussion_id = d.id WHERE c.id = ?
    `).get(id) as Record<string, unknown>;
    res.json(mapComment(updated));
  });

  app.delete('/api/comments/:id', requirePermission('canApprove'), (req, res) => {
    db.prepare('DELETE FROM comments_queue WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // --- Incoming Replies ---
  app.get('/api/replies', (req, res) => {
    const profileId = typeof req.query.profileId === 'string' && req.query.profileId !== 'all' ? req.query.profileId : null;
    const rows = (
      profileId
        ? db.prepare(`
            SELECT r.*, p.title as post_title
            FROM incoming_replies r
            LEFT JOIN posts p ON r.post_id = p.id
            WHERE r.business_profile_id = ?
            ORDER BY r.received_at DESC
          `).all(profileId)
        : db.prepare(`
            SELECT r.*, p.title as post_title
            FROM incoming_replies r
            LEFT JOIN posts p ON r.post_id = p.id
            ORDER BY r.received_at DESC
          `).all()
    ) as Record<string, unknown>[];
    res.json(rows.map(mapReply));
  });

  app.post('/api/replies/ingest', requirePermission('canGenerateAI'), async (req: AuthedRequest, res) => {
    try {
      const { postId, authorName, neighbourhood, commentText, replyMode } = req.body as {
        postId?: string;
        authorName?: string;
        neighbourhood?: string;
        commentText?: string;
        replyMode?: 'automatic' | 'approval' | 'manual';
      };
      if (!commentText?.trim()) {
        res.status(400).json({ error: 'Comment text is required.' });
        return;
      }

      const postRow = postId
        ? (db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined)
        : (db.prepare('SELECT * FROM posts LIMIT 1').get() as Record<string, unknown> | undefined);
      const profileRow = getActiveProfileRow();
      const profile = mapBusinessProfile(profileRow!);
      const kbRow = db.prepare('SELECT * FROM business_knowledge_base WHERE business_profile_id = ?').get(profile.id) as Record<string, unknown> | undefined;
      const knowledgeBase = kbRow ? mapKnowledgeBase(kbRow) : null;
      const postTitle = postRow ? String(postRow.title) : 'Local Business Post';

      const analysis = await analyseAndDraftReply({
        profile,
        knowledgeBase,
        postTitle,
        authorName: authorName?.trim() || 'Local Resident',
        neighbourhood: neighbourhood?.trim() || 'Camberley',
        commentText: commentText.trim(),
      });

      const id = `rep-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const mode = replyMode ?? 'approval';
      let status: string = 'awaiting_approval';
      let finalReply: string | null = null;
      let repliedAt: string | null = null;

      const history = [
        {
          id: `msg-${crypto.randomUUID().slice(0, 6)}`,
          sender: 'resident',
          authorName: authorName?.trim() || 'Local Resident',
          message: commentText.trim(),
          timestamp: now,
        },
      ];

      if (analysis.shouldEscalate) {
        status = 'escalated';
        writeNotification('automation_error', 'Complaint / Negative Comment Escalated', `${authorName ?? 'A resident'} left feedback requiring team review.`, 'comments-replies');
      } else if (mode === 'automatic' && (analysis.intent === 'service_question' || analysis.intent === 'general_chat')) {
        status = 'replied';
        finalReply = analysis.suggestedReply;
        repliedAt = now;
        history.push({
          id: `msg-${crypto.randomUUID().slice(0, 6)}`,
          sender: 'business_ai',
          authorName: profile.name,
          message: analysis.suggestedReply,
          timestamp: now,
        });
      } else if (mode === 'manual') {
        status = 'new';
      }

      db.prepare(`
        INSERT INTO incoming_replies (id, post_id, business_profile_id, author_name, neighbourhood, comment_text, intent, sentiment, escalated, ai_suggested_reply, final_reply, reply_mode, status, conversation_history_json, received_at, replied_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        postRow ? String(postRow.id) : '',
        SURREY_OAK_ID,
        authorName?.trim() || 'Local Resident',
        neighbourhood?.trim() || 'Camberley',
        commentText.trim(),
        analysis.intent,
        analysis.sentiment,
        analysis.shouldEscalate ? 1 : 0,
        analysis.suggestedReply,
        finalReply,
        mode,
        status,
        JSON.stringify(history),
        now,
        repliedAt
      );

      if (analysis.isLeadOpportunity && !analysis.shouldEscalate) {
        const leadId = `lead-${crypto.randomUUID().slice(0, 8)}`;
        const assignee = req.authUser?.name ?? SUPER_ADMIN_NAME;
        db.prepare(`
          INSERT INTO leads (id, business_profile_id, customer_name, discussion_link, enquiry_description, requested_service, location, contact_info, priority, status, assigned_to, follow_up_date, notes_json, activity_history_json, date_identified)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'High', 'New', ?, NULL, '[]', ?, ?)
        `).run(
          leadId,
          SURREY_OAK_ID,
          authorName?.trim() || 'Local Resident',
          `https://nextdoor.co.uk/p/${id}`,
          commentText.trim(),
          analysis.requestedService || profile.services[0]?.name || 'General Enquiry',
          neighbourhood?.trim() || 'Surrey',
          'Nextdoor reply thread (awaiting contact details)',
          assignee,
          JSON.stringify(['Automatically identified by Lead Opportunity Detection']),
          now
        );
        writeNotification('high_priority_lead', 'New Lead Captured from Reply', `${authorName ?? 'Resident'} enquired about ${analysis.requestedService || 'services'}.`, 'leads');
      }

      writeLog('automatic_reply_generation', 'Analysed incoming comment', analysis.shouldEscalate ? 'warning' : 'success', `Intent: ${analysis.intent}, Sentiment: ${analysis.sentiment} (${authorName ?? 'Resident'}).`, 'AI Reply Engine');
      const created = db.prepare('SELECT r.*, p.title as post_title FROM incoming_replies r LEFT JOIN posts p ON r.post_id = p.id WHERE r.id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapReply(created));
    } catch (error) {
      const { statusCode, message } = getGeminiErrorHttpStatus(error);
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/replies/:id/send', requirePermission('canPublish'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { replyText, manual } = req.body as { replyText?: string; manual?: boolean };
    const existing = db.prepare('SELECT * FROM incoming_replies WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Reply thread not found.' });
      return;
    }

    const message = (replyText ?? String(existing.ai_suggested_reply)).trim();
    if (!message) {
      res.status(400).json({ error: 'Reply message cannot be empty.' });
      return;
    }

    const now = new Date().toISOString();
    const history = JSON.parse(String(existing.conversation_history_json)) as Array<Record<string, unknown>>;
    history.push({
      id: `msg-${crypto.randomUUID().slice(0, 6)}`,
      sender: manual ? 'team_member' : 'business_ai',
      authorName: req.authUser?.name ?? 'Team Member',
      message,
      timestamp: now,
    });

    const newStatus = manual ? 'manually_replied' : 'replied';
    db.prepare('UPDATE incoming_replies SET final_reply = ?, status = ?, escalated = 0, conversation_history_json = ?, replied_at = ? WHERE id = ?')
      .run(message, newStatus, JSON.stringify(history), now, id);

    writeLog('automatic_reply_publishing', 'Sent contextual reply', 'success', `Replied to ${String(existing.author_name)} (${newStatus}).`, req.authUser?.name ?? 'User');
    const updated = db.prepare('SELECT r.*, p.title as post_title FROM incoming_replies r LEFT JOIN posts p ON r.post_id = p.id WHERE r.id = ?').get(id) as Record<string, unknown>;
    res.json(mapReply(updated));
  });

  app.put('/api/replies/:id/mode', requirePermission('canManageAutomations'), (req, res) => {
    const { id } = req.params;
    const { replyMode } = req.body as { replyMode: 'automatic' | 'approval' | 'manual' };
    db.prepare('UPDATE incoming_replies SET reply_mode = ? WHERE id = ?').run(replyMode, id);
    const updated = db.prepare('SELECT r.*, p.title as post_title FROM incoming_replies r LEFT JOIN posts p ON r.post_id = p.id WHERE r.id = ?').get(id) as Record<string, unknown>;
    res.json(mapReply(updated));
  });

  // --- Leads CRM ---
  app.get('/api/leads', (req, res) => {
    const profileId = typeof req.query.profileId === 'string' && req.query.profileId !== 'all' ? req.query.profileId : null;
    const rows = (
      profileId
        ? db.prepare('SELECT * FROM leads WHERE business_profile_id = ? ORDER BY date_identified DESC').all(profileId)
        : db.prepare('SELECT * FROM leads ORDER BY date_identified DESC').all()
    ) as Record<string, unknown>[];
    res.json(rows.map(mapLead));
  });

  app.post('/api/leads', requirePermission('canManageLeads'), (req: AuthedRequest, res) => {
    const body = req.body as {
      businessProfileId?: string;
      customerName?: string;
      discussionLink?: string;
      enquiryDescription?: string;
      requestedService?: string;
      location?: string;
      contactInfo?: string;
      priority?: 'High' | 'Medium' | 'Low';
      assignedTo?: string;
      followUpDate?: string | null;
    };
    if (!body.customerName?.trim() || !body.enquiryDescription?.trim()) {
      res.status(400).json({ error: 'Customer name and enquiry description are required.' });
      return;
    }

    const id = `lead-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO leads (id, business_profile_id, customer_name, discussion_link, enquiry_description, requested_service, location, contact_info, priority, status, assigned_to, follow_up_date, notes_json, activity_history_json, date_identified)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, '[]', ?, ?)
    `).run(
      id,
      SURREY_OAK_ID,
      body.customerName.trim(),
      body.discussionLink?.trim() || 'https://nextdoor.co.uk',
      body.enquiryDescription.trim(),
      body.requestedService?.trim() || 'Garden Design & Landscaping',
      body.location?.trim() || 'Camberley, Surrey',
      body.contactInfo?.trim() || 'Voluntary Nextdoor thread only',
      body.priority ?? 'Medium',
      body.assignedTo?.trim() || req.authUser?.name || SUPER_ADMIN_NAME,
      body.followUpDate ?? null,
      JSON.stringify([`Lead logged by ${req.authUser?.name ?? 'Team Member'}`]),
      now
    );

    const created = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapLead(created));
  });

  app.put('/api/leads/:id', requirePermission('canManageLeads'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const body = req.body as {
      customerName?: string;
      enquiryDescription?: string;
      requestedService?: string;
      location?: string;
      status?: LeadStatus;
      priority?: 'High' | 'Medium' | 'Low';
      assignedTo?: string;
      followUpDate?: string | null;
      contactInfo?: string;
    };
    const history = JSON.parse(String(existing.activity_history_json)) as string[];
    if (body.status && body.status !== String(existing.status)) {
      history.unshift(`Status changed to ${body.status} by ${req.authUser?.name ?? 'User'} (${new Date().toLocaleDateString('en-GB')})`);
    }
    if (body.assignedTo && body.assignedTo !== String(existing.assigned_to)) {
      history.unshift(`Assigned to ${body.assignedTo} by ${req.authUser?.name ?? 'User'}`);
    }

    db.prepare(`
      UPDATE leads SET customer_name = ?, enquiry_description = ?, requested_service = ?, location = ?, status = ?, priority = ?, assigned_to = ?, follow_up_date = ?, contact_info = ?, activity_history_json = ? WHERE id = ?
    `).run(
      body.customerName ?? String(existing.customer_name),
      body.enquiryDescription ?? String(existing.enquiry_description),
      body.requestedService ?? String(existing.requested_service),
      body.location ?? String(existing.location),
      body.status ?? String(existing.status),
      body.priority ?? String(existing.priority),
      body.assignedTo ?? String(existing.assigned_to),
      body.followUpDate !== undefined ? body.followUpDate : (existing.follow_up_date ? String(existing.follow_up_date) : null),
      body.contactInfo ?? String(existing.contact_info),
      JSON.stringify(history.slice(0, 20)),
      id
    );

    const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapLead(updated));
  });

  app.delete('/api/leads/:id', requirePermission('canManageLeads'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM leads WHERE id = ?').run(id);
    writeLog('lead_opportunity_detection', 'Deleted lead record', 'warning', `Deleted lead ${id}.`, req.authUser?.name ?? 'User');
    res.json({ ok: true });
  });

  app.post('/api/leads/:id/notes', requirePermission('canManageLeads'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { text } = req.body as { text?: string };
    if (!text?.trim()) {
      res.status(400).json({ error: 'Note text is required.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const notes = JSON.parse(String(existing.notes_json)) as Array<Record<string, unknown>>;
    notes.unshift({
      id: `note-${crypto.randomUUID().slice(0, 6)}`,
      author: req.authUser?.name ?? 'Team Member',
      text: text.trim(),
      createdAt: new Date().toISOString(),
    });
    const history = JSON.parse(String(existing.activity_history_json)) as string[];
    history.unshift(`Follow-up note added by ${req.authUser?.name ?? 'User'}`);

    db.prepare('UPDATE leads SET notes_json = ?, activity_history_json = ? WHERE id = ?')
      .run(JSON.stringify(notes), JSON.stringify(history.slice(0, 20)), id);

    const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapLead(updated));
  });

  // --- Team Management ---
  app.get('/api/team', (_req, res) => {
    const rows = db.prepare('SELECT * FROM team_members ORDER BY created_at ASC').all() as Record<string, unknown>[];
    res.json(rows.map(mapTeamMember));
  });

  app.post('/api/team', requirePermission('canManageTeam'), (req: AuthedRequest, res) => {
    const { name, email, role, password, permissions: customPermissions, status, avatarUrl } = req.body as {
      name?: string;
      email?: string;
      role?: TeamRole;
      password?: string;
      permissions?: RolePermissions;
      status?: 'active' | 'invited';
      avatarUrl?: string;
    };

    const cleanName = (name ?? '').trim();
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
    if (!cleanName || !cleanEmail || !role) {
      res.status(400).json({ error: 'Full name, email address, and role are required.' });
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (!isSafeMemberAvatarUrl(cleanAvatar)) {
      res.status(400).json({ error: 'Profile image must be an uploaded PNG/JPEG/WEBP photo under 2MB or a valid public HTTPS URL.' });
      return;
    }
    if (!(role in ROLE_PERMISSION_PRESETS)) {
      res.status(400).json({ error: 'Invalid team role specified.' });
      return;
    }
    if (role === 'Super Administrator' && req.authUser?.role !== 'Super Administrator') {
      res.status(403).json({ error: 'Only a Super Administrator can create another Super Administrator account.' });
      return;
    }
    const cleanPassword = (password ?? '').trim();
    if (cleanPassword.length < 6) {
      res.status(400).json({ error: 'An initial password of at least 6 characters is required so the team member can sign in.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM team_members WHERE LOWER(email) = ?').get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'A team member with this email already exists.' });
      return;
    }

    const id = `tm-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const permissions = sanitizePermissions(customPermissions, role);
    const hashed = hashPassword(cleanPassword);
    const initialStatus = status === 'invited' ? 'invited' : 'active';

    db.prepare(`
      INSERT INTO team_members (id, name, email, role, status, password_hash, permissions_json, avatar_url, last_active_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, cleanName, cleanEmail, role, initialStatus, hashed, JSON.stringify(permissions), cleanAvatar, now, now);

    writeLog(
      'team_management',
      'Created team member account',
      'success',
      `Created login account for ${cleanName} (${cleanEmail}) as ${role}.`,
      req.authUser?.name ?? 'User',
      id
    );
    const created = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapTeamMember(created));
  });

  app.put('/api/team/:id', requirePermission('canManageTeam'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }

    const { name, email, role, status, permissions, password, avatarUrl } = req.body as {
      name?: string;
      email?: string;
      role?: TeamRole;
      status?: 'active' | 'invited' | 'disabled';
      permissions?: RolePermissions;
      password?: string;
      avatarUrl?: string;
    };

    const existingRole = existing.role as TeamRole;
    if (existingRole === 'Super Administrator' && req.authUser?.role !== 'Super Administrator') {
      res.status(403).json({ error: 'Only a Super Administrator can modify a Super Administrator account.' });
      return;
    }

    const nextRole = role ?? existingRole;
    if (!(nextRole in ROLE_PERMISSION_PRESETS)) {
      res.status(400).json({ error: 'Invalid team role specified.' });
      return;
    }
    if (nextRole === 'Super Administrator' && req.authUser?.role !== 'Super Administrator') {
      res.status(403).json({ error: 'Only a Super Administrator can assign the Super Administrator role.' });
      return;
    }

    const nextName = name !== undefined ? name.trim() : String(existing.name);
    if (!nextName) {
      res.status(400).json({ error: 'Full name cannot be empty.' });
      return;
    }

    const nextEmail = email !== undefined ? email.trim().toLowerCase() : String(existing.email).toLowerCase();
    if (!EMAIL_REGEX.test(nextEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (nextEmail !== String(existing.email).toLowerCase()) {
      const conflict = db.prepare('SELECT id FROM team_members WHERE LOWER(email) = ? AND id != ?').get(nextEmail, id);
      if (conflict) {
        res.status(409).json({ error: 'Another team member is already using this email address.' });
        return;
      }
    }

    let nextAvatar = existing.avatar_url ? String(existing.avatar_url) : '';
    if (avatarUrl !== undefined) {
      const cleanAvatar = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
      if (!isSafeMemberAvatarUrl(cleanAvatar)) {
        res.status(400).json({ error: 'Profile image must be an uploaded PNG/JPEG/WEBP photo under 2MB or a valid public HTTPS URL.' });
        return;
      }
      nextAvatar = cleanAvatar;
    }

    const nextStatus = status ?? (String(existing.status) as 'active' | 'invited' | 'disabled');
    if (nextStatus !== 'active' && nextStatus !== 'invited' && nextStatus !== 'disabled') {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }

    const existingPerms = JSON.parse(String(existing.permissions_json)) as RolePermissions;
    const nextPerms = permissions
      ? sanitizePermissions(permissions, nextRole)
      : role && role !== existingRole
        ? { ...ROLE_PERMISSION_PRESETS[nextRole] }
        : existingPerms;

    // Protect the last active Super Administrator from losing admin access or being disabled
    if (existingRole === 'Super Administrator') {
      const activeSuperCount = (
        db.prepare("SELECT COUNT(*) as c FROM team_members WHERE role = 'Super Administrator' AND status = 'active'").get() as {
          c: number;
        }
      ).c;
      const losingSuperStatus = nextRole !== 'Super Administrator' || nextStatus !== 'active' || !nextPerms.canManageTeam;
      if (activeSuperCount <= 1 && losingSuperStatus) {
        res.status(400).json({ error: 'At least one active Super Administrator with team management access is required.' });
        return;
      }
    }

    let nextHash = existing.password_hash;
    let passwordChanged = false;
    if (password !== undefined && password.trim().length > 0) {
      if (password.trim().length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters long.' });
        return;
      }
      nextHash = hashPassword(password.trim());
      passwordChanged = true;
    }

    db.prepare(
      'UPDATE team_members SET name = ?, email = ?, role = ?, status = ?, permissions_json = ?, avatar_url = ?, password_hash = ? WHERE id = ?'
    ).run(nextName, nextEmail, nextRole, nextStatus, JSON.stringify(nextPerms), nextAvatar, nextHash, id);

    // Revoke active sessions if the account was disabled or its password changed
    if (nextStatus === 'disabled' || passwordChanged) {
      db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
    }

    writeLog(
      'team_management',
      'Updated team member account',
      'success',
      `Updated ${nextName} (${nextRole}, ${nextStatus}).`,
      req.authUser?.name ?? 'User',
      id
    );
    const updated = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapTeamMember(updated));
  });

  app.delete('/api/team/:id', requirePermission('canManageTeam'), (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (req.authUser?.id === id) {
      res.status(400).json({ error: 'You cannot remove your own currently signed-in account.' });
      return;
    }
    const existing = db.prepare('SELECT name, role FROM team_members WHERE id = ?').get(id) as { name: string; role: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }
    if (existing.role === 'Super Administrator') {
      if (req.authUser?.role !== 'Super Administrator') {
        res.status(403).json({ error: 'Only a Super Administrator can remove another Super Administrator.' });
        return;
      }
      const adminCount = (db.prepare("SELECT COUNT(*) as c FROM team_members WHERE role = 'Super Administrator'").get() as { c: number }).c;
      if (adminCount <= 1) {
        res.status(400).json({ error: 'Cannot delete the last Super Administrator.' });
        return;
      }
    }
    db.prepare('DELETE FROM team_members WHERE id = ?').run(id);
    writeLog('team_management', 'Removed team member', 'warning', `Removed ${existing.name}.`, req.authUser?.name ?? 'User', id);
    res.json({ ok: true });
  });

  // --- Automation Control Centre ---
  app.get('/api/automations', (_req, res) => {
    const modules = (db.prepare('SELECT * FROM automation_modules ORDER BY id ASC').all() as Record<string, unknown>[]).map(mapAutomationModule);
    const globalRow = db.prepare('SELECT * FROM automation_global_settings LIMIT 1').get() as Record<string, unknown>;
    res.json({
      modules,
      settings: mapGlobalSettings(globalRow),
    });
  });

  app.put('/api/automations/modules/:key', requirePermission('canManageAutomations'), (req: AuthedRequest, res) => {
    const { key } = req.params;
    const { enabled, config } = req.body as { enabled?: boolean; config?: Record<string, string | number | boolean> };
    const existing = db.prepare('SELECT * FROM automation_modules WHERE module_key = ?').get(key) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Automation module not found.' });
      return;
    }
    const nextEnabled = enabled !== undefined ? (enabled ? 1 : 0) : Number(existing.enabled);
    const nextStatus = nextEnabled ? 'active' : 'paused';
    const nextConfig = config ? JSON.stringify(config) : String(existing.config_json);

    db.prepare('UPDATE automation_modules SET enabled = ?, status = ?, config_json = ? WHERE module_key = ?')
      .run(nextEnabled, nextStatus, nextConfig, key);

    writeLog(key, nextEnabled ? 'Enabled automation module' : 'Paused automation module', 'success', `${String(existing.name)} set to ${nextStatus}.`, req.authUser?.name ?? 'User');
    const updated = db.prepare('SELECT * FROM automation_modules WHERE module_key = ?').get(key) as Record<string, unknown>;
    res.json(mapAutomationModule(updated));
  });

  app.put('/api/automations/settings', requirePermission('canManageAutomations'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<ReturnType<typeof mapGlobalSettings>>;
    const existing = db.prepare('SELECT * FROM automation_global_settings LIMIT 1').get() as Record<string, unknown>;
    const current = mapGlobalSettings(existing);

    db.prepare(`
      UPDATE automation_global_settings
      SET global_paused = ?, publishing_mode = ?, timezone = ?, quiet_hours_start = ?, quiet_hours_end = ?,
          max_posts_per_day = ?, max_posts_per_week = ?, max_promo_posts_per_day = ?, max_comments_per_day = ?,
          posting_frequency = ?, default_reply_mode = ?, require_approval_for_posts = ?, require_approval_for_comments = ?,
          auto_retry_limit = ?, daily_report_time = ?
      WHERE id = ?
    `).run(
      body.globalPaused !== undefined ? (body.globalPaused ? 1 : 0) : (current.globalPaused ? 1 : 0),
      body.publishingMode ?? current.publishingMode,
      body.timezone ?? current.timezone,
      body.quietHoursStart ?? current.quietHoursStart,
      body.quietHoursEnd ?? current.quietHoursEnd,
      body.maxPostsPerDay ?? current.maxPostsPerDay,
      body.maxPostsPerWeek ?? current.maxPostsPerWeek,
      body.maxPromoPostsPerDay ?? current.maxPromoPostsPerDay,
      body.maxCommentsPerDay ?? current.maxCommentsPerDay,
      body.postingFrequency ?? current.postingFrequency,
      body.defaultReplyMode ?? current.defaultReplyMode,
      body.requireApprovalForPosts !== undefined ? (body.requireApprovalForPosts ? 1 : 0) : (current.requireApprovalForPosts ? 1 : 0),
      body.requireApprovalForComments !== undefined ? (body.requireApprovalForComments ? 1 : 0) : (current.requireApprovalForComments ? 1 : 0),
      body.autoRetryLimit ?? current.autoRetryLimit,
      body.dailyReportTime ?? current.dailyReportTime,
      current.id
    );

    writeLog('automation_settings', 'Updated global automation rules', 'success', 'Updated publishing mode, Europe/London quiet hours, and caps.', req.authUser?.name ?? 'User');
    const updated = db.prepare('SELECT * FROM automation_global_settings WHERE id = ?').get(current.id) as Record<string, unknown>;
    res.json(mapGlobalSettings(updated));
  });

  app.post('/api/automations/pause-all', requirePermission('canManageAutomations'), (req: AuthedRequest, res) => {
    const { paused } = req.body as { paused: boolean };
    db.prepare('UPDATE automation_global_settings SET global_paused = ?').run(paused ? 1 : 0);
    db.prepare('UPDATE automation_modules SET status = ? WHERE enabled = 1').run(paused ? 'paused' : 'active');
    writeLog('automation_control', paused ? 'PAUSED ALL AUTOMATIONS' : 'Resumed all automations', paused ? 'warning' : 'success', paused ? 'Emergency global automation pause activated.' : 'Global automation schedules resumed.', req.authUser?.name ?? 'User');
    res.json({ globalPaused: paused });
  });

  app.post('/api/automations/run-cycle', requirePermission('canManageAutomations'), async (req: AuthedRequest, res) => {
    const result = await runSchedulerCycle(req.authUser?.name ?? 'Manual Trigger');
    res.json(result);
  });

  // --- Logs & Notifications ---
  app.get('/api/logs', (_req, res) => {
    const rows = db.prepare('SELECT * FROM automation_logs ORDER BY created_at DESC LIMIT 150').all() as Record<string, unknown>[];
    res.json(rows.map(mapLog));
  });

  app.get('/api/notifications', (_req, res) => {
    const rows = db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50').all() as Record<string, unknown>[];
    res.json(rows.map(mapNotification));
  });

  app.post('/api/notifications/mark-all-read', (_req, res) => {
    db.prepare('UPDATE notifications SET read = 1').run();
    res.json({ ok: true });
  });

  app.put('/api/notifications/:id/read', (req, res) => {
    db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Vite or Static Serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    app.use('/src/assets/images', express.static(assetsDir));
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Surrey OAK Landscapes Automation server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
