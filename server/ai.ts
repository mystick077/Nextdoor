import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import type {
  BrandValidationResult,
  BusinessKnowledgeBase,
  BusinessProfile,
  CommentCategory,
  ContentTone,
  MonitoredDiscussion,
  MonitoringConfig,
  PostCategory,
  SurreyOakServiceCategory,
  SurreyOakVariationType,
} from '../src/types.ts';

export class GeminiServiceError extends Error {
  statusCode: number;
  upstreamStatus?: string;

  constructor(message: string, statusCode = 500, upstreamStatus?: string) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.upstreamStatus = upstreamStatus;
  }
}

export function parseGeminiError(error: unknown): {
  statusCode: number;
  transient: boolean;
  upstreamStatus?: string;
  message: string;
} {
  if (error instanceof GeminiServiceError) {
    return {
      statusCode: error.statusCode,
      transient: error.statusCode === 503 || error.statusCode === 429,
      upstreamStatus: error.upstreamStatus,
      message: error.message,
    };
  }

  const rawMessage = error instanceof Error ? error.message : String(error ?? 'Unknown AI error');
  let code: number | undefined =
    error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number'
      ? (error as { status: number }).status
      : undefined;
  let upstreamStatus: string | undefined;
  let extractedMessage = rawMessage;

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') code = inner.code;
      if (typeof inner.status === 'string') upstreamStatus = inner.status;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        extractedMessage = inner.message.trim();
      }
    } catch {
      // Keep original message when payload isn't JSON
    }
  }

  if (/GEMINI_API_KEY is not configured/i.test(extractedMessage)) {
    return { statusCode: 500, transient: false, message: extractedMessage };
  }

  if (
    code === 403 ||
    upstreamStatus === 'PERMISSION_DENIED' ||
    /API_KEY_INVALID|API key not valid|permission denied/i.test(extractedMessage)
  ) {
    return {
      statusCode: code === 403 ? 403 : 400,
      transient: false,
      upstreamStatus: upstreamStatus ?? 'PERMISSION_DENIED',
      message: 'Gemini API key is invalid or lacks permission. Please verify your API key in Settings > Secrets.',
    };
  }

  if (code === 404 || upstreamStatus === 'NOT_FOUND') {
    return {
      statusCode: 502,
      transient: false,
      upstreamStatus: 'NOT_FOUND',
      message: 'The configured Gemini model could not be reached (404). Please try again shortly.',
    };
  }

  if (code === 429 || upstreamStatus === 'RESOURCE_EXHAUSTED' || /quota|rate limit/i.test(extractedMessage)) {
    return {
      statusCode: 429,
      transient: true,
      upstreamStatus: upstreamStatus ?? 'RESOURCE_EXHAUSTED',
      message:
        'Gemini API quota or rate limit was temporarily exceeded (429). Please wait a few moments and try again, or check your API key tier in Settings > Secrets.',
    };
  }

  if (
    code === 503 ||
    code === 502 ||
    code === 504 ||
    code === 500 ||
    upstreamStatus === 'UNAVAILABLE' ||
    /high demand|temporarily unavailable|overloaded|ETIMEDOUT|ECONNRESET|fetch failed/i.test(extractedMessage)
  ) {
    return {
      statusCode: 503,
      transient: true,
      upstreamStatus: upstreamStatus ?? 'UNAVAILABLE',
      message:
        'The AI model is temporarily experiencing high demand. Automatic retries were attempted—please try again in a few moments.',
    };
  }

  return {
    statusCode: code && code >= 400 && code < 600 ? code : 500,
    transient: false,
    upstreamStatus,
    message: extractedMessage,
  };
}

