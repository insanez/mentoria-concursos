// @vitest-environment node
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeTaskStats,
  currentWeek,
  disciplineHistory,
  formatMinutes,
  interleaveTasks,
  isTaskComplete,
  mixOf,
  sessionMinutes,
  summarizeWeek,
  revisitedTaskIds,
  studentSeesTask,
} from '../src/lib/plan-calc';
import type { PlanDetail, PlanImportResult, PlanOverview, PlanSession, PlanTask } from '../src/lib/plan-types';
import type { PlanStudy } from '../src/lib/rank';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { BUNDLED_PLANS, importPlanTemplates, type PlanFile } from './plans';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://mentoria.example.com';
let env: AppEnv;
let db: ReturnType<typeof createTestDb>;
let mentor: string;
let student: string;

async function call(path: string, body?: unknown, cookie?: string) {
  const res = await handleApi(
    new Request(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, data: (await res.json()) as Record<string, unknown>, setCookie: res.headers.get('Set-Cookie') };
}

async function loginAs(email: string, password: string) {
  const res = await call('/api/auth/login', { email, password });
  expect(res.status).toBe(200);
  return res.setCookie!.split(';')[0];
}

async function rpc<T = unknown>(cookie: string, method: string, ...args: unknown[]) {
  const res = await call('/api/rpc', { method, args }, cookie);
  return { status: res.status, result: res.data.result as T, error: res.data.error as string | undefined };
}

async function ok<T = unknown>(cookie: string, method: string, ...args: unknown[]): Promise<T> {
  const res = await rpc<T>(cookie, method, ...args);
  if (res.status !== 200) throw new Error(`${method}: ${res.status} ${res.error}`);
  return res.result;
}

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Aluno', 'aluno@x.com', await hashPassword('1234'));
  insert.run('aluno-2', 'student', 'Outro', 'outro@x.com', await hashPassword('1234'));
  mentor = await loginAs('mentor@x.com', 'senha-mentor');
  student = await loginAs('aluno@x.com', '1234');
});

const count = (table: string) => Number((db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);

const CADERNO = JSON.stringify([{ title: 'Caderno', url: 'https://example.com/caderno' }]);

/** Tira o caderno do bloco da tarefa em todas as metas (blocos iguais dividem os cadernos). */
function semCaderno(taskId: string) {
  db.raw
    .prepare("UPDATE plan_tasks SET links = '[]' WHERE block_id = (SELECT block_id FROM plan_tasks WHERE id = ?)")
    .run(taskId);
}

/** Atribui o plano; por padrão já libera todas as metas e blocos (como o mentor faria). */
async function assign(templateId = 'pcpe-agente-2027', studentId = 'aluno-1', { release = true } = {}) {
  await ok(mentor, 'importPlanTemplates');
  const a = await ok<{ id: string }>(mentor, 'assignPlan', studentId, templateId);
  if (release) {
    db.raw.prepare('UPDATE plan_weeks SET released = 1 WHERE assignment_id = ?').run(a.id);
    db.raw.prepare('UPDATE plan_tasks SET released = 1 WHERE assignment_id = ?').run(a.id);
  }
  // O mentor põe os cadernos (o aluno só vê tarefa com caderno).
  db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE assignment_id = ?').run(CADERNO, a.id);
  return ok<PlanDetail>(mentor, 'getPlan', a.id);
}

/** Os modelos como estavam até a migração 0023, já com o edital inteiro por meta: Legislação do PMAL em 5 blocos. */
const OLD_LAWS = [
  'Estatuto dos Policiais Militares de Alagoas (Lei 5.346/1992) e Lei Orgânica Nacional das Polícias Militares (Lei 14.751/2023).',
  'Regulamento Disciplinar da PMAL (Decreto 37.042/1996) e Código Penal, Títulos I a III (aplicação da lei penal, crime e imputabilidade).',
  'Crimes Hediondos (Leis 8.072/1990 e 8.930/1994), Tortura (Lei 9.455/1997), Organizações Criminosas (Lei 12.850/2013) e Racismo (Lei 7.716/1989).',
  'Lei de Drogas (Lei 11.343/2006), Estatuto do Desarmamento (Lei 10.826/2003), Maria da Penha (Lei 11.340/2006) e Crimes Ambientais (Lei 9.605/1998).',
  'Código de Trânsito (Lei 9.503/1997), ECA (Lei 8.069/1990), Abuso de Autoridade (Lei 13.869/2019), Prisão Temporária (Lei 7.960/1989) e Juizados Especiais (Leis 9.099/1995 e 10.259/2001).',
];
function plansUntil0024(): PlanFile {
  const file = structuredClone(BUNDLED_PLANS);
  const p = file.plans.find((x) => x.id === 'pmal-soldado-2027')!;
  const LAW = 'pmal-soldado-2027:legislacao-pmal';
  const CONST = 'pmal-soldado-2027:constitucional';
  const law = p.disciplines.find((d) => d.id === LAW)!;
  law.blocks = OLD_LAWS.map((topic, i) => ({ id: `${LAW}:b0${i + 1}`, order: i + 1, topic }));
  law.weeklyQuestionTarget = 220;
  p.disciplines.find((d) => d.id === CONST)!.weeklyQuestionTarget = 40;
  const ids = new Set(law.blocks.map((b) => b.id));
  for (const w of p.weeks) {
    w.tasks = w.tasks.filter((t) => t.disciplineId !== LAW || ids.has(t.blockId));
    for (const t of w.tasks) {
      if (t.disciplineId === LAW) t.questionTarget = 44;
      if (t.disciplineId === CONST) t.questionTarget = 10;
    }
  }
  return file;
}

/** Os modelos como estavam até a migração 0025: Legislação Especial do PPPE com 7 blocos agrupados, um por meta. */
const PPPE_LAW = 'pppe-policial-penal-2027:legislacao-especial';
const OLD_PPPE_LAWS = [
  'Lei de Drogas e Abuso de Autoridade.',
  'Tortura, Crimes Hediondos e Racismo.',
  'ECA, Estatuto da Pessoa Idosa e Estatuto da Juventude.',
  'Desarmamento, Crimes Ambientais e Crimes de Trânsito.',
  'Maria da Penha, Investigação Criminal, Juizados Especiais e Crimes Eleitorais.',
  'Lavagem de Dinheiro, Organizações Criminosas e Interceptação Telefônica.',
  'Lei 15.358/2026 — marco legal de combate ao crime organizado.',
];
function plansUntil0026(): PlanFile {
  const file = structuredClone(BUNDLED_PLANS);
  const p = file.plans.find((x) => x.id === 'pppe-policial-penal-2027')!;
  p.disciplines.find((d) => d.id === PPPE_LAW)!.blocks = OLD_PPPE_LAWS.map((topic, i) => ({
    id: `${PPPE_LAW}:b0${i + 1}`,
    order: i + 1,
    topic,
  }));
  for (const w of p.weeks) {
    w.tasks = w.tasks.filter((t) => t.disciplineId !== PPPE_LAW || !/:b\d+$/.test(t.id));
    const t = w.tasks.find((x) => x.disciplineId === PPPE_LAW)!;
    t.blockId = `${PPPE_LAW}:b0${((w.number - 1) % 7) + 1}`;
    t.questionTarget = 120;
  }
  return file;
}

/**
 * Os modelos como estavam até a migração 0023: no PMAL, um bloco por matéria em cada meta
 * (na meta 5, dois de Administrativo). Depois disso cada meta passou a ter o edital inteiro.
 */
function plansUntil0023(): PlanFile {
  const file = plansUntil0024();
  const p = file.plans.find((x) => x.id === 'pmal-soldado-2027')!;
  for (const w of p.weeks) {
    w.tasks = w.tasks.filter((t) => !/:b\d+$/.test(t.id));
    for (const t of w.tasks) {
      const d = p.disciplines.find((x) => x.id === t.disciplineId)!;
      const own = w.tasks.filter((x) => x.disciplineId === d.id).length;
      t.questionTarget = d.weeklyQuestionTarget / own;
      t.cycle = Math.floor((w.number - 1) / d.blocks.length) + 1;
    }
  }
  return file;
}

const PCPE_RLM = 'pcpe-agente-2027:rlm';
/** Bloco antigo de Raciocínio Lógico → texto antigo e os assuntos que ele juntava. */
const PCPE_RLM_GROUPS: Record<string, { topic: string; codes: string[] }> = {
  b01: { topic: 'Conjuntos numéricos, operações com conjuntos e medidas.', codes: ['b01', 'b07', 'b08'] },
  b02: { topic: 'Razão, proporção, divisão proporcional, porcentagem e regra de três.', codes: ['b02', 'b09', 'b10', 'b11'] },
  b03: { topic: 'Equações, inequações, sistemas lineares, funções, gráficos, PA e PG.', codes: ['b03', 'b12', 'b13', 'b14'] },
  b04: { topic: 'Argumentação, proposições e tabelas-verdade.', codes: ['b04', 'b15', 'b16'] },
  b05: { topic: 'Equivalências, negações, leis de De Morgan, diagramas e lógica de primeira ordem.', codes: ['b05', 'b17', 'b18', 'b19'] },
  b06: { topic: 'Contagem, probabilidade e problemas aritméticos, geométricos e matriciais.', codes: ['b06', 'b20', 'b21', 'b22', 'b23'] },
};
/** Os modelos como estavam até a migração 0046: Raciocínio Lógico do PCPE em 6 blocos agrupados. */
function plansUntil0047(): PlanFile {
  const file = structuredClone(BUNDLED_PLANS);
  const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
  const old = Object.entries(PCPE_RLM_GROUPS).map(([code, g], i) => ({ id: `${PCPE_RLM}:${code}`, order: i + 1, topic: g.topic }));
  p.disciplines.find((d) => d.id === PCPE_RLM)!.blocks = old;
  for (const w of p.weeks) {
    w.tasks = w.tasks.filter((t) => t.disciplineId !== PCPE_RLM || old.some((b) => b.id === t.blockId));
    w.tasks.find((t) => t.disciplineId === PCPE_RLM)!.questionTarget = 120;
  }
  return file;
}

const PCPE_PENAL = 'pcpe-agente-2027:penal';
const PCPE_STATE = 'pcpe-agente-2027:legislacao-estadual';
/** Bloco antigo → texto antigo e as leis que ele juntava. */
const PCPE_GROUPS: Record<string, { topic: string; laws: string[] }> = {
  [`${PCPE_PENAL}:b05`]: { topic: 'Hediondos, racismo, tortura e abuso de autoridade.', laws: ['b05', 'b09', 'b10', 'b11'] },
  [`${PCPE_PENAL}:b06`]: { topic: 'ECA, organizações criminosas e crimes de trânsito.', laws: ['b06', 'b12', 'b13'] },
  [`${PCPE_PENAL}:b07`]: { topic: 'Maria da Penha, Drogas e Henry Borel.', laws: ['b07', 'b14', 'b15'] },
  [`${PCPE_PENAL}:b08`]: { topic: 'Crimes ambientais, Desarmamento e Estatuto da Juventude.', laws: ['b08', 'b16', 'b17'] },
  [`${PCPE_STATE}:b06`]: { topic: 'LC 137/2008 e LC 317/2015.', laws: ['b06', 'b07'] },
};
/** Os modelos como estavam até a migração 0043: Português do PCPE em 6 blocos, um por meta. */
const PCPE_PT = 'pcpe-agente-2027:portugues';
const OLD_PCPE_PT = [
  'Interpretação, compreensão, gêneros, tipologia e ortografia.',
  'Classes de palavras, tempos verbais e coesão textual.',
  'Sintaxe, coordenação e subordinação.',
  'Pontuação e concordância.',
  'Regência, crase e colocação pronominal.',
  'Semântica, reescrita e correspondência oficial.',
];
function plansUntil0044(): PlanFile {
  const file = plansUntil0047();
  const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
  p.disciplines.find((d) => d.id === PCPE_PT)!.blocks = OLD_PCPE_PT.map((topic, i) => ({ id: `${PCPE_PT}:b0${i + 1}`, order: i + 1, topic }));
  for (const w of p.weeks) {
    const t = w.tasks.find((x) => x.disciplineId === PCPE_PT)!;
    t.blockId = `${PCPE_PT}:b0${((w.number - 1) % 6) + 1}`;
    t.cycle = Math.floor((w.number - 1) / 6) + 1;
  }
  return file;
}

/** Os modelos como estavam até a migração 0042. */
function plansUntil0043(): PlanFile {
  const file = plansUntil0044();
  const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
  const added = new Set(Object.entries(PCPE_GROUPS).flatMap(([id, g]) => g.laws.slice(1).map((c) => id.replace(/b\d+$/, c))));
  for (const d of p.disciplines.filter((x) => x.id === PCPE_PENAL || x.id === PCPE_STATE)) {
    d.blocks = d.blocks
      .filter((b) => !added.has(b.id))
      .map((b, i) => ({ ...b, order: i + 1, topic: PCPE_GROUPS[b.id]?.topic ?? b.topic }));
  }
  for (const w of p.weeks) {
    w.tasks = w.tasks.filter((t) => !added.has(t.blockId));
    for (const t of w.tasks) if (PCPE_GROUPS[t.blockId]) t.questionTarget = t.disciplineId === PCPE_PENAL ? 100 : 90;
  }
  return file;
}

/** Os modelos como estavam até a migração 0038: Processo Penal do PCPE com Provas em dois blocos (b02 e b03). */
const PROC = 'pcpe-agente-2027:processo-penal';
const PROVAS = [
  'Provas, perícias, corpo de delito, interrogatório e confissão.',
  'Ofendido, testemunhas, reconhecimento, acareação, documentos, indícios e busca e apreensão.',
];
function plansUntil0039(): PlanFile {
  const file = plansUntil0043();
  const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
  const d = p.disciplines.find((x) => x.id === PROC)!;
  const at = d.blocks.findIndex((b) => b.id === `${PROC}:b02`);
  d.blocks = [
    ...d.blocks.slice(0, at),
    { ...d.blocks[at], topic: PROVAS[0] },
    { id: `${PROC}:b03`, order: 0, topic: PROVAS[1] },
    ...d.blocks.slice(at + 1),
  ].map((b, i) => ({ ...b, order: i + 1 }));
  for (const w of p.weeks) {
    const t = w.tasks.find((x) => x.disciplineId === PROC)!;
    t.blockId = d.blocks[(w.number - 1) % 8].id;
    t.cycle = Math.floor((w.number - 1) / 8) + 1;
  }
  return file;
}

/** Bloco (posição) de uma disciplina numa meta. */
function blockAt(detail: PlanDetail, discipline: string, week: number) {
  const w = detail.weeks.find((x) => x.number === week)!;
  const task = detail.tasks.find(
    (t) => t.week_id === w.id && t.kind === 'base' && t.discipline_name === discipline,
  );
  expect(task, `${discipline} na meta ${week}`).toBeTruthy();
  const block = detail.blocks.find((b) => b.id === task!.block_id)!;
  return { position: block.position, cycle: task!.cycle };
}

describe('importação dos modelos', () => {
  it('importa 4 planos, 41 metas, 710 tarefas e 41 redações, sem duplicar ao repetir', async () => {
    const first = await ok<PlanImportResult>(mentor, 'importPlanTemplates');
    expect(first).toMatchObject({ templates: 4, weeks: 41, tasks: 710, essays: 41, updated: 0 });
    expect(first.inserted).toBeGreaterThan(0);
    const again = await ok<PlanImportResult>(mentor, 'importPlanTemplates');
    expect(again).toMatchObject({ templates: 4, weeks: 41, tasks: 710, essays: 41, inserted: 0, updated: 0 });

    const overview = await ok<PlanOverview>(mentor, 'planOverview');
    const byId = Object.fromEntries(overview.templates.map((t) => [t.id, t]));
    expect(byId['pcpe-agente-2027']).toMatchObject({
      name: 'PCPE 2027 — Agente e Escrivão',
      weeks: 12,
      disciplines: 11,
      total_question_target: 13680,
    });
    expect(byId['pppe-policial-penal-2027']).toMatchObject({ weeks: 14, disciplines: 11, total_question_target: 14700 });
    expect(byId['pmpe-soldado-2027']).toMatchObject({ weeks: 10, disciplines: 6, total_question_target: 10500 });
    expect(byId['pmal-soldado-2027']).toMatchObject({
      name: 'PMAL 2027 — Soldado',
      weeks: 5,
      disciplines: 11,
      total_question_target: 5250,
    });
  });

  it('cada meta soma a meta semanal do plano e todas as disciplinas aparecem em todas as metas', () => {
    for (const plan of BUNDLED_PLANS.plans) {
      // 1.050 por semana; o PCPE (Agente e Escrivão) soma +90 de Arquivologia, só do Escrivão.
      expect(plan.weeklyQuestionTarget).toBe(plan.id === 'pcpe-agente-2027' ? 1140 : 1050);
      expect(plan.weeks.reduce((s, w) => s + w.questionTarget, 0)).toBe(plan.totalQuestionTarget);
      for (const w of plan.weeks) {
        expect(w.questionTarget).toBe(plan.weeklyQuestionTarget);
        expect(w.tasks.reduce((s, t) => s + t.questionTarget, 0)).toBe(w.questionTarget);
        expect(new Set(w.tasks.map((t) => t.disciplineId)).size).toBe(plan.disciplines.length);
      }
    }
  });

  it('só o mentor importa e atribui', async () => {
    expect((await rpc(student, 'importPlanTemplates')).status).toBe(403);
    await ok(mentor, 'importPlanTemplates');
    expect((await rpc(student, 'assignPlan', 'aluno-1', 'pcpe-agente-2027')).status).toBe(403);
    expect((await rpc(student, 'planOverview')).result).toMatchObject({ templates: [], assignments: [] });
  });
});

describe('sequência de blocos', () => {
  it('PCPE: Estatística e Constitucional voltam ao bloco 1 na meta 5; Penal na meta 9', async () => {
    const d = await assign('pcpe-agente-2027');
    expect(d.weeks).toHaveLength(12);
    expect(blockAt(d, 'Estatística', 5)).toEqual({ position: 1, cycle: 2 });
    expect(blockAt(d, 'Direito Constitucional', 5)).toEqual({ position: 1, cycle: 2 });
    expect(blockAt(d, 'Direito Penal e Legislação Especial', 9)).toEqual({ position: 1, cycle: 2 });
    expect(blockAt(d, 'Direito Penal e Legislação Especial', 8).position).toBe(15); // Crimes Ambientais, 1ª das 3 leis da meta
    const last = d.weeks.find((w) => w.number === 12)!;
    expect(d.tasks.filter((t) => t.week_id === last.id && t.kind === 'base')).toHaveLength(16); // LC 137 e LC 317 e 5 assuntos de Raciocínio Lógico na mesma meta
  });

  it('PCPE: Arquivologia (Escrivão) tem os 5 blocos em sequência e volta ao bloco 1 na meta 6', async () => {
    const d = await assign('pcpe-agente-2027');
    const arq = 'Arquivologia (Escrivão)';
    expect(d.blocks.filter((b) => b.discipline_name === arq)).toHaveLength(5);
    expect([1, 2, 3, 4, 5].map((n) => blockAt(d, arq, n))).toEqual(
      [1, 2, 3, 4, 5].map((position) => ({ position, cycle: 1 })),
    );
    expect(blockAt(d, arq, 6)).toEqual({ position: 1, cycle: 2 });
    expect(blockAt(d, arq, 12)).toEqual({ position: 2, cycle: 3 });
    expect(d.disciplines.find((x) => x.discipline_name === arq)).toMatchObject({ weekly_target: 90, per_block: 90 });
  });

  it('PPPE: Ética volta ao bloco 1 na meta 4; Legislação Estadual na meta 6', async () => {
    const d = await assign('pppe-policial-penal-2027');
    expect(d.weeks).toHaveLength(14);
    expect(blockAt(d, 'Ética no Serviço Público', 4)).toEqual({ position: 1, cycle: 2 });
    expect(blockAt(d, 'Legislação Estadual', 6)).toEqual({ position: 1, cycle: 2 });
    const last = d.weeks.find((w) => w.number === 14)!;
    expect(d.tasks.filter((t) => t.week_id === last.id && t.kind === 'base')).toHaveLength(11);
  });

  it('PMAL: cada uma das 5 metas tem o edital inteiro (todos os blocos de todas as matérias)', async () => {
    const d = await assign('pmal-soldado-2027');
    expect(d.weeks).toHaveLength(5);
    for (const w of d.weeks) {
      const tasks = d.tasks.filter((t) => t.week_id === w.id && t.kind === 'base');
      expect(tasks).toHaveLength(59);
      expect(new Set(tasks.map((t) => t.block_id))).toEqual(new Set(d.blocks.map((b) => b.id)));
      expect(new Set(tasks.map((t) => t.cycle))).toEqual(new Set([w.number]));
      for (const v of d.disciplines) {
        const own = tasks.filter((t) => t.discipline_id === v.discipline_id);
        expect(own.reduce((sum, t) => sum + t.question_target, 0)).toBe(v.weekly_target);
        // Dentro da matéria, os blocos seguem a ordem do edital.
        const order = own.map((t) => d.blocks.find((b) => b.id === t.block_id)!.position);
        expect(order).toEqual(order.map((_, i) => i + 1));
      }
    }
    // Português é um bloco único com todo o edital.
    expect(d.blocks.filter((b) => b.discipline_name === 'Língua Portuguesa')).toHaveLength(1);
  });

  it('PMAL: salvar "Questões por bloco" sem mudar nada mantém o edital inteiro em cada meta', async () => {
    const d = await assign('pmal-soldado-2027');
    const key = (x: PlanDetail) =>
      x.tasks.map((t) => [x.weeks.find((w) => w.id === t.week_id)!.number, t.block_id, t.cycle, t.question_target].join('|')).sort();
    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1 });
    expect(key(await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id))).toEqual(key(d));
  });

  it('bate com a fórmula bloco = i % n e volta = floor(i / n) + 1', async () => {
    const d = await assign('pppe-policial-penal-2027');
    const blocksPerDiscipline = new Map<string, number>();
    for (const b of d.blocks) blocksPerDiscipline.set(b.discipline_id, (blocksPerDiscipline.get(b.discipline_id) ?? 0) + 1);
    for (const t of d.tasks) {
      if (t.discipline_id === 'pppe-policial-penal-2027:legislacao-especial') continue; // uma lei por bloco (teste próprio)
      const week = d.weeks.find((w) => w.id === t.week_id)!;
      const n = blocksPerDiscipline.get(t.discipline_id!)!;
      const i = week.number - 1;
      const block = d.blocks.find((b) => b.id === t.block_id)!;
      expect(block.position).toBe((i % n) + 1);
      expect(t.cycle).toBe(Math.floor(i / n) + 1);
    }
  });

  it('PPPE: Legislação Especial tem um bloco por lei a partir da meta 2, com 120 questões por meta', async () => {
    const d = await assign('pppe-policial-penal-2027');
    const laws = (week: number) => {
      const w = d.weeks.find((x) => x.number === week)!;
      return d.tasks
        .filter((t) => t.week_id === w.id && t.discipline_name === 'Legislação Especial')
        .sort((a, b) => a.position - b.position)
        .map((t) => ({ topic: d.blocks.find((b) => b.id === t.block_id)!.topic, q: t.question_target, cycle: t.cycle }));
    };
    expect(laws(1)).toEqual([{ topic: 'Lei de Drogas e Abuso de Autoridade.', q: 120, cycle: 1 }]);
    expect(laws(2).map((x) => x.topic)).toEqual([
      'Tortura (Lei 9.455/1997).',
      'Crimes Hediondos (Lei 8.072/1990).',
      'Racismo (Lei 7.716/1989).',
    ]);
    expect(laws(5).map((x) => x.q)).toEqual([30, 30, 30, 30]);
    expect(laws(8)).toEqual([
      { topic: 'Lei de Drogas (Lei 11.343/2006).', q: 60, cycle: 2 },
      { topic: 'Abuso de Autoridade (Lei 13.869/2019).', q: 60, cycle: 2 },
    ]);
    for (const w of d.weeks) expect(laws(w.number).reduce((s, x) => s + x.q, 0)).toBe(120);
  });
});

