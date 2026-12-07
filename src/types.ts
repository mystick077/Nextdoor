export type TeamRole =
  | 'Super Administrator'
  | 'Marketing Manager'
  | 'Content Creator'
  | 'Community Manager'
  | 'Sales Team'
  | 'Viewer';

export interface RolePermissions {
  canPublish: boolean;
  canApprove: boolean;
  canGenerateAI: boolean;
  canManageAutomations: boolean;
  canManageLeads: boolean;
  canManageTeam: boolean;
  canEditProfile: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  status: 'active' | 'invited' | 'disabled';
  permissions: RolePermissions;
  avatarUrl?: string;
  hasPassword?: boolean;
  lastActiveAt: string;
  createdAt: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  description: string;
  priceRange: string;
  duration?: string;
}

export interface BusinessProfile {
  id: string;
  name: string;
  description: string;
  category: string;
  website: string;
  phone: string;
  email: string;
  logoUrl: string;
  serviceAreas: string[];
  openingHours: string;
  services: ServiceItem[];
  pricingInfo: string;
  socialLinks: {
    nextdoor?: string;
    facebook?: string;
    instagram?: string;
    linkedin?: string;
  };
  isActive: boolean;
  createdAt: string;
}

export interface NextdoorAccount {
  id: string;
  businessProfileId: string;
  accountName: string;
  pageUrl: string;
  neighbourhood: string;
  city: string;
  postcode: string;
  connectionType: 'official_partner_api' | 'assisted_publishing_queue';
  status: 'connected' | 'assisted_mode' | 'paused' | 'needs_reauth' | 'connection_failed';
  healthMessage: string;
  dailyPostLimit: number;
  postsToday: number;
  lastSyncedAt: string;
  apiEndpoint: string;
  hasPartnerToken: boolean;
  maskedToken: string;
  complianceNotes: string;
}

export interface AccountDiagnosticCheck {
  id: string;
  label: string;
  status: 'pass' | 'warning' | 'fail';
  detail: string;
}

export interface AccountDiagnosticReport {
  account: NextdoorAccount;
  checks: AccountDiagnosticCheck[];
  logs: AutomationLogItem[];
  recentErrors: Array<{
    postId: string;
    title: string;
    errorMessage: string;
    retryCount: number;
    updatedAt: string;
  }>;
  troubleshootingTips: string[];
}

export type PostCategory =
  | 'Business introduction posts'
  | 'Services promotion'
  | 'Local community updates'
  | 'Helpful tips and recommendations'
  | 'Before-and-after project showcases'
  | 'Customer success stories'
  | 'Seasonal promotional posts'
  | 'Frequently asked questions'
  | 'Educational posts'
  | 'Local service announcements'
  | 'Special offers'
  | 'Community discussion posts';

export type ContentTone =
  | 'Professional'
  | 'Friendly'
  | 'Conversational'
  | 'Informative'
  | 'Promotional'
  | 'Community-focused';

export type PublishStatus =
  | 'ai_generated'
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'scheduled'
  | 'publishing'
  | 'published'
  | 'failed'
  | 'manually_published'
  | 'cancelled';

export type PublishingMode = 'manual' | 'approval' | 'automatic';

export type SurreyOakServiceCategory =
  | 'Garden Design'
  | 'Landscaping'
  | 'Planting'
  | 'Outdoor Living'
  | 'Garden Features'
  | 'Garden Maintenance';

export type SurreyOakVariationType =
  | 'Educational'
  | 'Inspirational'
  | 'Service-focused'
  | 'Project showcase'
  | 'Seasonal gardening'
  | 'Customer problem-solving'
  | 'Professional advice'
  | 'Consultation-focused';

export type ContentOrigin = 'ai_generated' | 'manual';

