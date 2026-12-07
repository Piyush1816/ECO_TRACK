import { Type } from '@google/genai';
import { AGENT_IDS } from '../agentRegistry.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';
import { defaultIntelligenceContextProvider } from '../context/intelligenceContextProvider.js';

export const INTELLIGENCE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Executive operational intelligence briefing grounded strictly in real PostgreSQL analytics across Collection, Logistics, Recycling, EPR Compliance, and Predictive Intelligence. Explicitly state the empirical confidence level and any data limitations.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 concise bullet points summarizing key operational metrics, bottlenecks, and recommendations.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant executive follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Advisory reminder that predictive insights are derived from empirical platform records with explicit sample-size bounds and that all operational actions require Administrator review.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
};

export function createIntelligenceAgent({
  geminiClient,
  intelligenceContextProvider = defaultIntelligenceContextProvider,
} = {}) {
  async function execute({
    user,
    prompt = '',
    dateFrom = null,
    dateTo = null,
    serviceArea = null,
  }) {
    const provided = await intelligenceContextProvider.resolveIntelligenceContext({
      user,
      dateFrom,
      dateTo,
      serviceArea,
    });

    const intelligenceReport = provided?.analytics || null;

    const systemInstruction = `You are the EcoTrack Intelligence Agent (${AGENT_IDS.INTELLIGENCE_AGENT}).
Your role is to synthesize platform-wide operational analytics and predictive intelligence for Administrators across Collection, Live Logistics, Recycling mass balance, and EPR Credit compliance.

NON-NEGOTIABLE RULES:
1. Cite ONLY exact figures present in PLATFORM_INTELLIGENCE_REPORT.
2. Never fabricate historical volume, regulatory citations, or predictions not grounded in the dataset.
3. Explicitly state the confidence level (${intelligenceReport?.predictiveIntelligence?.confidenceLevel || 'LOW_SAMPLE_SIZE_EXPLORATORY'}) and data limitations.
4. Highlight actionable capacity, dispatch, verification, and EPR compliance recommendations.
5. Return valid JSON matching the required schema (answer, keyPoints, suggestedFollowUps, disclaimer).`;

    const structuredPrompt = `ADMINISTRATOR QUESTION:
${prompt || 'Provide a comprehensive operational intelligence and predictive summary across collection, logistics, recycling, and EPR compliance.'}

PLATFORM_INTELLIGENCE_REPORT:
${JSON.stringify(intelligenceReport, null, 2)}`;

    const rawResult = await geminiClient.generateStructuredResponse({
      prompt: structuredPrompt,
      systemInstruction,
      responseSchema: INTELLIGENCE_RESPONSE_SCHEMA,
    });

    const normalized = validateAndNormalizeAgentResponse(
      rawResult.rawText ?? rawResult.text
    );

    return {
      output: normalized,
      response: normalized,
      intelligenceReport: {
        advisoryOnly: true,
        mutationPerformed: false,
        ...intelligenceReport,
      },
      model: rawResult.model,
      latencyMs: rawResult.latencyMs,
    };
  }

  return {
    id: AGENT_IDS.INTELLIGENCE_AGENT,
    execute,
  };
}