export function getGeminiErrorHttpStatus(error: unknown): { statusCode: number; message: string } {
  const parsed = parseGeminiError(error);
  return { statusCode: parsed.statusCode, message: parsed.message };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: GenerateContentParameters
): Promise<GenerateContentResponse> {
  const primaryModel = params.model || 'gemini-4-hydrogen';
  const fallbackModel = primaryModel === 'gemini-4-hydrogen' ? 'gemini-3.1-flash-lite' : null;
  const attempts: Array<{ model: string; delayBeforeMs: number; stripThinking: boolean }> = [
    { model: primaryModel, delayBeforeMs: 0, stripThinking: false },
    { model: primaryModel, delayBeforeMs: 900, stripThinking: false },
    { model: primaryModel, delayBeforeMs: 1800, stripThinking: false },
  ];
  if (fallbackModel) {
    attempts.push({ model: fallbackModel, delayBeforeMs: 600, stripThinking: true });
    attempts.push({ model: fallbackModel, delayBeforeMs: 1400, stripThinking: true });
  }

  let lastParsed: ReturnType<typeof parseGeminiError> | null = null;

  for (const attempt of attempts) {
    if (attempt.delayBeforeMs > 0) {
      const jitter = Math.floor(Math.random() * 250);
      await sleep(attempt.delayBeforeMs + jitter);
    }

    const nextConfig =
      attempt.stripThinking && params.config && 'thinkingConfig' in params.config
        ? (() => {
            const { thinkingConfig: _removed, ...rest } = params.config;
            return rest;
          })()
        : params.config;

    try {
      return await ai.models.generateContent({
        ...params,
        model: attempt.model,
        config: nextConfig,
      });
    } catch (err) {
      lastParsed = parseGeminiError(err);
      if (!lastParsed.transient) {
        throw new GeminiServiceError(lastParsed.message, lastParsed.statusCode, lastParsed.upstreamStatus);
      }
    }
  }

  throw new GeminiServiceError(
    lastParsed?.message ?? 'The AI model is temporarily experiencing high demand. Please try again in a few moments.',
    lastParsed?.statusCode ?? 503,
    lastParsed?.upstreamStatus ?? 'UNAVAILABLE'
  );
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError('GEMINI_API_KEY is not configured. Please add your key in Settings > Secrets.', 500);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface GeneratedPostVariation {
  title: string;
  body: string;
  cta: string;
  hashtags: string;
  imagePrompt: string;
}

export async function generateNextdoorPosts(params: {
  profile: BusinessProfile;
  knowledgeBase?: BusinessKnowledgeBase | null;
  category: PostCategory;
  tone: ContentTone;
  neighbourhood: string;
  topicPrompt: string;
  includeContact: boolean;
  includeHashtags: boolean;
  variationCount: number;
  recentTitles: string[];
}): Promise<GeneratedPostVariation[]> {
  const ai = getClient();
  const count = Math.min(Math.max(params.variationCount, 1), 3);

  const systemInstruction = `You are a specialist local community marketing writer for ${params.profile.name} on Nextdoor in the UK.
Write exclusively in natural British English (e.g., neighbours, garden, colour, enquiries, quotation, kerb appeal, £).
Prioritise authentic, helpful, neighbourly value—never spammy or pushy advertising.
NEVER invent services, customer testimonials, client reviews, star ratings, prices, discounts, awards, or unconfirmed completed projects not present in the Business Knowledge Base.
Identify ${params.profile.name} honestly and naturally.
Avoid duplicating or closely paraphrasing these recent post titles: ${params.recentTitles.slice(0, 10).join(' | ') || 'None'}.`;

  const confirmedKbServices = params.knowledgeBase
    ? params.knowledgeBase.serviceGroups
        .filter((g) => g.confirmed)
        .flatMap((g) => g.items.filter((i) => i.confirmed).map((i) => `${g.category}: ${i.name}`))
    : [];
  const unconfirmedKbServices = params.knowledgeBase
    ? params.knowledgeBase.serviceGroups
        .flatMap((g) =>
          g.items
            .filter((i) => !g.confirmed || !i.confirmed)
            .map((i) => i.name)
        )
    : [];
  const servicesSummary =
    confirmedKbServices.length > 0
      ? confirmedKbServices.join('; ')
      : params.profile.services.map((s) => `${s.name} (${s.priceRange})`).join('; ');
  const verifiedTestimonialsSummary =
    params.knowledgeBase && params.knowledgeBase.testimonials.length > 0
      ? params.knowledgeBase.testimonials
          .map((t) => `"${t.quote}" — ${t.clientName} (${t.location})`)
          .join('\n')
      : 'NONE — DO NOT include any customer testimonials, quotes, or review claims.';

  const userPrompt = `Create ${count} distinct, original Nextdoor post variation(s) for:
Business Name: ${params.profile.name}
Category: ${params.profile.category}
Description: ${params.knowledgeBase?.overview || params.profile.description}
Confirmed Services ONLY: ${servicesSummary}
Unconfirmed / Prohibited Services (DO NOT mention or promote): ${unconfirmedKbServices.join(', ') || 'None'}
Verified Testimonials: ${verifiedTestimonialsSummary}
Opening Hours: ${params.profile.openingHours}
Contact Details: ${params.includeContact ? `${params.profile.phone}, ${params.profile.email}, ${params.profile.website}` : 'Do not include direct phone/email in the body'}
Target Neighbourhood: ${params.neighbourhood}
Post Category: ${params.category}
Tone: ${params.tone}
Topic / Specific Brief: ${params.topicPrompt || 'Seasonal helpful update relevant to local homeowners'}
Include Hashtags: ${params.includeHashtags ? 'Yes, 2–4 concise local British hashtags' : 'Leave hashtags empty string'}

Ensure each variation has a genuinely different angle, headline, and opening sentence.`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          variations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: 'Compelling Nextdoor post headline (max 90 chars)' },
                body: { type: Type.STRING, description: 'Full Nextdoor post copy in natural British English (2-3 concise paragraphs)' },
                cta: { type: Type.STRING, description: 'Helpful, low-pressure call to action' },
                hashtags: { type: Type.STRING, description: 'Space-separated local hashtags or empty string' },
                imagePrompt: { type: Type.STRING, description: 'Editorial photography prompt suitable for this post' },
              },
              required: ['title', 'body', 'cta', 'hashtags', 'imagePrompt'],
            },
          },
        },
        required: ['variations'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{"variations":[]}').trim()) as {
    variations?: GeneratedPostVariation[];
  };
  return parsed.variations ?? [];
}

export interface CommentEvaluationResult {
  appropriateToComment: boolean;
  relevanceScore: number;
  priority: 'High Priority' | 'Medium Priority' | 'Low Priority' | 'Not Relevant';
  opportunityType: string;
  commentText: string;
  complianceNotes: string;
  reasoning: string;
}

