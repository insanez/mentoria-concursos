import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { STUDENT_QUESTIONS_ENABLED } from '@/lib/question-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlashcardList } from '@/lib/flashcard-types';
import { revisitedTaskIds } from '@/lib/plan-calc';
import type { PlanDetail, PlanTask } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { PlanDetailView } from './plan-detail-view';
import { PlanSettings } from './plan-settings';
import { TEC_TUTORIAL_KEY } from './tec-tutorial';

beforeEach(() => window.localStorage.clear());

const task = (over: Partial<PlanTask>): PlanTask => ({
  id: 't1',
  assignment_id: 'a1',
  week_id: 'w1',
  kind: 'base',
  template_task_id: null,
  block_id: 'b1',
  discipline_id: 'd1',
  discipline_name: 'Português',
  cycle: 1,
  title: null,
  question_target: 150,
  links: [{ title: 'Caderno QC', url: 'https://example.com/caderno' }],
  instructions: 'Corrija todas as questões.',
  replaces_task_id: null,
  position: 1,
  released: true,
  ...over,
});

const detail: PlanDetail = {
  assignment: {
    id: 'a1',
    student_id: 's1',
    template_id: 'tpl',
    name: 'PCPE 2027',
    status: 'active',
    assigned_at: '2026-12-13',
    archived_at: null,
    open_blocks: 3,
  },
  blocks: [
    {
      id: 'b1',
      assignment_id: 'a1',
      template_block_id: null,
      discipline_id: 'd1',
      discipline_name: 'Português',
      discipline_position: 1,
      position: 3,
      topic: 'Interpretação, compreensão, gêneros, tipologia e ortografia.',
      article_range: null,
    },
  ],
  weeks: [
    {
      id: 'w1',
      assignment_id: 'a1',
      number: 1,
      start_date: '2026-12-13',
      end_date: '2026-12-19',
      question_target: 1050,
      essay_topic: null,
      essay_submitted_at: null,
      essay_notes: null,
      released: true,
    },
  ],
  tasks: [task({}), task({ id: 't2', discipline_name: 'Direito Penal', discipline_id: 'd2', block_id: null, released: false })],
  sessions: [
    {
      id: 'x1',
      task_id: 't1',
      student_id: 's1',
      session_date: '2026-12-13',
      correct: 40,
      wrong: 10,
      blank: 0,
      resolved: 50,
      notes: null,
      created_at: '2026-12-13',
    },
  ],
  locked_weeks: 0,
  disciplines: [],
  today: '2026-12-13',
};

function setup(isMentor: boolean, d: PlanDetail = detail) {
  render(<PlanDetailView detail={d} isMentor={isMentor} onReload={vi.fn(async () => {})} onError={vi.fn()} />);
}

