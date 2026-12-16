// Gera migrations/0002_seed_editais.sql a partir de src/lib/preset-editais.ts.
// Uso: node --experimental-strip-types scripts/generate-seed.ts
// IDs determinísticos + INSERT OR IGNORE: pode ser aplicado mais de uma vez.
import { writeFileSync } from 'node:fs';
import { PRESET_EDITAIS } from '../src/lib/preset-editais.ts';

const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);
const lines: string[] = [
  '-- Gerado por scripts/generate-seed.ts a partir de src/lib/preset-editais.ts. Não edite à mão.',
  '-- Pré-carga dos editais pré-carregados (idempotente).',
];

for (const exam of PRESET_EDITAIS) {
  const examId = `seed-${exam.key}`;
  lines.push(
    `INSERT OR IGNORE INTO exams (id, name, organization, exam_date, is_active) VALUES (${q(examId)}, ${q(exam.name)}, ${q(exam.organization)}, ${q(exam.examDate)}, 1);`,
  );
  exam.subjects.forEach((subject, si) => {
    const subjectId = `${examId}-s${si}`;
    lines.push(
      `INSERT OR IGNORE INTO subjects (id, exam_id, name, sort_order) VALUES (${q(subjectId)}, ${q(examId)}, ${q(subject.name)}, ${si});`,
    );
    subject.topics.forEach((topic, ti) => {
      const topicId = `${subjectId}-t${ti}`;
      lines.push(
        `INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order) VALUES (${q(topicId)}, ${q(subjectId)}, NULL, ${q(topic.title)}, ${ti});`,
      );
      topic.subtopics.forEach((sub, ui) => {
        lines.push(
          `INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order) VALUES (${q(`${topicId}-u${ui}`)}, ${q(subjectId)}, ${q(topicId)}, ${q(sub)}, ${ui});`,
        );
      });
    });
  });
}

writeFileSync(new URL('../migrations/0002_seed_editais.sql', import.meta.url), `${lines.join('\n')}\n`);
console.log(`Seed gerado com ${lines.length - 2} comandos.`);