export async function evaluateDiscussionAndDraftComment(params: {
  profile: BusinessProfile;
  knowledgeBase?: BusinessKnowledgeBase | null;
  discussionTitle: string;
  discussionSnippet: string;
  neighbourhood: string;
  postcode: string;
  commentCategory: CommentCategory;
  recentComments: string[];
}): Promise<CommentEvaluationResult> {
  const ai = getClient();

  const confirmedKbServices = params.knowledgeBase
    ? params.knowledgeBase.serviceGroups
        .filter((g) => g.confirmed)
        .flatMap((g) => g.items.filter((i) => i.confirmed).map((i) => `${g.category}: ${i.name}`))
    : [];
  const unconfirmedKbServices = params.knowledgeBase
    ? params.knowledgeBase.serviceGroups
        .flatMap((g) => g.items.filter((i) => !g.confirmed || !i.confirmed).map((i) => i.name))
    : [];
  const servicesSummary =
    confirmedKbServices.length > 0
      ? confirmedKbServices.join('; ')
      : params.profile.services.map((s) => `${s.name} (${s.priceRange})`).join('; ');

  const systemInstruction = `You are a careful, policy-compliant Nextdoor Community Engagement Assistant exclusively for ${params.profile.name}.
Mandatory rules:
1. NEVER pretend to be a regular neighbour or satisfied customer. Always identify the business honestly by name (${params.profile.name}).
2. NEVER comment on sensitive, personal, lost-pet, crime, political, or unrelated discussions (set appropriateToComment: false and priority: "Not Relevant").
3. Promote ONLY confirmed services from the Knowledge Base (${servicesSummary}). NEVER mention disabled or unconfirmed services (${unconfirmedKbServices.join(', ') || 'None'}).
4. NEVER invent fixed £ prices, promotional discounts, awards, testimonials, or unverified claims. Invite residents to arrange an on-site consultation/survey via ${params.profile.website} or ${params.profile.phone}.
5. Be genuinely helpful first in natural, refined British English, distinct from recent comments: ${params.recentComments.slice(0, 8).join(' | ') || 'None'}.`;

  const prompt = `Evaluate this local Nextdoor thread for ${params.profile.name} (${params.profile.category}, serving ${params.profile.serviceAreas.join(', ')}):
Business Overview: ${params.knowledgeBase?.overview || params.profile.description}
Confirmed Services ONLY: ${servicesSummary}
Unconfirmed / Prohibited Services: ${unconfirmedKbServices.join(', ') || 'None'}
Consultation Info: ${params.knowledgeBase?.consultationInfo || 'Free initial garden design & landscaping consultation by appointment.'}
Contact: ${params.profile.phone}, ${params.profile.email}, ${params.profile.website}

Thread Title: ${params.discussionTitle}
Thread Content: ${params.discussionSnippet}
Location: ${params.neighbourhood} (${params.postcode})
Requested Comment Category: ${params.commentCategory}`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          appropriateToComment: { type: Type.BOOLEAN },
          relevanceScore: { type: Type.INTEGER, description: '0 to 100 relevance score' },
          priority: {
            type: Type.STRING,
            description: 'One of: High Priority, Medium Priority, Low Priority, Not Relevant',
          },
          opportunityType: {
            type: Type.STRING,
            description: 'One of: service_provider_search, recommendation_request, quotation_request, home_improvement_discussion, local_professional_search, business_question, community_alert',
          },
          commentText: { type: Type.STRING, description: 'Drafted British English comment or empty if inappropriate' },
          complianceNotes: { type: Type.STRING, description: 'Brief compliance and disclosure verification summary' },
          reasoning: { type: Type.STRING, description: 'Why this relevance score and priority were assigned' },
        },
        required: ['appropriateToComment', 'relevanceScore', 'priority', 'opportunityType', 'commentText', 'complianceNotes', 'reasoning'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as CommentEvaluationResult;
  return parsed;
}

export interface ReplyAnalysisResult {
  intent: 'service_question' | 'pricing_enquiry' | 'interested_customer' | 'negative_feedback' | 'general_chat';
  sentiment: 'positive' | 'neutral' | 'negative';
  shouldEscalate: boolean;
  isLeadOpportunity: boolean;
  requestedService: string;
  suggestedReply: string;
}

export async function analyseAndDraftReply(params: {
  profile: BusinessProfile;
  knowledgeBase?: BusinessKnowledgeBase | null;
  postTitle: string;
  authorName: string;
  neighbourhood: string;
  commentText: string;
}): Promise<ReplyAnalysisResult> {
  const ai = getClient();

  const confirmedKbServices = params.knowledgeBase
    ? params.knowledgeBase.serviceGroups
        .filter((g) => g.confirmed)
        .flatMap((g) => g.items.filter((i) => i.confirmed).map((i) => `${g.category}: ${i.name}`))
    : [];
  const unconfirmedKbServices = params.knowledgeBase
    ? params.knowledgeBase.serviceGroups
        .flatMap((g) => g.items.filter((i) => !g.confirmed || !i.confirmed).map((i) => i.name))
    : [];
  const servicesSummary =
    confirmedKbServices.length > 0
      ? confirmedKbServices.join('; ')
      : params.profile.services.map((s) => `${s.name}: ${s.priceRange}`).join('; ');

  const systemInstruction = `You are a dedicated customer reply assistant for ${params.profile.name} on Nextdoor.
Write in warm, polite British English.
Promote ONLY confirmed services (${servicesSummary}) and NEVER mention unconfirmed services (${unconfirmedKbServices.join(', ') || 'None'}).
Use ONLY the approved pricing and consultation information provided below—never invent fixed £ prices, discounts, awards, testimonials, or unverified claims; guide pricing enquiries towards a site survey or consultation via ${params.profile.website} or ${params.profile.phone}.
If the comment expresses dissatisfaction, a complaint, or negative feedback, set shouldEscalate: true and draft an empathetic, calm acknowledgement inviting the person to contact management directly.`;

  const prompt = `Business: ${params.profile.name}
Overview: ${params.knowledgeBase?.overview || params.profile.description}
Consultation & Survey Info: ${params.knowledgeBase?.consultationInfo || params.profile.pricingInfo}
Approved Pricing Info: ${params.profile.pricingInfo}
Confirmed Services: ${servicesSummary}
Contact: ${params.profile.phone}, ${params.profile.email}, ${params.profile.website}

Original Post Title: ${params.postTitle}
Resident Comment (${params.authorName} in ${params.neighbourhood}): "${params.commentText}"`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          intent: {
            type: Type.STRING,
            description: 'One of: service_question, pricing_enquiry, interested_customer, negative_feedback, general_chat',
          },
          sentiment: {
            type: Type.STRING,
            description: 'One of: positive, neutral, negative',
          },
          shouldEscalate: { type: Type.BOOLEAN },
          isLeadOpportunity: { type: Type.BOOLEAN },
          requestedService: { type: Type.STRING },
          suggestedReply: { type: Type.STRING },
        },
        required: ['intent', 'sentiment', 'shouldEscalate', 'isLeadOpportunity', 'requestedService', 'suggestedReply'],
      },
    },
  });

  return JSON.parse((response.text ?? '{}').trim()) as ReplyAnalysisResult;
}