describe('tarefas da meta em linha única', () => {
  it('mostra cada tarefa em uma linha e abre o pop-up com tudo ao clicar (aluno)', () => {
    // Sem sessão: com qualquer sessão o bloco já conta como concluído.
    setup(false, { ...detail, sessions: [] });
    const row = screen.getByRole('button', { name: /Português: Interpretação.*0 de 150 questões/ });
    expect(screen.queryByText('Corrija todas as questões.')).toBeNull();
    fireEvent.click(row);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Corrija todas as questões.')).toBeTruthy();
    expect(within(dialog).getByText('Caderno QC')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Registrar sessão/ })).toBeTruthy();
  });

  it('aluno: caderno do TEC abre num quadro dentro do pop-up, com o link compartilhado convertido', () => {
    const tec = { title: 'Caderno TEC', url: 'https://www.tecconcursos.com.br/s/Ex4' };
    setup(false, { ...detail, sessions: [], tasks: [task({ links: [tec, { title: 'Caderno QC', url: 'https://example.com/caderno' }] })] });
    fireEvent.click(screen.getByRole('button', { name: /Português: Interpretação/ }));
    const dialog = screen.getByRole('dialog');
    // só o link do TEC ganha o botão
    expect(within(dialog).getAllByRole('button', { name: /Resolver aqui/ })).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: /Resolver aqui/ }));
    const frame = screen.getByTitle(/Caderno do TEC:/) as HTMLIFrameElement;
    expect(frame.src).toBe('https://www.tecconcursos.com.br/caderno/Ex4');
    expect(screen.getByRole('link', { name: /Abrir no TEC/ }).getAttribute('href')).toBe(tec.url);
  });

  it('aluno: mini tutorial do "Resolver aqui" só na primeira vez, e "Experimentar agora" abre o caderno', () => {
    const tec = { title: 'Caderno TEC', url: 'https://www.tecconcursos.com.br/s/Ex4' };
    const d = { ...detail, sessions: [], tasks: [task({ links: [tec] })] };
    const { unmount } = render(<PlanDetailView detail={d} isMentor={false} onReload={vi.fn(async () => {})} onError={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Português: Interpretação/ }));
    const card = within(screen.getByRole('dialog')).getByRole('region', { name: /Novidade: Resolver aqui/ });
    fireEvent.click(within(card).getByRole('button', { name: /Experimentar agora/ }));
    expect((screen.getByTitle(/Caderno do TEC:/) as HTMLIFrameElement).src).toBe('https://www.tecconcursos.com.br/caderno/Ex4');
    expect(window.localStorage.getItem(TEC_TUTORIAL_KEY)).toBeTruthy();
    unmount();
    // Segunda vez: sem tutorial, mas dá para rever pelo "Como funciona?"
    setup(false, d);
    fireEvent.click(screen.getByRole('button', { name: /Português: Interpretação/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('region', { name: /Novidade/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: /Como funciona/ }));
    expect(within(dialog).getByRole('region', { name: /Novidade/ })).toBeTruthy();
  });

  it('sem tutorial em bloco sem caderno do TEC', () => {
    setup(false, { ...detail, sessions: [] });
    fireEvent.click(screen.getByRole('button', { name: /Português: Interpretação/ }));
    expect(within(screen.getByRole('dialog')).queryByRole('region', { name: /Novidade/ })).toBeNull();
  });

  it('mentor: pop-up com sessões abertas e as ações do mentor separadas', () => {
    setup(true);
    fireEvent.click(screen.getByRole('button', { name: /^Português ·/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Português: / }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/50 resolvidas/)).toBeTruthy();
    expect(within(dialog).getByText('Ações do mentor')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Lançar sessão pelo aluno/ })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Editar tarefa/ })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /^Registrar sessão/ })).toBeNull();
  });

  it('mentor: ações da meta e linha oculta marcada, sem os ajustes do plano', () => {
    setup(true);
    expect(screen.getByText(/O aluno vê até a meta 1/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Revisão ou complemento/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Prazo e redação/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Direito Penal ·/ }));
    expect(within(screen.getByRole('button', { name: /^Direito Penal: / })).getByText('Oculta')).toBeTruthy();
    expect(screen.queryByLabelText('Blocos abertos por vez:')).toBeNull(); // fica na aba Ajustes da ficha
  });

  it.each([true, false])('bloco com as questões atingidas aparece concluído em todos os lugares, sem confirmação (mentor: %s)', (isMentor) => {
    const reached = {
      ...detail,
      tasks: [task({ question_target: 20 }), task({ id: 't2', question_target: 20, position: 2 }), task({ id: 't3', question_target: 20, position: 3 })],
      sessions: [{ ...detail.sessions[0], correct: 15, wrong: 5, resolved: 20 }],
    };
    render(<PlanDetailView detail={reached} isMentor={isMentor} onReload={vi.fn(async () => {})} onError={vi.fn()} />);
    expect(screen.getByText(/1\/3 tarefas concluídas/)).toBeTruthy();
    if (isMentor) {
      expect(screen.getByText(/1\/3 concluídas/)).toBeTruthy();
      expect(screen.getByText('1 de 3')).toBeTruthy(); // contador da matéria
      fireEvent.click(screen.getByRole('button', { name: /^Português ·/ }));
    } else {
      expect(screen.getByText(/1\/3 concluídos/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Conclu/ }));
    }
    const row = screen.getByRole('button', { name: /Concluída\. 20 de 20 questões/ });
    expect(row.querySelector('.bg-emerald-600')).toBeTruthy(); // círculo marcado
    expect(row.querySelector('.bg-emerald-500')).toBeTruthy(); // barra de concluído
    fireEvent.click(row);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Concluída')).toBeTruthy();
    expect(within(dialog).getByText(/Concluída em/)).toBeTruthy();
    expect(within(dialog).queryByRole('checkbox', { name: /corre|corrig/i })).toBeNull();
  });

  it('aluno: blocos na fila ficam recolhidos e não abrem o pop-up', () => {
    const queued = {
      ...detail,
      sessions: [],
      tasks: [task({}), task({ id: 't3', position: 2, locked: true, links: [], instructions: null })],
    };
    render(<PlanDetailView detail={queued} isMentor={false} onReload={vi.fn(async () => {})} onError={vi.fn()} />);
    expect(screen.getByText('Liberados agora')).toBeTruthy();
    const fila = screen.getByRole('button', { name: /Na fila/ });
    expect(screen.getAllByRole('button', { name: /^Português: / })).toHaveLength(1);
    fireEvent.click(fila);
    expect(screen.getAllByText(/Interpretação, compreensão/).length).toBeGreaterThan(1);
    expect(screen.getAllByRole('button', { name: /^Português: / })).toHaveLength(1);
  });

  it('mentor: modo "Ordem do aluno" com setas para mudar a posição', async () => {
    const onReload = vi.fn(async () => {});
    render(<PlanDetailView detail={detail} isMentor onReload={onReload} onError={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Ordem do aluno/ }));
    expect(screen.getByRole('button', { name: /Subir Português/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Descer Português/ })).not.toBeDisabled();
  });
});

