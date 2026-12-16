import type { ParsedSubjectBlock } from './domain';

const ENDPOINT = '/api/parse-syllabus';

/** Organiza o texto do edital com o Workers AI (POST /api/parse-syllabus). */
export async function parseSyllabusWithAi(
  rawText: string,
  fetcher: typeof fetch = fetch,
): Promise<ParsedSubjectBlock[]> {
  const res = await fetcher(ENDPOINT, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: rawText }),
  });

  if (res.status === 404) {
    throw new Error(
      'Importação com IA indisponível neste servidor local. Use a organização automática local ou rode `npm run cf:dev`.',
    );
  }

  const payload = (await res.json().catch(() => ({}))) as {
    subjects?: ParsedSubjectBlock[];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(
      payload.error || `Erro ao organizar com IA (HTTP ${res.status}).`,
    );
  }

  if (!Array.isArray(payload.subjects) || payload.subjects.length === 0) {
    throw new Error('A IA não retornou disciplinas válidas.');
  }

  return payload.subjects;
}