export async function scoreDiscussionBatch(params: {
  profile: BusinessProfile;
  config: MonitoringConfig;
  discussions: Array<Pick<MonitoredDiscussion, 'id' | 'title' | 'snippet' | 'neighbourhood' | 'postcode'>>;
}): Promise<Array<{ id: string; relevanceScore: number; priority: string; opportunityType: string; matchedKeywords: string[]; reasoning: string }>> {
  const ai = getClient();
  const prompt = `Score these Nextdoor local discussions for ${params.profile.name} (${params.profile.category}).
Target cities: ${params.config.targetCities.join(', ')}
Postcodes: ${params.config.postcodes.join(', ')}
Discussion keywords: ${params.config.discussionKeywords.join(', ')}
Industry keywords: ${params.config.industryKeywords.join(', ')}

Discussions:
${params.discussions.map((d) => `[${d.id}] (${d.neighbourhood} ${d.postcode}) ${d.title} — ${d.snippet}`).join('\n')}`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            relevanceScore: { type: Type.INTEGER },
            priority: { type: Type.STRING },
            opportunityType: { type: Type.STRING },
            matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            reasoning: { type: Type.STRING },
          },
          required: ['id', 'relevanceScore', 'priority', 'opportunityType', 'matchedKeywords', 'reasoning'],
        },
      },
    },
  });

  return JSON.parse((response.text ?? '[]').trim());
}

export interface SurreyOakGeneratedVariation {
  title: string;
  body: string;
  cta: string;
  hashtags: string;
  variationType: SurreyOakVariationType;
  recommendedImageCategory: string;
  imagePrompt: string;
  qualityScore: number;
  brandCheckNotes: string;
}

export async function generateSurreyOakPosts(params: {
  profile: BusinessProfile;
  knowledgeBase: BusinessKnowledgeBase;
  serviceCategory: SurreyOakServiceCategory;
  specificService?: string;
  variationType: SurreyOakVariationType;
  targetLocation: string;
  topicBrief: string;
  includeWebsiteLink: boolean;
  variationCount: number;
  recentTitles: string[];
}): Promise<SurreyOakGeneratedVariation[]> {
  const ai = getClient();
  const count = Math.min(Math.max(params.variationCount, 1), 3);

  const selectedGroup = params.knowledgeBase.serviceGroups.find((g) => g.category === params.serviceCategory);
  const confirmedSubServices = (selectedGroup?.items ?? []).filter((i) => i.confirmed).map((i) => `${i.name}: ${i.description}`);
  if (!selectedGroup?.confirmed || confirmedSubServices.length === 0) {
    throw new Error(`No confirmed services are enabled under ${params.serviceCategory} in the Business Knowledge Base.`);
  }

  const allConfirmedNames = params.knowledgeBase.serviceGroups
    .filter((g) => g.confirmed)
    .flatMap((g) => g.items.filter((i) => i.confirmed).map((i) => `${g.category} -> ${i.name}`));

  const verifiedProjectsText =
    params.knowledgeBase.projects.length > 0
      ? params.knowledgeBase.projects.map((p) => `${p.title} (${p.location}, ${p.serviceCategory}): ${p.summary}`).join('\n')
      : 'No completed project summaries listed.';

  const systemInstruction = `You are the dedicated marketing writer for Surrey OAK Landscapes in Surrey, United Kingdom.
CRITICAL BRAND & ACCURACY RULES:
1. Write ONLY about Surrey OAK Landscapes and its confirmed landscaping/garden design services. NEVER write generic news, politics, personal stories, or unrelated community chatter.
2. Use natural, refined British English (e.g., garden, colour, kerb appeal, natural stone, enquiries, consultation).
3. Maintain a premium, knowledgeable, approachable voice. NO aggressive sales language, NO exaggerated claims ("best in the world", "guaranteed cheapest"), NO excessive emojis (max 0-1 subtle neutral emoji or none), NO keyword stuffing.
4. NEVER invent prices, discounts, awards, qualifications, customer testimonials, or unconfirmed completed projects.
5. Structure each post naturally with: engaging headline, relevant landscaping/gardening topic tailored to ${params.targetLocation}, practical homeowner insight or benefit, authentic link to Surrey OAK Landscapes, and a varied, low-pressure CTA.
6. Avoid repeating or paraphrasing these recent titles: ${params.recentTitles.slice(0, 12).join(' | ') || 'None'}.`;

  const userPrompt = `Generate ${count} distinct Nextdoor post variation(s) for Surrey OAK Landscapes:
Business: ${params.profile.name}
Address: ${params.knowledgeBase.address}
Phone: ${params.profile.phone} | Email: ${params.profile.email} | Website: ${params.profile.website}
Target Surrey Location: ${params.targetLocation}
Primary Service Category: ${params.serviceCategory}
Specific Service Focus: ${params.specificService || confirmedSubServices[0]}
Post Angle / Variation Type: ${params.variationType}
Topic / Custom Brief: ${params.topicBrief || `Genuinely useful local landscaping perspective for homeowners in ${params.targetLocation}`}
Include Website/Consultation Link: ${params.includeWebsiteLink ? `Yes (${params.profile.website})` : 'Optional — keep subtle'}

Confirmed Sub-Services in ${params.serviceCategory}:
${confirmedSubServices.join('\n')}

All Confirmed Surrey OAK Services:
${allConfirmedNames.join(', ')}

Verified Knowledge Base Projects (reference ONLY if relevant, do not fabricate others):
${verifiedProjectsText}

Website Overview:
${params.knowledgeBase.overview}

Consultation Info:
${params.knowledgeBase.consultationInfo}`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          variations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: 'Engaging Nextdoor headline in British English (max 90 chars)' },
                body: { type: Type.STRING, description: 'Well-structured post copy (2-3 paragraphs) with useful homeowner insight and natural Surrey OAK Landscapes mention' },
                cta: { type: Type.STRING, description: 'Varied, natural call to action (not identical across variations)' },
                hashtags: { type: Type.STRING, description: '0-3 subtle local hashtags e.g. #SurreyGardens #Camberley' },
                variationType: { type: Type.STRING, description: 'Angle of this variation' },
                recommendedImageCategory: {
                  type: Type.STRING,
                  description: 'Best matching category from: Garden transformations, Porcelain patios, Natural stone patios, Block-paved driveways, Garden design, Planting schemes, Specimen trees, Garden rooms, Pergolas, Swimming pools, Outdoor kitchens, Garden lighting, Garden maintenance',
                },
                imagePrompt: { type: Type.STRING, description: 'Realistic UK Surrey residential garden photo brief' },
                qualityScore: { type: Type.INTEGER, description: 'Self-assessed brand & editorial quality score 75-99' },
                brandCheckNotes: { type: Type.STRING, description: 'Brief factual & British English check confirmation' },
              },
              required: [
                'title',
                'body',
                'cta',
                'hashtags',
                'variationType',
                'recommendedImageCategory',
                'imagePrompt',
                'qualityScore',
                'brandCheckNotes',
              ],
            },
          },
        },
        required: ['variations'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{"variations":[]}').trim()) as {
    variations?: SurreyOakGeneratedVariation[];
  };
  return parsed.variations ?? [];
}

