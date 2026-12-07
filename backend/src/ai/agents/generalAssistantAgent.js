import { buildGeneralAssistantSystemPrompt } from '../prompts/systemPrompts.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';

/**
 * Operational Phase 1 General EcoTrack AI Assistant Agent.
 * Uses the centralized server-side Gemini client and validates the returned
 * JSON output before returning it to the orchestrator.
 */
export function createGeneralAssistantAgent({ geminiClient, registry }) {
  async function execute({ user, prompt, routingDecision }) {
    const operationalAgents = registry.listOperationalAgents();
    const plannedAgents = registry.listPlannedAgents();

    const baseSystemInstruction = buildGeneralAssistantSystemPrompt({
      userRole: user.role,
      operationalAgents,
      plannedAgents,
    });

    const plannedNoticeContext = routingDecision?.requestedPlannedAgent
      ? `\n\nROUTING CONTEXT FOR THIS REQUEST:\nThe user selected or asked about "${routingDecision.requestedPlannedAgent.name}" (${routingDecision.requestedPlannedAgent.id}), which is currently registered in EcoTrack as PLANNED for Phase ${routingDecision.requestedPlannedAgent.phase}. Clearly state in your answer that "${routingDecision.requestedPlannedAgent.name}" is currently a PLANNED agent (scheduled for Phase ${routingDecision.requestedPlannedAgent.phase}) and is not yet executing automated domain logic, then explain how EcoTrack currently handles this workflow and what the agent will do when activated.`
      : '';

    const { rawText, model } = await geminiClient.generateStructuredResponse({
      prompt,
      systemInstruction: `${baseSystemInstruction}${plannedNoticeContext}`,
    });

    const validatedOutput = validateAndNormalizeAgentResponse(rawText);

    return {
      output: validatedOutput,
      model,
    };
  }

  return {
    execute,
  };
}