describe('atribuição', () => {
  it('cria instância independente e manda a anterior para o histórico', async () => {
    const first = await assign('pcpe-agente-2027');
    const task = first.tasks[0];
    await ok(mentor, 'updatePlanTask', task.id, { question_target: 10 });

    const second = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pppe-policial-penal-2027');
    const overview = await ok<PlanOverview>(mentor, 'planOverview', 'aluno-1');
    expect(overview.assignments.map((a) => [a.id, a.status])).toEqual(
      expect.arrayContaining([[first.assignment.id, 'archived'], [second.id, 'active']]),
    );
    // O ajuste ficou só na instância antiga; o modelo não mudou.
    const old = await ok<PlanDetail>(mentor, 'getPlan', first.assignment.id);
    expect(old.tasks.find((t) => t.id === task.id)!.question_target).toBe(10);
    const fresh = await assign('pcpe-agente-2027', 'aluno-2');
    expect(fresh.tasks.find((t) => t.template_task_id === task.template_task_id)!.question_target).toBe(task.question_target);
  });

  it('reimportar não apaga progresso nem ajustes do mentor', async () => {
    const d = await assign();
    const block = d.blocks.find((b) => b.topic === 'Lei 6.123/1968.')!;
    await ok(mentor, 'updatePlanBlock', block.id, { article_range: 'arts. 1 a 60' });
    await ok(student, 'createPlanSession', { task_id: d.tasks[0].id, correct: 5, wrong: 1 });
    await ok(mentor, 'importPlanTemplates');
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.blocks.find((b) => b.id === block.id)!.article_range).toBe('arts. 1 a 60');
    expect(after.sessions).toHaveLength(1);
    expect(count('plan_tasks')).toBe(178);
  });

  it('marca as sessões lançadas pelo mentor em nome do aluno', async () => {
    const d = await assign();
    await ok(student, 'createPlanSession', { task_id: d.tasks[0].id, correct: 5, wrong: 1 });
    await ok(mentor, 'createPlanSession', { task_id: d.tasks[0].id, correct: 3, wrong: 0 });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.sessions.map((s) => s.logged_by_mentor)).toEqual([0, 1]);
  });

  it('sessão guarda o tempo que o aluno levou (opcional)', async () => {
    const d = await assign();
    await ok(student, 'createPlanSession', { task_id: d.tasks[0].id, correct: 5, wrong: 1, duration_minutes: 95 });
    await ok(student, 'createPlanSession', { task_id: d.tasks[0].id, correct: 2, wrong: 0 });
    expect((await rpc(student, 'createPlanSession', { task_id: d.tasks[0].id, correct: 1, wrong: 0, duration_minutes: 2000 })).status).toBe(400);
    const after = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(after.sessions.map((s) => s.duration_minutes)).toEqual([95, null]);
    expect(sessionMinutes(after.sessions)).toBe(95);
    expect(formatMinutes(95)).toBe('1h 35min');
  });

  it('fila móvel: o aluno vê 3 blocos abertos e concluir um libera o próximo', async () => {
    const d = await assign();
    // Na ordem em que o aluno vê a meta.
    const week1 = interleaveTasks(d.tasks.filter((t) => t.week_id === d.weeks[0].id && t.kind === 'base'), undefined, mixOf(d));
    const seen = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    const mine = (id: string) => seen.tasks.find((t) => t.id === id)!;
    expect(week1.slice(0, 3).every((t) => !mine(t.id).locked)).toBe(true);
    expect(mine(week1[3].id).locked).toBe(true);
    expect(mine(week1[3].id).links).toEqual([]);
    const blocked = await rpc(student, 'createPlanSession', { task_id: week1[3].id, correct: 1, wrong: 0 });
    expect(blocked.status).toBe(403);

    const first = week1[0];
    await ok(student, 'createPlanSession', { task_id: first.id, correct: first.question_target, wrong: 0 });
    const after = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(after.tasks.find((t) => t.id === week1[3].id)!.locked).toBeFalsy();
    expect(after.tasks.find((t) => t.id === week1[4].id)!.locked).toBe(true);
  });

  it('fila móvel no sorteio com limite: registrar sessão conclui o bloco e abre o próximo; a meta seguinte abre com todos concluídos', async () => {
    const d = await assign('pppe-policial-penal-2027');
    await ok(mentor, 'setPlanMix', d.assignment.id, 'shuffle', false);
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 5);
    const view = async () => {
      const p = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
      const base = p.tasks.filter((t) => t.week_id === d.weeks[0].id && t.kind === 'base');
      return { p, base, open: base.filter((t) => !t.locked), locked: base.filter((t) => t.locked) };
    };
    const start = await view();
    expect(start.open).toHaveLength(5);
    const total = start.base.length;
    expect(total).toBeGreaterThan(8);

    // Três blocos com o volume atingido e um pela metade.
    const reached = start.open.slice(0, 3);
    for (const t of reached) {
      await ok(student, 'createPlanSession', { task_id: t.id, correct: t.question_target, wrong: 0 });
    }
    const half = start.open[3];
    await ok(student, 'createPlanSession', { task_id: half.id, correct: 1, wrong: 0 });

    const after = await view();
    // Os 4 com sessão (até o pela metade) estão concluídos e não ocupam mais vaga: outros 4 entraram.
    expect(after.open).toHaveLength(9);
    expect(after.locked).toHaveLength(total - 9);
    const afterStats = computeTaskStats(after.p.tasks, after.p.sessions);
    expect(after.base.filter((t) => isTaskComplete(t, afterStats.get(t.id))).map((t) => t.id).sort()).toEqual(
      [...reached, half].map((t) => t.id).sort(),
    );
    // O que entrou aceita sessão.
    const entered = after.open.find((t) => !start.open.some((x) => x.id === t.id))!;
    expect(entered.links.length).toBeGreaterThan(0);
    const extra = { task_id: entered.id, correct: 1, wrong: 0 };
    expect((await rpc(student, 'createPlanSession', extra)).status).toBe(200);

    // Meta seguinte: abre quando todos os blocos têm sessão.
    expect(after.p.weeks.map((w) => w.number)).toEqual([1]);
    for (let left = (await view()).base; left.length > 0; ) {
      const { open, p } = await view();
      const stats = computeTaskStats(p.tasks, p.sessions);
      left = open.filter((t) => (stats.get(t.id)?.done ?? 0) < t.question_target);
      for (const t of left) {
        await ok(student, 'createPlanSession', { task_id: t.id, correct: t.question_target, wrong: 0 });
      }
    }
    const full = await view();
    expect(full.locked).toHaveLength(0);
    expect(full.p.weeks.map((w) => w.number)).toEqual([1, 2]);
  });

  it('fila móvel: só o mentor muda o número e 0 libera tudo', async () => {
    const d = await assign();
    expect((await rpc(student, 'setPlanOpenBlocks', d.assignment.id, 0)).status).toBe(403);
    expect((await rpc(mentor, 'setPlanOpenBlocks', d.assignment.id, 21)).status).toBe(400);
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 0);
    const seen = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(seen.assignment.open_blocks).toBe(0);
    expect(seen.tasks.some((t) => t.locked)).toBe(false);
  });

  it('aluno vê só o próprio plano', async () => {
    const other = await assign('pcpe-agente-2027', 'aluno-2');
    expect((await rpc(student, 'getPlan', other.assignment.id)).status).toBe(404);
    expect((await rpc(student, 'createPlanSession', { task_id: other.tasks[0].id, correct: 1, wrong: 0 })).status).toBe(404);
    const mine = await assign('pcpe-agente-2027', 'aluno-1');
    expect((await rpc(student, 'getPlan', mine.assignment.id)).status).toBe(200);
    expect((await rpc(student, 'updatePlanTask', mine.tasks[0].id, { question_target: 1 })).status).toBe(403);
    expect((await rpc(student, 'createManualTask', { week_id: mine.weeks[0].id, kind: 'review', title: 'x', question_target: 10 })).status).toBe(403);
  });
});

describe('sessões e conclusão', () => {
  it('valida números, soma resolvidas = acertos + erros + branco e persiste', async () => {
    const d = await assign();
    const task = d.tasks[0];
    expect((await rpc(student, 'createPlanSession', { task_id: task.id, correct: -1, wrong: 0 })).status).toBe(400);
    expect((await rpc(student, 'createPlanSession', { task_id: task.id, correct: 1.5, wrong: 0 })).status).toBe(400);
    expect((await rpc(student, 'createPlanSession', { task_id: task.id, correct: 0, wrong: 0 })).status).toBe(400);
    const s = await ok<{ resolved: number }>(student, 'createPlanSession', { task_id: task.id, correct: 30, wrong: 15, blank: 5 });
    expect(s.resolved).toBe(50);
    const reloaded = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(reloaded.sessions).toHaveLength(1);
  });

  it('conclui sozinha com a primeira sessão, mesmo abaixo da meta de questões; apagar a sessão desfaz', async () => {
    const d = await assign();
    const task = d.tasks.find((t) => t.question_target === 150)!;
    const complete = async () => {
      const p = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
      const st = computeTaskStats(p.tasks, p.sessions).get(task.id);
      return { complete: isTaskComplete(p.tasks.find((x) => x.id === task.id)!, st), on: st?.completedOn ?? null };
    };
    expect(await complete()).toEqual({ complete: false, on: null });
    const s1 = await ok<{ id: string; session_date: string }>(student, 'createPlanSession', { task_id: task.id, correct: 80, wrong: 20 });
    expect(await complete()).toEqual({ complete: true, on: s1.session_date });
    // A confirmação não existe mais.
    expect((await rpc(student, 'setTaskCorrection', task.id, false)).status).toBe(400);

    await ok(student, 'deletePlanSession', s1.id);
    expect(await complete()).toEqual({ complete: false, on: null });
  });

  it('aluno e mentor corrigem uma sessão registrada; outro aluno não', async () => {
    const d = await assign();
    const task = d.tasks[0];
    const s1 = await ok<{ id: string; created_at: string }>(student, 'createPlanSession', { task_id: task.id, correct: 5, wrong: 1, duration_minutes: 30 });
    const edited = await ok<PlanSession>(student, 'updatePlanSession', s1.id, {
      correct: 18, wrong: 2, blank: 1, session_date: '2026-12-10', duration_minutes: 75, notes: 'corrigido',
    });
    expect(edited).toMatchObject({ id: s1.id, task_id: task.id, correct: 18, wrong: 2, blank: 1, resolved: 21,
      session_date: '2026-12-10', duration_minutes: 75, notes: 'corrigido', logged_by_mentor: 0, created_at: s1.created_at });
    await ok(mentor, 'updatePlanSession', s1.id, { correct: 10, wrong: 0 });
    const after = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(after.sessions).toHaveLength(1);
    expect(after.sessions[0]).toMatchObject({ resolved: 10, blank: 0, duration_minutes: null, logged_by_mentor: 0 });
    expect((await rpc(student, 'updatePlanSession', s1.id, { correct: 0, wrong: 0 })).status).toBe(400);
    expect((await rpc(student, 'updatePlanSession', 'nao-existe', { correct: 1, wrong: 0 })).status).toBe(404);
    const outro = await loginAs('outro@x.com', '1234');
    expect((await rpc(outro, 'updatePlanSession', s1.id, { correct: 99, wrong: 0 })).status).toBe(404);
    db.raw.prepare('UPDATE plan_sessions SET from_question_bank = 1 WHERE id = ?').run(s1.id);
    expect((await rpc(student, 'updatePlanSession', s1.id, { correct: 3, wrong: 0 })).status).toBe(400);
  });

  it('plano no histórico não aceita novos registros do aluno', async () => {
    const d = await assign('pcpe-agente-2027');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pppe-policial-penal-2027');
    expect((await rpc(student, 'createPlanSession', { task_id: d.tasks[0].id, correct: 1, wrong: 0 })).status).toBe(409);
    expect((await rpc(student, 'getPlan', d.assignment.id)).status).toBe(200);
  });

  it('redação semanal é registrada à parte das questões', async () => {
    const d = await assign();
    await ok(student, 'setEssaySubmitted', d.weeks[0].id, true, 'Enviada por e-mail');
    const after = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(after.weeks[0].essay_submitted_at).not.toBeNull();
    expect(after.weeks[0].essay_notes).toBe('Enviada por e-mail');
    expect(after.sessions).toHaveLength(0);
  });

  it('todo tema dos modelos do Cebraspe tem 3 perguntas, e o plano do aluno as recebe', async () => {
    const cebraspe = BUNDLED_PLANS.plans.filter((p) => p.officialNoticePage?.includes('cebraspe'));
    expect(cebraspe.map((p) => p.id).sort()).toEqual(['pcpe-agente-2027', 'pmal-soldado-2027', 'pppe-policial-penal-2027']);
    for (const w of cebraspe.flatMap((p) => p.weeks)) {
      expect(new Set(w.essay?.questions).size, w.id).toBe(3);
    }
    const d = await assign('pmal-soldado-2027');
    const seen = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(seen.weeks[0].essay_questions).toEqual(cebraspe.find((p) => p.id === 'pmal-soldado-2027')!.weeks[0].essay!.questions);
  });

  it('mentor edita as perguntas; trocar só o tema não deixa as antigas', async () => {
    const d = await assign();
    const w = d.weeks[0];
    const read = async () => (await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id)).weeks[0];
    await ok(mentor, 'updatePlanWeek', w.id, { end_date: w.end_date });
    expect((await read()).essay_questions).toEqual(w.essay_questions);
    await ok(mentor, 'updatePlanWeek', w.id, { essay_topic: 'Outro tema', essay_questions: [' a ', '', 'c'] });
    expect(await read()).toMatchObject({ essay_topic: 'Outro tema', essay_questions: ['a', 'c'] });
    await ok(mentor, 'updatePlanWeek', w.id, { essay_topic: 'Mais um' });
    expect((await read()).essay_questions).toEqual([]);
    expect((await rpc(mentor, 'updatePlanWeek', w.id, { essay_questions: ['1', '2', '3', '4'] })).status).toBe(400);
    expect((await rpc(student, 'updatePlanWeek', w.id, { essay_questions: [] })).status).toBe(403);
  });

  it('migration 0050 preenche os planos ativos sem mexer em redação entregue ou com tema trocado', async () => {
    const d = await assign('pcpe-agente-2027');
    const expected = d.weeks.map((w) => w.essay_questions);
    await ok(mentor, 'updatePlanWeek', d.weeks[1].id, { essay_topic: 'Tema do mentor' });
    await ok(student, 'setEssaySubmitted', d.weeks[0].id, true);
    // Volta ao estado de antes da 0050.
    db.raw.exec('ALTER TABLE plan_weeks DROP COLUMN essay_questions; ALTER TABLE plan_template_weeks DROP COLUMN essay_questions;');
    db.raw.exec(readFileSync(new URL('../migrations/0050_redacao_tres_perguntas.sql', import.meta.url), 'utf8'));
    const after = (await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id)).weeks.map((w) => w.essay_questions);
    expect(after).toEqual([[], [], ...expected.slice(2)]);
    // Modelo igual ao arquivo: importar de novo não muda nada.
    expect(await importPlanTemplates(db)).toMatchObject({ inserted: 0, updated: 0 });
  });
});

describe('revisões e complementos manuais', () => {
  it('só o mentor cria; não avançam blocos; substituta conta uma vez na tarefa-base', async () => {
    const d = await assign();
    const week = d.weeks[0];
    const base = d.tasks.find((t) => t.week_id === week.id && t.question_target === 150)!;
    const before = d.tasks.filter((t) => t.kind === 'base').map((t) => [t.id, t.block_id, t.cycle]);

    const review = await ok<PlanTask>(mentor, 'createManualTask', { week_id: week.id, kind: 'review', title: 'Revisão de crase', question_target: 30 });
    const sub = await ok<PlanTask>(mentor, 'createManualTask', { week_id: week.id, kind: 'extra', title: 'Caderno alternativo', question_target: 50, replaces_task_id: base.id });
    await ok(student, 'createPlanSession', { task_id: review.id, correct: 20, wrong: 10 });
    await ok(student, 'createPlanSession', { task_id: sub.id, correct: 40, wrong: 10 });
    await ok(student, 'createPlanSession', { task_id: base.id, correct: 90, wrong: 10 });

    const now = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    const full = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(full.tasks.filter((t) => t.kind === 'base').map((t) => [t.id, t.block_id, t.cycle])).toEqual(before);
    const stats = computeTaskStats(now.tasks, now.sessions);
    expect(stats.get(base.id)!.done).toBe(150);
    const summary = summarizeWeek(week, now.tasks, stats);
    expect(summary.manualDone).toBe(30); // só a revisão; a substituta já contou na base
    expect(summary.resolved).toBe(180); // 150 da base + 30 da revisão, sem duplicar

    // A base atingiu o volume com a ajuda da substituta: concluída.
    expect(isTaskComplete(base, stats.get(base.id))).toBe(true);
    // Atividade com sessões não pode ser apagada.
    expect((await rpc(mentor, 'deleteManualTask', review.id)).status).toBe(409);
  });
});