const UNSUPPORTED_EXTERNAL_SERVICES: Array<{ pattern: RegExp; label: string; allowedTokens: string[] }> = [
  { pattern: /\b(tree surgery|tree surgeon|tree felling|stump grinding|crown thinning|arborist)\b/i, label: 'Tree surgery / arboriculture', allowedTokens: ['tree surgery', 'tree surgeon', 'arborist', 'stump grinding', 'tree felling'] },
  { pattern: /\b(artificial grass|astro\s*turf|astroturf|synthetic lawn)\b/i, label: 'Artificial grass installation', allowedTokens: ['artificial grass', 'astroturf', 'astro turf', 'synthetic lawn'] },
  { pattern: /\b(tarmac(king)?|asphalt driveway)\b/i, label: 'Tarmac / asphalt surfacing', allowedTokens: ['tarmac', 'asphalt'] },
  { pattern: /\b(roofing|roof repairs?|loft conversion|extension build|conservatory|orangery|window fitting|double glazing)\b/i, label: 'Building / roofing / glazing works', allowedTokens: ['roofing', 'loft conversion', 'conservatory', 'orangery', 'double glazing'] },
  { pattern: /\b(gutter cleaning|fascia cleaning|roof moss removal)\b/i, label: 'Roof & gutter cleaning', allowedTokens: ['gutter cleaning', 'roof moss'] },
  { pattern: /\b(interior decorating|interior painting|kitchen fitting|bathroom refit|boiler|plumbing)\b/i, label: 'Interior building / plumbing trades', allowedTokens: ['interior decorating', 'kitchen fitting', 'bathroom refit', 'plumbing'] },
];

function tokeniseWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3)
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function validateSurreyOakPostContent(params: {
  title: string;
  body: string;
  cta: string;
  serviceCategory: string;
  specificService?: string;
  targetLocation: string;
  allowedLocations: string[];
  knowledgeBase: BusinessKnowledgeBase;
  existingPosts: Array<{ id: string; title: string; body: string; contentHash: string }>;
  currentPostId?: string;
  currentContentHash: string;
}): BrandValidationResult {
  const rejectionReasons: string[] = [];
  const hallucinatedServices: string[] = [];
  const hallucinatedTestimonials: string[] = [];
  const unverifiedClaims: string[] = [];

  const title = params.title.trim();
  const body = params.body.trim();
  const cta = params.cta.trim();
  const combined = `${title} ${body} ${cta}`.trim();
  const lower = combined.toLowerCase();

  // Build confirmed & unconfirmed service inventories from the live Knowledge Base
  const confirmedItems = params.knowledgeBase.serviceGroups.flatMap((g) =>
    g.confirmed ? g.items.filter((i) => i.confirmed).map((i) => ({ group: g.category, item: i })) : []
  );
  const unconfirmedItems = params.knowledgeBase.serviceGroups.flatMap((g) =>
    g.items
      .filter((i) => !g.confirmed || !i.confirmed)
      .map((i) => ({ group: g.category, item: i }))
  );
  const kbCorpusLower = [
    params.knowledgeBase.overview,
    params.knowledgeBase.consultationInfo,
    params.knowledgeBase.websiteSnapshotText,
    ...confirmedItems.map((c) => `${c.group} ${c.item.name} ${c.item.description}`),
    ...params.knowledgeBase.projects.map((p) => `${p.title} ${p.location} ${p.summary}`),
  ]
    .join(' ')
    .toLowerCase();

  const matchedKbServices = Array.from(
    new Set(
      confirmedItems
        .filter(({ group, item }) => {
          const nameLower = item.name.toLowerCase();
          return lower.includes(nameLower) || (params.serviceCategory && group.toLowerCase() === params.serviceCategory.toLowerCase() && lower.includes(group.toLowerCase()));
        })
        .map(({ item }) => item.name)
    )
  );

  // 1. Supported target location check
  if (
    params.targetLocation &&
    params.allowedLocations.length > 0 &&
    !params.allowedLocations.some((loc) => loc.toLowerCase() === params.targetLocation.trim().toLowerCase())
  ) {
    const msg = `Target location "${params.targetLocation}" is not in the configured Surrey service areas.`;
    rejectionReasons.push(msg);
    unverifiedClaims.push(msg);
  }

  // 2. Service category & specific sub-service confirmation check
  if (params.serviceCategory) {
    const matchedGroup = params.knowledgeBase.serviceGroups.find(
      (g) => g.category.toLowerCase() === params.serviceCategory.toLowerCase()
    );
    if (!matchedGroup || !matchedGroup.confirmed || matchedGroup.items.every((i) => !i.confirmed)) {
      const msg = `Service category "${params.serviceCategory}" has no confirmed offerings in the Business Knowledge Base.`;
      rejectionReasons.push(msg);
      hallucinatedServices.push(params.serviceCategory);
    }
  }

  if (params.specificService && params.specificService.trim()) {
    const specificLower = params.specificService.trim().toLowerCase();
    const isConfirmedSpecific = confirmedItems.some(({ item }) => item.name.toLowerCase() === specificLower);
    if (!isConfirmedSpecific) {
      const msg = `Specific service "${params.specificService}" is not confirmed in the Surrey OAK Knowledge Base.`;
      rejectionReasons.push(msg);
      hallucinatedServices.push(params.specificService.trim());
    }
  }

  // 3. Cross-reference against unconfirmed Knowledge Base services (e.g. confirmed: false)
  for (const { item } of unconfirmedItems) {
    const itemLower = item.name.toLowerCase();
    const escaped = itemLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(combined)) {
      hallucinatedServices.push(`${item.name} (disabled/unconfirmed in Knowledge Base)`);
      rejectionReasons.push(
        `References unconfirmed service "${item.name}" which is currently disabled in the Surrey OAK Knowledge Base.`
      );
    }
  }

  // 4. Cross-reference against common non-KB / fabricated external services
  for (const ext of UNSUPPORTED_EXTERNAL_SERVICES) {
    if (ext.pattern.test(combined)) {
      const explicitlySupportedInKb = ext.allowedTokens.some((tok) => kbCorpusLower.includes(tok));
      if (!explicitlySupportedInKb) {
        hallucinatedServices.push(ext.label);
        rejectionReasons.push(
          `Mentions "${ext.label}", which is not a confirmed service in the Surrey OAK Knowledge Base.`
        );
      }
    }
  }

  // 5. Cross-reference testimonials, client quotes & review claims against Knowledge Base testimonials
  const verifiedTestimonials = params.knowledgeBase.testimonials ?? [];
  const quoteMatches = [
    ...(combined.match(/"([^"]{18,})"/g) ?? []),
    ...(combined.match(/“([^”]{18,})”/g) ?? []),
  ];
  const reviewClaimPatterns = [
    /\b(5[- ]?star|five[- ]?star|rated\s+5\/5)\b/i,
    /\b(customer|client|homeowner)\s+(review|testimonial|feedback|quote)\b/i,
    /\btestimonial(s)?\b/i,
    /\b(checkatrade|trustpilot|which\?\s*trusted|google\s+reviews?)\b/i,
    /\b(as\s+(our|one)\s+(recent\s+)?(client|customer|homeowner)\s+said)\b/i,
    /\b(mr|mrs|ms|dr)\.?\s+[A-Z][a-z]{2,}\s+(said|told us|shared|wrote|from\s+[A-Z][a-z]+)\b/,
    /[—–-]\s*[A-Z][a-z]+(?:\s+[A-Z]\.?)?(?:,\s*[A-Z][a-z]+)?\s*$/m,
  ];
  const hasReviewPhrase = reviewClaimPatterns.some((rx) => rx.test(combined));

  if (quoteMatches.length > 0 || hasReviewPhrase) {
    if (verifiedTestimonials.length === 0) {
      const snippet = quoteMatches[0] ?? 'Customer testimonial / review claim';
      hallucinatedTestimonials.push(snippet);
      rejectionReasons.push(
        'Includes a customer quote, review, or testimonial claim, but zero verified testimonials exist in the Surrey OAK Knowledge Base.'
      );
    } else {
      const unmatchedQuotes = quoteMatches.filter((rawQuote) => {
        const cleanQuote = rawQuote.replace(/^["“]|["”]$/g, '').trim().toLowerCase();
        return !verifiedTestimonials.some((t) => {
          const verifiedLower = t.quote.trim().toLowerCase();
          return verifiedLower.includes(cleanQuote) || cleanQuote.includes(verifiedLower);
        });
      });
      const matchesAnyVerifiedTestimonial = verifiedTestimonials.some((t) => {
        const nameLower = t.clientName.trim().toLowerCase();
        const quoteLower = t.quote.trim().toLowerCase();
        return (nameLower && lower.includes(nameLower)) || (quoteLower && lower.includes(quoteLower.slice(0, 28)));
      });

      if (unmatchedQuotes.length > 0) {
        hallucinatedTestimonials.push(unmatchedQuotes[0]);
        rejectionReasons.push(
          `Quoted testimonial ${unmatchedQuotes[0]} does not match any verified testimonial in the Surrey OAK Knowledge Base.`
        );
      } else if (hasReviewPhrase && !matchesAnyVerifiedTestimonial) {
        hallucinatedTestimonials.push('Unverified client review or rating claim');
        rejectionReasons.push(
          'References a customer review or testimonial without matching a verified client record in the Surrey OAK Knowledge Base.'
        );
      }
    }
  }

  // 6. Unverified pricing, discounts, awards, and experience stats check
  if (/(£\s?\d+|\b\d+%\s*off\b|\bhalf price\b|\bguaranteed cheapest\b|\bfree upgrade\b)/i.test(combined)) {
    const msg = 'Includes unverified pricing or promotional discount claims not backed by the Knowledge Base.';
    unverifiedClaims.push(msg);
    rejectionReasons.push(msg);
  }
  const awardOrStatPatterns: Array<{ rx: RegExp; label: string }> = [
    { rx: /\b(award[- ]winning|rhs\s+chelsea|bali\s+award|national\s+award|best\s+in\s+surrey)\b/i, label: 'unverified award or accolade claim' },
    { rx: /\b(\d+\+?\s*years?\s+(of\s+)?experience|established\s+(in\s+)?\d{4}|over\s+\d+\s+(gardens|projects)\s+completed)\b/i, label: 'unverified company history or volume statistic' },
  ];
  for (const check of awardOrStatPatterns) {
    const match = combined.match(check.rx);
    if (match && !kbCorpusLower.includes(match[0].toLowerCase())) {
      unverifiedClaims.push(`${match[0]} (${check.label})`);
      rejectionReasons.push(`Contains ${check.label} ("${match[0]}") not found in the Knowledge Base.`);
    }
  }

  // 7. Aggressive hype / spam / excessive emojis / US spelling check
  const emojiMatches = combined.match(/[\u{1F300}-\u{1FAFF}]/gu) ?? [];
  if (emojiMatches.length > 3) {
    rejectionReasons.push('Post contains too many emojis for Surrey OAK Landscapes brand tone.');
  }
  if (/(buy now|act fast|limited time only|guaranteed #1|world-best|once in a lifetime)/i.test(lower)) {
    rejectionReasons.push('Post uses overly promotional sales language restricted by brand guidelines.');
  }
  if (/\b(backyard|sidewalk|faucet|customizable|neighborhood)\b/i.test(combined)) {
    rejectionReasons.push('Contains US English spelling; Surrey OAK posts must use natural British English.');
  }

  // 8. Duplicate & near-duplicate content history check
  const incomingTokens = tokeniseWords(`${title} ${body}`);
  const duplicateHit = params.existingPosts.find((p) => {
    if (p.id === params.currentPostId) return false;
    if (p.contentHash === params.currentContentHash) return true;
    if (p.title.trim().toLowerCase() === title.toLowerCase()) return true;
    const sim = jaccardSimilarity(incomingTokens, tokeniseWords(`${p.title} ${p.body}`));
    return sim >= 0.72;
  });
  const duplicateCheckPassed = !duplicateHit;
  if (duplicateHit) {
    rejectionReasons.push(`Duplicates or closely mirrors existing post "${duplicateHit.title}".`);
  }

  // 9. Basic Surrey OAK relevance check
  const landscapingKeywords = [
    'garden',
    'landscap',
    'patio',
    'porcelain',
    'sandstone',
    'yorkstone',
    'paving',
    'driveway',
    'plant',
    'tree',
    'border',
    'pergola',
    'outdoor',
    'pool',
    'lighting',
    'irrigation',
    'water feature',
    'hedge',
    'lawn',
    'surrey oak',
    'terrace',
  ];
  const hasLandscapingRelevance = landscapingKeywords.some((kw) => lower.includes(kw)) || matchedKbServices.length > 0;
  if (!hasLandscapingRelevance) {
    rejectionReasons.push('Content does not clearly relate to Surrey OAK Landscapes garden design or landscaping services.');
  }

  let score = 95;
  score -= rejectionReasons.length * 18;
  if (body.length < 120) score -= 8;
  if (!lower.includes('surrey oak')) score -= 4;
  if (matchedKbServices.length > 0) score += 2;
  score = Math.max(15, Math.min(98, score));

  const passed = rejectionReasons.length === 0 && score >= 70;
  if (rejectionReasons.length === 0 && score < 70) {
    rejectionReasons.push(`Quality score (${score}/100) is below the minimum threshold (70/100) for approval.`);
  }

  return {
    passed,
    qualityScore: score,
    duplicateCheckPassed,
    rejectionReasons,
    hallucinatedServices,
    hallucinatedTestimonials,
    unverifiedClaims,
    matchedKbServices,
    kbCrossReferenceChecked: true,
    notes: passed
      ? `Passed Surrey OAK Knowledge Base cross-reference, British English, non-duplication, and verified service checks (${score}/100).`
      : rejectionReasons.join(' '),
  };
}

