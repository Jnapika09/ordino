import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface OperationalInsightResponse {
  summary: string;
  bottlenecks: string[];
  recommendations: string[];
  noShowGuidance: string;
}

export async function generateOperationalInsights(metricsPayload: {
  businessName: string;
  category: string;
  totalAppointments: number;
  completedCount: number;
  cancelledCount: number;
  noShowRate: number;
  averageWaitMinutes: number;
  walkInCount: number;
  recoveredSlots: number;
  peakHours: { hour: string; count: number }[];
}): Promise<OperationalInsightResponse> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const prompt = `Analyze the following real operational metrics for ${metricsPayload.businessName} (${metricsPayload.category}) and provide concise, actionable scheduling recommendations:
${JSON.stringify(metricsPayload, null, 2)}

Rules:
- Base every observation strictly on the provided numbers.
- Do not fabricate external benchmarks or claim guaranteed predictive accuracy.
- Keep recommendations practical for clinic/salon/service desk managers.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction:
      'You are an operations analyst for a queue and appointment management platform. Be factual, concise, and avoid buzzwords.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '2-sentence operational summary grounded in the metrics.' },
          bottlenecks: {
            type: 'array',
            items: { type: 'string' },
            description: 'Up to 3 concrete bottlenecks observed.',
          },
          recommendations: {
            type: 'array',
            items: { type: 'string' },
            description: 'Up to 3 practical scheduling or staffing recommendations.',
          },
          noShowGuidance: {
            type: 'string',
            description: 'Brief guidance on reducing no-shows and improving waitlist slot recovery.',
          },
        },
        required: ['summary', 'bottlenecks', 'recommendations', 'noShowGuidance'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return JSON.parse(text) as OperationalInsightResponse;
}