describe('aviso de flashcards em bloco já estudado', () => {
  // t1 já tem sessão; t3 é o mesmo bloco de novo; t4 é de um bloco ainda não estudado.
  const repeated: PlanDetail = {
    ...detail,
    blocks: [...detail.blocks, { ...detail.blocks[0], id: 'b2', position: 4, topic: 'Crase.' }],
    tasks: [
      task({}),
      task({ id: 't3', cycle: 2, position: 2 }),
      task({ id: 't4', block_id: 'b2', cycle: 2, position: 3 }),
    ],
  };
  const card = {
    id: 'c1', subject: 'Português', topic: detail.blocks[0].topic, state: 'new', suspended: false, due_at: '2026-12-13T00:00:00.000Z',
  };
  const flashcards = {
    cards: [card], day_start: '2026-12-13T03:00:00.000Z', day_end: '2026-12-14T03:00:00.000Z',
  } as unknown as FlashcardList;

  it('aluno: marca só o bloco repetido e abre os flashcards daquele assunto', () => {
    const onOpenFlashcards = vi.fn();
    render(
      <PlanDetailView
        detail={repeated}
        isMentor={false}
        onReload={vi.fn(async () => {})}
        onError={vi.fn()}
        flashcards={flashcards}
        onOpenFlashcards={onOpenFlashcards}
      />,
    );
    const marked = screen.getAllByRole('button', { name: /Estude os flashcards antes/ });
    expect(marked).toHaveLength(1);
    expect(marked[0].getAttribute('aria-label')).toMatch(/0 de 150 questões/);
    fireEvent.click(marked[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Antes das questões, estude seus flashcards deste assunto/)).toBeTruthy();
    expect(within(dialog).getByText('Corrija todas as questões.')).toBeTruthy(); // instruções do mentor intactas
    fireEvent.click(within(dialog).getByRole('button', { name: /Fazer flashcards deste assunto \(1\)/ }));
    expect(onOpenFlashcards).toHaveBeenCalledWith({ subject: 'Português', topic: detail.blocks[0].topic, study: true });
  });

  it('aluno em dia com os cards: o bloco abre o treino livre em vez da lista', () => {
    const onOpenFlashcards = vi.fn();
    const later = { ...card, state: 'review', due_at: '2026-12-15T12:00:00.000Z' };
    render(
      <PlanDetailView
        detail={repeated}
        isMentor={false}
        onReload={vi.fn(async () => {})}
        onError={vi.fn()}
        flashcards={{ ...flashcards, cards: [later, { ...later, id: 'c2', suspended: true }] } as unknown as FlashcardList}
        onOpenFlashcards={onOpenFlashcards}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Estude os flashcards antes/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Treinar de novo (1)' }));
    expect(onOpenFlashcards).toHaveBeenCalledWith({ subject: 'Português', topic: detail.blocks[0].topic, practice: true });
  });

  it('mentor: vê o mesmo aviso, sem botão', () => {
    render(<PlanDetailView detail={repeated} isMentor onReload={vi.fn(async () => {})} onError={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Português ·/ }));
    fireEvent.click(screen.getByRole('button', { name: /Estude os flashcards antes/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Aviso para o aluno: antes das questões/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /flashcards/i })).toBeNull();
  });

  it('a primeira vez no bloco não vira repetição depois que a segunda começa', () => {
    const second = { ...detail.sessions[0], id: 'x2', task_id: 't3', session_date: '2026-12-20', created_at: '2026-12-20' };
    expect([...revisitedTaskIds(repeated.tasks, [second, detail.sessions[0]])]).toEqual(['t3']);
    expect([...revisitedTaskIds(repeated.tasks, [])]).toEqual([]);
  });
});