describe('cálculos', () => {
  function weekFixture() {
    const week = { id: 'w1', assignment_id: 'a', number: 1, start_date: '2026-12-13', end_date: '2026-12-19', question_target: 1050, essay_topic: null, essay_submitted_at: null, essay_notes: null, released: true };
    const mk = (id: string, target: number): PlanTask => ({
      id, assignment_id: 'a', week_id: 'w1', kind: 'base', template_task_id: null, block_id: null, discipline_id: id,
      discipline_name: id, cycle: 1, title: null, question_target: target, links: [], instructions: null,
      replaces_task_id: null, position: 0, released: true,
    });
    const tasks = [mk('a', 700), mk('b', 350)];
    const sessions = [
      { id: 's1', task_id: 'a', student_id: 'x', session_date: '2026-12-14', correct: 600, wrong: 100, blank: 0, resolved: 700, notes: null, created_at: '' },
      { id: 's2', task_id: 'b', student_id: 'x', session_date: '2026-12-16', correct: 300, wrong: 40, blank: 10, resolved: 350, notes: null, created_at: '' },
    ];
    return { week, tasks, sessions };
  }

  it('sugere 450 extras ao concluir a meta-base no 4º dia, sem mudar a meta-base', () => {
    const { week, tasks, sessions } = weekFixture();
    const s = summarizeWeek(week, tasks, computeTaskStats(tasks, sessions));
    expect(s.allBaseComplete).toBe(true);
    expect(s.extraSuggestion).toBe(450);
    expect(s.baseTarget).toBe(1050);
    expect(s.baseTarget + s.extraSuggestion).toBe(1500);
  });

  it('com um bloco sem sessão não há conclusão nem sugestão; com sessão abaixo da meta, há', () => {
    const { week, tasks, sessions } = weekFixture();
    const partial = [sessions[0], { ...sessions[1], correct: 1, wrong: 0, blank: 0, resolved: 1 }];
    expect(summarizeWeek(week, tasks, computeTaskStats(tasks, partial)).allBaseComplete).toBe(true);
    sessions.pop();
    const s = summarizeWeek(week, tasks, computeTaskStats(tasks, sessions));
    expect(s.completedBase).toBe(1);
    expect(s.allBaseComplete).toBe(false);
    expect(s.extraSuggestion).toBe(0);
  });

  it('progresso usa min(realizadas, meta): excesso numa tarefa não cobre outra', () => {
    const { week, tasks } = weekFixture();
    const sessions = [{ id: 's', task_id: 'a', student_id: 'x', session_date: '2026-12-14', correct: 1000, wrong: 50, blank: 0, resolved: 1050, notes: null, created_at: '' }];
    const s = summarizeWeek(week, tasks, computeTaskStats(tasks, sessions));
    expect(s.baseDone).toBe(700);
    expect(s.progress).toBeCloseTo(700 / 1050);
  });

  it('semana vigente e cobertura da primeira volta', async () => {
    const d = await assign();
    expect(currentWeek(d.weeks, '2026-01-01')!.number).toBe(1);
    expect(currentWeek(d.weeks, '2027-01-05')!.number).toBe(4);
    expect(currentWeek(d.weeks, '2030-01-01')!.number).toBe(12);

    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 0); // sem fila: o teste usa um bloco do meio da meta
    const task = d.tasks.find((t) => t.discipline_name === 'Estatística' && t.week_id === d.weeks[0].id)!;
    await ok(student, 'createPlanSession', { task_id: task.id, correct: task.question_target, wrong: 0 });
    const now = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    const hist = disciplineHistory(now, computeTaskStats(now.tasks, now.sessions));
    const est = hist.find((h) => h.name === 'Estatística')!;
    // o aluno só vê os assuntos das tarefas liberadas (aqui, a meta 1); o mentor vê todos
    expect(est.totalBlocks).toBe(1);
    expect(est.firstCycleCovered).toBe(1);
    expect(est.correct / est.resolved).toBe(1);
    const asMentor = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const estMentor = disciplineHistory(asMentor, computeTaskStats(asMentor.tasks, asMentor.sessions)).find(
      (h) => h.name === 'Estatística',
    )!;
    expect(estMentor.totalBlocks).toBe(4);
    expect(estMentor.firstCycleCovered).toBe(1);
  });
});

describe('concursos dos planos no seletor de convite', () => {
  type Exam = { id: string; name: string; organization: string; exam_date: string | null };
  const examsOf = async () => (await ok<{ exams: Exam[] }>(mentor, 'fetchAllData')).exams;

  it('importar os modelos cria PPPE, PMPE e PMAL em exams, sem duplicar o PCPE', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'importPlanTemplates');
    const exams = await examsOf();
    expect(exams.map((e) => e.id).sort()).toEqual([
      'pmal-soldado-2027',
      'pmpe-soldado-2027',
      'pppe-policial-penal-2027',
      'seed-pcpe-2026',
    ]);
    expect(exams.find((e) => e.id === 'pppe-policial-penal-2027')).toMatchObject({
      name: 'PPPE 2027 — Policial Penal',
      organization: 'Cebraspe',
      exam_date: '2027-03-21',
    });
    expect(exams.find((e) => e.id === 'pmpe-soldado-2027')).toMatchObject({
      name: 'PMPE 2027 — Soldado',
      organization: 'Instituto AOCP',
      exam_date: '2027-02-21',
    });
    expect(exams.find((e) => e.id === 'pmal-soldado-2027')).toMatchObject({
      name: 'PMAL 2027 — Soldado',
      organization: 'Cebraspe',
      exam_date: '2027-01-17',
    });
    // o convite aceita esses concursos
    const invite = await rpc(mentor, 'createInvite', { examId: 'pppe-policial-penal-2027', fullName: 'Novo' });
    expect(invite.status).toBe(200);
  });

  it('a migração 0015 cria os concursos para modelos já importados', async () => {
    await ok(mentor, 'importPlanTemplates');
    db.raw.prepare("DELETE FROM exams WHERE id IN ('pmpe-soldado-2027', 'pppe-policial-penal-2027')").run();
    db.raw.exec(readFileSync(new URL('../migrations/0015_plan_exams.sql', import.meta.url), 'utf8'));
    db.raw.exec(readFileSync(new URL('../migrations/0015_plan_exams.sql', import.meta.url), 'utf8'));
    expect((await examsOf()).map((e) => e.id).sort()).toEqual([
      'pmal-soldado-2027',
      'pmpe-soldado-2027',
      'pppe-policial-penal-2027',
      'seed-pcpe-2026',
    ]);
  });
});

/** Modelos como eram antes da 0038: Lei 6.123/1968 e Constituição estadual em metades. */
function plansUntil0038(): PlanFile {
  const file = plansUntil0043();
  for (const [planId, second] of [
    ['pcpe-agente-2027', { b04: 'b05' }],
    ['pppe-policial-penal-2027', { b04: 'b05', b07: 'b08' }],
  ] as const) {
    const p = file.plans.find((x) => x.id === planId)!;
    const d = p.disciplines.find((x) => x.id === `${planId}:legislacao-estadual`)!;
    d.blocks = d.blocks
      .flatMap((b) => {
        const drop = (second as Record<string, string>)[b.id.slice(-3)];
        if (!drop) return [b];
        const name = b.topic.replace(/\.$/, '');
        return [
          { ...b, topic: `${name} — primeira metade.` },
          { ...b, id: `${d.id}:${drop}`, topic: `${name} — segunda metade.` },
        ];
      })
      .map((b, i) => ({ ...b, order: i + 1 }));
    for (const w of p.weeks) {
      const t = w.tasks.find((x) => x.disciplineId === d.id)!;
      t.blockId = d.blocks[(w.number - 1) % d.blocks.length].id;
      t.cycle = Math.floor((w.number - 1) / d.blocks.length) + 1;
    }
  }
  return file;
}