export async function verifySurreyOakPostWithAi(params: {
  title: string;
  body: string;
  cta: string;
  knowledgeBase: BusinessKnowledgeBase;
  profile: BusinessProfile;
}): Promise<{
  passed: boolean;
  hallucinatedServices: string[];
  hallucinatedTestimonials: string[];
  unverifiedClaims: string[];
  summary: string;
}> {
  const ai = getClient();

  const confirmedServices = params.knowledgeBase.serviceGroups
    .filter((g) => g.confirmed)
    .flatMap((g) => g.items.filter((i) => i.confirmed).map((i) => `${g.category}: ${i.name}`));

  const unconfirmedServices = params.knowledgeBase.serviceGroups
    .flatMap((g) => g.items.filter((i) => !g.confirmed || !i.confirmed).map((i) => `${g.category}: ${i.name}`));

  const verifiedTestimonials =
    params.knowledgeBase.testimonials.length > 0
      ? params.knowledgeBase.testimonials
          .map((t) => `${t.clientName} (${t.location}): "${t.quote}"`)
          .join('\n')
      : 'NONE (Zero verified testimonials exist in the Knowledge Base)';

  const verifiedProjects =
    params.knowledgeBase.projects.length > 0
      ? params.knowledgeBase.projects.map((p) => `${p.title} (${p.location}): ${p.summary}`).join('\n')
      : 'None listed.';

  const prompt = `Audit this draft Nextdoor post strictly against the Surrey OAK Landscapes Knowledge Base.

KNOWLEDGE BASE FACTS:
Business: ${params.profile.name} (${params.knowledgeBase.address}, ${params.profile.phone}, ${params.profile.website})
Overview: ${params.knowledgeBase.overview}
Service Areas: ${params.profile.serviceAreas.join(', ')}
Confirmed Services: ${confirmedServices.join('; ')}
Disabled / Unconfirmed Services (MUST NOT be promoted): ${unconfirmedServices.join('; ') || 'None'}
Verified Projects: ${verifiedProjects}
Verified Testimonials:
${verifiedTestimonials}

DRAFT POST TO AUDIT:
Title: ${params.title}
Body: ${params.body}
CTA: ${params.cta}

Check ONLY for factual violations:
1. hallucinatedServices: Any service promoted or claimed in the draft that is NOT in Confirmed Services (or matches Disabled/Unconfirmed Services). Generic homeowner gardening tips (e.g. explaining frost, drainage, seasonal soil care) are fine as long as the business isn't falsely claiming an unoffered service.
2. hallucinatedTestimonials: Any customer quote, client review, named client praise, or star-rating claim NOT verbatim/clearly matched in Verified Testimonials.
3. unverifiedClaims: Any invented £ prices, discounts, awards, certifications, years-in-business numbers, or fabricated completed project claims.
Set passed = true ONLY when hallucinatedServices, hallucinatedTestimonials, and unverifiedClaims are all empty.`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are a strict factual compliance auditor for Surrey OAK Landscapes. Output concise JSON identifying only concrete factual violations against the provided Knowledge Base.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          passed: { type: Type.BOOLEAN },
          hallucinatedServices: { type: Type.ARRAY, items: { type: Type.STRING } },
          hallucinatedTestimonials: { type: Type.ARRAY, items: { type: Type.STRING } },
          unverifiedClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
          summary: { type: Type.STRING },
        },
        required: ['passed', 'hallucinatedServices', 'hallucinatedTestimonials', 'unverifiedClaims', 'summary'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    passed?: boolean;
    hallucinatedServices?: string[];
    hallucinatedTestimonials?: string[];
    unverifiedClaims?: string[];
    summary?: string;
  };

  const hServices = parsed.hallucinatedServices ?? [];
  const hTestimonials = parsed.hallucinatedTestimonials ?? [];
  const uClaims = parsed.unverifiedClaims ?? [];
  const passed = Boolean(parsed.passed) && hServices.length === 0 && hTestimonials.length === 0 && uClaims.length === 0;

  return {
    passed,
    hallucinatedServices: hServices,
    hallucinatedTestimonials: hTestimonials,
    unverifiedClaims: uClaims,
    summary: parsed.summary?.trim() || (passed ? 'AI Knowledge Base verification passed.' : 'Unverified claims detected against Knowledge Base.'),
  };
}