describe('atalho para o banco de questões', () => {
  const linked: PlanDetail = { ...detail, blocks: detail.blocks.map((b) => ({ ...b, template_block_id: 'tpl:b1' })) };
  const show = (isMentor: boolean, blocks: string[], questionBank = false) => {
    const onOpenQuestions = vi.fn();
    render(
      <PlanDetailView
        detail={questionBank ? { ...linked, tasks: linked.tasks.map((t) => ({ ...t, question_bank: true })) } : linked}
        isMentor={isMentor}
        onReload={async () => {}}
        onError={() => {}}
        questionBlocks={new Set(blocks)}
        onOpenQuestions={onOpenQuestions}
      />,
    );
    // No painel do mentor as tarefas ficam dentro do grupo da matéria.
    for (const b of screen.queryAllByRole('button', { expanded: false })) fireEvent.click(b);
    return onOpenQuestions;
  };

  it('o mentor abre as questões do bloco', () => {
    const onOpenQuestions = show(true, ['tpl:b1']);
    fireEvent.click(screen.getAllByRole('button', { name: /^Questões: / })[0]);
    expect(onOpenQuestions).toHaveBeenCalledWith('tpl:b1');
  });

  it('o aluno abre as questões do bloco com "Questões do banco"', () => {
    const onOpenQuestions = show(false, ['tpl:b1'], true);
    fireEvent.click(screen.getAllByRole('button', { name: /^Questões: / })[0]);
    expect(onOpenQuestions).toHaveBeenCalledWith('tpl:b1');
  });

  it('em bloco sem "Questões do banco", o aluno só tem o atalho com a aba Questões ligada', () => {
    show(false, ['tpl:b1']);
    const buttons = screen.queryAllByRole('button', { name: /^Questões: / });
    if (STUDENT_QUESTIONS_ENABLED) expect(buttons.length).toBeGreaterThan(0);
    else expect(buttons).toHaveLength(0);
  });

  it('o pop-up do bloco também leva direto às questões', () => {
    const onOpenQuestions = show(false, ['tpl:b1'], true);
    fireEvent.click(screen.getByRole('button', { name: /Português: Interpretação.*questões/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Resolver questões/ }));
    expect(onOpenQuestions).toHaveBeenCalledWith('tpl:b1');
  });

  it('não aparece em bloco que ainda está na fila do aluno', () => {
    const locked: PlanDetail = { ...linked, tasks: linked.tasks.map((t) => ({ ...t, locked: true })) };
    render(
      <PlanDetailView detail={locked} isMentor={false} onReload={async () => {}} onError={() => {}} questionBlocks={new Set(['tpl:b1'])} onOpenQuestions={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /^Questões: / })).toBeNull();
  });

  it('não aparece em bloco sem questões aprovadas', () => {
    show(true, ['outro']);
    expect(screen.queryByRole('button', { name: /^Questões: / })).toBeNull();
  });
});