describe('edital a partir dos planos', () => {
  type Data = { subjects: { id: string; exam_id: string; name: string }[]; topics: { id: string; subject_id: string; title: string }[] };
  const topicsOf = (data: Data, examId: string) => {
    const ids = new Set(data.subjects.filter((s) => s.exam_id === examId).map((s) => s.id));
    return data.topics.filter((t) => ids.has(t.subject_id));
  };
  const blocksOf = (templateId: string) =>
    BUNDLED_PLANS.plans.find((p) => p.id === templateId)!.disciplines.flatMap((d) => d.blocks);

  it('importar os modelos preenche o edital de PPPE, PMPE e PMAL com disciplinas e assuntos, sem duplicar', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'importPlanTemplates');
    const data = await ok<Data>(mentor, 'fetchAllData');
    for (const id of ['pppe-policial-penal-2027', 'pmpe-soldado-2027', 'pmal-soldado-2027']) {
      const plan = BUNDLED_PLANS.plans.find((p) => p.id === id)!;
      expect(data.subjects.filter((s) => s.exam_id === id).map((s) => s.name)).toEqual(plan.disciplines.map((d) => d.name));
      expect(topicsOf(data, id)).toHaveLength(blocksOf(id).length);
    }
    expect(topicsOf(data, 'pppe-policial-penal-2027').map((t) => t.title)).toContain('Lei de Drogas e Abuso de Autoridade');
  });

  it('o PCPE recebe os assuntos do plano e não muda edição do mentor', async () => {
    await ok(mentor, 'importPlanTemplates');
    const blockId = blocksOf('pcpe-agente-2027')[0].id;
    db.raw.prepare("UPDATE topics SET title = 'Editado' WHERE id = ?").run(`edital:${blockId}`);
    await ok(mentor, 'importPlanTemplates');
    const data = await ok<Data>(mentor, 'fetchAllData');
    const pcpe = topicsOf(data, 'seed-pcpe-2026');
    expect(pcpe.filter((t) => t.id.startsWith('edital:'))).toHaveLength(blocksOf('pcpe-agente-2027').length);
    expect(pcpe.find((t) => t.id === `edital:${blockId}`)!.title).toBe('Editado');
  });

  it('a migração 0017 preenche o edital e tira do PCPE só a lista antiga sem dados de aluno', async () => {
    await ok(mentor, 'importPlanTemplates');
    db.raw.prepare("DELETE FROM subjects WHERE id LIKE 'edital:%'").run();
    // um assunto antigo com registro de aluno precisa ficar (com o pai)
    db.raw
      .prepare(
        `INSERT INTO study_logs (id, student_id, topic_id, logged_date, total_questions, wrong_questions, created_by)
         VALUES ('log-1', 'aluno-1', 'seed-pcpe-2026-s0-t0-u0', '2026-12-01', 10, 2, 'aluno-1')`,
      )
      .run();
    const sql = readFileSync(new URL('../migrations/0017_edital_from_plans.sql', import.meta.url), 'utf8');
    db.raw.exec(sql);
    db.raw.exec(sql);
    const data = await ok<Data>(mentor, 'fetchAllData');
    const pcpe = topicsOf(data, 'seed-pcpe-2026');
    expect(pcpe.filter((t) => t.id.startsWith('edital:'))).toHaveLength(blocksOf('pcpe-agente-2027').length);
    expect(pcpe.filter((t) => !t.id.startsWith('edital:')).map((t) => t.id).sort()).toEqual([
      'seed-pcpe-2026-s0-t0',
      'seed-pcpe-2026-s0-t0-u0',
    ]);
    expect(data.subjects.filter((s) => s.id.startsWith('seed-pcpe-2026')).map((s) => s.id)).toEqual(['seed-pcpe-2026-s0']);
    expect(topicsOf(data, 'pmpe-soldado-2027')).toHaveLength(blocksOf('pmpe-soldado-2027').length);
  });

  it('a migração 0020 cria o concurso e o edital do PMAL só se o modelo já foi importado, sem duplicar', async () => {
    const sql = readFileSync(new URL('../migrations/0020_pmal_exam.sql', import.meta.url), 'utf8');
    const pmalExams = () => db.raw.prepare("SELECT organization, exam_date FROM exams WHERE id = 'pmal-soldado-2027'").all();
    db.raw.exec(sql);
    expect(pmalExams()).toEqual([]);

    await ok(mentor, 'importPlanTemplates');
    const topicsBefore = count('topics');
    db.raw.prepare("DELETE FROM exams WHERE id = 'pmal-soldado-2027'").run();
    db.raw.prepare("DELETE FROM subjects WHERE id LIKE 'edital:pmal-soldado-2027:%'").run();
    db.raw.exec(sql);
    db.raw.exec(sql);
    expect(pmalExams()).toMatchObject([{ organization: 'Cebraspe', exam_date: '2027-01-17' }]);
    const data = await ok<Data>(mentor, 'fetchAllData');
    expect(data.subjects.filter((s) => s.exam_id === 'pmal-soldado-2027')).toHaveLength(11);
    expect(topicsOf(data, 'pmal-soldado-2027')).toHaveLength(blocksOf('pmal-soldado-2027').length);
    expect(count('topics')).toBe(topicsBefore);
  });

  describe('migração 0021 (Português do PMAL em bloco único)', () => {
    const PT = 'pmal-soldado-2027:portugues';
    const sql = readFileSync(new URL('../migrations/0021_pmal_portugues_unico.sql', import.meta.url), 'utf8');

    /** O modelo como foi importado em 16/12/2026: Português em 5 blocos, um por meta. */
    function oldFile(): PlanFile {
      const file = plansUntil0023();
      const p = file.plans.find((x) => x.id === 'pmal-soldado-2027')!;
      p.disciplines.find((d) => d.id === PT)!.blocks = [1, 2, 3, 4, 5].map((n) => ({
        id: `${PT}:b0${n}`,
        order: n,
        topic: n === 1 ? 'Compreensão e interpretação de textos; tipos e gêneros textuais.' : `Assunto ${n}.`,
      }));
      for (const w of p.weeks) Object.assign(w.tasks.find((k) => k.disciplineId === PT)!, { blockId: `${PT}:b0${w.number}`, cycle: 1 });
      return file;
    }
    const blockIds = () =>
      db.raw.prepare('SELECT id FROM plan_template_blocks WHERE discipline_id = ? ORDER BY id').all(PT).map((r) => r.id);
    const topicRows = () =>
      db.raw.prepare('SELECT id, title FROM topics WHERE subject_id = ? ORDER BY id').all(`edital:${PT}`) as { id: string; title: string }[];

    it('junta os blocos e os assuntos do edital; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, oldFile());
      expect(blockIds()).toHaveLength(5);
      const others = count('topics') - 5;
      const tasks = count('plan_template_tasks');
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(blockIds()).toEqual([`${PT}:b01`]);
      expect(topicRows()).toEqual([{ id: `edital:${PT}:b01`, title: expect.stringMatching(/^Todo o conteúdo do edital: .*parágrafos$/) }]);
      expect(count('topics')).toBe(others + 1);
      expect(count('plan_template_tasks')).toBe(tasks);
      expect(await importPlanTemplates(db, plansUntil0023())).toMatchObject({ inserted: 0, updated: 0 });
      expect(topicRows()).toHaveLength(1);
    });

    it('não mexe em nada se algum aluno já tem o plano PMAL', async () => {
      await importPlanTemplates(db, oldFile());
      await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
      const before = topicRows();
      db.raw.exec(sql);
      expect(blockIds()).toHaveLength(5);
      expect(topicRows()).toEqual(before);
    });

    it('mantém assunto antigo que tem registro de aluno', async () => {
      await importPlanTemplates(db, oldFile());
      db.raw
        .prepare(
          `INSERT INTO study_logs (id, student_id, topic_id, logged_date, total_questions, wrong_questions, created_by)
           VALUES ('log-pt', 'aluno-1', ?, '2026-12-16', 10, 2, 'aluno-1')`,
        )
        .run(`edital:${PT}:b03`);
      db.raw.exec(sql);
      expect(topicRows().map((r) => r.id)).toEqual([`edital:${PT}:b01`, `edital:${PT}:b03`]);
    });
  });

  it('a migração 0022 deixa as questões do PMAL iguais às do arquivo da época; reimportar depois não muda nada', async () => {
    await importPlanTemplates(db, plansUntil0023());
    db.raw.prepare("UPDATE plan_template_disciplines SET weekly_question_target = 1 WHERE template_id = 'pmal-soldado-2027'").run();
    db.raw.prepare("UPDATE plan_template_tasks SET question_target = 1 WHERE id LIKE 'pmal-soldado-2027:%'").run();
    db.raw.exec(readFileSync(new URL('../migrations/0022_pmal_questoes.sql', import.meta.url), 'utf8'));
    // A 0022 é anterior à divisão da meta 5 de Administrativo, feita na 0023.
    db.raw.exec(readFileSync(new URL('../migrations/0023_pmal_licitacoes.sql', import.meta.url), 'utf8'));
    expect(await importPlanTemplates(db, plansUntil0023())).toMatchObject({ inserted: 0, updated: 0 });
    const perWeek = db.raw
      .prepare("SELECT SUM(question_target) AS n FROM plan_template_tasks WHERE id LIKE 'pmal-soldado-2027:%' GROUP BY week_id")
      .all()
      .map((r) => r.n);
    expect(perWeek).toEqual([1050, 1050, 1050, 1050, 1050]);
  });

  describe('migração 0023 (Licitações à parte no PMAL)', () => {
    const ADM = 'pmal-soldado-2027:administrativo';
    const sql = readFileSync(new URL('../migrations/0023_pmal_licitacoes.sql', import.meta.url), 'utf8');

    /** O modelo antes da 0023: Administrativo em 5 blocos, com licitação junto de contratos. */
    function oldFile(): PlanFile {
      const file = plansUntil0023();
      const p = file.plans.find((x) => x.id === 'pmal-soldado-2027')!;
      const d = p.disciplines.find((x) => x.id === ADM)!;
      d.blocks = d.blocks.filter((b) => b.id !== `${ADM}:b06`);
      d.blocks.find((b) => b.id === `${ADM}:b04`)!.topic = 'Serviço público, bens públicos, contratos administrativos e licitação.';
      d.blocks.find((b) => b.id === `${ADM}:b05`)!.order = 5;
      const w = p.weeks[4];
      w.tasks = w.tasks.filter((t) => !t.id.endsWith('-controle'));
      Object.assign(w.tasks.find((t) => t.disciplineId === ADM)!, { blockId: `${ADM}:b05`, questionTarget: 40 });
      return file;
    }
    /** Plano como o do primeiro aluno: 100 questões por semana em blocos de 25 (4 por meta). */
    async function assignOld() {
      await importPlanTemplates(db, oldFile());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: { [ADM]: 25 }, weekly_target: { [ADM]: 100 } });
      return a.id;
    }
    const admTasks = (id: string) =>
      db.raw
        .prepare(
          `SELECT t.id, w.number, b.template_block_id AS block, t.cycle, t.question_target, t.links, t.released
           FROM plan_tasks t JOIN plan_weeks w ON w.id = t.week_id JOIN plan_blocks b ON b.id = t.block_id
           WHERE t.assignment_id = ? AND t.discipline_id = ? ORDER BY w.number, t.position`,
        )
        .all(id, ADM)
        .map((r) => ({ ...r })) as { id: string; number: number; block: string; cycle: number; question_target: number; links: string; released: number }[];

    it('atualiza modelo e edital; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, oldFile());
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0023())).toMatchObject({ inserted: 0, updated: 0 });
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${ADM}`).map((r) => r.title);
      expect(titles.slice(3)).toEqual([
        'Serviço público, bens públicos e contratos administrativos',
        'Licitações',
        'Controle da administração e responsabilidade civil do Estado',
      ]);
    });

    it('leva Licitações ao plano ativo sem mexer em questões, cadernos nem nas outras matérias', async () => {
      const id = await assignOld();
      const old = admTasks(id);
      db.raw.prepare('UPDATE plan_tasks SET released = 1, links = ? WHERE id IN (?, ?, ?)').run(CADERNO, old[0].id, old[1].id, old[2].id);
      const before = admTasks(id);
      const others = () => db.raw.prepare('SELECT * FROM plan_tasks WHERE discipline_id <> ? ORDER BY id').all(ADM);
      const othersBefore = others();
      db.raw.exec(sql);
      const after = admTasks(id);
      expect(others()).toEqual(othersBefore);
      const seq = [1, 2, 3, 4, 6, 5].map((n) => `${ADM}:b0${n}`);
      expect(after.map((t) => [t.block, t.cycle])).toEqual(after.map((_, i) => [seq[i % 6], Math.floor(i / 6) + 1]));
      expect(after.map(({ block: _b, cycle: _c, ...t }) => t)).toEqual(before.map(({ block: _b, cycle: _c, ...t }) => t));
      expect(after.slice(0, 4)).toEqual(before.slice(0, 4));
    });

    it('não troca os blocos do aluno se um dos seguintes já tem caderno', async () => {
      const id = await assignOld();
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, admTasks(id)[5].id);
      const before = admTasks(id);
      db.raw.exec(sql);
      expect(admTasks(id)).toEqual(before);
    });
  });

  describe('migração 0024 (uma lei por bloco no PMAL)', () => {
    const LAW = 'pmal-soldado-2027:legislacao-pmal';
    const sql = readFileSync(new URL('../migrations/0024_pmal_leis.sql', import.meta.url), 'utf8');
    const lawBlocks = BUNDLED_PLANS.plans.find((p) => p.id === 'pmal-soldado-2027')!.disciplines.find((d) => d.id === LAW)!.blocks;

    /** Plano como o do primeiro aluno: edital inteiro por meta, 25 questões por bloco. */
    async function assignOld() {
      await importPlanTemplates(db, plansUntil0024());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
      const d = await ok<PlanDetail>(mentor, 'getPlan', a.id);
      const per = Object.fromEntries(d.disciplines.map((x) => [x.discipline_id, 25]));
      const weekly = Object.fromEntries(
        d.disciplines.map((x) => [x.discipline_id, 25 * d.blocks.filter((b) => b.discipline_id === x.discipline_id).length]),
      );
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: per, weekly_target: weekly });
      return a.id;
    }
    const others = () => db.raw.prepare('SELECT * FROM plan_tasks WHERE discipline_id <> ? ORDER BY id').all(LAW);

    it('atualiza modelo e edital sem apagar nada; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0024());
      db.raw.exec(sql);
      expect(await importPlanTemplates(db)).toMatchObject({ inserted: 0, updated: 0 });
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${LAW}`).map((r) => r.title);
      expect(titles).toEqual(lawBlocks.map((b) => b.topic.replace(/\.$/, '')));
      expect(titles).toHaveLength(18);
    });

    it('leva as 18 leis a todas as metas do plano ativo, com 25 questões cada, sem mexer no resto', async () => {
      const id = await assignOld();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const othersBefore = others();
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(others()).toEqual(othersBefore);
      const ids = new Set(d.tasks.map((t) => t.id));
      expect(before.tasks.every((t) => ids.has(t.id))).toBe(true); // nenhuma tarefa apagada
      const topicOf = new Map(d.blocks.map((b) => [b.id, b.topic]));
      for (const w of d.weeks) {
        const laws = d.tasks.filter((t) => t.week_id === w.id && t.discipline_id === LAW);
        expect(laws.map((t) => topicOf.get(t.block_id!))).toEqual(lawBlocks.map((b) => b.topic));
        expect(laws.every((t) => t.question_target === 25 && t.cycle === w.number && t.links.length === 0)).toBe(true);
      }
      expect(d.disciplines.find((x) => x.discipline_id === LAW)).toMatchObject({ weekly_target: 450, per_block: 25 });
      // Salvar "Questões por bloco" sem mudar nada mantém as 18 leis por meta.
      await ok(mentor, 'regeneratePlan', id, { from_week: 1 });
      const again = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const w of again.weeks) {
        const laws = again.tasks.filter((t) => t.week_id === w.id && t.discipline_id === LAW);
        expect(new Set(laws.map((t) => t.block_id)).size).toBe(18);
        expect(laws).toHaveLength(18);
      }
    });

    it('não mexe no plano do aluno se Legislação já tem caderno', async () => {
      const id = await assignOld();
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = (SELECT id FROM plan_tasks WHERE discipline_id = ? LIMIT 1)').run(CADERNO, LAW);
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      db.raw.exec(sql);
      const after = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(after.tasks).toEqual(before.tasks);
      expect(after.blocks).toEqual(before.blocks);
    });
  });

  describe('migração 0026 (uma lei por bloco no PPPE a partir da meta 2)', () => {
    const sql = readFileSync(new URL('../migrations/0026_pppe_leis.sql', import.meta.url), 'utf8');
    const newBlocks = BUNDLED_PLANS.plans.find((p) => p.id === 'pppe-policial-penal-2027')!.disciplines.find((d) => d.id === PPPE_LAW)!.blocks;
    const others = () => db.raw.prepare('SELECT * FROM plan_tasks WHERE discipline_id <> ? ORDER BY id').all(PPPE_LAW);
    const lawsOf = (d: PlanDetail, week: number) => {
      const w = d.weeks.find((x) => x.number === week)!;
      return d.tasks
        .filter((t) => t.week_id === w.id && t.discipline_id === PPPE_LAW)
        .sort((a, b) => a.position - b.position)
        .map((t) => ({ topic: d.blocks.find((b) => b.id === t.block_id)!.topic, q: t.question_target, cycle: t.cycle }));
    };
    async function assignOld() {
      await importPlanTemplates(db, plansUntil0026());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pppe-policial-penal-2027');
      return a.id;
    }

    it('atualiza modelo e edital sem apagar nada; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0026());
      db.raw.exec(sql);
      expect(await importPlanTemplates(db)).toMatchObject({ inserted: 0, updated: 0 });
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${PPPE_LAW}`).map((r) => r.title);
      expect(titles).toEqual(newBlocks.map((b) => b.topic.replace(/\.$/, '')));
      // As tabelas auxiliares não ficam no banco.
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0026%'").get()).toEqual({ n: 0 });
    });

    it('divide as leis no plano ativo a partir da meta 2, com o mesmo resultado de um plano novo', async () => {
      const id = await assignOld();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const othersBefore = others();
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(others()).toEqual(othersBefore);
      const ids = new Set(d.tasks.map((t) => t.id));
      expect(before.tasks.every((t) => ids.has(t.id))).toBe(true); // nenhuma tarefa apagada
      expect(lawsOf(d, 1)).toEqual(lawsOf(before, 1));
      const fresh = await assign('pppe-policial-penal-2027', 'aluno-2');
      for (const w of d.weeks) expect(lawsOf(d, w.number)).toEqual(lawsOf(fresh, w.number));
      expect(lawsOf(d, 5).map((x) => x.q)).toEqual([30, 30, 30, 30]);
      // Rodar de novo não muda nada.
      const tasksAfter = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(tasksAfter);
    });

    it('não divide o grupo que já tem caderno; os outros grupos são divididos', async () => {
      const id = await assignOld();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const meta2 = before.weeks.find((w) => w.number === 2)!;
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE week_id = ? AND discipline_id = ?').run(CADERNO, meta2.id, PPPE_LAW);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      // Tortura, Hediondos e Racismo seguem juntos nas metas 2 e 9 (o bloco é o mesmo).
      expect(lawsOf(d, 2)).toEqual([{ topic: OLD_PPPE_LAWS[1], q: 120, cycle: 1 }]);
      expect(lawsOf(d, 9)).toEqual([{ topic: OLD_PPPE_LAWS[1], q: 120, cycle: 2 }]);
      expect(lawsOf(d, 3)).toHaveLength(3);
      expect(lawsOf(d, 8).map((x) => x.topic)).toEqual(['Lei de Drogas (Lei 11.343/2006).', 'Abuso de Autoridade (Lei 13.869/2019).']);
    });
  });

  describe('migração 0027 (leis por bloco no plano ativo com 2 blocos por meta)', () => {
    const sql26 = readFileSync(new URL('../migrations/0026_pppe_leis.sql', import.meta.url), 'utf8');
    const sql = readFileSync(new URL('../migrations/0027_pppe_leis_plano_ativo.sql', import.meta.url), 'utf8');
    const lawsOf = (d: PlanDetail, week: number) => {
      const w = d.weeks.find((x) => x.number === week)!;
      return d.tasks
        .filter((t) => t.week_id === w.id && t.discipline_id === PPPE_LAW)
        .sort((a, b) => a.position - b.position)
        .map((t) => [d.blocks.find((b) => b.id === t.block_id)!.topic, t.question_target]);
    };
    /** Como o plano do aluno: 2 blocos de 20 por meta, com sessão na meta 1. */
    async function assignTwoPerWeek() {
      await importPlanTemplates(db, plansUntil0026());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pppe-policial-penal-2027');
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: { [PPPE_LAW]: 20 }, weekly_target: { [PPPE_LAW]: 40 } });
      const d = await ok<PlanDetail>(mentor, 'getPlan', a.id);
      const meta1 = d.weeks.find((w) => w.number === 1)!;
      for (const t of d.tasks.filter((x) => x.week_id === meta1.id && x.discipline_id === PPPE_LAW)) {
        db.raw.prepare('UPDATE plan_tasks SET links = ?, released = 1 WHERE id = ?').run(CADERNO, t.id);
        db.raw
          .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES (?, ?, 'aluno-1', '2026-12-14', 10, 2, 12, 'x')")
          .run(`s-${t.id}`, t.id);
      }
      db.raw.exec(sql26);
      await importPlanTemplates(db);
      return a.id;
    }

    it('divide da meta 2 em diante mantendo 40 por meta; a meta 1 e o histórico ficam', async () => {
      const id = await assignTwoPerWeek();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(lawsOf(before, 2)).toHaveLength(2); // a 0026 não mexeu
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(lawsOf(d, 1)).toEqual(lawsOf(before, 1));
      expect(lawsOf(d, 2)).toEqual([
        ['Estatuto da Criança e do Adolescente (Lei 8.069/1990).', 6],
        ['Estatuto da Pessoa Idosa (Lei 10.741/2003).', 6],
        ['Estatuto da Juventude (Lei 12.852/2013).', 8],
        ['Estatuto do Desarmamento (Lei 10.826/2003).', 6],
        ['Crimes Ambientais (Lei 9.605/1998).', 6],
        ['Crimes de Trânsito (Código de Trânsito Brasileiro, Lei 9.503/1997).', 8],
      ]);
      for (const w of d.weeks) {
        expect(lawsOf(d, w.number).reduce((s, x) => s + Number(x[1]), 0)).toBe(40);
        if (w.number >= 2) {
          for (const [topic] of lawsOf(d, w.number)) expect(OLD_PPPE_LAWS.slice(0, 6)).not.toContain(topic);
        }
      }
      // O bloco agrupado com sessão continua com o nome antigo e aponta para o assunto agrupado do edital.
      const grouped = d.blocks.find((b) => b.topic === OLD_PPPE_LAWS[1])!;
      expect(grouped.template_block_id).toBe(`${PPPE_LAW}:b02:agrupado`);
      expect(db.raw.prepare('SELECT title FROM topics WHERE id = ?').get(`edital:${PPPE_LAW}:b02:agrupado`)).toEqual({
        title: OLD_PPPE_LAWS[1].replace(/\.$/, ''),
      });
      expect(d.sessions).toHaveLength(before.sessions.length);
      // Rodar de novo não muda nada.
      const tasksAfter = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(tasksAfter);
      expect(await importPlanTemplates(db)).toMatchObject({ inserted: 0, updated: 0 });
    });

    it('"Questões por bloco" da meta 2 segue pelas leis, de onde a meta 1 parou, sem repetir os blocos agrupados', async () => {
      const id = await assignTwoPerWeek();
      db.raw.exec(sql);
      await ok(mentor, 'regeneratePlan', id, { from_week: 2, per_block: { [PPPE_LAW]: 20 } });
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      // A meta 1 fez Drogas e Abuso e Tortura, Hediondos e Racismo (agrupados): a meta 2 começa no ECA.
      expect(lawsOf(d, 2)).toEqual([
        ['Estatuto da Criança e do Adolescente (Lei 8.069/1990).', 20],
        ['Estatuto da Pessoa Idosa (Lei 10.741/2003).', 20],
      ]);
      for (const w of d.weeks.filter((x) => x.number >= 2)) {
        for (const [topic] of lawsOf(d, w.number)) expect(OLD_PPPE_LAWS.slice(0, 6)).not.toContain(topic);
      }
    });
  });

  describe('migração 0036 (bloco 1 de Processo Penal do PCPE vira três)', () => {
    const sql = readFileSync(new URL('../migrations/0036_pcpe_processo_penal.sql', import.meta.url), 'utf8');
    const GROUPED = 'Aplicação da lei processual, inquérito e Lei 12.830/2013.';
    function plansUntil0036(): PlanFile {
      const file = plansUntil0039();
      const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
      const d = p.disciplines.find((x) => x.id === PROC)!;
      d.blocks = d.blocks
        .filter((b) => !/:b0[78]$/.test(b.id))
        .map((b, i) => ({ ...b, order: i + 1, topic: i === 0 ? GROUPED : b.topic }));
      for (const w of p.weeks) {
        const t = w.tasks.find((x) => x.disciplineId === PROC)!;
        t.blockId = d.blocks[(w.number - 1) % 6].id;
        t.cycle = Math.floor((w.number - 1) / 6) + 1;
      }
      return file;
    }
    /** Como o plano do aluno: 4 blocos de 30 por meta e caderno só em Prisões (b04). */
    async function assignFour() {
      await importPlanTemplates(db, plansUntil0036());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: { [PROC]: 30 }, weekly_target: { [PROC]: 120 } });
      db.raw
        .prepare('UPDATE plan_tasks SET links = ? WHERE block_id = (SELECT id FROM plan_blocks WHERE assignment_id = ? AND template_block_id = ?)')
        .run(CADERNO, a.id, `${PROC}:b04`);
      return a.id;
    }
    const codesOf = (d: PlanDetail, week: number) =>
      d.tasks
        .filter((t) => t.discipline_id === PROC && t.week_id === d.weeks.find((w) => w.number === week)!.id)
        .sort((a, b) => a.position - b.position)
        .map((t) => d.blocks.find((b) => b.id === t.block_id)!.template_block_id!.slice(-3));

    it('modelo e edital ficam com 8 blocos; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0036());
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0039())).toMatchObject({ inserted: 0, updated: 0 });
      const blocks = plansUntil0039().plans.find((p) => p.id === 'pcpe-agente-2027')!.disciplines.find((d) => d.id === PROC)!.blocks;
      expect(blocks).toHaveLength(8);
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${PROC}`).map((r) => r.title);
      expect(titles).toEqual(blocks.map((b) => b.topic.replace(/\.$/, '')));
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0036%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, a matéria inteira cabe em duas metas, com as mesmas tarefas, questões e cadernos', async () => {
      const id = await assignFour();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(codesOf(before, 1)).toEqual(['b01', 'b02', 'b03', 'b04']);
      // Sessão em Prisões na meta 1 não impede: a tarefa continua no mesmo bloco.
      const prisoes = before.tasks.find(
        (t) => t.week_id === before.weeks.find((w) => w.number === 1)!.id && t.links.length > 0 && t.discipline_id === PROC,
      )!;
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES ('s1', ?, 'aluno-1', '2026-12-22', 10, 2, 12, 'x')")
        .run(prisoes.id);
      db.raw.exec(sql);
      const rows = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(rows);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(codesOf(d, 1)).toEqual(['b01', 'b07', 'b08', 'b04']);
      expect(codesOf(d, 2)).toEqual(['b02', 'b03', 'b05', 'b06']);
      for (const w of d.weeks.filter((x) => x.number > 2)) {
        expect(codesOf(d, w.number)).toEqual(w.number % 2 ? ['b01', 'b07', 'b08', 'b02'] : ['b03', 'b04', 'b05', 'b06']);
      }
      const mine = d.tasks.filter((t) => t.discipline_id === PROC);
      expect(mine).toHaveLength(48);
      const code = (blockId: string | null) => d.blocks.find((b) => b.id === blockId)!.template_block_id!.slice(-3);
      for (const t of mine) {
        expect(t.question_target).toBe(30);
        expect(t.cycle).toBe(Math.ceil(d.weeks.find((w) => w.id === t.week_id)!.number / 2));
        expect(t.links.length).toBe(code(t.block_id) === 'b04' ? 1 : 0);
      }
      expect(code(d.tasks.find((t) => t.id === prisoes.id)!.block_id)).toBe('b04');
      expect(d.sessions).toHaveLength(1);
      const others = (p: PlanDetail) => p.tasks.filter((t) => t.discipline_id !== PROC);
      expect(others(d)).toEqual(others(before));
    });

    it('plano com sessão num bloco que mudaria de assunto fica como está', async () => {
      const id = await assignFour();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const grouped = before.blocks.find((b) => b.topic === GROUPED)!;
      const t = before.tasks.find((x) => x.block_id === grouped.id)!;
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES ('s1', ?, 'aluno-1', '2026-12-22', 10, 2, 12, 'x')")
        .run(t.id);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(d.tasks).toEqual(before.tasks);
      expect(d.blocks).toEqual(before.blocks);
    });
  });

  describe('migração 0039 (Provas de Processo Penal do PCPE em bloco único)', () => {
    const sql = readFileSync(new URL('../migrations/0039_pcpe_provas_unico.sql', import.meta.url), 'utf8');
    const OUTRO = JSON.stringify([{ title: 'Segunda', url: 'https://example.com/segunda' }]);
    const blocks = BUNDLED_PLANS.plans.find((p) => p.id === 'pcpe-agente-2027')!.disciplines.find((d) => d.id === PROC)!.blocks;
    const UNICO = blocks.find((b) => b.id === `${PROC}:b02`)!.topic;

    it('modelo e edital ficam com 7 blocos, flashcards no mesmo baralho; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0039());
      const add = db.raw.prepare(
        "INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, due_at, created_at, updated_at) VALUES (?, 'aluno-1', 'Processo Penal', ?, 'open', 'x', 'x', 'x', 'x')",
      );
      [...PROVAS, 'Prisões e liberdade provisória.'].forEach((topic, i) => add.run(`c${i}`, topic));
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0043())).toMatchObject({ inserted: 0, updated: 0 });
      expect(blocks.map((b) => b.order)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${PROC}`).map((r) => r.title);
      expect(titles).toEqual(blocks.map((b) => b.topic.replace(/\.$/, '')));
      expect(db.raw.prepare('SELECT topic FROM flashcards ORDER BY id').all().map((r) => r.topic)).toEqual([
        UNICO, UNICO, 'Prisões e liberdade provisória.',
      ]);
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0039%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, junta na mesma meta (questões, sessões e cadernos) e mantém a parte sozinha', async () => {
      await importPlanTemplates(db, plansUntil0039());
      const { id } = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      // 3 blocos por meta: a meta 2 tem os dois de Provas; a meta 4, só o segundo no fim da volta.
      await ok(mentor, 'regeneratePlan', id, { from_week: 1, per_block: { [PROC]: 30 }, weekly_target: { [PROC]: 90 } });
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const tasksOf = (d: PlanDetail, week: number) =>
        d.tasks
          .filter((t) => t.discipline_id === PROC && t.week_id === d.weeks.find((w) => w.number === week)!.id)
          .sort((a, b) => a.position - b.position);
      const topicOf = (d: PlanDetail, blockId: string | null) => d.blocks.find((b) => b.id === blockId)!.topic;
      const [first, second] = tasksOf(before, 2);
      expect([first, second].map((t) => topicOf(before, t.block_id))).toEqual(PROVAS);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?').run(CADERNO, first.block_id);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?').run(OUTRO, second.block_id);
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES ('s1', ?, 'aluno-1', '2026-12-22', 10, 2, 12, 'x')")
        .run(second.id);
      db.raw.exec(sql);
      db.raw.exec(sql);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      const sum = (x: PlanDetail) => x.tasks.reduce((n, t) => n + t.question_target, 0);
      expect(sum(d)).toBe(sum(before));
      for (const w of d.weeks) {
        const old = tasksOf(before, w.number).map((t) => topicOf(before, t.block_id));
        const both = PROVAS.every((p) => old.includes(p));
        const now = tasksOf(d, w.number);
        expect(now).toHaveLength(both ? 2 : 3);
        for (const t of now) {
          const provas = topicOf(d, t.block_id) === UNICO;
          expect(t.question_target).toBe(provas && both ? 60 : 30);
          if (provas) expect(t.links).toEqual([...JSON.parse(CADERNO), ...JSON.parse(OUTRO)]);
        }
      }
      expect(d.sessions.map((s) => s.task_id)).toEqual([first.id]);
      expect(d.blocks.filter((b) => b.discipline_id === PROC).map((b) => b.position).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
      const others = (x: PlanDetail) => x.tasks.filter((t) => t.discipline_id !== PROC);
      expect(others(d)).toEqual(others(before));
    });

    it('plano do histórico com a matéria em 6 blocos fica com as posições em sequência', async () => {
      await importPlanTemplates(db, plansUntil0039());
      const { id } = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      db.raw.prepare("UPDATE plan_assignments SET status = 'archived' WHERE id = ?").run(id);
      const move = db.raw.prepare('UPDATE plan_blocks SET position = ? WHERE assignment_id = ? AND template_block_id = ?');
      ['b01', 'b02', 'b03', 'b04', 'b05', 'b06', 'b07', 'b08'].forEach((code, i) => move.run(i + 1, id, `${PROC}:${code}`));
      db.raw.exec(sql);
      const rows = db.raw
        .prepare('SELECT substr(template_block_id, -3) AS code, position FROM plan_blocks WHERE assignment_id = ? AND discipline_id = ? ORDER BY position')
        .all(id, PROC);
      expect(rows.map((r) => [r.code, r.position])).toEqual([
        ['b01', 1], ['b02', 2], ['b04', 3], ['b05', 4], ['b06', 5], ['b07', 6], ['b08', 7],
      ]);
    });
  });

  describe('migração 0044 (Português do PCPE em bloco único)', () => {
    const sql = readFileSync(new URL('../migrations/0044_pcpe_portugues_unico.sql', import.meta.url), 'utf8');
    const B01 = `${PCPE_PT}:b01`;
    const [UNICO] = BUNDLED_PLANS.plans.find((p) => p.id === 'pcpe-agente-2027')!.disciplines.find((d) => d.id === PCPE_PT)!.blocks;
    const portuguese = (d: PlanDetail) => {
      const week = (t: PlanTask) => d.weeks.find((w) => w.id === t.week_id)!.number;
      return d.tasks.filter((t) => t.discipline_id === PCPE_PT).sort((a, b) => week(a) - week(b) || a.position - b.position);
    };

    it('modelo e edital ficam com um bloco só; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0044());
      const topics = count('topics');
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0047())).toMatchObject({ inserted: 0, updated: 0 });
      expect(UNICO.topic).toMatch(/^Bloco único com todo o conteúdo do edital: /);
      expect(db.raw.prepare('SELECT id, title FROM topics WHERE subject_id = ?').all(`edital:${PCPE_PT}`).map((r) => ({ ...r }))).toEqual([
        { id: `edital:${B01}`, title: UNICO.topic.replace(/\.$/, '') },
      ]);
      expect(count('topics')).toBe(topics - 5);
      expect(count('plan_template_block_links')).toBe(0);
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0044%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, o caderno vai para todas as metas sem mexer em tarefas, questões e sessões', async () => {
      await importPlanTemplates(db, plansUntil0044());
      const { id } = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      // Como o plano do aluno: 2 blocos de 30 por meta.
      await ok(mentor, 'regeneratePlan', id, { from_week: 1, per_block: { [PCPE_PT]: 30 }, weekly_target: { [PCPE_PT]: 60 } });
      const start = await ok<PlanDetail>(mentor, 'getPlan', id);
      const [, second, third] = portuguese(start);
      for (const t of [second, third]) db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?').run(CADERNO, t.block_id);
      await ok(mentor, 'createPlanSession', { task_id: second.id, correct: 20, wrong: 10 });
      const card = db.raw.prepare(
        "INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, due_at, created_at, updated_at) VALUES (?, ?, 'Português', ?, 'open', 'x', 'x', 'x', 'x')",
      );
      card.run('c1', 'aluno-1', OLD_PCPE_PT[1]);
      card.run('c2', 'aluno-1', 'conjunção');
      card.run('c3', 'aluno-2', OLD_PCPE_PT[1]); // sem plano da PCPE
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      db.raw.exec(sql);
      db.raw.exec(sql);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      const same = (t: PlanTask) => [t.id, t.week_id, t.question_target, t.released, t.position];
      expect(portuguese(d).map(same)).toEqual(portuguese(before).map(same));
      expect(portuguese(d)).toHaveLength(24);
      expect(d.blocks.filter((b) => b.discipline_id === PCPE_PT)).toMatchObject([{ template_block_id: B01, position: 1, topic: UNICO.topic }]);
      for (const t of portuguese(d)) expect(t.links).toEqual(JSON.parse(CADERNO));
      expect(portuguese(d).map((t) => t.cycle)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
      expect(d.sessions).toEqual(before.sessions);
      const others = (x: PlanDetail) => x.tasks.filter((t) => t.discipline_id !== PCPE_PT);
      expect(others(d)).toEqual(others(before));
      expect(db.raw.prepare('SELECT topic FROM flashcards ORDER BY id').all().map((r) => r.topic)).toEqual([UNICO.topic, 'conjunção', OLD_PCPE_PT[1]]);

      // O próximo aluno já recebe o caderno, em todas as metas.
      const next = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-2', 'pcpe-agente-2027');
      const fresh = portuguese(await ok<PlanDetail>(mentor, 'getPlan', next.id));
      expect(fresh).toHaveLength(12);
      for (const t of fresh) expect(t.links).toEqual(JSON.parse(CADERNO));
    });

    it('reorganizar depois repete o bloco único com o caderno', async () => {
      await importPlanTemplates(db, plansUntil0044());
      const { id } = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      db.raw.exec(sql);
      const [first] = portuguese(await ok<PlanDetail>(mentor, 'getPlan', id));
      await ok(mentor, 'updatePlanTask', first.id, { links: JSON.parse(CADERNO) });
      await ok(mentor, 'regeneratePlan', id, { from_week: 1, per_block: { [PCPE_PT]: 50 } });
      const tasks = portuguese(await ok<PlanDetail>(mentor, 'getPlan', id));
      expect(tasks).toHaveLength(36);
      for (const t of tasks) expect([t.question_target, t.links]).toEqual([50, JSON.parse(CADERNO)]);
    });
  });

  describe('migração 0047 (um bloco por assunto em Raciocínio Lógico do PCPE)', () => {
    const sql = readFileSync(new URL('../migrations/0047_pcpe_rlm_assuntos.sql', import.meta.url), 'utf8');
    const plan = BUNDLED_PLANS.plans.find((p) => p.id === 'pcpe-agente-2027')!;
    const blocks = plan.disciplines.find((d) => d.id === PCPE_RLM)!.blocks;
    const topicsOf = (d: PlanDetail, week: number) =>
      d.tasks
        .filter((t) => t.discipline_id === PCPE_RLM && t.week_id === d.weeks.find((w) => w.number === week)!.id)
        .sort((a, b) => a.position - b.position)
        .map((t) => [d.blocks.find((b) => b.id === t.block_id)!.topic, t.question_target]);
    async function assignOld() {
      await importPlanTemplates(db, plansUntil0047());
      return (await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027')).id;
    }

    it('modelo e edital ficam com um assunto por bloco; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0047());
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db)).toMatchObject({ inserted: 0, updated: 0 });
      expect(blocks).toHaveLength(23);
      expect(blocks.map((b) => b.topic)).toContain('Tabelas-verdade.');
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${PCPE_RLM}`).map((r) => r.title);
      expect(titles).toEqual(blocks.map((b) => b.topic.replace(/\.$/, '')));
      for (const w of plan.weeks) {
        expect(w.tasks.filter((t) => t.disciplineId === PCPE_RLM).reduce((n, t) => n + t.questionTarget, 0)).toBe(120);
      }
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0047%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, divide as questões entre os assuntos da meta e não mexe no resto', async () => {
      const id = await assignOld();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      db.raw.exec(sql);
      const rows = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(rows);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(topicsOf(d, 4)).toEqual([['Proposições lógicas.', 40], ['Tabelas-verdade.', 40], ['Lógica de argumentação.', 40]]);
      for (const w of d.weeks) expect(topicsOf(d, w.number).reduce((n, t) => n + Number(t[1]), 0)).toBe(120);
      expect(d.blocks.filter((b) => b.discipline_id === PCPE_RLM).map((b) => b.topic).sort()).toEqual(blocks.map((b) => b.topic).sort());
      const others = (p: PlanDetail) => p.tasks.filter((t) => t.discipline_id !== PCPE_RLM);
      expect(others(d)).toEqual(others(before));
    });

    it('bloco com sessão ou caderno fica como está, e reorganizar continua do assunto seguinte', async () => {
      const id = await assignOld();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const at = (week: number) =>
        before.tasks.find((t) => t.discipline_id === PCPE_RLM && t.week_id === before.weeks.find((w) => w.number === week)!.id)!;
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES ('s1', ?, 'aluno-1', '2026-12-22', 10, 2, 12, 'x')")
        .run(at(1).id);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, at(2).id);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(topicsOf(d, 1)).toEqual([[PCPE_RLM_GROUPS.b01.topic, 120]]);
      expect(topicsOf(d, 2)).toEqual([[PCPE_RLM_GROUPS.b02.topic, 120]]);
      expect(topicsOf(d, 3)).toHaveLength(4);
      expect(topicsOf(d, 7)).toHaveLength(3);
      expect(d.sessions.map((s) => s.task_id)).toEqual([at(1).id]);

      await ok(mentor, 'regeneratePlan', id, { from_week: 2, per_block: { [PCPE_RLM]: 60 } });
      const again = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(topicsOf(again, 1)).toEqual([[PCPE_RLM_GROUPS.b01.topic, 120]]);
      expect(topicsOf(again, 2)).toEqual([['Razão e proporção.', 60], ['Divisão proporcional.', 60]]);
    });

    it('blocos de 15 ficam com 15 por assunto, e a repetição do bloco já estudado perde o caderno misturado', async () => {
      // Como o plano do aluno: um bloco de 15 por meta, com o caderno repetido nas outras voltas.
      const id = await assignOld();
      await ok(mentor, 'regeneratePlan', id, { from_week: 1, per_block: { [PCPE_RLM]: 15 }, weekly_target: { [PCPE_RLM]: 15 } });
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const at = (week: number) =>
        before.tasks.find((t) => t.discipline_id === PCPE_RLM && t.week_id === before.weeks.find((w) => w.number === week)!.id)!;
      await ok(mentor, 'updatePlanTask', at(4).id, { links: JSON.parse(CADERNO) });
      await ok(mentor, 'createPlanSession', { task_id: at(4).id, correct: 10, wrong: 5 });
      db.raw.exec(sql);
      const rows = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(rows);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(topicsOf(d, 4)).toEqual([[PCPE_RLM_GROUPS.b04.topic, 15]]);
      expect(d.tasks.find((t) => t.id === at(4).id)!.links).toEqual(JSON.parse(CADERNO));
      expect(topicsOf(d, 10)).toEqual([['Proposições lógicas.', 15], ['Tabelas-verdade.', 15], ['Lógica de argumentação.', 15]]);
      const week10 = d.weeks.find((w) => w.number === 10)!.id;
      for (const t of d.tasks.filter((x) => x.week_id === week10 && x.discipline_id === PCPE_RLM)) expect(t.links).toEqual([]);
      expect(d.weeks.map((w) => topicsOf(d, w.number).reduce((n, t) => n + Number(t[1]), 0))).toEqual([45, 60, 60, 15, 60, 75, 45, 60, 60, 45, 60, 75]);
      expect(d.disciplines.find((x) => x.discipline_id === PCPE_RLM)).toMatchObject({ weekly_target: 60, per_block: 15 });
      expect(d.sessions).toHaveLength(1);
      expect(await importPlanTemplates(db)).toMatchObject({ inserted: 0, updated: 0 });

      // Mexer em "Questões por bloco" de outra matéria não encolhe Raciocínio Lógico.
      await ok(mentor, 'regeneratePlan', id, { from_week: 5 });
      const again = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(topicsOf(again, 5)).toEqual([
        ['Equivalências lógicas.', 15], ['Negações e leis de De Morgan.', 15], ['Diagramas lógicos.', 15], ['Lógica de primeira ordem.', 15],
      ]);
    });
  });

  describe('migração 0043 (um bloco por lei no PCPE)', () => {
    const sql = readFileSync(new URL('../migrations/0043_pcpe_leis.sql', import.meta.url), 'utf8');
    const PENAL = PCPE_PENAL;
    const STATE = PCPE_STATE;
    const GROUPS = PCPE_GROUPS;
    const oldTopics = Object.values(GROUPS).map((g) => g.topic);
    const plan = BUNDLED_PLANS.plans.find((p) => p.id === 'pcpe-agente-2027')!;
    const blocksOf = (id: string) => plan.disciplines.find((d) => d.id === id)!.blocks;

    /** Como o plano do aluno: Penal com 4 blocos de 30 por meta e Estadual com 2 de 30. */
    async function assignLikeStudent() {
      await importPlanTemplates(db, plansUntil0043());
      const { id } = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      await ok(mentor, 'regeneratePlan', id, {
        from_week: 1,
        per_block: { [PENAL]: 30, [STATE]: 30 },
        weekly_target: { [PENAL]: 120, [STATE]: 60 },
      });
      return id;
    }
    const lawsOf = (d: PlanDetail, week: number, discipline: string) =>
      d.tasks
        .filter((t) => t.discipline_id === discipline && t.week_id === d.weeks.find((w) => w.number === week)!.id)
        .sort((a, b) => a.position - b.position)
        .map((t) => [d.blocks.find((b) => b.id === t.block_id)!.template_block_id!.split(':').slice(2).join(':'), t.question_target]);
    const addSession = (taskId: string) =>
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES ('s1', ?, 'aluno-1', '2026-12-22', 10, 2, 12, 'x')")
        .run(taskId);

    it('modelo e edital ficam com uma lei por bloco; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0043());
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0044())).toMatchObject({ inserted: 0, updated: 0 });
      expect(blocksOf(PENAL)).toHaveLength(17);
      expect(blocksOf(STATE)).toHaveLength(5);
      for (const id of [PENAL, STATE]) {
        const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${id}`).map((r) => r.title);
        expect(titles).toEqual(blocksOf(id).map((b) => b.topic.replace(/\.$/, '')));
      }
      for (const w of plan.weeks) {
        const sum = (id: string) => w.tasks.filter((t) => t.disciplineId === id).reduce((n, t) => n + t.questionTarget, 0);
        expect([sum(PENAL), sum(STATE)]).toEqual([100, 90]);
      }
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0043%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, divide as questões entre as leis da mesma meta e não mexe no resto', async () => {
      const id = await assignLikeStudent();
      const w2 = (await ok<PlanDetail>(mentor, 'getPlan', id)).weeks.find((w) => w.number === 2)!;
      db.raw.prepare('UPDATE plan_tasks SET released = 1 WHERE week_id = ?').run(w2.id);
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      addSession(before.tasks.find((t) => t.discipline_id === PENAL && t.week_id !== w2.id)!.id);
      db.raw.exec(sql);
      const rows = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(rows);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(lawsOf(d, 1, PENAL)).toEqual([['b01', 30], ['b02', 30], ['b03', 30], ['b04', 30]]);
      expect(lawsOf(d, 2, PENAL)).toEqual([
        ['b05', 7], ['b09', 7], ['b10', 7], ['b11', 9],
        ['b06', 10], ['b12', 10], ['b13', 10],
        ['b07', 10], ['b14', 10], ['b15', 10],
        ['b08', 10], ['b16', 10], ['b17', 10],
      ]);
      expect(lawsOf(d, 2, STATE)).toEqual([['b04', 30], ['b06', 15], ['b07', 15]]);
      for (const w of d.weeks) {
        for (const [x, total] of [[PENAL, 120], [STATE, 60]] as const) {
          expect(lawsOf(d, w.number, x).reduce((n, l) => n + Number(l[1]), 0)).toBe(total);
        }
      }
      expect(d.tasks.filter((t) => t.week_id === w2.id).every((t) => t.released)).toBe(true);
      expect(d.blocks.some((b) => oldTopics.includes(b.topic))).toBe(false);
      expect(d.sessions).toHaveLength(1);
      const others = (p: PlanDetail) => p.tasks.filter((t) => t.discipline_id !== PENAL && t.discipline_id !== STATE);
      expect(others(d)).toEqual(others(before));

      // "Questões por bloco" depois da divisão segue lei por lei.
      await ok(mentor, 'regeneratePlan', id, { from_week: 2, per_block: { [PENAL]: 30 } });
      const again = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(lawsOf(again, 2, PENAL).map((l) => l[0])).toEqual(['b05', 'b09', 'b10', 'b11']);
    });

    it('bloco agrupado com sessão ou caderno fica como está, e as outras metas são divididas', async () => {
      const id = await assignLikeStudent();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const week2 = before.weeks.find((w) => w.number === 2)!.id;
      const taskOf = (code: string) => {
        const block = before.blocks.find((b) => b.template_block_id === `${PENAL}:${code}`)!;
        return before.tasks.find((t) => t.week_id === week2 && t.block_id === block.id)!;
      };
      addSession(taskOf('b05').id);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, taskOf('b06').id);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const code of ['b05', 'b06']) {
        const kept = d.tasks.find((t) => t.id === taskOf(code).id)!;
        const block = d.blocks.find((b) => b.id === kept.block_id)!;
        expect(kept.question_target).toBe(30);
        expect(block).toMatchObject({ topic: GROUPS[`${PENAL}:${code}`].topic, template_block_id: `${PENAL}:${code}:agrupado` });
        expect(db.raw.prepare('SELECT title FROM topics WHERE id = ?').get(`edital:${PENAL}:${code}:agrupado`)).toEqual({
          title: block.topic.replace(/\.$/, ''),
        });
      }
      expect(lawsOf(d, 2, PENAL)).toHaveLength(8);
      expect(lawsOf(d, 4, PENAL)).toHaveLength(13);
      expect(d.sessions.map((s) => s.task_id)).toEqual([taskOf('b05').id]);
      expect(await importPlanTemplates(db, plansUntil0044())).toMatchObject({ inserted: 0, updated: 0 });
    });

    it('plano do histórico não muda', async () => {
      const id = await assignLikeStudent();
      db.raw.prepare("UPDATE plan_assignments SET status = 'archived' WHERE id = ?").run(id);
      const read = () => [
        db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all(),
        db.raw.prepare('SELECT * FROM plan_blocks ORDER BY id').all(),
      ];
      const before = read();
      db.raw.exec(sql);
      expect(read()).toEqual(before);
    });
  });

  describe('migração 0032 (Código Penitenciário do PPPE em bloco único)', () => {
    const sql = readFileSync(new URL('../migrations/0032_pppe_codigo_penitenciario_unico.sql', import.meta.url), 'utf8');
    const STATE = 'pppe-policial-penal-2027:legislacao-estadual';
    const UNICO = 'Código Penitenciário de Pernambuco — Lei 15.755/2016.';
    function plansUntil0032(): PlanFile {
      const file = plansUntil0038();
      const p = file.plans.find((x) => x.id === 'pppe-policial-penal-2027')!;
      const d = p.disciplines.find((x) => x.id === STATE)!;
      const [first, ...rest] = d.blocks;
      d.blocks = [
        { ...first, topic: 'Código Penitenciário de Pernambuco — Lei 15.755/2016, primeira metade.' },
        { id: `${STATE}:b02`, order: 2, topic: 'Código Penitenciário — segunda metade.' },
        ...rest.map((b) => ({ ...b, order: b.order + 1 })),
      ];
      for (const w of p.weeks) {
        const t = w.tasks.find((x) => x.disciplineId === STATE)!;
        t.blockId = d.blocks[(w.number - 1) % 8].id;
        t.cycle = Math.floor((w.number - 1) / 8) + 1;
      }
      return file;
    }
    /** Como o plano do aluno: 2 blocos de 20 por meta. */
    async function assignHalves() {
      await importPlanTemplates(db, plansUntil0032());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pppe-policial-penal-2027');
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: { [STATE]: 20 }, weekly_target: { [STATE]: 40 } });
      return a.id;
    }
    const tasksOf = (d: PlanDetail, week: number) =>
      d.tasks
        .filter((t) => t.discipline_id === STATE && t.week_id === d.weeks.find((w) => w.number === week)!.id)
        .sort((a, b) => a.position - b.position)
        .map((t) => [d.blocks.find((b) => b.id === t.block_id)!.topic, t.question_target, t.cycle]);

    it('modelo, edital e banco ficam com um bloco; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0032());
      db.raw
        .prepare("INSERT INTO question_laws (id, template_id, discipline_id, block_id, name, created_at, updated_at) VALUES ('lei-x', 'pppe-policial-penal-2027', ?, ?, 'Lei', 'x', 'x')")
        .run(STATE, `${STATE}:b01`);
      db.raw.prepare("INSERT INTO question_law_blocks (law_id, block_id) VALUES ('lei-x', ?)").run(`${STATE}:b02`);
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0038())).toMatchObject({ inserted: 0, updated: 0 });
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${STATE}`).map((r) => r.title);
      const blocks = plansUntil0038().plans.find((p) => p.id === 'pppe-policial-penal-2027')!.disciplines.find((d) => d.id === STATE)!.blocks;
      expect(blocks).toHaveLength(7);
      expect(titles).toEqual(blocks.map((b) => b.topic.replace(/\.$/, '')));
      expect(db.raw.prepare('SELECT COUNT(*) AS n FROM question_law_blocks').get()).toEqual({ n: 0 });
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0032%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, junta as duas metades da meta somando as questões; o resto não muda', async () => {
      const id = await assignHalves();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(tasksOf(before, 1)).toHaveLength(2);
      db.raw.exec(sql);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const w of d.weeks) {
        if ((w.number - 1) % 4 === 0) expect(tasksOf(d, w.number)).toEqual([[UNICO, 40, (w.number - 1) / 4 + 1]]);
        else expect(tasksOf(d, w.number)).toEqual(tasksOf(before, w.number));
      }
      const others = (p: PlanDetail) => p.tasks.filter((t) => t.discipline_id !== STATE);
      expect(others(d)).toEqual(others(before));
      expect(d.blocks.filter((b) => b.discipline_id === STATE).map((b) => b.position).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    it('segunda metade com sessão ou caderno não é apagada: passa para o bloco único', async () => {
      const id = await assignHalves();
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const second = before.blocks.find((b) => b.template_block_id === `${STATE}:b02`)!;
      const inWeek = (n: number) => before.tasks.find((t) => t.block_id === second.id && t.week_id === before.weeks.find((w) => w.number === n)!.id)!;
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES ('s-1', ?, 'aluno-1', '2026-12-14', 10, 2, 12, 'x')")
        .run(inWeek(1).id);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, inWeek(5).id);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      expect(tasksOf(d, 1)).toEqual([[UNICO, 20, 1], [UNICO, 20, 1]]);
      expect(tasksOf(d, 5)).toEqual([[UNICO, 20, 2], [UNICO, 20, 2]]);
      expect(tasksOf(d, 9)).toEqual([[UNICO, 40, 3]]);
      expect(d.sessions.map((s) => s.task_id)).toEqual([inWeek(1).id]);
    });
  });

  describe.each([
    {
      nome: 'Lei 6.425/1972', STATE: 'pcpe-agente-2027:legislacao-estadual', keep: 'b02', drop: 'b03', at: 1,
      UNICO: 'Lei 6.425/1972.', parte1: 'Lei 6.425/1972 — primeira metade.', parte2: 'Lei 6.425/1972 — segunda metade.',
    },
    {
      nome: 'Excel 365', STATE: 'pcpe-agente-2027:informatica', keep: 'b03', drop: 'b04', at: 2,
      UNICO: 'Excel 365: edição, referências, fórmulas, funções, classificação e gráficos.',
      parte1: 'Excel 365: edição, referências e fórmulas.', parte2: 'Excel 365: funções, classificação e gráficos.',
    },
  ])('migração 0037 ($nome do PCPE em bloco único)', ({ STATE, keep, drop, at, UNICO, parte1, parte2 }) => {
    const sql = readFileSync(new URL('../migrations/0037_pcpe_blocos_unicos.sql', import.meta.url), 'utf8');
    const OUTRO = JSON.stringify([{ title: 'Segunda', url: 'https://example.com/segunda' }]);
    function plansUntil0037(): PlanFile {
      const file = plansUntil0038();
      const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
      const d = p.disciplines.find((x) => x.id === STATE)!;
      d.blocks = [
        ...d.blocks.slice(0, at),
        { ...d.blocks[at], topic: parte1 },
        { id: `${STATE}:${drop}`, order: at + 2, topic: parte2 },
        ...d.blocks.slice(at + 1).map((b) => ({ ...b, order: b.order + 1 })),
      ];
      for (const w of p.weeks) {
        const t = w.tasks.find((x) => x.disciplineId === STATE)!;
        t.blockId = d.blocks[(w.number - 1) % 6].id;
        t.cycle = Math.floor((w.number - 1) / 6) + 1;
      }
      return file;
    }
    /** `perWeek` blocos de 30 por meta. */
    async function assignHalves(perWeek: number) {
      await importPlanTemplates(db, plansUntil0037());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: { [STATE]: 30 }, weekly_target: { [STATE]: 30 * perWeek } });
      return a.id;
    }
    const inWeek = (d: PlanDetail, week: number) =>
      d.tasks
        .filter((t) => t.discipline_id === STATE && t.week_id === d.weeks.find((w) => w.number === week)!.id)
        .sort((a, b) => a.position - b.position);
    const tasksOf = (d: PlanDetail, week: number) =>
      inWeek(d, week).map((t) => [d.blocks.find((b) => b.id === t.block_id)!.topic, t.question_target]);
    const addSession = (id: string, taskId: string) =>
      db.raw
        .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES (?, ?, 'aluno-1', '2026-12-14', 10, 2, 12, 'x')")
        .run(id, taskId);

    it('modelo, edital e banco ficam com um bloco; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0037());
      db.raw
        .prepare("INSERT INTO question_laws (id, template_id, discipline_id, block_id, name, created_at, updated_at) VALUES ('lei-x', 'pcpe-agente-2027', ?, ?, 'Lei', 'x', 'x')")
        .run(STATE, `${STATE}:${keep}`);
      db.raw.prepare("INSERT INTO question_law_blocks (law_id, block_id) VALUES ('lei-x', ?)").run(`${STATE}:${drop}`);
      const addLinks = db.raw.prepare("INSERT INTO plan_template_block_links (template_block_id, links, updated_at) VALUES (?, ?, 'x')");
      addLinks.run(`${STATE}:${keep}`, CADERNO);
      addLinks.run(`${STATE}:${drop}`, OUTRO);
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0038())).toMatchObject({ inserted: 0, updated: 0 });
      const blocks = plansUntil0038().plans.find((p) => p.id === 'pcpe-agente-2027')!.disciplines.find((d) => d.id === STATE)!.blocks;
      expect(blocks.map((b) => b.order)).toEqual([1, 2, 3, 4, 5]);
      expect(blocks[at].topic).toBe(UNICO);
      const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${STATE}`).map((r) => r.title);
      expect(titles).toEqual(blocks.map((b) => b.topic.replace(/\.$/, '')));
      const links = db.raw.prepare('SELECT template_block_id AS id, links FROM plan_template_block_links').all();
      expect(links.map((r) => [r.id, JSON.parse(String(r.links))])).toEqual([
        [`${STATE}:${keep}`, [...JSON.parse(CADERNO), ...JSON.parse(OUTRO)]],
      ]);
      expect(db.raw.prepare('SELECT COUNT(*) AS n FROM question_law_blocks').get()).toEqual({ n: 0 });
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0037%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo, a meta com as duas partes fica com um bloco: soma questões, sessões e cadernos', async () => {
      const id = await assignHalves(6);
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const first = inWeek(before, 1)[at];
      const second = inWeek(before, 1)[at + 1];
      addSession('s-1', first.id);
      addSession('s-2', second.id);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?').run(CADERNO, first.block_id);
      db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?').run(OUTRO, second.block_id);
      db.raw.prepare('UPDATE plan_tasks SET released = (id = ?) WHERE id IN (?, ?)').run(second.id, first.id, second.id);
      db.raw.prepare("UPDATE plan_blocks SET article_range = 'arts. 1 a 100' WHERE id = ?").run(first.block_id);
      db.raw.exec(sql);
      const rows = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(rows);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const w of d.weeks) {
        const old = tasksOf(before, w.number);
        expect(tasksOf(d, w.number)).toEqual([...old.slice(0, at), [UNICO, 60], ...old.slice(at + 2)]);
      }
      const both = [...JSON.parse(CADERNO), ...JSON.parse(OUTRO)];
      expect(d.tasks.filter((t) => t.block_id === first.block_id).map((t) => t.links)).toEqual(Array(12).fill(both));
      expect(d.tasks.find((t) => t.id === first.id)!.released).toBe(true);
      expect(d.sessions.map((s) => s.task_id)).toEqual([first.id, first.id]);
      const mine = d.blocks.filter((b) => b.discipline_id === STATE);
      expect(mine.map((b) => b.position).sort()).toEqual([1, 2, 3, 4, 5]);
      expect(mine.find((b) => b.topic === UNICO)!.article_range).toBeNull();
      const others = (p: PlanDetail) =>
        p.tasks.filter((t) => !['pcpe-agente-2027:legislacao-estadual', 'pcpe-agente-2027:informatica'].includes(t.discipline_id!));
      expect(others(d)).toEqual(others(before));
    });

    it('parte sozinha na meta continua e passa para o bloco único', async () => {
      const id = await assignHalves(1);
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const w of d.weeks) {
        const inPair = [at, at + 1].includes((w.number - 1) % 6);
        expect(tasksOf(d, w.number)).toEqual(inPair ? [[UNICO, 30]] : tasksOf(before, w.number));
      }
      expect(d.tasks).toHaveLength(before.tasks.length);
    });

    it('flashcards das duas partes vão para o baralho do bloco único', () => {
      const add = db.raw.prepare(
        "INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, due_at, created_at, updated_at) VALUES (?, 'aluno-1', 'Legislação Estadual', ?, 'open', 'x', 'x', 'x', 'x')",
      );
      add.run('c1', parte1);
      add.run('c2', `${parte2} (arts. 90 a 200)`);
      add.run('c3', 'Lei 6.123/1968 — primeira metade.');
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT topic FROM flashcards ORDER BY id').all().map((r) => r.topic)).toEqual([
        UNICO, UNICO, 'Lei 6.123/1968 — primeira metade.',
      ]);
    });
  });

  describe('migração 0038 (o resto dos blocos em metades vira bloco único)', () => {
    const sql = readFileSync(new URL('../migrations/0038_blocos_em_metades_unicos.sql', import.meta.url), 'utf8');
    const PCPE = 'pcpe-agente-2027:legislacao-estadual';
    const PPPE = 'pppe-policial-penal-2027:legislacao-estadual';
    const LEI = 'Lei 6.123/1968.';
    const CE = 'Constituição estadual.';
    const OUTRO = JSON.stringify([{ title: 'Segunda', url: 'https://example.com/segunda' }]);
    async function assignHalves(state: string, perWeek: number) {
      await importPlanTemplates(db, plansUntil0038());
      const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', state.split(':')[0]);
      await ok(mentor, 'regeneratePlan', a.id, { from_week: 1, per_block: { [state]: 30 }, weekly_target: { [state]: 30 * perWeek } });
      return a.id;
    }
    const inWeek = (d: PlanDetail, state: string, week: number) =>
      d.tasks
        .filter((t) => t.discipline_id === state && t.week_id === d.weeks.find((w) => w.number === week)!.id)
        .sort((a, b) => a.position - b.position);
    const tasksOf = (d: PlanDetail, state: string, week: number) =>
      inWeek(d, state, week).map((t) => [d.blocks.find((b) => b.id === t.block_id)!.topic, t.question_target]);

    it('nenhum modelo tem bloco em metades', () => {
      const topics = BUNDLED_PLANS.plans.flatMap((p) => p.disciplines.flatMap((d) => d.blocks.map((b) => b.topic)));
      expect(topics.filter((t) => /metade/i.test(t))).toEqual([]);
    });

    it('modelos e edital ficam com blocos únicos; reimportar depois não muda nada', async () => {
      await importPlanTemplates(db, plansUntil0038());
      db.raw.exec(sql);
      db.raw.exec(sql);
      expect(await importPlanTemplates(db, plansUntil0043())).toMatchObject({ inserted: 0, updated: 0 });
      for (const [state, size] of [[PCPE, 4], [PPPE, 5]] as const) {
        const blocks = plansUntil0043().plans.flatMap((p) => p.disciplines).find((d) => d.id === state)!.blocks;
        expect(blocks.map((b) => b.order)).toEqual(Array.from({ length: size }, (_, i) => i + 1));
        const titles = db.raw.prepare('SELECT title FROM topics WHERE subject_id = ? ORDER BY sort_order').all(`edital:${state}`).map((r) => r.title);
        expect(titles).toEqual(blocks.map((b) => b.topic.replace(/\.$/, '')));
      }
      expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '_m0038%'").get()).toEqual({ n: 0 });
    });

    it('no plano ativo do PPPE, os dois pares da mesma matéria são juntados com questões, sessões e cadernos', async () => {
      const id = await assignHalves(PPPE, 7);
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      const week1 = inWeek(before, PPPE, 1);
      const addSession = db.raw.prepare(
        "INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES (?, ?, 'aluno-1', '2026-12-14', 10, 2, 12, 'x')",
      );
      addSession.run('s-1', week1[3].id);
      addSession.run('s-2', week1[6].id);
      const setLinks = db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?');
      setLinks.run(CADERNO, week1[5].block_id);
      setLinks.run(OUTRO, week1[6].block_id);
      db.raw.exec(sql);
      const rows = db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all();
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT * FROM plan_tasks ORDER BY id').all()).toEqual(rows);

      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const w of d.weeks) {
        const old = tasksOf(before, PPPE, w.number);
        expect(tasksOf(d, PPPE, w.number)).toEqual([old[0], old[1], [CE, 60], old[4], [LEI, 60]]);
      }
      expect(d.sessions.map((s) => s.task_id).sort()).toEqual([week1[2].id, week1[5].id].sort());
      expect(d.tasks.find((t) => t.id === week1[5].id)!.links).toEqual([...JSON.parse(CADERNO), ...JSON.parse(OUTRO)]);
      expect(d.blocks.filter((b) => b.discipline_id === PPPE).map((b) => b.position).sort()).toEqual([1, 2, 3, 4, 5]);
      const others = (p: PlanDetail) => p.tasks.filter((t) => t.discipline_id !== PPPE);
      expect(others(d)).toEqual(others(before));
    });

    it('no plano ativo do PCPE, metade sozinha na meta passa para o bloco único com as mesmas questões', async () => {
      const id = await assignHalves(PCPE, 1);
      const before = await ok<PlanDetail>(mentor, 'getPlan', id);
      db.raw.exec(sql);
      const d = await ok<PlanDetail>(mentor, 'getPlan', id);
      for (const w of d.weeks) {
        const half = [2, 3].includes((w.number - 1) % 5);
        expect(tasksOf(d, PCPE, w.number)).toEqual(half ? [[LEI, 30]] : tasksOf(before, PCPE, w.number));
      }
      expect(d.blocks.filter((b) => b.discipline_id === PCPE).map((b) => b.position).sort()).toEqual([1, 2, 3, 4]);
    });

    it('flashcards das metades vão para o baralho do bloco único', () => {
      const add = db.raw.prepare(
        "INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, due_at, created_at, updated_at) VALUES (?, 'aluno-1', 'Legislação Estadual', ?, 'open', 'x', 'x', 'x', 'x')",
      );
      add.run('c1', 'Lei 6.123/1968 — primeira metade.');
      add.run('c2', 'Lei 6.123/1968 — segunda metade. (arts. 90 a 200)');
      add.run('c3', 'Constituição estadual — segunda metade.');
      add.run('c4', 'LC 106/2007 — regime disciplinar.');
      db.raw.exec(sql);
      expect(db.raw.prepare('SELECT topic FROM flashcards ORDER BY id').all().map((r) => r.topic)).toEqual([
        LEI, LEI, CE, 'LC 106/2007 — regime disciplinar.',
      ]);
    });
  });

  it('o aluno só vê no edital os assuntos do plano que o mentor liberou com caderno', async () => {
    const d = await assign('pcpe-agente-2027', 'aluno-1', { release: false });
    db.raw
      .prepare("INSERT OR REPLACE INTO student_plans (id, student_id, exam_id) VALUES ('sp-1', 'aluno-1', 'seed-pcpe-2026')")
      .run();
    const planTopics = async () =>
      (await ok<Data>(student, 'fetchAllData')).topics.filter((t) => t.id.startsWith('edital:'));
    expect(await planTopics()).toEqual([]);

    const week1 = d.weeks[0];
    const task = d.tasks.find((t) => t.week_id === week1.id && t.kind === 'base')!;
    db.raw.prepare('UPDATE plan_weeks SET released = 1 WHERE id = ?').run(week1.id);
    db.raw.prepare('UPDATE plan_tasks SET released = 1 WHERE id = ?').run(task.id);
    semCaderno(task.id);
    expect(await planTopics()).toEqual([]); // liberada, mas sem caderno

    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, task.id);
    const block = d.blocks.find((b) => b.id === task.block_id)!;
    const visible = await planTopics();
    expect(visible.map((t) => t.id)).toEqual([`edital:${block.template_block_id}`]);
    const subjects = (await ok<Data>(student, 'fetchAllData')).subjects.filter((s) => s.id.startsWith('edital:'));
    expect(subjects.map((s) => s.id)).toEqual([visible[0].subject_id]);
    // o mentor vê o edital inteiro
    const all = (await ok<Data>(mentor, 'fetchAllData')).topics.filter((t) => t.id.startsWith('edital:'));
    expect(all.length).toBeGreaterThan(1);
  });

  it('a migração 0017 não apaga o edital antigo do PCPE se os modelos ainda não foram importados', () => {
    const before = count('topics');
    db.raw.exec(readFileSync(new URL('../migrations/0017_edital_from_plans.sql', import.meta.url), 'utf8'));
    expect(count('topics')).toBe(before);
  });
});

describe('tarefas sem caderno', () => {
  it('o aluno não vê nem registra tarefa-base liberada sem caderno; vê depois que o mentor põe o caderno', async () => {
    const d = await assign();
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 0);
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    semCaderno(task.id);
    const seen = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(seen.tasks.some((t) => t.id === task.id)).toBe(false);
    const res = await rpc(student, 'createPlanSession', { task_id: task.id, correct: 1, wrong: 0 });
    expect(res.status).toBe(403);
    // o mentor continua vendo
    expect((await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id)).tasks.some((t) => t.id === task.id)).toBe(true);

    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, task.id);
    expect((await ok<PlanDetail>(student, 'getPlan', d.assignment.id)).tasks.some((t) => t.id === task.id)).toBe(true);
  });
});

describe('blocos iguais dividem os cadernos', () => {
  const TEC = [{ title: 'TEC', url: 'https://www.tecconcursos.com.br/s/Ex4' }];
  const sameBlock = (d: PlanDetail, taskId: string) => {
    const block = d.tasks.find((t) => t.id === taskId)!.block_id;
    return d.tasks.filter((t) => t.kind === 'base' && t.block_id === block && t.id !== taskId);
  };

  it('o caderno posto num bloco vai para o mesmo bloco nas outras metas, mesmo ocultas; caderno diferente fica', async () => {
    const d = await assign('pmal-soldado-2027', 'aluno-1', { release: false });
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    const others = sameBlock(d, task.id);
    expect(others.length).toBeGreaterThan(1);
    const own = [{ title: 'Outro', url: 'https://example.com/outro' }];
    semCaderno(task.id);
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(JSON.stringify(own), others[1].id);

    await ok(mentor, 'updatePlanTask', task.id, { links: TEC });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const byId = new Map(after.tasks.map((t) => [t.id, t]));
    expect(byId.get(others[0].id)!.links).toEqual(TEC);
    expect(byId.get(others[1].id)!.links).toEqual(own);
    // outro bloco não muda
    const other = after.tasks.find((t) => t.kind === 'base' && t.block_id !== task.block_id)!;
    expect(other.links).toEqual(d.tasks.find((t) => t.id === other.id)!.links);

    // trocar o caderno muda junto nas metas que tinham o mesmo
    const novo = [{ title: 'TEC 2', url: 'https://www.tecconcursos.com.br/s/Ab9' }];
    await ok(mentor, 'updatePlanTask', task.id, { links: novo });
    let now = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(now.tasks.find((t) => t.id === others[0].id)!.links).toEqual(novo);
    expect(now.tasks.find((t) => t.id === others[1].id)!.links).toEqual(own);
    // tirar o caderno de um bloco vale só para ele, e não volta ao abrir o plano
    await ok(mentor, 'updatePlanTask', task.id, { links: [] });
    now = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(now.tasks.find((t) => t.id === task.id)!.links).toEqual([]);
    expect(now.tasks.find((t) => t.id === others[0].id)!.links).toEqual(novo);
  });

  it('"Questões do banco" marcado num bloco vale para ele nas outras metas, junto com o caderno; desmarcar vale só para um', async () => {
    const d = await assign('pmal-soldado-2027', 'aluno-1', { release: false });
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    const others = sameBlock(d, task.id);
    const plan = async () => new Map((await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id)).tasks.map((t) => [t.id, t]));

    await ok(mentor, 'updatePlanTask', task.id, { question_bank: true });
    let now = await plan();
    for (const t of others) expect(now.get(t.id)).toEqual({ ...t, question_bank: true }); // caderno e liberação não mudam
    expect([...now.values()].filter((t) => t.question_bank)).toHaveLength(others.length + 1);

    await ok(mentor, 'updatePlanTask', others[0].id, { question_bank: false });
    // Salvar de novo uma tarefa já marcada não remarca a que o mentor desmarcou.
    await ok(mentor, 'updatePlanTask', task.id, { question_bank: true, question_target: 30 });
    now = await plan();
    expect(now.get(others[0].id)!.question_bank).toBe(false);
    expect(now.get(task.id)!.question_bank).toBe(true);
    expect(now.get(others[1].id)!.question_bank).toBe(true);
  });

  it('"Questões por bloco" mantém as questões do banco nas repetições, mesmo se só a meta já estudada estava marcada', async () => {
    const d = await assign('pmal-soldado-2027');
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE block_id = ?').run('[]', task.block_id);
    db.raw.prepare('UPDATE plan_tasks SET question_bank = 1 WHERE id = ?').run(task.id);
    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 2, per_block: { [task.discipline_id!]: task.question_target } });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const again = sameBlock(after, task.id);
    expect(again.length).toBeGreaterThan(0);
    for (const t of again) expect(t.question_bank).toBe(true);
  });

  it('bloco repetido com questões do banco chega ao aluno sem caderno e pede flashcards antes depois da primeira resposta', async () => {
    const d = await assign('pmal-soldado-2027');
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    const again = sameBlock(d, task.id)[0];
    db.raw.prepare("UPDATE plan_tasks SET links = '[]' WHERE block_id = ?").run(task.block_id);
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 0);
    await ok(mentor, 'updatePlanTask', task.id, { question_bank: true });
    const all = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(studentSeesTask(all.tasks.find((t) => t.id === again.id)!, new Set())).toBe(true);
    expect(revisitedTaskIds(all.tasks, all.sessions).has(again.id)).toBe(false); // ainda não estudou o bloco
    db.raw
      .prepare("INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at, from_question_bank) VALUES ('s-b', ?, 'aluno-1', '2026-12-14', 1, 0, 1, 'x', 1)")
      .run(task.id);
    const seen = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(revisitedTaskIds(seen.tasks, seen.sessions).has(again.id)).toBe(true);
  });

  it('migração 0033: marca as repetições do plano ativo; histórico e cadernos ficam', async () => {
    const sql = readFileSync(new URL('../migrations/0033_questoes_banco_blocos_iguais.sql', import.meta.url), 'utf8');
    const d = await assign('pmal-soldado-2027');
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    const old = await assign('pcpe-agente-2027', 'aluno-2');
    const oldTask = old.tasks.find((t) => t.kind === 'base')!;
    db.raw.prepare("UPDATE plan_assignments SET status = 'archived' WHERE id = ?").run(old.assignment.id);
    db.raw.prepare('UPDATE plan_tasks SET question_bank = 1 WHERE id IN (?, ?)').run(task.id, oldTask.id);
    const before = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    db.raw.exec(sql);
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.tasks).toEqual(before.tasks.map((t) => (t.block_id === task.block_id ? { ...t, question_bank: true } : t)));
    const hist = await ok<PlanDetail>(mentor, 'getPlan', old.assignment.id);
    expect(hist.tasks.filter((t) => t.question_bank).map((t) => t.id)).toEqual([oldTask.id]);
  });

  it('migração 0030: bloco sem caderno do plano ativo recebe o do mesmo bloco; histórico fica', async () => {
    const sql = readFileSync(new URL('../migrations/0030_cadernos_blocos_iguais.sql', import.meta.url), 'utf8');
    const d = await assign('pmal-soldado-2027');
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    semCaderno(task.id);
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(JSON.stringify(TEC), task.id);
    const old = await assign('pcpe-agente-2027', 'aluno-2');
    db.raw.prepare("UPDATE plan_assignments SET status = 'archived' WHERE id = ?").run(old.assignment.id);
    const oldTask = old.tasks.find((t) => t.kind === 'base')!;
    semCaderno(oldTask.id);
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(JSON.stringify(TEC), oldTask.id);

    db.raw.exec(sql);
    const all = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    for (const t of sameBlock(all, task.id)) expect(t.links).toEqual(TEC);
    const hist = await ok<PlanDetail>(mentor, 'getPlan', old.assignment.id);
    for (const t of sameBlock(hist, oldTask.id)) expect(t.links).toEqual([]);
  });
});

describe('edital PCAL', () => {
  it('a migração 0005 retira o PCAL e mantém o PCPE', () => {
    const exams = db.raw.prepare('SELECT id FROM exams ORDER BY id').all() as { id: string }[];
    expect(exams.map((e) => e.id)).toEqual(['seed-pcpe-2026']);
    const orphanTopics = db.raw
      .prepare("SELECT COUNT(*) AS n FROM topics WHERE id LIKE 'seed-pcal-2026%'")
      .get() as { n: number };
    expect(orphanTopics.n).toBe(0);
  });
});

describe('reorganizar por questões por bloco', () => {
  const baseOf = (d: PlanDetail, week: number, discipline: string) => {
    const w = d.weeks.find((x) => x.number === week)!;
    return d.tasks
      .filter((t) => t.week_id === w.id && t.kind === 'base' && t.discipline_name === discipline)
      .sort((a, b) => a.position - b.position)
      .map((t) => ({ block: d.blocks.find((b) => b.id === t.block_id)!.position, cycle: t.cycle, target: t.question_target }));
  };

  it('30 questões por bloco: mais blocos por semana, mesmo volume semanal e mais voltas', async () => {
    const d = await assign('pcpe-agente-2027');
    const cont = d.disciplines.find((x) => x.discipline_name === 'Contabilidade')!;
    expect(cont).toMatchObject({ weekly_target: 150, per_block: 150 });

    const res = await ok<{ finalCycle: Record<string, number> }>(mentor, 'regeneratePlan', d.assignment.id, {
      from_week: 1,
      per_block: { [cont.discipline_id]: 30 },
    });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(baseOf(after, 1, 'Contabilidade')).toEqual([1, 2, 3, 4, 5].map((b) => ({ block: b, cycle: 1, target: 30 })));
    expect(baseOf(after, 2, 'Contabilidade')).toEqual([
      { block: 6, cycle: 1, target: 30 },
      ...[1, 2, 3, 4].map((b) => ({ block: b, cycle: 2, target: 30 })),
    ]);
    // 12 semanas × 5 blocos = 60 blocos = 10 voltas nos 6 blocos de Contabilidade.
    expect(res.finalCycle[cont.discipline_id]).toBe(10);
    // As outras matérias mantêm o padrão: 1 bloco por semana.
    expect(baseOf(after, 5, 'Estatística')).toEqual([{ block: 1, cycle: 2, target: 120 }]);
    for (const w of after.weeks) {
      const sum = after.tasks.filter((t) => t.week_id === w.id && t.kind === 'base').reduce((s, t) => s + t.question_target, 0);
      expect(sum).toBe(1140);
    }
    expect(after.disciplines.find((x) => x.discipline_id === cont.discipline_id)!.per_block).toBe(30);
  });

  it('questões por semana podem mudar junto com o bloco', async () => {
    const d = await assign('pcpe-agente-2027');
    const cont = d.disciplines.find((x) => x.discipline_name === 'Contabilidade')!;
    await ok(mentor, 'regeneratePlan', d.assignment.id, {
      from_week: 1,
      per_block: { [cont.discipline_id]: 30 },
      weekly_target: { [cont.discipline_id]: 90 },
    });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(baseOf(after, 1, 'Contabilidade')).toEqual([1, 2, 3].map((b) => ({ block: b, cycle: 1, target: 30 })));
    expect(after.disciplines.find((x) => x.discipline_id === cont.discipline_id)).toMatchObject({ weekly_target: 90, per_block: 30 });
    expect((await rpc(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, weekly_target: { [cont.discipline_id]: 0 } })).status).toBe(400);
  });

  it('volume que não divide exato fica com um bloco menor no fim da semana', async () => {
    const d = await assign('pcpe-agente-2027');
    const est = d.disciplines.find((x) => x.discipline_name === 'Estatística')!; // 120 por semana, 4 blocos
    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: { [est.discipline_id]: 50 } });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(baseOf(after, 1, 'Estatística')).toEqual([
      { block: 1, cycle: 1, target: 50 },
      { block: 2, cycle: 1, target: 50 },
      { block: 3, cycle: 1, target: 20 },
    ]);
    expect(baseOf(after, 2, 'Estatística')[0]).toEqual({ block: 4, cycle: 1, target: 50 });
  });

  it('mantém o que o aluno já fez e continua a sequência de onde parou', async () => {
    const d = await assign('pcpe-agente-2027');
    const cont = d.disciplines.find((x) => x.discipline_name === 'Contabilidade')!;
    const w1 = d.weeks.find((w) => w.number === 1)!;
    const done = d.tasks.find((t) => t.week_id === w1.id && t.discipline_name === 'Contabilidade')!;
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 0); // sem fila
    await ok(student, 'createPlanSession', { task_id: done.id, correct: 100, wrong: 50 });

    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: { [cont.discipline_id]: 75 } });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.tasks.some((t) => t.id === done.id)).toBe(true);
    expect(baseOf(after, 1, 'Contabilidade')).toEqual([{ block: 1, cycle: 1, target: 150 }]);
    expect(baseOf(after, 2, 'Contabilidade')).toEqual([
      { block: 2, cycle: 1, target: 75 },
      { block: 3, cycle: 1, target: 75 },
    ]);
    expect(after.sessions).toHaveLength(1);
  });

  it('intercala 2 blocos seguidos por padrão e respeita o número escolhido por matéria', async () => {
    const d = await assign('pcpe-agente-2027');
    const est = d.disciplines.find((x) => x.discipline_name === 'Estatística')!; // 120 por semana
    const port = d.disciplines.find((x) => x.discipline_name === 'Português')!; // 150 por semana
    expect(est.run_blocks).toBeNull();
    await ok(mentor, 'regeneratePlan', d.assignment.id, {
      from_week: 1,
      per_block: { [est.discipline_id]: 15, [port.discipline_id]: 30 },
    });
    let after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const w1 = after.weeks.find((w) => w.number === 1)!;
    const longestRun = (detail: PlanDetail, name: string) => {
      const seq = summarizeWeek(w1, detail.tasks, computeTaskStats(detail.tasks, detail.sessions), mixOf(detail)).baseTasks;
      let best = 0;
      let cur = 0;
      for (const t of seq) {
        cur = t.discipline_name === name ? cur + 1 : 0;
        best = Math.max(best, cur);
      }
      return best;
    };
    expect(longestRun(after, 'Estatística')).toBe(2);

    await ok(mentor, 'regeneratePlan', d.assignment.id, {
      from_week: 1,
      per_block: {},
      run_blocks: { [est.discipline_id]: 1 },
    });
    after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.disciplines.find((x) => x.discipline_id === est.discipline_id)!.run_blocks).toBe(1);
    expect(longestRun(after, 'Estatística')).toBe(1);
    expect((await rpc(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, run_blocks: { [est.discipline_id]: 99 } })).status).toBe(400);
  });

  it('mentor arrasta os blocos: a ordem manual vale para a meta e a fila do aluno', async () => {
    const d = await assign('pcpe-agente-2027');
    const w1 = d.weeks.find((w) => w.number === 1)!;
    const auto = summarizeWeek(w1, d.tasks, computeTaskStats(d.tasks, d.sessions), mixOf(d)).baseTasks.map((t) => t.id);
    const wanted = [auto[4], auto[0], auto[1]];
    expect((await rpc(student, 'reorderWeekTasks', w1.id, wanted)).status).toBe(403);
    expect((await rpc(mentor, 'reorderWeekTasks', w1.id, ['x'])).status).toBe(400);
    await ok(mentor, 'reorderWeekTasks', w1.id, wanted);
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const order = summarizeWeek(w1, after.tasks, computeTaskStats(after.tasks, after.sessions), mixOf(after)).baseTasks.map((t) => t.id);
    expect(order.slice(0, 3)).toEqual(wanted);
    expect(order).toHaveLength(auto.length);
    const seen = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(seen.tasks.find((t) => t.id === auto[4])!.locked).toBeFalsy();
    expect(seen.tasks.find((t) => t.id === auto[2])!.locked).toBe(true);
    await ok(mentor, 'reorderWeekTasks', w1.id, []);
    const reset = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(reset.tasks.every((t) => t.manual_order === null)).toBe(true);
  });

  it('mentor escolhe como misturar as matérias de cada aluno', async () => {
    const d = await assign('pcpe-agente-2027');
    const est = d.disciplines.find((x) => x.discipline_name === 'Estatística')!;
    const port = d.disciplines.find((x) => x.discipline_name === 'Português')!;
    await ok(mentor, 'regeneratePlan', d.assignment.id, {
      from_week: 1,
      per_block: { [est.discipline_id]: 15, [port.discipline_id]: 30 },
    });
    expect((await rpc(student, 'setPlanMix', d.assignment.id, 'shuffle', false)).status).toBe(403);
    expect((await rpc(mentor, 'setPlanMix', d.assignment.id, 'qualquer', false)).status).toBe(400);
    const orderOf = async () => {
      const p = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
      const w1 = p.weeks.find((w) => w.number === 1)!;
      return { p, seq: summarizeWeek(w1, p.tasks, computeTaskStats(p.tasks, p.sessions), mixOf(p)).baseTasks };
    };
    const longest = (seq: PlanDetail['tasks']) => {
      let best = 0;
      let cur = 0;
      let prev: string | null = null;
      for (const t of seq) {
        cur = t.discipline_id === prev ? cur + 1 : 1;
        prev = t.discipline_id;
        best = Math.max(best, cur);
      }
      return best;
    };

    await ok(mentor, 'setPlanMix', d.assignment.id, 'shuffle', false);
    const first = await orderOf();
    expect(first.p.assignment.mix_mode).toBe('shuffle');
    expect(first.p.assignment.mix_seed).toBeGreaterThan(0);
    expect(longest(first.seq)).toBeLessThanOrEqual(2);
    // O aluno recebe a mesma fila que o mentor vê.
    const seen = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    const open = new Set(seen.tasks.filter((t) => t.kind === 'base' && !t.locked).map((t) => t.id));
    expect(first.seq.slice(0, 3).every((t) => open.has(t.id))).toBe(true);
    // Mesmo sorteio até pedir para embaralhar de novo.
    expect((await orderOf()).seq.map((t) => t.id)).toEqual(first.seq.map((t) => t.id));
    let changed = false;
    for (let i = 0; i < 5 && !changed; i++) {
      await ok(mentor, 'setPlanMix', d.assignment.id, 'shuffle', true);
      changed = (await orderOf()).seq.map((t) => t.id).join() !== first.seq.map((t) => t.id).join();
    }
    expect(changed).toBe(true);

    await ok(mentor, 'setPlanMix', d.assignment.id, 'rotation', false);
    const rot = (await orderOf()).seq;
    // Rodízio: a primeira matéria do plano abre a meta.
    const firstDisc = [...d.disciplines].sort((a, b) => a.discipline_position - b.discipline_position)[0];
    expect(rot[0].discipline_id).toBe(firstDisc.discipline_id);
  });

  it('pelo desempenho: matéria com pior acerto vem primeiro na meta seguinte', async () => {
    const d = await assign('pcpe-agente-2027');
    const w1 = d.weeks.find((w) => w.number === 1)!;
    const w2 = d.weeks.find((w) => w.number === 2)!;
    const est = d.disciplines.find((x) => x.discipline_name === 'Estatística')!;
    const estTask = d.tasks.find((t) => t.week_id === w1.id && t.discipline_id === est.discipline_id)!;
    d.sessions.push({
      id: 'x', task_id: estTask.id, student_id: 's', session_date: w1.start_date, correct: 10, wrong: 90, blank: 0,
      resolved: 100, notes: null, created_at: '',
    });
    const mix = mixOf({ ...d, assignment: { ...d.assignment, mix_mode: 'performance' } });
    const seq = summarizeWeek(w2, d.tasks, computeTaskStats(d.tasks, d.sessions), mix).baseTasks;
    expect(seq[0].discipline_id).toBe(est.discipline_id);
  });

  it('só o mentor reorganiza e o valor precisa ser válido', async () => {
    const d = await assign('pcpe-agente-2027');
    const id = d.disciplines[0].discipline_id;
    expect((await rpc(student, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: { [id]: 30 } })).status).toBe(403);
    expect((await rpc(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: { [id]: 0 } })).status).toBe(400);
    expect((await rpc(mentor, 'regeneratePlan', d.assignment.id, { from_week: 99, per_block: {} })).status).toBe(400);
  });

  it('meta já começada fica com o número de blocos combinado, sem pular blocos (PMAL)', async () => {
    const LAW = 'pmal-soldado-2027:legislacao-pmal';
    const d = await assign('pmal-soldado-2027');
    const meta1 = d.weeks.find((w) => w.number === 1)!;
    const laws = d.tasks.filter((t) => t.week_id === meta1.id && t.discipline_id === LAW).sort((a, b) => a.position - b.position);
    // O aluno já mexeu em 4 leis da meta 1: duas com 12 de 12 e duas pela metade (todas contam como concluídas).
    const session = db.raw.prepare(
      "INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, resolved, created_at) VALUES (?, ?, 'aluno-1', '2026-12-14', ?, 0, ?, 'x')",
    );
    for (const [i, n] of [[0, 12], [1, 5], [6, 12], [9, 3]] as const) session.run(`s-${i}`, laws[i].id, n, n);

    // 36 por bloco: 216 / 36 = 6 blocos por meta.
    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: { [LAW]: 36 } });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const lawsOf = (week: number) => {
      const w = after.weeks.find((x) => x.number === week)!;
      return after.tasks
        .filter((t) => t.week_id === w.id && t.discipline_id === LAW && t.kind === 'base')
        .map((t) => ({ law: after.blocks.find((b) => b.id === t.block_id)!.position, cycle: t.cycle, target: t.question_target }))
        .sort((a, b) => a.cycle - b.cycle || a.law - b.law);
    };
    // Meta 1: as 4 leis com sessão já estão concluídas e contam como blocos; entram as leis 3 e 4 (nada pulado).
    expect(lawsOf(1)).toEqual([
      { law: 1, cycle: 1, target: 12 },
      { law: 2, cycle: 1, target: 12 },
      { law: 3, cycle: 1, target: 36 },
      { law: 4, cycle: 1, target: 36 },
      { law: 7, cycle: 1, target: 12 },
      { law: 10, cycle: 1, target: 12 },
    ]);
    // Meta 2 segue de onde a meta 1 parou, pulando as leis 7 e 10, que já estão na meta 1.
    expect(lawsOf(2).map((x) => x.law)).toEqual([5, 6, 8, 9, 11, 12]);
    expect(lawsOf(3).map((x) => x.law)).toEqual([13, 14, 15, 16, 17, 18]);
    expect(lawsOf(4)).toEqual([1, 2, 3, 4, 5, 6].map((law) => ({ law, cycle: 2, target: 36 })));
    for (const w of after.weeks) expect(lawsOf(w.number)).toHaveLength(6);
    expect(after.sessions).toHaveLength(4);
  });
});

describe('liberação de metas e ordem intercalada', () => {
  it('aluno só vê e registra a meta atual até concluí-la', async () => {
    const d = await assign('pcpe-agente-2027');
    const mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.weeks.map((w) => w.number)).toEqual([1]);
    expect(mine.locked_weeks).toBe(11);
    expect(mine.tasks.every((t) => t.week_id === mine.weeks[0].id)).toBe(true);

    const w2 = d.weeks.find((w) => w.number === 2)!;
    const w2Task = d.tasks.find((t) => t.week_id === w2.id)!;
    const blocked = await rpc(student, 'createPlanSession', { task_id: w2Task.id, correct: 1, wrong: 0 });
    expect(blocked.status).toBe(403);
    expect(blocked.error).toContain('meta 1');
    expect((await rpc(student, 'setEssaySubmitted', w2.id, true)).status).toBe(403);

    for (const t of mine.tasks.filter((x) => x.kind === 'base')) {
      await ok(student, 'createPlanSession', { task_id: t.id, correct: t.question_target, wrong: 0 });
    }
    const next = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(next.weeks.map((w) => w.number)).toEqual([1, 2]);
    expect(next.locked_weeks).toBe(10);
    expect((await rpc(student, 'createPlanSession', { task_id: w2Task.id, correct: 1, wrong: 0 })).status).toBe(200);
    // O mentor sempre vê o plano inteiro.
    expect((await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id)).weeks).toHaveLength(12);
  });

  it('intercala as matérias a cada ~60 questões, mantendo a sequência de blocos', async () => {
    const d = await assign('pcpe-agente-2027');
    const per: Record<string, number> = {};
    for (const x of d.disciplines) per[x.discipline_id] = 30;
    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: per });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    const stats = computeTaskStats(after.tasks, after.sessions);
    const order = summarizeWeek(after.weeks[0], after.tasks, stats).baseTasks;
    expect(order.slice(0, 6).map((t) => t.discipline_name)).toEqual([
      'Português', 'Português', 'Contabilidade', 'Contabilidade', 'Informática', 'Informática',
    ]);
    // Nunca mais de ~60 questões seguidas da mesma matéria.
    let run = 0;
    for (let i = 0; i < order.length; i++) {
      run = i > 0 && order[i].discipline_id === order[i - 1].discipline_id ? run + order[i].question_target : order[i].question_target;
      const others = order.slice(i + 1).some((t) => t.discipline_id !== order[i].discipline_id);
      if (others) expect(run).toBeLessThanOrEqual(75);
    }
    // Dentro de cada matéria, os blocos seguem em ordem.
    const arq = order.filter((t) => t.discipline_name === 'Arquivologia (Escrivão)').map((t) => after.blocks.find((b) => b.id === t.block_id)!.position);
    expect(arq).toEqual([1, 2, 3]);
    // Português é um bloco único, repetido.
    const port = order.filter((t) => t.discipline_name === 'Português');
    expect(port).toHaveLength(5);
    expect(new Set(port.map((t) => t.block_id)).size).toBe(1);
  });
});

describe('liberação pelo mentor', () => {
  it('aluno não vê nada até o mentor liberar; vê só os blocos marcados', async () => {
    const d = await assign('pcpe-agente-2027', 'aluno-1', { release: false });
    let mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.weeks).toHaveLength(0);
    expect(mine.tasks).toHaveLength(0);

    const w1 = d.weeks.find((w) => w.number === 1)!;
    const w1Tasks = d.tasks.filter((t) => t.week_id === w1.id);
    // Liberar um bloco libera a meta dele também.
    await ok(mentor, 'setTaskReleased', w1Tasks[0].id, true);
    mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.weeks.map((w) => w.number)).toEqual([1]);
    expect(mine.tasks.map((t) => t.id)).toEqual([w1Tasks[0].id]);
    // Bloco não liberado não aceita registro.
    expect((await rpc(student, 'createPlanSession', { task_id: w1Tasks[1].id, correct: 1, wrong: 0 })).status).toBe(403);
    expect((await rpc(student, 'createPlanSession', { task_id: w1Tasks[0].id, correct: 1, wrong: 0 })).status).toBe(200);
    expect((await rpc(student, 'setTaskReleased', w1Tasks[0].id, true)).status).toBe(403);
  });

  it('meta seguinte exige conclusão da atual e a liberação do mentor', async () => {
    const d = await assign('pcpe-agente-2027', 'aluno-1', { release: false });
    const [w1, w2] = [1, 2].map((n) => d.weeks.find((w) => w.number === n)!);
    await ok(mentor, 'setWeekReleased', w1.id, true, true);
    for (const t of d.tasks.filter((x) => x.week_id === w1.id)) {
      await ok(student, 'createPlanSession', { task_id: t.id, correct: t.question_target, wrong: 0 });
    }
    // Concluiu a meta 1, mas a 2 ainda não foi liberada pelo mentor.
    let mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.weeks.map((w) => w.number)).toEqual([1]);
    await ok(mentor, 'setWeekReleased', w2.id, true, true);
    mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.weeks.map((w) => w.number)).toEqual([1, 2]);
    // Recolher a meta esconde de novo.
    await ok(mentor, 'setWeekReleased', w2.id, false, true);
    mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.weeks.map((w) => w.number)).toEqual([1]);
  });

  it('revisões criadas pelo mentor já nascem liberadas', async () => {
    const d = await assign('pcpe-agente-2027', 'aluno-1', { release: false });
    const w1 = d.weeks[0];
    await ok(mentor, 'setWeekReleased', w1.id, true);
    const review = await ok<PlanTask>(mentor, 'createManualTask', { week_id: w1.id, kind: 'review', title: 'Anki de crase', question_target: 20 });
    expect(review.released).toBe(true);
    const mine = await ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    expect(mine.tasks.map((t) => t.id)).toEqual([review.id]);
  });
});

describe('reimportar modelo com disciplina nova (Arquivologia no PCPE)', () => {
  const ARQ = 'pcpe-agente-2027:arquivologia';

  /** O arquivo como era antes: PCPE só de Agente, sem Arquivologia e com 1.050 por semana. */
  function oldFile(): PlanFile {
    const file = structuredClone(BUNDLED_PLANS);
    const p = file.plans.find((x) => x.id === 'pcpe-agente-2027')!;
    p.role = 'Agente de Polícia';
    p.disciplines = p.disciplines.filter((d) => d.id !== ARQ);
    for (const w of p.weeks) {
      w.tasks = w.tasks.filter((t) => t.disciplineId !== ARQ);
      w.questionTarget = 1050;
    }
    p.weeklyQuestionTarget = 1050;
    p.totalQuestionTarget = 12600;
    return file;
  }

  async function assignOld(studentId: string, today = '2026-12-13') {
    await importPlanTemplates(db, oldFile(), today);
    return ok<{ id: string }>(mentor, 'assignPlan', studentId, 'pcpe-agente-2027');
  }

  const arqTasks = (assignmentId: string) =>
    db.raw
      .prepare(
        `SELECT t.*, w.number FROM plan_tasks t JOIN plan_weeks w ON w.id = t.week_id
         WHERE t.assignment_id = ? AND t.discipline_id = ? ORDER BY w.number`,
      )
      .all(assignmentId, ARQ) as { number: number; released: number; template_task_id: string; block_id: string }[];

  it('atualiza o modelo pelos mesmos IDs, sem duplicar, e leva a disciplina ao plano ativo do aluno', async () => {
    const a = await assignOld('aluno-1');
    const before = await ok<PlanDetail>(mentor, 'getPlan', a.id);
    const week1 = before.weeks.find((w) => w.number === 1)!;
    db.raw.prepare('UPDATE plan_weeks SET released = 1 WHERE id = ?').run(week1.id);
    db.raw.prepare('UPDATE plan_tasks SET released = 1, links = ? WHERE week_id = ?').run(CADERNO, week1.id);
    const first = before.tasks.find((t) => t.week_id === week1.id && t.discipline_name === 'Português')!;
    await ok(student, 'createPlanSession', { task_id: first.id, correct: 5, wrong: 1 });

    const r = await importPlanTemplates(db, BUNDLED_PLANS, '2026-12-15');
    expect(r).toMatchObject({ templates: 4, tasks: 710, studentBlocksAdded: 5, studentTasksAdded: 12 });
    expect(r.inserted).toBe(1 + 5 + 12); // disciplina + blocos + tarefas no modelo
    expect(r.updated).toBe(1 + 12); // cabeçalho do plano + meta de cada semana (1.050 -> 1.140)
    const tpl = db.raw.prepare('SELECT * FROM plan_templates WHERE id = ?').get('pcpe-agente-2027') as Record<string, unknown>;
    expect(tpl).toMatchObject({ name: 'PCPE 2027 — Agente e Escrivão', weekly_question_target: 1140, total_question_target: 13680 });

    const after = await ok<PlanDetail>(mentor, 'getPlan', a.id);
    expect(after.blocks.filter((b) => b.discipline_id === ARQ).map((b) => b.position)).toEqual([1, 2, 3, 4, 5]);
    const tasks = arqTasks(a.id);
    expect(tasks.map((t) => t.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(tasks[0].released).toBe(1); // segue a liberação da meta
    expect(tasks[1].released).toBe(0);
    expect(after.sessions).toHaveLength(1);
    // O resto do plano do aluno fica igual (mesmos IDs).
    const ids = new Set(after.tasks.map((t) => t.id));
    expect(before.tasks.every((t) => ids.has(t.id))).toBe(true);
    expect(after.tasks).toHaveLength(before.tasks.length + 12);
    // O nome do plano do aluno é uma cópia: não muda.
    expect(after.assignment.name).toBe('PCPE 2027 — Agente de Polícia');

    // De novo: nada muda.
    const again = await importPlanTemplates(db, BUNDLED_PLANS, '2026-12-15');
    expect(again).toMatchObject({ inserted: 0, updated: 0, studentBlocksAdded: 0, studentTasksAdded: 0 });
    expect(arqTasks(a.id)).toHaveLength(12);
  });

  it('não cria tarefa em meta já encerrada nem mexe em plano do histórico', async () => {
    const old = await assignOld('aluno-1');
    const active = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027'); // a anterior vai pro histórico
    await importPlanTemplates(db, BUNDLED_PLANS, '2026-12-27'); // metas 1 e 2 já terminaram
    expect(arqTasks(old.id)).toHaveLength(0);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM plan_blocks WHERE assignment_id = ? AND discipline_id = ?').get(old.id, ARQ)).toEqual({ n: 0 });
    expect(arqTasks(active.id).map((t) => t.number)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('plano atribuído já com a disciplina não ganha nada repetido', async () => {
    await ok(mentor, 'importPlanTemplates');
    const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
    const r = await ok<PlanImportResult>(mentor, 'importPlanTemplates');
    expect(r).toMatchObject({ inserted: 0, updated: 0, studentBlocksAdded: 0, studentTasksAdded: 0 });
    expect(arqTasks(a.id)).toHaveLength(12);
  });

  it('atualiza tópico de bloco que mudou no arquivo, sem trocar o ID', async () => {
    await ok(mentor, 'importPlanTemplates');
    const file = structuredClone(BUNDLED_PLANS);
    file.plans[0].disciplines[0].blocks[0].topic = 'Tópico revisto.';
    const r = await importPlanTemplates(db, file);
    expect(r).toMatchObject({ inserted: 0, updated: 1 });
    expect(db.raw.prepare('SELECT topic FROM plan_template_blocks WHERE id = ?').get('pcpe-agente-2027:portugues:b01')).toEqual({
      topic: 'Tópico revisto.',
    });
  });
});

describe('bloco sem caderno e meta seguinte', () => {
  /** Metas 1 e 2 liberadas; os `missing` primeiros blocos da meta 1 ficam sem caderno. */
  async function setup(missing: number) {
    const d = await assign('pcpe-agente-2027', 'aluno-1', { release: false });
    const [w1, w2] = [1, 2].map((n) => d.weeks.find((w) => w.number === n)!);
    await ok(mentor, 'setWeekReleased', w1.id, true, true);
    await ok(mentor, 'setWeekReleased', w2.id, true, true);
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 5);
    const base = d.tasks.filter((t) => t.week_id === w1.id && t.kind === 'base');
    const without = base.slice(0, missing);
    for (const t of without) semCaderno(t.id);
    const finish = async (tasks: PlanTask[]) => {
      // O mentor lança pelo aluno para não depender da ordem da fila.
      for (const t of tasks) {
        await ok(mentor, 'createPlanSession', { task_id: t.id, correct: t.question_target, wrong: 0 });
      }
    };
    const weeks = async () => (await ok<PlanDetail>(student, 'getPlan', d.assignment.id)).weeks.map((w) => w.number);
    const addCaderno = (t: PlanTask) => db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(CADERNO, t.id);
    return { d, w1, w2, base, without, visible: base.slice(missing), finish, weeks, addCaderno };
  }

  it('blocos liberados sem caderno não seguram a meta seguinte; os visíveis sim', async () => {
    const s = await setup(4);
    await s.finish(s.visible.slice(1));
    expect(await s.weeks()).toEqual([1]);
    await s.finish(s.visible.slice(0, 1));
    expect(await s.weeks()).toEqual([1, 2]);
    const w2Task = s.d.tasks.find((t) => t.week_id === s.w2.id)!;
    const mine = await ok<PlanDetail>(student, 'getPlan', s.d.assignment.id);
    const open = mine.tasks.find((t) => t.week_id === w2Task.week_id && !t.locked)!;
    expect((await rpc(student, 'createPlanSession', { task_id: open.id, correct: 1, wrong: 0 })).status).toBe(200);

    // O mentor continua vendo na Visão geral o que falta na meta 1.
    const [b] = await ok<Array<{ current_week: number; weeks: Array<{ number: number; no_caderno: unknown[] }> }>>(mentor, 'releaseBacklog');
    expect(b.current_week).toBe(2);
    expect(b.weeks.map((w) => w.number)).toEqual([1, 2, 3, 4]);
    expect(b.weeks[0].no_caderno).toHaveLength(4);
  });

  it('caderno colocado depois: o bloco aparece na meta 1 e a meta 2, já aberta, não some', async () => {
    const s = await setup(2);
    await s.finish(s.visible);
    expect(await s.weeks()).toEqual([1, 2]);
    s.addCaderno(s.without[0]);
    expect(await s.weeks()).toEqual([1, 2]);
    const mine = await ok<PlanDetail>(student, 'getPlan', s.d.assignment.id);
    expect(mine.tasks.find((t) => t.id === s.without[0].id)?.locked).toBeFalsy();
    expect((await rpc(student, 'createPlanSession', { task_id: s.without[0].id, correct: 1, wrong: 0 })).status).toBe(200);
    expect((await rpc(student, 'setEssaySubmitted', s.w2.id, true)).status).toBe(200);
    // Recolher a meta 2 continua valendo.
    await ok(mentor, 'setWeekReleased', s.w2.id, false, true);
    expect(await s.weeks()).toEqual([1]);
  });

  it('caderno colocado antes de a meta 2 abrir: o bloco entra na conta da meta 1', async () => {
    const s = await setup(1);
    s.addCaderno(s.without[0]);
    await s.finish(s.visible);
    expect(await s.weeks()).toEqual([1]);
    await s.finish(s.without);
    expect(await s.weeks()).toEqual([1, 2]);
  });

  it('meta em que nenhum bloco tem caderno não abre a seguinte', async () => {
    const s = await setup(0);
    for (const t of db.raw.prepare('SELECT id FROM plan_tasks WHERE week_id = ?').all(s.w1.id) as { id: string }[]) semCaderno(t.id);
    expect(await s.weeks()).toEqual([1]);
  });
});

describe('ignorar blocos da meta', () => {
  type Backlog = Array<{
    current_week: number;
    open_tasks: number;
    weeks: Array<{ number: number; released: boolean; ignored: number; hidden: unknown[]; no_caderno: unknown[]; progress: { blocks_total: number } }>;
  }>;
  async function setup() {
    const d = await assign('pcpe-agente-2027', 'aluno-1');
    await ok(mentor, 'setPlanOpenBlocks', d.assignment.id, 0);
    const baseOf = (n: number) => {
      const w = d.weeks.find((x) => x.number === n)!;
      return d.tasks.filter((t) => t.week_id === w.id && t.kind === 'base');
    };
    const finish = async (tasks: PlanTask[]) => {
      for (const t of tasks) await ok(mentor, 'createPlanSession', { task_id: t.id, correct: t.question_target, wrong: 0 });
    };
    const mine = () => ok<PlanDetail>(student, 'getPlan', d.assignment.id);
    const weeks = async () => (await mine()).weeks.map((w) => w.number);
    return { d, baseOf, finish, mine, weeks };
  }

  it('o aluno não vê nem registra, o bloco sai da conta e não segura a próxima meta; reativar desfaz', async () => {
    const s = await setup();
    const [a, b, ...rest] = s.baseOf(1);
    expect(await ok<number>(mentor, 'setTasksIgnored', [a.id, b.id], true)).toBe(2);
    expect(await ok<number>(mentor, 'setTasksIgnored', [a.id], true)).toBe(0);

    const seen = (await s.mine()).tasks.map((t) => t.id);
    expect(seen).not.toContain(a.id);
    expect(seen).toContain(rest[0].id);
    expect((await rpc(student, 'createPlanSession', { task_id: a.id, correct: 1, wrong: 0 })).status).toBe(403);

    // Para o mentor a meta conta só os outros blocos, e o ignorado não vira pendência.
    const full = await ok<PlanDetail>(mentor, 'getPlan', s.d.assignment.id);
    const week1 = full.weeks.find((w) => w.number === 1)!;
    const sum = summarizeWeek(week1, full.tasks, computeTaskStats(full.tasks, full.sessions));
    expect(sum.baseTasks).toHaveLength(rest.length);
    expect(sum.ignoredTasks.map((t) => t.id).sort()).toEqual([a.id, b.id].sort());
    expect(sum.baseTarget).toBe(rest.reduce((n, t) => n + t.question_target, 0));
    const [backlog] = await ok<Backlog>(mentor, 'releaseBacklog');
    expect(backlog.weeks[0]).toMatchObject({ number: 1, ignored: 2, hidden: [], no_caderno: [] });
    expect(backlog.weeks[0].progress.blocks_total).toBe(rest.length);

    // O mesmo bloco nas outras metas não muda.
    expect(full.tasks.filter((t) => t.ignored)).toHaveLength(2);

    await s.finish(rest);
    expect(await s.weeks()).toEqual([1, 2]);
    const done = db.raw.prepare("SELECT ref_id FROM mentor_notifications WHERE kind = 'week_done'").all();
    expect(done).toHaveLength(0); // sessões lançadas pelo mentor não avisam

    expect(await ok<number>(mentor, 'setTasksIgnored', [a.id, b.id], false)).toBe(2);
    expect((await s.mine()).tasks.map((t) => t.id)).toContain(a.id);
    expect(await s.weeks()).toEqual([1, 2]); // a meta 2 já aberta não some
  });

  it('meta toda ignorada não segura a seguinte, mesmo fechada', async () => {
    const s = await setup();
    await ok(mentor, 'setTasksIgnored', s.baseOf(2).map((t) => t.id), true);
    await ok(mentor, 'setWeekReleased', s.d.weeks.find((w) => w.number === 2)!.id, false);
    expect(await s.weeks()).toEqual([1]);
    await s.finish(s.baseOf(1));
    const plan = await s.mine();
    expect(plan.weeks.map((w) => w.number)).toEqual([1, 3]);
    expect(plan.locked_weeks).toBe(s.d.weeks.length - 3);
    // Primeira meta toda ignorada: abre a seguinte, mas só ela.
    const other = await assign('pppe-policial-penal-2027', 'aluno-2');
    const first = other.weeks.find((w) => w.number === 1)!;
    await ok(mentor, 'setTasksIgnored', other.tasks.filter((t) => t.week_id === first.id).map((t) => t.id), true);
    const outro = await loginAs('outro@x.com', '1234');
    expect((await ok<PlanDetail>(outro, 'getPlan', other.assignment.id)).weeks.map((w) => w.number)).toEqual([1, 2]);
  });

  it('só o mentor; recusa bloco com questões feitas, revisão e lista inválida', async () => {
    const s = await setup();
    const [a, b] = s.baseOf(1);
    expect((await rpc(student, 'setTasksIgnored', [a.id], true)).status).toBe(403);
    await ok(student, 'createPlanSession', { task_id: a.id, correct: 1, wrong: 0 });
    expect((await rpc(mentor, 'setTasksIgnored', [a.id, b.id], true)).status).toBe(409);
    const review = await ok<PlanTask>(mentor, 'createManualTask', { week_id: a.week_id, kind: 'review', title: 'R', question_target: 5 });
    expect((await rpc(mentor, 'setTasksIgnored', [review.id], true)).status).toBe(400);
    expect((await rpc(mentor, 'setTasksIgnored', [], true)).status).toBe(400);
    expect((await rpc(mentor, 'setTasksIgnored', [b.id], 'sim')).status).toBe(400);
    expect((await rpc(mentor, 'setTasksIgnored', ['nao-existe'], true)).status).toBe(404);
  });

  it('reorganizar mantém o bloco ignorado e não o recria na mesma meta', async () => {
    const LAW = 'pmal-soldado-2027:legislacao-pmal';
    const d = await assign('pmal-soldado-2027');
    const meta1 = d.weeks.find((w) => w.number === 1)!;
    const laws = d.tasks.filter((t) => t.week_id === meta1.id && t.discipline_id === LAW);
    await ok(mentor, 'setTasksIgnored', [laws[2].id], true);
    // "Edital inteiro em cada meta": um bloco por lei, em todas as metas.
    await ok(mentor, 'regeneratePlan', d.assignment.id, { from_week: 1, per_block: { [LAW]: 12 } });
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    for (const w of after.weeks) {
      const list = after.tasks.filter((t) => t.week_id === w.id && t.discipline_id === LAW);
      expect(new Set(list.map((t) => t.block_id)).size).toBe(list.length);
      expect(list).toHaveLength(laws.length);
    }
    expect(after.tasks.filter((t) => t.ignored).map((t) => t.id)).toEqual([laws[2].id]);
  });
});

describe('falta liberar (visão do mentor)', () => {
  it('lista meta não liberada, blocos ocultos e sem caderno; só o mentor consulta', async () => {
    const d = await assign('pcpe-agente-2027', 'aluno-1', { release: false });
    type Backlog = Array<{
      student_id: string;
      open_tasks: number;
      current_week: number;
      weeks: Array<{
        id: string;
        number: number;
        released: boolean;
        hidden: unknown[];
        no_caderno: unknown[];
        progress: { blocks_done: number; blocks_total: number; questions_done: number; questions_target: number };
      }>;
    }>;
    expect((await rpc(student, 'releaseBacklog')).status).toBe(403);

    let [b] = await ok<Backlog>(mentor, 'releaseBacklog');
    expect(b.student_id).toBe('aluno-1');
    expect(b.open_tasks).toBe(0);
    expect(b.current_week).toBe(0);
    expect(b.weeks.map((w) => w.number)).toEqual([1, 2, 3]);
    const week1 = d.weeks.find((w) => w.number === 1)!;
    const base1 = d.tasks.filter((t) => t.week_id === week1.id && t.kind === 'base');
    expect(b.weeks[0].released).toBe(false);
    expect(b.weeks[0].hidden).toHaveLength(base1.length);

    // Libera a meta 1 inteira; um bloco fica sem caderno.
    await ok(mentor, 'setWeekReleased', week1.id, true, true);
    semCaderno(base1[0].id);
    [b] = await ok<Backlog>(mentor, 'releaseBacklog');
    expect(b.current_week).toBe(1);
    expect(b.open_tasks).toBe(base1.length - 1);
    expect(b.weeks[0]).toMatchObject({ number: 1, released: true, hidden: [] });
    expect(b.weeks[0].no_caderno).toEqual([expect.objectContaining({ id: base1[0].id })]);
    expect(b.weeks.map((w) => w.number)).toEqual([1, 2, 3]);

    // Progresso do que o aluno vê: blocos liberados com caderno.
    const target = base1.slice(1).reduce((n, t) => n + t.question_target, 0);
    expect(b.weeks[0].progress).toEqual({
      blocks_done: 0,
      blocks_total: base1.length - 1,
      questions_done: 0,
      questions_target: target,
    });
    await ok(student, 'createPlanSession', { task_id: base1[1].id, correct: 7, wrong: 3 });
    [b] = await ok<Backlog>(mentor, 'releaseBacklog');
    const w1 = b.weeks[0] as unknown as {
      progress: { questions_done: number; blocks_done: number };
      open: Array<{ id: string; done: number; target: number }>;
    };
    // Com uma sessão o bloco conta como concluído (sai dos abertos), e as questões contam no progresso.
    expect(w1.progress.questions_done).toBe(Math.min(10, base1[1].question_target));
    expect(w1.progress.blocks_done).toBe(1);
    expect(w1.open.find((t) => t.id === base1[1].id)).toBeUndefined();
    expect(b.weeks[1].progress.blocks_total).toBe(0); // meta 2 não liberada
  });
});

describe('rank e dias seguidos com o plano semanal', () => {
  it('as sessões e os blocos concluídos do plano chegam no carregamento dos dados; cada aluno só recebe os seus', async () => {
    const d = await assign('pmpe-soldado-2027');
    const base = d.tasks.filter((t) => t.week_id === d.weeks[0].id && t.kind === 'base');
    // Um bloco sem caderno: não aparece para o aluno e não entra na conta das metas.
    semCaderno(base[base.length - 1].id);
    const first = base[0];
    await ok(student, 'createPlanSession', { task_id: first.id, correct: first.question_target - 5, wrong: 5 });
    type Data = { planStudy: PlanStudy };
    const mine = (await ok<Data>(student, 'fetchAllData')).planStudy;
    expect(mine.goals).toEqual([{ student_id: 'aluno-1', done: 1, total: base.length - 1 }]);
    expect(mine.sessions).toEqual([
      expect.objectContaining({ student_id: 'aluno-1', discipline_id: first.discipline_id, resolved: first.question_target, wrong: 5 }),
    ]);
    expect((await ok<Data>(mentor, 'fetchAllData')).planStudy).toEqual(mine);

    const other = await loginAs('outro@x.com', '1234');
    expect((await ok<Data>(other, 'fetchAllData')).planStudy).toEqual({ goals: [], sessions: [], bank: [], times: [], cards: [], cardsDue: [] });

    // Trocar de plano não apaga as questões já feitas.
    await ok(mentor, 'assignPlan', 'aluno-1', 'pppe-policial-penal-2027');
    const later = (await ok<Data>(student, 'fetchAllData')).planStudy;
    expect(later.sessions).toHaveLength(1);
    expect(later.goals).toEqual([{ student_id: 'aluno-1', done: 0, total: 0 }]);
  });
});