export async function extractKnowledgeBaseFromWebsite(params: {
  websiteUrl: string;
  extractedText: string;
  currentKb: BusinessKnowledgeBase;
}): Promise<{
  overview: string;
  consultationInfo: string;
  blogArticles: Array<{ id: string; title: string; url: string; summary: string }>;
  discoveredServiceHints: string[];
}> {
  const ai = getClient();
  const prompt = `Analyse the following fetched text from the official Surrey OAK Landscapes website (${params.websiteUrl}).
Extract ONLY facts explicitly stated in the text. NEVER invent prices, customer reviews, awards, qualifications, or services not supported by the text.

Fetched Website Text:
${params.extractedText.slice(0, 12000)}`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are a careful factual business analyst extracting structured website knowledge in British English. Only report verified information present in the provided text.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          overview: { type: Type.STRING, description: 'Factual 2-3 sentence summary of Surrey OAK Landscapes from the website text' },
          consultationInfo: { type: Type.STRING, description: 'Factual consultation and contact summary based strictly on the website' },
          discoveredServiceHints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Confirmed landscaping/garden services mentioned on the website',
          },
          articleTitles: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                summary: { type: Type.STRING },
              },
              required: ['title', 'summary'],
            },
          },
        },
        required: ['overview', 'consultationInfo', 'discoveredServiceHints', 'articleTitles'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    overview?: string;
    consultationInfo?: string;
    discoveredServiceHints?: string[];
    articleTitles?: Array<{ title: string; summary: string }>;
  };

  return {
    overview: parsed.overview?.trim() || params.currentKb.overview,
    consultationInfo: parsed.consultationInfo?.trim() || params.currentKb.consultationInfo,
    discoveredServiceHints: parsed.discoveredServiceHints ?? [],
    blogArticles:
      parsed.articleTitles && parsed.articleTitles.length > 0
        ? parsed.articleTitles.map((a, idx) => ({
            id: `art-sync-${idx + 1}`,
            title: a.title,
            url: params.websiteUrl,
            summary: a.summary,
          }))
        : params.currentKb.blogArticles,
  };
}