describe('aviso do sininho abre o que ele descreve (mentor)', () => {
  const props = { isMentor: true, onReload: vi.fn(async () => {}), onError: vi.fn() };
  const twoWeeks: PlanDetail = {
    ...detail,
    weeks: [...detail.weeks, { ...detail.weeks[0], id: 'w2', number: 2, start_date: '2026-12-20', end_date: '2026-12-26' }],
    tasks: [...detail.tasks, task({ id: 't3', week_id: 'w2', discipline_name: 'Direito Constitucional', block_id: null })],
  };

  it('aviso de bloco: abre o pop-up da tarefa com as sessões, mesmo em outra meta', () => {
    const done = vi.fn();
    render(
      <PlanDetailView
        {...props}
        detail={{ ...twoWeeks, today: '2026-12-21' }}
        focus={{ studentId: 's1', assignmentId: 'a1', kind: 'task', refId: 't1', nonce: 7 }}
        onFocusDone={done}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Corrija todas as questões.')).toBeTruthy();
    expect(within(dialog).getByText(/40/)).toBeTruthy();
    expect(done).toHaveBeenCalledWith(7);
    // a meta mostrada atrás do pop-up é a da tarefa (Meta 1), não a atual (Meta 2)
    expect(screen.getAllByText('Meta 1').length).toBeGreaterThan(0);
  });

  it('aviso de meta: mostra a meta do aviso, sem pop-up', () => {
    render(
      <PlanDetailView {...props} detail={twoWeeks} focus={{ studentId: 's1', assignmentId: 'a1', kind: 'week', refId: 'w2', nonce: 1 }} />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Direito Constitucional/ })).toBeTruthy();
  });

  it('tarefa que não existe mais: avisa em vez de abrir', () => {
    render(<PlanDetailView {...props} detail={detail} focus={{ studentId: 's1', assignmentId: 'a1', kind: 'task', refId: 'sumiu', nonce: 2 }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/não está mais no plano/)).toBeTruthy();
  });
});

describe('ajustes do plano (mentor)', () => {
  it('muda os blocos abertos e abre os intervalos de artigos', async () => {
    const setOpen = vi.spyOn(plansApi, 'setOpenBlocks').mockResolvedValue(undefined as never);
    const onReload = vi.fn(async () => {});
    render(<PlanSettings detail={detail} onReload={onReload} lowAccuracyThreshold={65} />);
    fireEvent.change(screen.getByLabelText('Blocos abertos por vez:'), { target: { value: '5' } });
    expect(setOpen).toHaveBeenCalledWith('a1', 5);
    await waitFor(() => expect(onReload).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Blocos e artigos/ }));
    expect(screen.getByLabelText('Intervalo de artigos')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Questões por bloco' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    setOpen.mockRestore();
  });
});

describe('ignorar blocos (mentor)', () => {
  const tasks = [
    task({ id: 't1', links: [] }),
    task({ id: 't2', discipline_name: 'Direito Penal', discipline_id: 'd2', block_id: null, title: 'Furto' }),
    task({ id: 't3', discipline_name: 'Informática', discipline_id: 'd3', block_id: null, title: 'Excel', ignored: true }),
  ];
  const d: PlanDetail = { ...detail, sessions: [], tasks };

  it('ignora um bloco, todos os sem caderno e reativa; o ignorado fica fora da conta', async () => {
    const set = vi.spyOn(plansApi, 'setTasksIgnored').mockResolvedValue(1);
    setup(true, d);
    expect(screen.getByText(/0\/2 tarefas concluídas/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ignorar 1 sem caderno/ }));
    expect(set).toHaveBeenLastCalledWith(['t1'], true);
    fireEvent.click(screen.getByRole('button', { name: /Direito Penal.*1 bloco/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ignorar: Furto' }));
    expect(set).toHaveBeenLastCalledWith(['t2'], true);
    fireEvent.click(screen.getByRole('button', { name: /Ignorados.*1 bloco/ }));
    expect(screen.getByText('Ignorado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reativar: Excel' }));
    expect(set).toHaveBeenLastCalledWith(['t3'], false);
    set.mockRestore();
  });

  it('o aluno não tem os botões', () => {
    setup(false, { ...d, tasks: tasks.slice(1, 2) });
    expect(screen.queryByRole('button', { name: /Ignorar/ })).toBeNull();
  });
});
