import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import initSqlJs from 'sql.js';
import type { BindParams, Database as SqlJsDatabase, SqlValue } from 'sql.js';
import type {
  AutomationGlobalSettings,
  AutomationLogItem,
  AutomationModule,
  BusinessKnowledgeBase,
  BusinessProfile,
  CommentQueueItem,
  DailyMetricPoint,
  IncomingReply,
  KnowledgeBaseServiceGroup,
  LeadItem,
  MonitoredDiscussion,
  MonitoringConfig,
  NextdoorAccount,
  NotificationItem,
  PortfolioImageItem,
  PostItem,
  RolePermissions,
  TeamMember,
  TeamRole,
} from '../src/types.ts';

const require = createRequire(import.meta.url);
const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'nextdoor_automation.db');
let rawSqlDb: SqlJsDatabase | null = null;
let transactionDepth = 0;
let dirtyInTransaction = false;

function getRawDb(): SqlJsDatabase {
  if (!rawSqlDb) {
    throw new Error('Database has not been initialised yet. Call await initDatabase() before querying.');
  }
  return rawSqlDb;
}

function persistDatabase(): void {
  if (!rawSqlDb) return;
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const exported = rawSqlDb.export();
  const tempPath = `${dbPath}.tmp`;
  fs.writeFileSync(tempPath, Buffer.from(exported));
  fs.renameSync(tempPath, dbPath);
}

function normalizeSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string' || value instanceof Uint8Array) {
    return value;
  }
  return String(value);
}

function normalizeBindParams(args: unknown[]): BindParams | undefined {
  if (args.length === 0) return undefined;
  if (
    args.length === 1 &&
    args[0] !== null &&
    typeof args[0] === 'object' &&
    !Array.isArray(args[0]) &&
    !(args[0] instanceof Uint8Array)
  ) {
    const obj: Record<string, SqlValue> = {};
    for (const [key, val] of Object.entries(args[0] as Record<string, unknown>)) {
      obj[key] = normalizeSqlValue(val);
    }
    return obj;
  }
  return args.map(normalizeSqlValue);
}

export const db = {
  pragma(directive: string): Array<Record<string, unknown>> {
    const clean = directive.trim();
    if (/^journal_mode\s*=\s*wal$/i.test(clean)) {
      return [{ journal_mode: 'memory' }];
    }
    const database = getRawDb();
    const results = database.exec(`PRAGMA ${clean};`);
    if (results.length === 0) return [];
    const { columns, values } = results[0];
    return values.map((row) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        obj[col] = row[i];
      });
      return obj;
    });
  },
  exec(sql: string): void {
    const database = getRawDb();
    database.exec(sql);
    if (/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|REPLACE|VACUUM)\b/i.test(sql)) {
      if (transactionDepth === 0) {
        persistDatabase();
      } else {
        dirtyInTransaction = true;
      }
    }
  },
  prepare(sql: string) {
    return {
      run(...args: unknown[]): { changes: number; lastInsertRowid: number } {
        const database = getRawDb();
        const stmt = database.prepare(sql);
        try {
          const bound = normalizeBindParams(args);
          if (bound !== undefined) {
            stmt.bind(bound);
          }
          stmt.step();
        } finally {
          stmt.free();
        }
        const changes = database.getRowsModified();
        if (transactionDepth === 0) {
          persistDatabase();
        } else {
          dirtyInTransaction = true;
        }
        return { changes, lastInsertRowid: 0 };
      },
      get(...args: unknown[]): Record<string, unknown> | undefined {
        const database = getRawDb();
        const stmt = database.prepare(sql);
        try {
          const bound = normalizeBindParams(args);
          if (bound !== undefined) {
            stmt.bind(bound);
          }
          if (!stmt.step()) {
            return undefined;
          }
          return stmt.getAsObject() as Record<string, unknown>;
        } finally {
          stmt.free();
        }
      },
      all(...args: unknown[]): Array<Record<string, unknown>> {
        const database = getRawDb();
        const stmt = database.prepare(sql);
        try {
          const bound = normalizeBindParams(args);
          if (bound !== undefined) {
            stmt.bind(bound);
          }
          const rows: Array<Record<string, unknown>> = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject() as Record<string, unknown>);
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
    };
  },
  transaction<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => TResult): (...args: TArgs) => TResult {
    return (...args: TArgs): TResult => {
      const database = getRawDb();
      transactionDepth += 1;
      const depth = transactionDepth;
      if (depth === 1) {
        dirtyInTransaction = false;
        database.exec('BEGIN TRANSACTION;');
      } else {
        database.exec(`SAVEPOINT sp_${depth};`);
      }
      try {
        const result = fn(...args);
        if (depth === 1) {
          database.exec('COMMIT;');
          if (dirtyInTransaction) {
            persistDatabase();
            dirtyInTransaction = false;
          }
        } else {
          database.exec(`RELEASE SAVEPOINT sp_${depth};`);
        }
        return result;
      } catch (err) {
        try {
          if (depth === 1) {
            database.exec('ROLLBACK;');
            dirtyInTransaction = false;
          } else {
            database.exec(`ROLLBACK TO SAVEPOINT sp_${depth};`);
          }
        } catch {
          // Ignore rollback error
        }
        throw err;
      } finally {
        transactionDepth -= 1;
      }
    };
  },
};

export const ROLE_PERMISSION_PRESETS: Record<TeamRole, RolePermissions> = {
  'Super Administrator': {
    canPublish: true,
    canApprove: true,
    canGenerateAI: true,
    canManageAutomations: true,
    canManageLeads: true,
    canManageTeam: true,
    canEditProfile: true,
  },
  'Marketing Manager': {
    canPublish: true,
    canApprove: true,
    canGenerateAI: true,
    canManageAutomations: true,
    canManageLeads: true,
    canManageTeam: false,
    canEditProfile: true,
  },
  'Content Creator': {
    canPublish: false,
    canApprove: false,
    canGenerateAI: true,
    canManageAutomations: false,
    canManageLeads: false,
    canManageTeam: false,
    canEditProfile: false,
  },
  'Community Manager': {
    canPublish: true,
    canApprove: true,
    canGenerateAI: true,
    canManageAutomations: false,
    canManageLeads: true,
    canManageTeam: false,
    canEditProfile: false,
  },
  'Sales Team': {
    canPublish: false,
    canApprove: false,
    canGenerateAI: false,
    canManageAutomations: false,
    canManageLeads: true,
    canManageTeam: false,
    canEditProfile: false,
  },
  Viewer: {
    canPublish: false,
    canApprove: false,
    canGenerateAI: false,
    canManageAutomations: false,
    canManageLeads: false,
    canManageTeam: false,
    canEditProfile: false,
  },
};