export interface PostItem {
  id: string;
  businessProfileId: string;
  nextdoorAccountId: string;
  title: string;
  body: string;
  category: PostCategory;
  serviceCategory: string;
  variationType: string;
  tone: ContentTone;
  neighbourhood: string;
  hashtags: string;
  cta: string;
  imageUrl: string;
  imagePrompt: string;
  contentHash: string;
  origin: ContentOrigin;
  status: PublishStatus;
  qualityScore: number;
  duplicateCheckPassed: boolean;
  brandCheckNotes: string;
  scheduledFor: string | null;
  publishedAt: string | null;
  externalPostId: string | null;
  externalPostUrl: string | null;
  publishingMethod: string;
  approvedBy: string | null;
  approvedAt: string | null;
  viewsCount: number;
  likesCount: number;
  recommendationsCount: number;
  commentsCount: number;
  sharesCount: number;
  websiteClicksCount: number;
  idempotencyKey: string;
  retryCount: number;
  maxRetries: number;
  errorMessage: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type CommentCategory =
  | 'Service recommendations'
  | 'Responses to service requests'
  | 'Helpful community advice'
  | 'Answers to questions'
  | 'Responses to recommendations requests'
  | 'Professional business introductions'
  | 'Responses to customer enquiries'
  | 'Follow-up comments';

export type OpportunityPriority =
  | 'High Priority'
  | 'Medium Priority'
  | 'Low Priority'
  | 'Not Relevant';

export interface MonitoredDiscussion {
  id: string;
  businessProfileId: string;
  authorDisplay: string;
  neighbourhood: string;
  city: string;
  postcode: string;
  title: string;
  snippet: string;
  discussionUrl: string;
  matchedKeywords: string[];
  opportunityType: string;
  relevanceScore: number;
  priority: OpportunityPriority;
  aiReasoning: string;
  status: 'new' | 'comment_drafted' | 'comment_approved' | 'comment_published' | 'dismissed';
  detectedAt: string;
}

export interface MonitoringConfig {
  id: string;
  businessProfileId: string;
  targetCities: string[];
  neighbourhoods: string[];
  postcodes: string[];
  serviceAreas: string[];
  discussionKeywords: string[];
  competitorNames: string[];
  industryKeywords: string[];
}

export interface CommentQueueItem {
  id: string;
  discussionId: string;
  discussionTitle?: string;
  neighbourhood?: string;
  businessProfileId: string;
  category: CommentCategory;
  commentText: string;
  relevanceCheckPassed: boolean;
  repetitionCheckPassed: boolean;
  complianceNotes: string;
  origin: ContentOrigin;
  status: PublishStatus;
  scheduledFor: string | null;
  publishedAt: string | null;
  idempotencyKey: string;
  retryCount: number;
  errorMessage: string | null;
  createdAt: string;
}

export type ReplyMode = 'automatic' | 'approval' | 'manual';

export interface ConversationEntry {
  id: string;
  sender: 'resident' | 'business_ai' | 'team_member';
  authorName: string;
  message: string;
  timestamp: string;
}

export interface IncomingReply {
  id: string;
  postId: string;
  postTitle?: string;
  businessProfileId: string;
  authorName: string;
  neighbourhood: string;
  commentText: string;
  intent: 'service_question' | 'pricing_enquiry' | 'interested_customer' | 'negative_feedback' | 'general_chat';
  sentiment: 'positive' | 'neutral' | 'negative';
  escalated: boolean;
  aiSuggestedReply: string;
  finalReply: string | null;
  replyMode: ReplyMode;
  status: 'new' | 'awaiting_approval' | 'replied' | 'escalated' | 'manually_replied';
  conversationHistory: ConversationEntry[];
  receivedAt: string;
  repliedAt: string | null;
}

export type LeadStatus =
  | 'New'
  | 'Contacted'
  | 'Interested'
  | 'Quotation Requested'
  | 'Quotation Sent'
  | 'Converted'
  | 'Lost';

export interface LeadNote {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface LeadItem {
  id: string;
  businessProfileId: string;
  customerName: string;
  discussionLink: string;
  enquiryDescription: string;
  requestedService: string;
  location: string;
  contactInfo: string;
  priority: 'High' | 'Medium' | 'Low';
  status: LeadStatus;
  assignedTo: string;
  followUpDate: string | null;
  notes: LeadNote[];
  activityHistory: string[];
  dateIdentified: string;
}

export interface AutomationModule {
  id: string;
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  status: 'active' | 'paused' | 'idle' | 'error';
  lastExecutedAt: string | null;
  lastResult: string;
  errorCount: number;
  config: Record<string, string | number | boolean>;
}

export interface AutomationGlobalSettings {
  id: string;
  globalPaused: boolean;
  publishingMode: PublishingMode;
  timezone: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  maxPostsPerDay: number;
  maxPostsPerWeek: number;
  maxPromoPostsPerDay: number;
  maxCommentsPerDay: number;
  postingFrequency: 'daily' | '5x_week' | '3x_week';
  defaultReplyMode: ReplyMode;
  requireApprovalForPosts: boolean;
  requireApprovalForComments: boolean;
  autoRetryLimit: number;
  dailyReportTime: string;
}

export interface AutomationLogItem {
  id: string;
  moduleKey: string;
  action: string;
  status: 'success' | 'warning' | 'error' | 'skipped';
  details: string;
  actor: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  type:
    | 'new_discussion'
    | 'new_comment'
    | 'customer_enquiry'
    | 'high_priority_lead'
    | 'awaiting_approval'
    | 'publishing_failure'
    | 'automation_error'
    | 'daily_summary';
  title: string;
  message: string;
  read: boolean;
  targetSection: string;
  createdAt: string;
}

export interface DailyMetricPoint {
  date: string;
  postsPublished: number;
  commentsPublished: number;
  repliesReceived: number;
  likesAndRecs: number;
  leadsGenerated: number;
  engagementRate: number;
}

export interface DashboardSummary {
  stats: {
    totalPostsPublished: number;
    scheduledPosts: number;
    draftPosts: number;
    totalCommentsPublished: number;
    repliesReceived: number;
    communityEngagementRate: number;
    likesAndRecommendations: number;
    potentialCustomerLeads: number;
    newConversations: number;
    postsRequiringApproval: number;
    automationSuccessRate: number;
    lastAutomationActivity: string | null;
  };
  dailyMetrics: DailyMetricPoint[];
  categoryPerformance: Array<{
    category: string;
    posts: number;
    engagement: number;
    leads: number;
  }>;
  recentLogs: AutomationLogItem[];
}

export interface KnowledgeBaseSubService {
  id: string;
  name: string;
  description: string;
  confirmed: boolean;
}

export interface KnowledgeBaseServiceGroup {
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  category: SurreyOakServiceCategory;
  summary: string;
  confirmed: boolean;
  items: KnowledgeBaseSubService[];
}

export interface KnowledgeBaseProject {
  id: string;
  title: string;
  location: string;
  serviceCategory: SurreyOakServiceCategory;
  summary: string;
  imageUrl: string;
  verified: boolean;
}

export interface KnowledgeBaseTestimonial {
  id: string;
  clientName: string;
  location: string;
  quote: string;
  serviceCategory: string;
  verifiedSource: string;
}

export interface KnowledgeBaseArticle {
  id: string;
  title: string;
  url: string;
  summary: string;
}

export interface BusinessKnowledgeBase {
  id: string;
  businessProfileId: string;
  address: string;
  primaryMarket: string;
  language: string;
  overview: string;
  serviceGroups: KnowledgeBaseServiceGroup[];
  projects: KnowledgeBaseProject[];
  testimonials: KnowledgeBaseTestimonial[];
  blogArticles: KnowledgeBaseArticle[];
  consultationInfo: string;
  websiteSnapshotText: string;
  lastSyncedAt: string | null;
  syncStatus: 'synced' | 'partial' | 'error' | 'never';
  syncMessage: string;
  updatedAt: string;
}

export type SurreyOakImageCategory =
  | 'Garden transformations'
  | 'Porcelain patios'
  | 'Natural stone patios'
  | 'Block-paved driveways'
  | 'Garden design'
  | 'Planting schemes'
  | 'Specimen trees'
  | 'Garden rooms'
  | 'Pergolas'
  | 'Swimming pools'
  | 'Outdoor kitchens'
  | 'Garden lighting'
  | 'Garden maintenance';

export interface PortfolioImageItem {
  id: string;
  businessProfileId: string;
  title: string;
  category: SurreyOakImageCategory;
  source: 'website_portfolio' | 'uploaded_photo' | 'approved_company' | 'ai_generated';
  imageUrl: string;
  altText: string;
  location: string;
  cropAspect: '4:3' | '16:9' | '1:1';
  cropFocus: 'center' | 'top' | 'bottom' | 'left' | 'right';
  approved: boolean;
  notes: string;
  createdAt: string;
}

export interface BrandValidationResult {
  passed: boolean;
  qualityScore: number;
  duplicateCheckPassed: boolean;
  rejectionReasons: string[];
  hallucinatedServices: string[];
  hallucinatedTestimonials: string[];
  unverifiedClaims: string[];
  matchedKbServices: string[];
  kbCrossReferenceChecked: boolean;
  notes: string;
}

