import type { ParsedSubjectBlock } from '../src/lib/domain';
import { HttpError } from './http';

export const DEFAULT_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const MAX_CHARS = 45_000;

const SYSTEM_PROMPT = `Você é um extrator rigoroso de editais de concursos públicos brasileiros.
Receba um conteúdo programático bruto (copiado de PDF, site de banca ou texto corrido) e organize em:
- subjects: lista de disciplinas.
- topics: lista de assuntos principais de cada disciplina.
- subtopics: lista de subtópicos pertencentes a um assunto (use [] quando não houver subtópicos explícitos).

Regras:
1. Preserve fielmente os termos jurídicos, leis e nomes técnicos do texto original sem inventar conteúdo.
2. Remova números de ordenação soltos no início (ex.: "1.", "1.1", "-", "*"), mantendo referências reais como "Lei nº 8.112/1990" ou "Art. 5º".
3. Ignore cabeçalhos de bloco genéricos vazios como "CONHECIMENTOS BÁSICOS" ou "CONHECIMENTOS ESPECÍFICOS" quando houver disciplinas reais logo abaixo.
4. Junte frases quebradas por quebras de linha de PDF.
Responda somente com o JSON pedido.`;

const SCHEMA = {
  type: 'object',
  properties: {
    subjects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          topics: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                subtopics: { type: 'array', items: { type: 'string' } },
              },
              required: ['title', 'subtopics'],
            },
          },
        },
        required: ['name', 'topics'],
      },
    },
  },
  required: ['subjects'],
};

/** Interface mínima do binding de Workers AI usada aqui. */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export function sanitizeSubjects(raw: unknown): ParsedSubjectBlock[] {
  if (!raw || typeof raw !== 'object') return [];
  const subjects = (raw as { subjects?: unknown }).subjects;
  if (!Array.isArray(subjects)) return [];
  const result: ParsedSubjectBlock[] = [];
  for (const s of subjects) {
    if (!s || typeof s !== 'object') continue;
    const rec = s as { name?: unknown; topics?: unknown };
    const name = String(rec.name ?? '').trim();
    if (!name || !Array.isArray(rec.topics)) continue;
    const topics = rec.topics
      .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
      .map((t) => ({
        title: String(t.title ?? '').trim(),
        subtopics: Array.isArray(t.subtopics)
          ? t.subtopics.map((x) => String(x ?? '').trim()).filter(Boolean)
          : [],
      }))
      .filter((t) => t.title);
    if (topics.length > 0) result.push({ name, topics });
  }
  return result;
}

export async function parseSyllabusWithWorkersAi(
  ai: AiBinding,
  text: string,
  model = DEFAULT_AI_MODEL,
): Promise<ParsedSubjectBlock[]> {
  const trimmed = text.trim();
  if (!trimmed) throw new HttpError(400, 'Informe o texto do edital.');
  if (trimmed.length > MAX_CHARS) {
    throw new HttpError(400, 'Texto muito longo (máximo de 45.000 caracteres por envio).');
  }

  let output: unknown;
  try {
    output = await ai.run(model, {
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: trimmed },
      ],
      response_format: { type: 'json_schema', json_schema: SCHEMA },
      temperature: 0.1,
      max_tokens: 8192,
    });
  } catch (err) {
    throw new HttpError(
      502,
      `Falha no Workers AI: ${err instanceof Error ? err.message.slice(0, 200) : 'erro desconhecido'}`,
    );
  }

  // Em modo JSON o Workers AI pode devolver `response` já como objeto ou como texto.
  const response = (output as { response?: unknown })?.response ?? output;
  let parsed: unknown = response;
  if (typeof response === 'string') {
    try {
      parsed = JSON.parse(response);
    } catch {
      throw new HttpError(502, 'A IA não devolveu um JSON válido. Tente novamente ou use a organização automática local.');
    }
  }

  const subjects = sanitizeSubjects(parsed);
  if (subjects.length === 0) {
    throw new HttpError(422, 'Não foi possível identificar disciplinas e assuntos no texto.');
  }
  return subjects;
}