export const SUPER_ADMIN_NAME = 'Abdul';
export const SUPER_ADMIN_EMAIL = 'abdul.cute33@gmail.com';
const SUPER_ADMIN_PASSWORD_HASH =
  'a848f7688e67cf91e9a24a70a02886fd:7853f982642eedb6a01c816e9f573c64b890ef02d86c77b5a13ebe3fe45bb70dff8ed21ac437954a130d0ff8c3894561ff160a704763430bca4b469810ef86af';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function computeContentHash(text: string): string {
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export async function initDatabase(): Promise<void> {
  if (!rawSqlDb) {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    const wasmBuf = fs.readFileSync(wasmPath);
    const wasmBinary = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength) as ArrayBuffer;
    const initFn = typeof initSqlJs === 'function'
      ? initSqlJs
      : (initSqlJs as unknown as { default: typeof initSqlJs }).default;
    const SQL = await initFn({ wasmBinary });
    const existingBytes = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
    rawSqlDb = existingBytes && existingBytes.length > 0 ? new SQL.Database(existingBytes) : new SQL.Database();
    db.pragma('foreign_keys = ON');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      password_hash TEXT,
      permissions_json TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      last_active_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (member_id) REFERENCES team_members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS business_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      website TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      logo_url TEXT NOT NULL,
      service_areas_json TEXT NOT NULL,
      opening_hours TEXT NOT NULL,
      services_json TEXT NOT NULL,
      pricing_info TEXT NOT NULL,
      social_links_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nextdoor_accounts (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT NOT NULL,
      account_name TEXT NOT NULL,
      page_url TEXT NOT NULL DEFAULT '',
      neighbourhood TEXT NOT NULL,
      city TEXT NOT NULL,
      postcode TEXT NOT NULL,
      connection_type TEXT NOT NULL,
      status TEXT NOT NULL,
      health_message TEXT NOT NULL DEFAULT '',
      daily_post_limit INTEGER NOT NULL DEFAULT 2,
      posts_today INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT NOT NULL,
      api_endpoint TEXT NOT NULL,
      partner_token TEXT NOT NULL DEFAULT '',
      compliance_notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT NOT NULL,
      nextdoor_account_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL,
      tone TEXT NOT NULL,
      neighbourhood TEXT NOT NULL,
      hashtags TEXT NOT NULL,
      cta TEXT NOT NULL,
      image_url TEXT NOT NULL,
      image_prompt TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      origin TEXT NOT NULL,
      status TEXT NOT NULL,
      scheduled_for TEXT,
      published_at TEXT,
      likes_count INTEGER NOT NULL DEFAULT 0,
      recommendations_count INTEGER NOT NULL DEFAULT 0,
      comments_count INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT UNIQUE NOT NULL,
      retry_count INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT 3,
      error_message TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monitoring_configs (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT UNIQUE NOT NULL,
      target_cities_json TEXT NOT NULL,
      neighbourhoods_json TEXT NOT NULL,
      postcodes_json TEXT NOT NULL,
      service_areas_json TEXT NOT NULL,
      discussion_keywords_json TEXT NOT NULL,
      competitor_names_json TEXT NOT NULL,
      industry_keywords_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monitored_discussions (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT NOT NULL,
      author_display TEXT NOT NULL,
      neighbourhood TEXT NOT NULL,
      city TEXT NOT NULL,
      postcode TEXT NOT NULL,
      title TEXT NOT NULL,
      snippet TEXT NOT NULL,
      discussion_url TEXT NOT NULL,
      matched_keywords_json TEXT NOT NULL,
      opportunity_type TEXT NOT NULL,
      relevance_score INTEGER NOT NULL,
      priority TEXT NOT NULL,
      ai_reasoning TEXT NOT NULL,
      status TEXT NOT NULL,
      detected_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments_queue (
      id TEXT PRIMARY KEY,
      discussion_id TEXT NOT NULL,
      business_profile_id TEXT NOT NULL,
      category TEXT NOT NULL,
      comment_text TEXT NOT NULL,
      relevance_check_passed INTEGER NOT NULL DEFAULT 1,
      repetition_check_passed INTEGER NOT NULL DEFAULT 1,
      compliance_notes TEXT NOT NULL,
      origin TEXT NOT NULL,
      status TEXT NOT NULL,
      scheduled_for TEXT,
      published_at TEXT,
      idempotency_key TEXT UNIQUE NOT NULL,
      retry_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incoming_replies (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      business_profile_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      neighbourhood TEXT NOT NULL,
      comment_text TEXT NOT NULL,
      intent TEXT NOT NULL,
      sentiment TEXT NOT NULL,
      escalated INTEGER NOT NULL DEFAULT 0,
      ai_suggested_reply TEXT NOT NULL,
      final_reply TEXT,
      reply_mode TEXT NOT NULL,
      status TEXT NOT NULL,
      conversation_history_json TEXT NOT NULL,
      received_at TEXT NOT NULL,
      replied_at TEXT
    );

    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      discussion_link TEXT NOT NULL,
      enquiry_description TEXT NOT NULL,
      requested_service TEXT NOT NULL,
      location TEXT NOT NULL,
      contact_info TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      assigned_to TEXT NOT NULL,
      follow_up_date TEXT,
      notes_json TEXT NOT NULL,
      activity_history_json TEXT NOT NULL,
      date_identified TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_modules (
      id TEXT PRIMARY KEY,
      module_key TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      last_executed_at TEXT,
      last_result TEXT NOT NULL,
      error_count INTEGER NOT NULL DEFAULT 0,
      config_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_global_settings (
      id TEXT PRIMARY KEY,
      global_paused INTEGER NOT NULL DEFAULT 0,
      quiet_hours_start TEXT NOT NULL,
      quiet_hours_end TEXT NOT NULL,
      max_posts_per_day INTEGER NOT NULL,
      max_comments_per_day INTEGER NOT NULL,
      posting_frequency TEXT NOT NULL,
      default_reply_mode TEXT NOT NULL,
      require_approval_for_posts INTEGER NOT NULL DEFAULT 1,
      require_approval_for_comments INTEGER NOT NULL DEFAULT 1,
      auto_retry_limit INTEGER NOT NULL DEFAULT 3,
      daily_report_time TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_logs (
      id TEXT PRIMARY KEY,
      module_key TEXT NOT NULL,
      target_id TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      details TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      target_section TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_metrics (
      date TEXT PRIMARY KEY,
      posts_published INTEGER NOT NULL,
      comments_published INTEGER NOT NULL,
      replies_received INTEGER NOT NULL,
      likes_and_recs INTEGER NOT NULL,
      leads_generated INTEGER NOT NULL,
      engagement_rate REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS business_knowledge_base (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT UNIQUE NOT NULL,
      address TEXT NOT NULL,
      primary_market TEXT NOT NULL,
      language TEXT NOT NULL,
      overview TEXT NOT NULL,
      service_categories_json TEXT NOT NULL,
      portfolio_projects_json TEXT NOT NULL,
      testimonials_json TEXT NOT NULL,
      blog_articles_json TEXT NOT NULL,
      consultation_info TEXT NOT NULL,
      website_snapshot_text TEXT NOT NULL,
      last_synced_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'never',
      sync_message TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS portfolio_images (
      id TEXT PRIMARY KEY,
      business_profile_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      source TEXT NOT NULL,
      image_url TEXT NOT NULL,
      alt_text TEXT NOT NULL,
      location TEXT NOT NULL,
      crop_aspect TEXT NOT NULL DEFAULT '4:3',
      crop_focus TEXT NOT NULL DEFAULT 'center',
      approved INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe schema migrations for existing SQLite databases
  const ndCols = db.prepare('PRAGMA table_info(nextdoor_accounts)').all() as Array<{ name: string }>;
  const colNames = new Set(ndCols.map((c) => c.name));
  if (!colNames.has('page_url')) {
    db.exec("ALTER TABLE nextdoor_accounts ADD COLUMN page_url TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('partner_token')) {
    db.exec("ALTER TABLE nextdoor_accounts ADD COLUMN partner_token TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('health_message')) {
    db.exec("ALTER TABLE nextdoor_accounts ADD COLUMN health_message TEXT NOT NULL DEFAULT ''");
  }

  const logCols = db.prepare('PRAGMA table_info(automation_logs)').all() as Array<{ name: string }>;
  const logColNames = new Set(logCols.map((c) => c.name));
  if (!logColNames.has('target_id')) {
    db.exec("ALTER TABLE automation_logs ADD COLUMN target_id TEXT NOT NULL DEFAULT ''");
  }

  const postCols = db.prepare('PRAGMA table_info(posts)').all() as Array<{ name: string }>;
  const postColNames = new Set(postCols.map((c) => c.name));
  if (!postColNames.has('service_category')) {
    db.exec("ALTER TABLE posts ADD COLUMN service_category TEXT NOT NULL DEFAULT ''");
  }
  if (!postColNames.has('variation_type')) {
    db.exec("ALTER TABLE posts ADD COLUMN variation_type TEXT NOT NULL DEFAULT ''");
  }
  if (!postColNames.has('quality_score')) {
    db.exec('ALTER TABLE posts ADD COLUMN quality_score INTEGER NOT NULL DEFAULT 0');
  }
  if (!postColNames.has('duplicate_check_passed')) {
    db.exec('ALTER TABLE posts ADD COLUMN duplicate_check_passed INTEGER NOT NULL DEFAULT 1');
  }
  if (!postColNames.has('brand_check_notes')) {
    db.exec("ALTER TABLE posts ADD COLUMN brand_check_notes TEXT NOT NULL DEFAULT ''");
  }
  if (!postColNames.has('external_post_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN external_post_id TEXT');
  }
  if (!postColNames.has('external_post_url')) {
    db.exec('ALTER TABLE posts ADD COLUMN external_post_url TEXT');
  }
  if (!postColNames.has('publishing_method')) {
    db.exec("ALTER TABLE posts ADD COLUMN publishing_method TEXT NOT NULL DEFAULT ''");
  }
  if (!postColNames.has('approved_by')) {
    db.exec('ALTER TABLE posts ADD COLUMN approved_by TEXT');
  }
  if (!postColNames.has('approved_at')) {
    db.exec('ALTER TABLE posts ADD COLUMN approved_at TEXT');
  }
  if (!postColNames.has('views_count')) {
    db.exec('ALTER TABLE posts ADD COLUMN views_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!postColNames.has('shares_count')) {
    db.exec('ALTER TABLE posts ADD COLUMN shares_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!postColNames.has('website_clicks_count')) {
    db.exec('ALTER TABLE posts ADD COLUMN website_clicks_count INTEGER NOT NULL DEFAULT 0');
  }

  const globalCols = db.prepare('PRAGMA table_info(automation_global_settings)').all() as Array<{ name: string }>;
  const globalColNames = new Set(globalCols.map((c) => c.name));
  if (!globalColNames.has('publishing_mode')) {
    db.exec("ALTER TABLE automation_global_settings ADD COLUMN publishing_mode TEXT NOT NULL DEFAULT 'approval'");
  }
  if (!globalColNames.has('timezone')) {
    db.exec("ALTER TABLE automation_global_settings ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Europe/London'");
  }
  if (!globalColNames.has('max_posts_per_week')) {
    db.exec('ALTER TABLE automation_global_settings ADD COLUMN max_posts_per_week INTEGER NOT NULL DEFAULT 5');
  }
  if (!globalColNames.has('max_promo_posts_per_day')) {
    db.exec('ALTER TABLE automation_global_settings ADD COLUMN max_promo_posts_per_day INTEGER NOT NULL DEFAULT 1');
  }

  const teamCols = db.prepare('PRAGMA table_info(team_members)').all() as Array<{ name: string }>;
  const teamColNames = new Set(teamCols.map((c) => c.name));
  if (!teamColNames.has('avatar_url')) {
    db.exec("ALTER TABLE team_members ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''");
  }

  // Purge any non-Surrey-OAK businesses, legacy demo accounts, synthetic metrics, and seeded demo fixtures
  db.exec(`
    DELETE FROM business_profiles WHERE id != 'bp-surrey-oak';
    UPDATE business_profiles SET is_active = 1 WHERE id = 'bp-surrey-oak';
    DELETE FROM nextdoor_accounts WHERE business_profile_id != 'bp-surrey-oak' OR id IN ('nd-kingston', 'nd-richmond', 'nd-joinery');
    DELETE FROM posts WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM monitoring_configs WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM monitored_discussions WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM comments_queue WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM incoming_replies WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM leads WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM portfolio_images WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM business_knowledge_base WHERE business_profile_id != 'bp-surrey-oak';
    DELETE FROM team_members WHERE id IN ('tm-admin', 'tm-mkt', 'tm-content', 'tm-comm', 'tm-sales') OR LOWER(email) LIKE '%@oakwoodcare.co.uk' OR LOWER(email) LIKE '%@oakwoodjoinery.co.uk';
    DELETE FROM automation_logs WHERE id IN ('log-1', 'log-2', 'log-3', 'log-4', 'log-5');
    DELETE FROM notifications WHERE id IN ('not-1', 'not-2', 'not-3', 'not-4', 'not-5');
    DELETE FROM daily_metrics;
  `);

  seedInitialData();
  ensureSuperAdminAccount();
  ensureSurreyOakWorkspace();
  persistDatabase();
}

function ensureSuperAdminAccount(): void {
  const now = new Date().toISOString();
  const fullPerms = JSON.stringify(ROLE_PERMISSION_PRESETS['Super Administrator']);
  const existing = db
    .prepare('SELECT id, password_hash FROM team_members WHERE LOWER(email) = ?')
    .get(SUPER_ADMIN_EMAIL.toLowerCase()) as { id: string; password_hash: string | null } | undefined;

  if (!existing) {
    db.prepare(`
      INSERT INTO team_members (id, name, email, role, status, password_hash, permissions_json, last_active_at, created_at)
      VALUES ('tm-super-admin', ?, ?, 'Super Administrator', 'active', ?, ?, ?, ?)
    `).run(SUPER_ADMIN_NAME, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD_HASH, fullPerms, now, now);
  } else {
    db.prepare(`
      UPDATE team_members
      SET role = 'Super Administrator',
          status = 'active',
          permissions_json = ?,
          password_hash = COALESCE(password_hash, ?)
      WHERE id = ?
    `).run(fullPerms, SUPER_ADMIN_PASSWORD_HASH, existing.id);
  }
}

export const SURREY_OAK_ID = 'bp-surrey-oak';

export const DEFAULT_SURREY_OAK_LOCATIONS = [
  'Camberley',
  'Guildford',
  'Woking',
  'Weybridge',
  'Esher',
  'Cobham',
  'Leatherhead',
  'Epsom',
  'Reigate',
  'Redhill',
  'Farnham',
  'Godalming',
  'Virginia Water',
  'Chertsey',
  'Walton-on-Thames',
  'Kingston upon Thames',
  'Haslemere',
];

export const DEFAULT_SURREY_OAK_SERVICE_GROUPS: KnowledgeBaseServiceGroup[] = [
  {
    code: 'A',
    category: 'Garden Design',
    summary: 'Bespoke architectural garden design, layout planning, and 3D visualisation tailored for Surrey properties.',
    confirmed: true,
    items: [
      { id: 'gd-1', name: 'Bespoke garden design', description: 'Tailored residential garden concepts crafted around property architecture and lifestyle.', confirmed: true },
      { id: 'gd-2', name: 'Garden transformations', description: 'End-to-end redesign and spatial transformation of tired or sloped plots.', confirmed: true },
      { id: 'gd-3', name: 'Garden planning', description: '2D CAD masterplans, levels, drainage planning, and planting zone layouts.', confirmed: true },
      { id: 'gd-4', name: '3D garden visualisation', description: 'Realistic 3D perspective renders so homeowners can preview materials and flow before build.', confirmed: true },
      { id: 'gd-5', name: 'Modern garden layouts', description: 'Clean contemporary outdoor zoning, dining terraces, and architectural lines.', confirmed: true },
      { id: 'gd-6', name: 'Small garden design ideas', description: 'Maximising space, light, and multi-season interest in compact Surrey town gardens.', confirmed: true },
    ],
  },
  {
    code: 'B',
    category: 'Landscaping',
    summary: 'Complete hard and soft landscaping, porcelain and natural stone paving, driveways, and structural groundworks.',
    confirmed: true,
    items: [
      { id: 'ls-1', name: 'Complete garden landscaping', description: 'Full-build landscaping managed from site clearance through final planting.', confirmed: true },
      { id: 'ls-2', name: 'Garden renovation', description: 'Upgrading ageing terraces, retaining walls, lawns, and drainage.', confirmed: true },
      { id: 'ls-3', name: 'Hard landscaping', description: 'Engineered sub-bases, brickwork walls, steps, sleepers, and architectural edging.', confirmed: true },
      { id: 'ls-4', name: 'Patio installation', description: 'Precision-laid patios engineered for UK frost resistance and surface drainage.', confirmed: true },
      { id: 'ls-5', name: 'Natural stone patios', description: 'Hand-selected sandstone, limestone, and Yorkstone paving terraces.', confirmed: true },
      { id: 'ls-6', name: 'Porcelain paving', description: 'Low-maintenance vitrified Italian and Spanish porcelain terraces with crisp jointing.', confirmed: true },
      { id: 'ls-7', name: 'Driveway improvements', description: 'Block-paved and resin-bound residential driveways built to SuDS drainage standards.', confirmed: true },
      { id: 'ls-8', name: 'Garden pathways', description: 'Stepping stones, gravel paths, and natural stone walkways linking garden zones.', confirmed: true },
    ],
  },
  {
    code: 'C',
    category: 'Planting',
    summary: 'Architectural planting schemes, mature specimen trees, and year-round perennial borders.',
    confirmed: true,
    items: [
      { id: 'pl-1', name: 'Professional planting schemes', description: 'Soil-matched UK planting plans designed for structure, texture, and succession.', confirmed: true },
      { id: 'pl-2', name: 'Seasonal planting', description: 'Spring, summer, autumn, and winter colour layering for continuous interest.', confirmed: true },
      { id: 'pl-3', name: 'Specimen trees', description: 'Supply and planting of mature multi-stem birches, pleached screening, and focal trees.', confirmed: true },
      { id: 'pl-4', name: 'Garden borders', description: 'Herbaceous and evergreen structural borders tailored to light and aspect.', confirmed: true },
      { id: 'pl-5', name: 'Year-round planting ideas', description: 'Evergreen framework paired with ornamental grasses and pollinator perennials.', confirmed: true },
      { id: 'pl-6', name: 'Garden structure and greenery', description: 'Topiary, hedging, and screening to frame terraces and enhance privacy.', confirmed: true },
    ],
  },
  {
    code: 'D',
    category: 'Outdoor Living',
    summary: 'Bespoke outdoor kitchens, timber pergolas, garden rooms, and entertaining spaces.',
    confirmed: true,
    items: [
      { id: 'ol-1', name: 'Outdoor kitchens', description: 'Weather-resistant culinary stations, stone worktops, and integrated grill areas.', confirmed: true },
      { id: 'ol-2', name: 'Outdoor dining areas', description: 'Sheltered stone terraces scaled for family gatherings and evening entertaining.', confirmed: true },
      { id: 'ol-3', name: 'Pergolas', description: 'Handcrafted oak timber pergolas and louvred aluminium shade structures.', confirmed: true },
      { id: 'ol-4', name: 'Garden rooms', description: 'Insulated architectural outbuildings and garden studios integrated into the landscape.', confirmed: true },
      { id: 'ol-5', name: 'Garden entertaining spaces', description: 'Cohesive seating zones, firepit terraces, and social garden layouts.', confirmed: true },
      { id: 'ol-6', name: 'Outdoor living designs', description: 'Seamless indoor-outdoor transitions extending living space into the garden.', confirmed: true },
    ],
  },
  {
    code: 'E',
    category: 'Garden Features',
    summary: 'Swimming pools, architectural garden lighting, automated irrigation, and bespoke water features.',
    confirmed: true,
    items: [
      { id: 'gf-1', name: 'Swimming pools', description: 'Integrated garden pool surrounds, coping stonework, and pool-house landscaping.', confirmed: true },
      { id: 'gf-2', name: 'Garden lighting', description: 'Warm architectural LED uplighting, step lights, and pathway illumination.', confirmed: true },
      { id: 'gf-3', name: 'Irrigation systems', description: 'Discreet drip and zoned watering systems to sustain new planting and lawns.', confirmed: true },
      { id: 'gf-4', name: 'Water features', description: 'Reflective rills, natural stone cascades, and calm courtyard water bowls.', confirmed: true },
      { id: 'gf-5', name: 'Outdoor structures', description: 'Bespoke cedar screening, retaining walls, seating benches, and garden arches.', confirmed: true },
    ],
  },
  {
    code: 'F',
    category: 'Garden Maintenance',
    summary: 'Ongoing aftercare and maintenance options — toggle confirmed offerings below before promoting.',
    confirmed: true,
    items: [
      { id: 'gm-1', name: 'Regular garden maintenance', description: 'Scheduled garden care visits (confirm availability in your Business Knowledge Base).', confirmed: false },
      { id: 'gm-2', name: 'Estate maintenance', description: 'Larger Surrey grounds and multi-zone aftercare programmes.', confirmed: false },
      { id: 'gm-3', name: 'Hedge trimming', description: 'Seasonal formal hedge shaping and boundary neatening.', confirmed: true },
      { id: 'gm-4', name: 'Lawn maintenance', description: 'Turfing, lawn edge care, and seasonal soil aeration.', confirmed: true },
      { id: 'gm-5', name: 'Seasonal garden care', description: 'Spring/autumn pruning, border mulching, and winter preparation.', confirmed: true },
      { id: 'gm-6', name: 'Planting maintenance', description: 'Aftercare and pruning to help newly installed planting schemes establish.', confirmed: true },
    ],
  },
];

function ensureSurreyOakWorkspace(): void {
  const now = new Date().toISOString();
  const existingProfile = db
    .prepare('SELECT id FROM business_profiles WHERE id = ?')
    .get(SURREY_OAK_ID) as { id: string } | undefined;

  if (!existingProfile) {
    db.prepare('UPDATE business_profiles SET is_active = 0').run();
    db.prepare(`
      INSERT INTO business_profiles (id, name, description, category, website, phone, email, logo_url, service_areas_json, opening_hours, services_json, pricing_info, social_links_json, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      SURREY_OAK_ID,
      'Surrey OAK Landscapes',
      'Surrey OAK Landscapes is a premier UK garden design and landscaping company based in Camberley, serving homeowners across Surrey with bespoke garden transformations, 3D visualisations, natural stone and porcelain patios, planting schemes, outdoor living spaces, and garden features.',
      'Garden Design & Landscaping',
      'https://surreyoaklandscapes.co.uk/',
      '07356 220249',
      'info@surreyoaklandscapes.co.uk',
      '/src/assets/images/surrey_oak_logo_1796382768769.jpg',
      JSON.stringify(DEFAULT_SURREY_OAK_LOCATIONS),
      'Mon–Fri 08:00–18:00 · Sat 09:00–14:00 (By appointment)',
      JSON.stringify([
        { id: 'so-svc-1', name: 'Bespoke Garden Design & 3D Visualisation', description: '2D masterplans and realistic 3D garden concepts tailored to Surrey homes.', priceRange: 'Consultation by appointment', duration: '2–4 weeks design' },
        { id: 'so-svc-2', name: 'Hard Landscaping, Porcelain & Natural Stone Patios', description: 'Complete garden transformations, porcelain paving, sandstone terraces, driveways, and drainage.', priceRange: 'Itemised quotation after site survey', duration: '2–8 weeks build' },
        { id: 'so-svc-3', name: 'Planting Schemes & Specimen Trees', description: 'Year-round perennial borders, evergreen structure, and mature specimen trees.', priceRange: 'Itemised quotation after site survey', duration: '1–2 weeks' },
        { id: 'so-svc-4', name: 'Outdoor Living, Pergolas & Garden Rooms', description: 'Oak pergolas, outdoor kitchens, garden entertaining terraces, and garden rooms.', priceRange: 'Itemised quotation after site survey', duration: '3–6 weeks' },
        { id: 'so-svc-5', name: 'Garden Features, Lighting, Irrigation & Pools', description: 'Swimming pool surrounds, architectural garden lighting, automated irrigation, and water features.', priceRange: 'Itemised quotation after site survey', duration: 'Project dependent' },
      ]),
      'Quotations are prepared individually following an on-site consultation and survey. Never quote fixed or unverified prices unless explicitly configured in this Knowledge Base.',
      JSON.stringify({
        nextdoor: 'https://nextdoor.co.uk/',
      }),
      now
    );
  } else {
    db.prepare('UPDATE business_profiles SET is_active = 1 WHERE id = ?').run(SURREY_OAK_ID);
  }

  // Ensure Knowledge Base exists for Surrey OAK Landscapes
  const existingKb = db
    .prepare('SELECT id FROM business_knowledge_base WHERE business_profile_id = ?')
    .get(SURREY_OAK_ID) as { id: string } | undefined;

  if (!existingKb) {
    db.prepare(`
      INSERT INTO business_knowledge_base (
        id, business_profile_id, address, primary_market, language, overview,
        service_categories_json, portfolio_projects_json, testimonials_json, blog_articles_json,
        consultation_info, website_snapshot_text, last_synced_at, sync_status, sync_message, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'kb-surrey-oak',
      SURREY_OAK_ID,
      'QUATRO HOUSE, Frimley Rd, Camberley GU16 7ER',
      'Surrey, United Kingdom',
      'British English',
      'Surrey OAK Landscapes transforms outdoor spaces across Camberley, Guildford, Woking, Weybridge, Esher, Cobham, and wider Surrey. Services encompass bespoke garden design with 3D visualisation, complete hard and soft landscaping, natural stone and porcelain patios, driveways, specimen trees and planting schemes, outdoor kitchens, pergolas, garden rooms, swimming pools, lighting, irrigation, and selected garden care.',
      JSON.stringify(DEFAULT_SURREY_OAK_SERVICE_GROUPS),
      JSON.stringify([
        {
          id: 'proj-so-1',
          title: 'Contemporary Porcelain Terrace & Cedar Screening',
          location: 'Camberley',
          serviceCategory: 'Landscaping',
          summary: 'Clean pale-grey porcelain patio installation with fresh lawn borders, stepped terrace access, and warm cedar batten screening.',
          imageUrl: '/src/assets/images/surrey_oak_porcelain_patio_1796382778337.jpg',
          verified: true,
        },
        {
          id: 'proj-so-2',
          title: 'Sandstone Courtyard, Birch Trees & Walled Borders',
          location: 'Guildford',
          serviceCategory: 'Garden Design',
          summary: 'Full garden transformation combining Yorkstone and natural sandstone paving with clipped boxwood structure, herbaceous borders, and multi-stem silver birches.',
          imageUrl: '/src/assets/images/surrey_oak_garden_design_1796382769506.jpg',
          verified: true,
        },
        {
          id: 'proj-so-3',
          title: 'Oak Timber Pergola & Outdoor Kitchen Terrace',
          location: 'Esher',
          serviceCategory: 'Outdoor Living',
          summary: 'Bespoke oak pergola and outdoor entertaining dining area with integrated outdoor kitchen counter and natural stone paving.',
          imageUrl: '/src/assets/images/surrey_oak_outdoor_living_1796382770125.jpg',
          verified: true,
        },
      ]),
      JSON.stringify([]),
      JSON.stringify([
        {
          id: 'art-so-1',
          title: 'Planning a Year-Round Surrey Garden Transformation',
          url: 'https://surreyoaklandscapes.co.uk/',
          summary: 'Key considerations for levels, drainage, porcelain vs natural stone paving, and layered British planting.',
        },
      ]),
      'Homeowners in Surrey can arrange an initial garden consultation with Surrey OAK Landscapes via https://surreyoaklandscapes.co.uk/, email info@surreyoaklandscapes.co.uk, or telephone 07356 220249 (QUATRO HOUSE, Frimley Rd, Camberley GU16 7ER).',
      'Surrey OAK Landscapes — Official business profile seeded from https://surreyoaklandscapes.co.uk/. Click Sync Website Content to pull live updates directly from the website.',
      null,
      'never',
      'Ready to sync live pages from https://surreyoaklandscapes.co.uk/.',
      now
    );
  }

  // Ensure Portfolio Images exist for Surrey OAK Landscapes
  const existingImages = db
    .prepare('SELECT COUNT(*) as c FROM portfolio_images WHERE business_profile_id = ?')
    .get(SURREY_OAK_ID) as { c: number };

  if (existingImages.c === 0) {
    const insertImg = db.prepare(`
      INSERT INTO portfolio_images (id, business_profile_id, title, category, source, image_url, alt_text, location, crop_aspect, crop_focus, approved, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    const starterImages = [
      ['img-so-1', 'Contemporary Grey Porcelain Patio & Cedar Screening', 'Porcelain patios', 'approved_company', '/src/assets/images/surrey_oak_porcelain_patio_1796382778337.jpg', 'Pale grey porcelain garden patio with manicured lawn and cedar fencing in Surrey', 'Camberley', '4:3', 'center', 'Approved Surrey OAK showcase visual for porcelain paving and modern garden landscaping posts.'],
      ['img-so-2', 'Natural Sandstone Terrace & Silver Birch Garden Design', 'Garden design', 'approved_company', '/src/assets/images/surrey_oak_garden_design_1796382769506.jpg', 'Bespoke Surrey garden design featuring natural sandstone path, specimen birch trees, and layered borders', 'Guildford', '16:9', 'center', 'Approved wide showcase visual for full garden design and transformation posts.'],
      ['img-so-3', 'Oak Timber Pergola & Outdoor Kitchen Dining Space', 'Outdoor kitchens', 'approved_company', '/src/assets/images/surrey_oak_outdoor_living_1796382770125.jpg', 'Oak timber pergola over outdoor dining terrace and outdoor kitchen in a Surrey garden', 'Esher', '4:3', 'center', 'Approved outdoor living visual highlighting pergolas and outdoor dining areas.'],
      ['img-so-4', 'Herbaceous Borders, Specimen Trees & Yorkstone Path', 'Planting schemes', 'approved_company', '/src/assets/images/surrey_oak_planting_borders_1796382771121.jpg', 'Layered perennial planting scheme with hydrangeas, ornamental grasses, and Yorkstone garden pathway', 'Weybridge', '4:3', 'center', 'Approved planting and specimen tree scheme visual for seasonal planting guidance.'],
      ['img-so-5', 'Architectural Garden Lighting & Reflective Water Feature', 'Garden lighting', 'approved_company', '/src/assets/images/surrey_oak_garden_lighting_1796382770128.jpg', 'Evening architectural LED garden lighting across stone steps, pergola, and water feature', 'Cobham', '4:3', 'center', 'Approved dusk lighting and water feature showcase visual.'],
      ['img-so-6', 'Hand-Pointed Indian Sandstone Terrace & Planting', 'Natural stone patios', 'approved_company', '/src/assets/images/showcase_garden_patio_1796365483925.jpg', 'Natural sandstone patio terrace with bespoke timber fencing and evergreen borders in Surrey', 'Woking', '4:3', 'center', 'Approved natural stone patio showcase visual.'],
    ] as const;

    for (const img of starterImages) {
      insertImg.run(img[0], SURREY_OAK_ID, img[1], img[2], img[3], img[4], img[5], img[6], img[7], img[8], img[9], now);
    }
  }

  // Ensure Monitoring Config exists for Surrey OAK Landscapes
  const existingMonitor = db
    .prepare('SELECT id FROM monitoring_configs WHERE business_profile_id = ?')
    .get(SURREY_OAK_ID) as { id: string } | undefined;

  if (!existingMonitor) {
    db.prepare(`
      INSERT INTO monitoring_configs (id, business_profile_id, target_cities_json, neighbourhoods_json, postcodes_json, service_areas_json, discussion_keywords_json, competitor_names_json, industry_keywords_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'mc-surrey-oak',
      SURREY_OAK_ID,
      JSON.stringify(DEFAULT_SURREY_OAK_LOCATIONS),
      JSON.stringify(['Camberley', 'Frimley', 'Guildford', 'Woking', 'Esher', 'Cobham', 'Weybridge']),
      JSON.stringify(['GU15', 'GU16', 'GU1', 'GU2', 'GU21', 'KT10', 'KT11', 'KT13', 'KT22', 'RH2', 'GU7', 'GU9']),
      JSON.stringify(DEFAULT_SURREY_OAK_LOCATIONS),
      JSON.stringify(['landscaper', 'garden design', 'porcelain patio', 'sandstone', 'pergola', 'driveway', 'garden lighting', 'recommendation']),
      JSON.stringify([]),
      JSON.stringify(['garden transformation', '3D garden visualisation', 'outdoor kitchen', 'specimen trees', 'garden room', 'irrigation'])
    );
  }
}

function daysAgoIso(days: number, hour = 10): string {
  const d = new Date(Date.now() - days * 86400000);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
}

function hoursAheadIso(hours: number): string {
  return new Date(Date.now() + hours * 3600000).toISOString();
}

function dateOnlyDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

function seedInitialData(): void {
  const now = new Date().toISOString();

  // Seed Super Administrator if no team members exist yet
  const existingTeam = db.prepare('SELECT COUNT(*) as count FROM team_members').get() as { count: number };
  if (existingTeam.count === 0) {
    db.prepare(`
      INSERT INTO team_members (id, name, email, role, status, password_hash, permissions_json, last_active_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'tm-super-admin',
      SUPER_ADMIN_NAME,
      SUPER_ADMIN_EMAIL,
      'Super Administrator',
      'active',
      SUPER_ADMIN_PASSWORD_HASH,
      JSON.stringify(ROLE_PERMISSION_PRESETS['Super Administrator']),
      now,
      now
    );
  }

  // Automation Modules (All 10 dedicated Surrey OAK Landscapes modules)
  const existingModules = db.prepare('SELECT COUNT(*) as count FROM automation_modules').get() as { count: number };
  if (existingModules.count === 0) {
    const insertModule = db.prepare(`
      INSERT INTO automation_modules (id, module_key, name, description, enabled, status, last_executed_at, last_result, error_count, config_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const modulesList = [
      ['mod-1', 'automatic_post_generation', 'Automatic Post Generation', 'Generates original British-English Nextdoor posts exclusively for Surrey OAK Landscapes with anti-repetition hashing.', 1, 'active', null, 'Ready — awaiting first run', 0, { maxDraftsPerWeek: 5, preferredTone: 'Community-focused' }],
      ['mod-2', 'automatic_post_scheduling', 'Automatic Post Scheduling', 'Places approved Surrey OAK posts into optimal local engagement windows respecting quiet hours.', 1, 'active', null, 'Ready — awaiting first run', 0, { preferredWindow: '08:30–18:30' }],
      ['mod-3', 'automatic_publishing', 'Automatic Publishing', 'Dispatches scheduled posts via authorised Nextdoor Partner API or prepares the Assisted Publishing Queue.', 1, 'active', null, 'Ready — awaiting first run', 0, { retryLimit: 3 }],
      ['mod-4', 'community_discussion_monitoring', 'Community Discussion Monitoring', 'Scores Surrey Nextdoor conversations against target postcodes, towns, and landscaping keywords.', 1, 'active', null, 'Ready — awaiting first run', 0, { minRelevanceScore: 65 }],
      ['mod-5', 'smart_comment_generation', 'Smart Comment Generation', 'Drafts helpful, honest, guideline-compliant comments on high-relevance local Surrey landscaping threads.', 1, 'active', null, 'Ready — awaiting first run', 0, { requireHonestDisclosure: true }],
      ['mod-6', 'automatic_comment_publishing', 'Automatic Comment Publishing', 'Publishes approved comments or queues them for assisted one-click posting.', 0, 'paused', null, 'Paused — manual approval active', 0, { maxPerDay: 4 }],
      ['mod-7', 'automatic_reply_generation', 'Automatic Reply Generation', 'Analyses incoming post comments, enforces Knowledge Base pricing rules, and flags complaints.', 1, 'active', null, 'Ready — awaiting first run', 0, { escalateNegative: true }],
      ['mod-8', 'automatic_reply_publishing', 'Automatic Reply Publishing', 'Automatically sends replies when Automatic Mode is selected for low-risk categories.', 1, 'active', null, 'Ready — awaiting first run', 0, { autoReplyCategories: 'service_question,general_chat' }],
      ['mod-9', 'lead_opportunity_detection', 'Lead Opportunity Detection', 'Extracts high-intent landscaping and garden design requests into the Surrey OAK Lead CRM.', 1, 'active', null, 'Ready — awaiting first run', 0, { autoAssignRole: 'Sales Team' }],
      ['mod-10', 'daily_performance_reporting', 'Daily Performance Reporting', 'Compiles daily engagement metrics, approval reminders, and lead conversion summaries.', 1, 'active', null, 'Ready — awaiting first run', 0, { digestHour: '07:30' }],
    ] as const;

    for (const m of modulesList) {
      insertModule.run(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], JSON.stringify(m[9]));
    }
  }

  // Global Settings
  const existingGlobal = db.prepare('SELECT COUNT(*) as count FROM automation_global_settings').get() as { count: number };
  if (existingGlobal.count === 0) {
    db.prepare(`
      INSERT INTO automation_global_settings (id, global_paused, quiet_hours_start, quiet_hours_end, max_posts_per_day, max_comments_per_day, posting_frequency, default_reply_mode, require_approval_for_posts, require_approval_for_comments, auto_retry_limit, daily_report_time, publishing_mode, timezone, max_posts_per_week, max_promo_posts_per_day)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('global-1', 0, '21:00', '07:30', 2, 5, '5x_week', 'approval', 1, 1, 3, '07:30', 'approval', 'Europe/London', 5, 1);
  }
}

export function mapTeamMember(row: Record<string, unknown>): TeamMember {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role as TeamRole,
    status: row.status as TeamMember['status'],
    permissions: JSON.parse(String(row.permissions_json)) as RolePermissions,
    avatarUrl: row.avatar_url ? String(row.avatar_url) : '',
    hasPassword: Boolean(row.password_hash),
    lastActiveAt: String(row.last_active_at),
    createdAt: String(row.created_at),
  };
}

export function mapBusinessProfile(row: Record<string, unknown>): BusinessProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description),
    category: String(row.category),
    website: String(row.website),
    phone: String(row.phone),
    email: String(row.email),
    logoUrl: String(row.logo_url),
    serviceAreas: JSON.parse(String(row.service_areas_json)),
    openingHours: String(row.opening_hours),
    services: JSON.parse(String(row.services_json)),
    pricingInfo: String(row.pricing_info),
    socialLinks: JSON.parse(String(row.social_links_json)),
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
  };
}

export function getDateKeyInTimezone(input: Date | string = new Date(), timeZone = 'Europe/London'): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function getAccountPostsTodayCount(accountId: string, timeZone = 'Europe/London'): number {
  if (!accountId) return 0;
  const todayKey = getDateKeyInTimezone(new Date(), timeZone);
  const cutoffIso = new Date(Date.now() - 48 * 3600000).toISOString();
  const rows = db
    .prepare(
      "SELECT published_at FROM posts WHERE nextdoor_account_id = ? AND status IN ('published', 'manually_published') AND published_at IS NOT NULL AND published_at >= ?"
    )
    .all(accountId, cutoffIso) as Array<{ published_at: string }>;
  return rows.filter((r) => getDateKeyInTimezone(r.published_at, timeZone) === todayKey).length;
}

export function mapNextdoorAccount(row: Record<string, unknown>): NextdoorAccount {
  const id = String(row.id);
  const rawToken = row.partner_token ? String(row.partner_token) : '';
  const maskedToken = rawToken ? `••••${rawToken.slice(-4)}` : '';
  return {
    id,
    businessProfileId: String(row.business_profile_id),
    accountName: String(row.account_name),
    pageUrl: row.page_url ? String(row.page_url) : '',
    neighbourhood: String(row.neighbourhood),
    city: String(row.city),
    postcode: String(row.postcode),
    connectionType: row.connection_type as NextdoorAccount['connectionType'],
    status: row.status as NextdoorAccount['status'],
    healthMessage: row.health_message ? String(row.health_message) : '',
    dailyPostLimit: Number(row.daily_post_limit),
    postsToday: getAccountPostsTodayCount(id),
    lastSyncedAt: String(row.last_synced_at),
    apiEndpoint: String(row.api_endpoint),
    hasPartnerToken: Boolean(rawToken),
    maskedToken,
    complianceNotes: String(row.compliance_notes),
  };
}

export function mapPost(row: Record<string, unknown>): PostItem {
  return {
    id: String(row.id),
    businessProfileId: String(row.business_profile_id),
    nextdoorAccountId: String(row.nextdoor_account_id),
    title: String(row.title),
    body: String(row.body),
    category: row.category as PostItem['category'],
    serviceCategory: row.service_category ? String(row.service_category) : '',
    variationType: row.variation_type ? String(row.variation_type) : '',
    tone: row.tone as PostItem['tone'],
    neighbourhood: String(row.neighbourhood),
    hashtags: String(row.hashtags),
    cta: String(row.cta),
    imageUrl: String(row.image_url),
    imagePrompt: String(row.image_prompt),
    contentHash: String(row.content_hash),
    origin: row.origin as PostItem['origin'],
    status: row.status as PostItem['status'],
    qualityScore: Number(row.quality_score ?? 0),
    duplicateCheckPassed: row.duplicate_check_passed === undefined ? true : Boolean(row.duplicate_check_passed),
    brandCheckNotes: row.brand_check_notes ? String(row.brand_check_notes) : '',
    scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
    publishedAt: row.published_at ? String(row.published_at) : null,
    externalPostId: row.external_post_id ? String(row.external_post_id) : null,
    externalPostUrl: row.external_post_url ? String(row.external_post_url) : null,
    publishingMethod: row.publishing_method ? String(row.publishing_method) : '',
    approvedBy: row.approved_by ? String(row.approved_by) : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    viewsCount: Number(row.views_count ?? 0),
    likesCount: Number(row.likes_count),
    recommendationsCount: Number(row.recommendations_count),
    commentsCount: Number(row.comments_count),
    sharesCount: Number(row.shares_count ?? 0),
    websiteClicksCount: Number(row.website_clicks_count ?? 0),
    idempotencyKey: String(row.idempotency_key),
    retryCount: Number(row.retry_count),
    maxRetries: Number(row.max_retries),
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapMonitoringConfig(row: Record<string, unknown>): MonitoringConfig {
  return {
    id: String(row.id),
    businessProfileId: String(row.business_profile_id),
    targetCities: JSON.parse(String(row.target_cities_json)),
    neighbourhoods: JSON.parse(String(row.neighbourhoods_json)),
    postcodes: JSON.parse(String(row.postcodes_json)),
    serviceAreas: JSON.parse(String(row.service_areas_json)),
    discussionKeywords: JSON.parse(String(row.discussion_keywords_json)),
    competitorNames: JSON.parse(String(row.competitor_names_json)),
    industryKeywords: JSON.parse(String(row.industry_keywords_json)),
  };
}

export function mapDiscussion(row: Record<string, unknown>): MonitoredDiscussion {
  return {
    id: String(row.id),
    businessProfileId: String(row.business_profile_id),
    authorDisplay: String(row.author_display),
    neighbourhood: String(row.neighbourhood),
    city: String(row.city),
    postcode: String(row.postcode),
    title: String(row.title),
    snippet: String(row.snippet),
    discussionUrl: String(row.discussion_url),
    matchedKeywords: JSON.parse(String(row.matched_keywords_json)),
    opportunityType: String(row.opportunity_type),
    relevanceScore: Number(row.relevance_score),
    priority: row.priority as MonitoredDiscussion['priority'],
    aiReasoning: String(row.ai_reasoning),
    status: row.status as MonitoredDiscussion['status'],
    detectedAt: String(row.detected_at),
  };
}

export function mapComment(row: Record<string, unknown>): CommentQueueItem {
  return {
    id: String(row.id),
    discussionId: String(row.discussion_id),
    discussionTitle: row.discussion_title ? String(row.discussion_title) : undefined,
    neighbourhood: row.neighbourhood ? String(row.neighbourhood) : undefined,
    businessProfileId: String(row.business_profile_id),
    category: row.category as CommentQueueItem['category'],
    commentText: String(row.comment_text),
    relevanceCheckPassed: Boolean(row.relevance_check_passed),
    repetitionCheckPassed: Boolean(row.repetition_check_passed),
    complianceNotes: String(row.compliance_notes),
    origin: row.origin as CommentQueueItem['origin'],
    status: row.status as CommentQueueItem['status'],
    scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
    publishedAt: row.published_at ? String(row.published_at) : null,
    idempotencyKey: String(row.idempotency_key),
    retryCount: Number(row.retry_count),
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: String(row.created_at),
  };
}

export function mapReply(row: Record<string, unknown>): IncomingReply {
  return {
    id: String(row.id),
    postId: String(row.post_id),
    postTitle: row.post_title ? String(row.post_title) : undefined,
    businessProfileId: String(row.business_profile_id),
    authorName: String(row.author_name),
    neighbourhood: String(row.neighbourhood),
    commentText: String(row.comment_text),
    intent: row.intent as IncomingReply['intent'],
    sentiment: row.sentiment as IncomingReply['sentiment'],
    escalated: Boolean(row.escalated),
    aiSuggestedReply: String(row.ai_suggested_reply),
    finalReply: row.final_reply ? String(row.final_reply) : null,
    replyMode: row.reply_mode as IncomingReply['replyMode'],
    status: row.status as IncomingReply['status'],
    conversationHistory: JSON.parse(String(row.conversation_history_json)),
    receivedAt: String(row.received_at),
    repliedAt: row.replied_at ? String(row.replied_at) : null,
  };
}

export function mapLead(row: Record<string, unknown>): LeadItem {
  return {
    id: String(row.id),
    businessProfileId: String(row.business_profile_id),
    customerName: String(row.customer_name),
    discussionLink: String(row.discussion_link),
    enquiryDescription: String(row.enquiry_description),
    requestedService: String(row.requested_service),
    location: String(row.location),
    contactInfo: String(row.contact_info),
    priority: row.priority as LeadItem['priority'],
    status: row.status as LeadItem['status'],
    assignedTo: String(row.assigned_to),
    followUpDate: row.follow_up_date ? String(row.follow_up_date) : null,
    notes: JSON.parse(String(row.notes_json)),
    activityHistory: JSON.parse(String(row.activity_history_json)),
    dateIdentified: String(row.date_identified),
  };
}

export function mapAutomationModule(row: Record<string, unknown>): AutomationModule {
  return {
    id: String(row.id),
    key: String(row.module_key),
    name: String(row.name),
    description: String(row.description),
    enabled: Boolean(row.enabled),
    status: row.status as AutomationModule['status'],
    lastExecutedAt: row.last_executed_at ? String(row.last_executed_at) : null,
    lastResult: String(row.last_result),
    errorCount: Number(row.error_count),
    config: JSON.parse(String(row.config_json)),
  };
}

export function mapGlobalSettings(row: Record<string, unknown>): AutomationGlobalSettings {
  return {
    id: String(row.id),
    globalPaused: Boolean(row.global_paused),
    publishingMode: (row.publishing_mode ? String(row.publishing_mode) : 'approval') as AutomationGlobalSettings['publishingMode'],
    timezone: row.timezone ? String(row.timezone) : 'Europe/London',
    quietHoursStart: String(row.quiet_hours_start),
    quietHoursEnd: String(row.quiet_hours_end),
    maxPostsPerDay: Number(row.max_posts_per_day),
    maxPostsPerWeek: Number(row.max_posts_per_week ?? 5),
    maxPromoPostsPerDay: Number(row.max_promo_posts_per_day ?? 1),
    maxCommentsPerDay: Number(row.max_comments_per_day),
    postingFrequency: row.posting_frequency as AutomationGlobalSettings['postingFrequency'],
    defaultReplyMode: row.default_reply_mode as AutomationGlobalSettings['defaultReplyMode'],
    requireApprovalForPosts: Boolean(row.require_approval_for_posts),
    requireApprovalForComments: Boolean(row.require_approval_for_comments),
    autoRetryLimit: Number(row.auto_retry_limit),
    dailyReportTime: String(row.daily_report_time),
  };
}

export function mapLog(row: Record<string, unknown>): AutomationLogItem {
  return {
    id: String(row.id),
    moduleKey: String(row.module_key),
    action: String(row.action),
    status: row.status as AutomationLogItem['status'],
    details: String(row.details),
    actor: String(row.actor),
    createdAt: String(row.created_at),
  };
}

export function mapNotification(row: Record<string, unknown>): NotificationItem {
  return {
    id: String(row.id),
    type: row.type as NotificationItem['type'],
    title: String(row.title),
    message: String(row.message),
    read: Boolean(row.read),
    targetSection: String(row.target_section),
    createdAt: String(row.created_at),
  };
}

export function mapMetric(row: Record<string, unknown>): DailyMetricPoint {
  return {
    date: String(row.date),
    postsPublished: Number(row.posts_published),
    commentsPublished: Number(row.comments_published),
    repliesReceived: Number(row.replies_received),
    likesAndRecs: Number(row.likes_and_recs),
    leadsGenerated: Number(row.leads_generated),
    engagementRate: Number(row.engagement_rate),
  };
}

export function mapKnowledgeBase(row: Record<string, unknown>): BusinessKnowledgeBase {
  return {
    id: String(row.id),
    businessProfileId: String(row.business_profile_id),
    address: String(row.address),
    primaryMarket: String(row.primary_market),
    language: String(row.language),
    overview: String(row.overview),
    serviceGroups: JSON.parse(String(row.service_categories_json)),
    projects: JSON.parse(String(row.portfolio_projects_json)),
    testimonials: JSON.parse(String(row.testimonials_json)),
    blogArticles: JSON.parse(String(row.blog_articles_json)),
    consultationInfo: String(row.consultation_info),
    websiteSnapshotText: String(row.website_snapshot_text),
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
    syncStatus: row.sync_status as BusinessKnowledgeBase['syncStatus'],
    syncMessage: String(row.sync_message),
    updatedAt: String(row.updated_at),
  };
}

export function mapPortfolioImage(row: Record<string, unknown>): PortfolioImageItem {
  return {
    id: String(row.id),
    businessProfileId: String(row.business_profile_id),
    title: String(row.title),
    category: row.category as PortfolioImageItem['category'],
    source: row.source as PortfolioImageItem['source'],
    imageUrl: String(row.image_url),
    altText: String(row.alt_text),
    location: String(row.location),
    cropAspect: (row.crop_aspect ? String(row.crop_aspect) : '4:3') as PortfolioImageItem['cropAspect'],
    cropFocus: (row.crop_focus ? String(row.crop_focus) : 'center') as PortfolioImageItem['cropFocus'],
    approved: Boolean(row.approved),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
  };
}
