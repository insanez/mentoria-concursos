# CLAUDE.md — Mentoria Concursos

Sistema web minimalista para preparação de alunos para concursos públicos, com painel do **Mentor** e painel do **Aluno**, edital verticalizado compartilhável, metas sequenciais (fila ordenada), registro rápido de questões e modo visual configurável com sistema de ranks (*Solo Leveling* E → S).

## Stack & Ferramentas

- **Frontend:** React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + shadcn/ui (Radix UI) + Recharts + Lucide icons
- **Backend:** um Cloudflare Worker (`worker/`) que serve o build do Vite (Static Assets, SPA) e a API em `/api/*`
- **Banco:** Cloudflare D1 (SQLite), migrations em `migrations/` aplicadas com `wrangler d1 migrations apply`
- **IA:** Workers AI (binding `AI`, modelo em `vars.AI_MODEL` do `wrangler.jsonc`)
- **Testes & Lint:** Vitest + Testing Library + jsdom (API do Worker testada sobre `node:sqlite`), `oxlint`

## Comandos Principais

- `npm run dev` — Só o front-end, com o modo de teste local (`LocalDevMentoriaApi`, localStorage)
- `npm run cf:dev` — Build + `wrangler dev` (Worker + D1 local). Antes: `npm run db:migrate:local` e `npm run user:create -- --local mentor ...`
- `npm test` — Todos os testes (`vitest run`)
- `npm run build` — Checa tipos (app, `vite.config.ts` e `worker/` via `tsconfig.worker.json`) e gera `dist/`
- `npm run lint` — `oxlint`
- `npm run cf:deploy` — Build + `wrangler deploy`
- `npm run db:migrate:remote` — Aplica migrations novas no D1 de produção
- `npm run user:create -- --local|--remote mentor|student email "Nome" "senha"` — Cria usuário ou redefine senha

## Fonte única e sincronização (GitHub) — regra fixa do Pedro

Use o GitHub sempre, por conta própria, sem esperar o Pedro pedir. Ele trabalha do celular, do notebook e do computador, e cópias diferentes já se sobrescreveram.

- A fonte única é o repositório **público** `insanez/mentoria-concursos`, branch `main`. Nunca coloque nele dados de alunos, e-mails, senhas ou chaves. Cópias antigas (OneDrive, zips) não devem ser usadas nem publicadas.
- **Antes de ler ou mudar código:** `git status` e `git pull --ff-only`. Se a pasta não for um clone, clone o repositório em vez de usar a cópia. Se houver mudança local não salva, não descarte: descubra de quem é antes.
- **Ao terminar uma mudança:** `npm test` e `npm run build`, commit com mensagem em português e push. Não deixe trabalho só no aparelho.
- **Sem ok do Pedro para publicar:** envie para um branch próprio (`git push -u origin <branch>`) e diga a ele o que está esperando o ok. Push em branch não publica o site.
- **Com ok do Pedro:** junte na `main` e dê push. O Workers Builds (conectado desde 2026-12-16) publica sozinho; depois confira se o build passou e o site abre. Não rode `npm run cf:deploy` no dia a dia.
- **Migration nova:** o Workers Builds não aplica. Com ok do Pedro, rode `npm run db:migrate:remote` antes do push na `main`.
- Se o push for recusado, puxe e junte as mudanças. Nunca use `--force` na `main`.

## Regras e Convenções Importantes

- **Cloudflare:** o projeto tem `wrangler.jsonc`, então use `wrangler` (via `npx`) para tudo que envolve o Worker e o D1.
- **TypeScript:** `verbatimModuleSyntax: true` e `erasableSyntaxOnly: true` — use sempre `import type` para tipos e não use `enum` nem parameter properties em construtores.
- **Idioma e UI:** Interface em português (Brasil), compacta, responsiva (desktop + mobile bottom bar), com tema claro e escuro (`src/lib/theme.tsx`).
- **Sem segredos:** o Worker só usa bindings (D1, AI, Rate Limiting). Nunca adicione chaves com prefixo `VITE_`.
- **Autorização mora no Worker** (`worker/service.ts`), já que o D1 não tem RLS:
  - Mentor gerencia tudo. Aluno só lê o próprio perfil, plano, progresso, metas, registros e o edital do concurso vinculado.
  - Aluno só altera `is_completed`, `completed_at`, `theory_marked_studied` e `student_notes` das próprias metas, e cria/edita/apaga só os próprios registros.
  - Toda operação nova precisa entrar em `RPC_METHODS` e checar papel/dono antes de gravar. Escreva teste em `worker/app.test.ts`.
- **Segurança da API:** escritas exigem `Content-Type: application/json` e Origin do próprio site (anti-CSRF); sessão em cookie HttpOnly/SameSite=Lax; senha com PBKDF2-SHA256 (100.000 iterações, limite do Workers).
- **Contas:** o mentor é criado na tela de primeiro acesso (`/api/auth/setup`, só o e-mail de `BOOTSTRAP_MENTOR_EMAIL`, só sem mentor) ou por `scripts/create-user.mjs`. Alunos entram por convite (`worker/invites.ts`, rota do app `/convite/<token>`): link de uso único, 7 dias, só o hash do token no banco. Senha mínima: 8 para mentor, 4 para aluno (`STUDENT_MIN_PASSWORD`).
- **Operações em lote usam `db.batch`** (transação única no D1): cadastro de aluno (usuário + plano), importação de edital (não duplica disciplinas/assuntos/subtópicos) e reordenação de metas. Mantenha `LocalDevMentoriaApi` com o mesmo comportamento.
- **Banco SQLite:** booleanos são 0/1 e listas (`links`) são JSON em texto; converta nos mappers de `worker/service.ts`. O progresso do edital é atualizado por triggers em `migrations/0001_schema.sql`. Nunca edite uma migration já aplicada; crie uma com o próximo número.
- **Cálculos de domínio (`src/lib/domain.ts`):**
  - Aproveitamento geral é sempre ponderado (`total_acertos / total_questoes`), nunca média simples de percentuais.
  - Questões são agregadas por `topic_id` a partir de `study_logs` sem duplicidade entre tópicos, subtópicos e disciplinas.
  - Resolver questões move tópico `nao_iniciado` → `em_andamento`, sem marcar teoria como `estudado` automaticamente (exige ação explícita).
  - Planejamento é **sequencial por fila de metas** (`sort_order`), sem calendário semanal.

## Autenticação & Modo Local vs Produção

- **Produção e `cf:dev`:** `CloudflareMentoriaApi` (`src/lib/api.ts`) chama `/api/auth/*`, `/api/rpc` e `/api/parse-syllabus`.
- **`npm run dev` (Vite puro):** `LocalDevMentoriaApi` (`src/lib/local-dev-api.ts`) com localStorage — mentor `admin`/`admin`, aluno `aluno`/`aluno`, editais PCPE/PCAL e 8 metas de exemplo. `VITE_API_MODE=cloudflare` força a API real. O adaptador local é excluído do build de produção.

## Planos semanais

- `worker/plans.ts`: importação idempotente por IDs estáveis do JSON (insere o que falta e atualiza o que mudou, nunca apaga), `PlanService` e `PLAN_RPC_METHODS` (passam por `/api/rpc`). Disciplina nova no modelo vai para os planos ativos que ainda não a têm (blocos + tarefas das metas não encerradas); planos do histórico e disciplinas já existentes nos planos não mudam.
- Edital = assuntos do plano: `syncEditalStatements` (roda em toda importação e em `migrations/0017_edital_from_plans.sql`) cria no concurso do modelo (`TEMPLATE_EXAM_IDS`) a disciplina `edital:<disciplina>` e o assunto `edital:<bloco>`. Só insere, nunca renomeia nem apaga. A 0017 também tirou do PCPE a lista resumida antiga (0002), menos os itens com dado de aluno.
- O aluno só vê o que o mentor liberou e já tem caderno (`studentView` em `worker/plans.ts`): tarefa-base liberada sem caderno não chega ao aluno (salvo se ele já lançou sessão nela) e o Worker recusa sessão nela; os blocos do plano (histórico) vêm filtrados pelas tarefas visíveis; no edital, os assuntos `edital:*` só aparecem para o aluno quando a tarefa do bloco está visível (`studentEditalTopicIds`). Revisões e complementos não exigem caderno. Na tela do mentor a tarefa aparece como "Sem caderno".
- O modelo `pcpe-agente-2027` serve Agente e Escrivão: Contabilidade só cai para Agente e "Arquivologia (Escrivão)" só para Escrivão (meta semanal 1.140 = 1.050 + 90).
- `pmal-soldado-2027` (Cebraspe, prova 17/01/2027): 5 metas, 11 disciplinas. Português é um bloco único com todo o edital, repetido nas 5 metas (pedido do Pedro; `migrations/0021_pmal_portugues_unico.sql`). Questões por semana de cada disciplina ajustadas em `migrations/0022_pmal_questoes.sql`. Administrativo tem 6 blocos (Licitações à parte, b06, antes de Controle, b05; `migrations/0023_pmal_licitacoes.sql`). Legislação tem 18 blocos, um por lei (`migrations/0024_pmal_leis.sql`; b01 a b05 foram reaproveitados, então a ordem é a de `order`, não a do id). Cada meta tem o edital inteiro: uma tarefa para cada um dos 59 blocos, `cycle` = número da meta e questões = ceil(meta semanal / nº de blocos), com o resto no último. O padrão do diálogo "Questões por bloco" vem da maior tarefa do modelo na matéria, para salvar sem mudar nada manter essa divisão. `migrations/0020_pmal_exam.sql` só age se o modelo já estiver importado; o normal é "Importar modelos" criar o concurso e o edital.
- `pppe-policial-penal-2027`: Legislação Especial tem um bloco por lei a partir da meta 2 (pedido do Pedro; `migrations/0026_pppe_leis.sql`). A meta 1 continua com o bloco agrupado b01 (Drogas e Abuso de Autoridade); b02 a b06 viraram a primeira lei de cada grupo antigo, b08 a b20 são as outras, e a meta 8 usa b08 e b09. Cada meta segue com 120 questões na matéria, divididas por igual entre as leis dela (resto na última). Nos planos ativos, a 0026 só dividia meta com um único bloco agrupado; `migrations/0027_pppe_leis_plano_ativo.sql` divide qualquer tarefa agrupada intocada (sem sessão, caderno, instrução ou complemento) da meta 2 em diante, mantendo o total da tarefa. Bloco agrupado com histórico fica com o nome antigo e `template_block_id` `...:bNN:agrupado` (assunto próprio no edital). A reorganização ("Questões por bloco") não programa de novo os blocos agrupados e continua depois da última lei do grupo (`GROUPED_BLOCK_LAST_LAW` em `plan-calc.ts`).
- `pppe-policial-penal-2027`: em Legislação Estadual, o Código Penitenciário (Lei 15.755/2016) é um bloco só, b01 (pedido do Pedro; `migrations/0032_pppe_codigo_penitenciario_unico.sql`). O b02 ("segunda metade") não existe mais; não reaproveite o id.
- `pcpe-agente-2027`: Processo Penal tem 7 blocos (pedidos do Pedro; `migrations/0036_pcpe_processo_penal.sql` e `0039_pcpe_provas_unico.sql`): o antigo b01, que juntava três assuntos, virou b01 (aplicação da lei processual), b07 (inquérito) e b08 (Lei 12.830/2013), e Provas é um bloco só, b02. O b03 não existe mais; não reaproveite o id. A ordem é a de `order`, não a do id.
- `pcpe-agente-2027`: a Lei 6.425/1972 (Legislação Estadual, b02) e o Excel 365 (Informática, b03) são um bloco só cada (pedido do Pedro; `migrations/0037_pcpe_blocos_unicos.sql`). O b03 de Legislação Estadual e o b04 de Informática não existem mais; não reaproveite os ids. Flashcards guardam o assunto em texto: ao renomear um bloco, renomeie também `flashcards.topic`.
- Nenhum modelo tem mais bloco em metades (pedido do Pedro; `migrations/0038_blocos_em_metades_unicos.sql`): não crie blocos assim. Em Legislação Estadual, a Lei 6.123/1968 é o b04 do PCPE e o b07 do PPPE, e a Constituição estadual é o b04 do PPPE. O b05 do PCPE e o b05 e o b08 do PPPE não existem mais; não reaproveite os ids.
- Reorganizar ("Questões por bloco", `planRegeneration`): cada meta refeita fica com no máximo ceil(semana / bloco) blocos da matéria. Blocos que o aluno já começou na meta contam nesse número (com sessão já estão concluídos e ficam como estão; `resizes` só age em tarefa mantida sem questões), e se ele já concluiu blocos menores a meta fica com menos questões. A sequência continua de onde as metas anteriores pararam e pula os blocos que o aluno já tem naquela volta ou naquela meta, sem saltar blocos.
- Botão "Edital inteiro em cada meta" no diálogo "Questões por bloco": blocos/semana = nº de assuntos da matéria, dividindo o total da semana (serve para plano já atribuído, em qualquer modelo).
- Aviso de flashcards (`revisitedTaskIds` em `plan-calc.ts`): em bloco que já tem sessão em outra tarefa anterior, a linha mostra "Flashcards antes" e o pop-up lembra de estudar os cards do assunto, com atalho para o aluno. É automático e não altera `instructions`; some quando a tarefa conclui.
- `src/lib/plan-calc.ts`: cálculos puros (progresso = Σ min(feitas, meta) / Σ meta, conclusão, sugestão de extras, cobertura). Usado no navegador e nos testes.
- `src/components/plans/`: telas do mentor e do aluno.
- Tarefa conclui com a primeira sessão com questões, mesmo abaixo da meta do bloco (`isTaskComplete`, pedido do Pedro): registrar já vale como corrigido, não existe confirmação. A meta de questões continua valendo para o progresso (Σ min(feitas, meta)) e para o banco de questões, que enche o bloco até a meta antes de passar para o próximo (`recordBankAnswer`). A data de conclusão vem das sessões (`TaskStats.completedOn`). As colunas `correction_confirmed`, `completed_at` e `completed_on` de `plan_tasks` ficaram no banco sem uso. Nunca gerar revisões automáticas. Cada sessão conta uma vez.
- Cartão do topo do aluno (`student/rank-card.tsx`) e rank no seletor do mentor: `fetchAllData` traz `planStudy` (`planStudy()` em `worker/plans.ts`: sessões de todos os planos do aluno + blocos-base visíveis e concluídos do plano ativo) e `rankInput` (`src/lib/rank.ts`) soma isso aos registros avulsos. O aluno recarrega esses dados a cada registro (`plans-page.tsx`).
- Mentor: a aba "Acompanhar aluno" (`src/components/mentor/mentor-student-page.tsx`) mostra a ficha do aluno ativo (faixa "Visão do mentor", números rápidos, Trocar plano) com Plano semanal, Flashcards e Desempenho em abas. Modelos ficam em "Modelos de plano" (`plans/templates-page.tsx`).
- Fila móvel (`queuedTaskIds`/`queuedInPlan` em `plan-calc.ts`): o aluno vê no máximo `plan_assignments.open_blocks` blocos-base não concluídos por meta (padrão 3, 0 = sem limite; `migrations/0010_plan_open_blocks.sql`). Os da fila chegam com `locked: true`, sem cadernos nem instruções, e o Worker recusa sessão neles. Bloco já iniciado continua aberto. O mentor muda o número no quadro "Metas do aluno" (RPC `setPlanOpenBlocks`).
- Meta seguinte (`studentVisibleWeeks`): abre quando o mentor liberou e o aluno concluiu o que enxerga da anterior (`studentSeesTask`); bloco liberado sem caderno não segura. `plan_weeks.opened_at` (`migrations/0019_week_opened_at.sql`) guarda a primeira vez que o aluno viu a meta (gravado no `getPlan` dele); meta já aberta não some se a anterior ganhar bloco depois. Meta sem nenhum bloco visível não abre a seguinte.
- Intercalação (`interleaveTasks` + `runsOf`): `plan_discipline_settings.run_blocks` = blocos seguidos da matéria (NULL = padrão 2, 0 = automático ~60 questões; `migrations/0011_plan_run_blocks.sql`), ajustado no diálogo "Questões por bloco". O modo de mistura é por aluno: `plan_assignments.mix_mode` (balanced = mais blocos restantes primeiro, padrão; rotation; shuffle e weekly_shuffle = sorteio determinístico com `mix_seed`; performance = pior acerto antes da meta primeiro; `migrations/0013_plan_mix_mode.sql`, RPC `setPlanMix`). Sempre passe `mixOf(detail)` (ou `mixOf({ assignment, disciplines, ...raw })` no worker) onde a ordem importa (lista da meta e fila), para mentor e aluno verem a mesma ordem.
- Ordem manual: o mentor arrasta os blocos ("Ordem do aluno"); grava `plan_tasks.manual_order` (`migrations/0012_plan_manual_order.sql`, RPC `reorderWeekTasks`, lista vazia = automático). Reorganizar questões por bloco limpa a ordem manual das metas refeitas.
- "Progresso e liberações" (`src/components/mentor/release-backlog-card.tsx`, na Visão geral do mentor): RPC `releaseBacklog` (só mentor) usa `releaseBacklog()` de `plan-calc.ts` para listar, por aluno com plano ativo, a meta atual e as 2 seguintes com meta não liberada, blocos ocultos, blocos liberados sem caderno e o progresso do que o aluno vê (blocos concluídos e Σ min(feitas, meta) das questões, por meta e por bloco), e marca "Sem tarefa aberta" quando o aluno não tem bloco visível por fazer.
- Blocos iguais dividem os cadernos (pedido do Pedro): ao salvar links numa tarefa-base (`updatePlanTask`), as tarefas-base do mesmo bloco do plano (`block_id`) em outras metas, mesmo ocultas, recebem os mesmos links se estavam sem caderno ou com os mesmos links antigos; caderno diferente posto pelo mentor fica. Tirar o caderno (lista vazia) vale só para aquela tarefa. Plano novo (`assignPlan`) roda `FILL_SIBLING_LINKS_SQL` uma vez; a reorganização já reaproveita os links do bloco; os planos ativos de antes foram preenchidos uma vez por `migrations/0030_cadernos_blocos_iguais.sql`. Nos testes, `semCaderno(taskId)` tira o caderno do bloco em todas as metas.
- Blocos iguais também dividem a marca "Questões do banco" (pedido do Pedro): marcar numa tarefa-base marca o mesmo bloco nas outras metas, sem mexer no caderno (os dois aparecem juntos); desmarcar vale só para aquela tarefa, e salvar de novo não remarca. A reorganização repete a marca nas tarefas novas do bloco (`bankBlocks` em `planRegeneration`). Os planos ativos de antes: `migrations/0033_questoes_banco_blocos_iguais.sql`. O aviso "Flashcards antes" já vale, porque a resposta no banco vira sessão.
- "Enviar revisão" (aba Desempenho do mentor) já abre com o caderno que o aluno usou no bloco: os links da tarefa do bloco com a sessão mais recente, ou da tarefa-base com links (`blockNotebookLinks` em `plan-calc.ts`). O mentor pode editar antes de enviar.
- Editar sessão (lápis na lista de sessões do pop-up da tarefa, aluno e mentor; RPC `updatePlanSession`): corrige acertos, erros, em branco, data, tempo e observações com o mesmo diálogo de registro. Quem pode apagar a sessão pode editá-la; sessões do banco de questões não são editáveis. Ranking, rank, metas e Desempenho leem as sessões, então já mudam. Mantém `logged_by_mentor` e `created_at`.
- Tarefas da meta aparecem em linha única; o clique abre o pop-up com tudo. No pop-up do mentor, as ações dele ficam separadas e "Lançar sessão pelo aluno" grava `plan_sessions.logged_by_mentor = 1` (`migrations/0009_session_logged_by_mentor.sql`).

## Endereços das abas (nova aba)

- Cada aba tem endereço próprio (`src/lib/nav-url.ts`): mentor `/aluno` (`/aluno/flashcards`, `/aluno/desempenho`), `/visao-geral`, `/ranking`, `/modelos`, `/resolver`, `/edital`, `/tec`; aluno `/plano`, `/flashcards`, `/ranking`, `/questoes`, `/edital`, `/desempenho`. "/" abre a aba inicial.
- Menu lateral, barra do celular e abas da ficha do aluno são links (`shared/nav-link.tsx`): clique normal troca de aba sem recarregar; clique do meio, Ctrl+clique e "Abrir em nova aba" ficam com o navegador (pedido do Pedro). O Worker já devolve o app em qualquer endereço (`not_found_handling`).
- O aluno escolhido pelo mentor fica no aparelho (`localStorage`, `mentoria:aluno-ativo`), para a nova aba abrir no mesmo aluno.

## Agilizar o mentor (pedido do Pedro)

- `worker/mentor-tools.ts`: `MentorToolsService` e `MENTOR_TOOLS_RPC_METHODS` (só mentor; o teste percorre a lista com um aluno). Cálculos puros em `src/lib/mentor-tools.ts`. `migrations/0034_mentor_agilidade.sql`.
- Liberar o que está pronto (`releaseReady`, botão em "Progresso e liberações" e na fila): libera os blocos ocultos que já têm caderno (ou questões do banco) na janela do `releaseBacklog` (meta atual e 2 seguintes) e abre a meta fechada que ganha bloco. Bloco sem caderno fica de fora e volta em `waiting`. `hidden[].ready` diz quem está pronto (`readyToRelease`).
- Cadernos do modelo ("Modelos de plano" > "Cadernos do modelo"): tabela `plan_template_block_links`, separada porque a importação sobrescreve `plan_template_tasks.links`. `assignPlan` e as disciplinas novas usam o caderno do modelo onde o arquivo não traz caderno. "Pôr também nos alunos" (`setTemplateBlockLinks` com `applyToActive`) só preenche tarefa-base sem caderno, sem banco e sem sessão. "Puxar dos planos dos alunos" (`pullTemplateCadernos`) preenche só bloco do modelo vazio com o caderno mais recente dos planos.
- Fila "Precisa de você" (`mentorInbox`, topo da Visão geral): por aluno com plano ativo, sem tarefa aberta, parado (`IDLE_ALERT_DAYS` = 3), blocos prontos, acerto baixo por matéria nos últimos 14 dias (limite do aluno, `student_plans.low_accuracy_threshold`, mínimo 30 questões), revisões sugeridas, blocos sem caderno e avisos não lidos, do mais urgente para o menos (`inboxWeight`).
- Sininho: `student_idle` (um por período parado, `ref_id` com o último dia de registro) e `low_accuracy` (um por matéria e semana). Gravados por `syncStudentAlerts` toda vez que o mentor lista os avisos. Atividade = sessões, registros avulsos, banco de questões e flashcards. Acerto baixo abre o Desempenho; parado abre a ficha.
- Resumo da semana (`weeklySummary`, Visão geral e ficha do aluno): últimos 7 dias ou semana passada (seg a dom), texto do WhatsApp em `weeklySummaryText`. "Sugerir comentário (IA)" (`weeklySummaryComment`) manda só o primeiro nome e os números, com o `AI_LIMITER`.
- Horas estudadas por dia (`studyHours`, quadro `study-hours-card.tsx` na Visão geral; pedido do Pedro): alunos com plano ativo ou com registro no período, 7 dias por vez, com setas para voltar. Soma `plan_sessions.duration_minutes` de todos os planos. Dia com estudo sem tempo informado aparece como "s/ tempo" (`minutes` 0), diferente do dia sem registro ("–").
- Revisões sugeridas (aba Desempenho do mentor, `suggestReviews`): assuntos abaixo do limite (mínimo 20 questões) sem revisão pendente nem concluída há menos de 7 dias; 30 questões abaixo de 50%, senão 20, com orientação pronta e o caderno do bloco (`blockNotebookLinks`). "Enviar", "Enviar todas" ou "Ajustar" (abre o diálogo de sempre já preenchido).
- Ações em vários alunos (Visão geral, `bulk-actions-dialog.tsx`): blocos abertos, mistura, orientação geral, limite de acerto ou trocar plano, chamando as mesmas RPCs de cada aluno, um por vez.
- Nada disso funciona no `npm run dev` (sem Worker).

## Ranking da mentoria

- Menu "Ranking" (aluno e mentor), `src/components/ranking/ranking-page.tsx`. Um ranking geral só (desde o começo), sem % de acerto (pedido do Pedro, para não desanimar): pontos = 5 por questão + 10 por hora + 3 por flashcard estudado (pedidos do Pedro; `rankingPoints` em `src/lib/ranking.ts`). Flashcard estudado = cada resposta em `flashcard_reviews`, com todo o histórico (apagar o card tira as respostas dele e os pontos). Questões = registros avulsos + sessões de todos os planos + respostas soltas do banco (o mesmo `rankInput` do rank); horas = `plan_sessions.duration_minutes`. Empate: mais questões, depois mais horas, depois mais flashcards. Cada aluno mostra a turma = sigla do modelo do plano ativo ("PMAL", `rankingGroup`); sem plano ativo, nada.
- `worker/ranking.ts`: `RankingService` e `RANKING_RPC_METHODS` (`getRanking`, `setRankingHidden`). O aluno recebe os colegas só pelo nome curto ("Israel S.", `rankingShortName`), sem ids, e não vê quem o mentor tirou do ranking (`migrations/0029_ranking_hidden.sql`, botão "No ranking", só mentor). Não funciona no `npm run dev` (sem Worker).

## Sininho do mentor (avisos)

- `migrations/0018_mentor_notifications.sql`: tabela `mentor_notifications` (`task_done` com `task_kind` base/review/extra, ou `week_done`), `UNIQUE (kind, ref_id)` para não repetir aviso quando o aluno apaga e registra de novo.
- Gravado em `PlanService.createPlanSession` (`notifyCompletion`) quando a sessão do próprio aluno faz a tarefa atingir a meta de questões; sessão lançada pelo mentor não gera aviso. A meta avisa quando todas as tarefas-base dela estão concluídas (`summarizeWeek().allBaseComplete`).
- `worker/notifications.ts`: `NotificationService` e `NOTIFICATION_RPC_METHODS` (`listNotifications`, `markNotificationsRead`), só mentor.
- Tela: `src/components/mentor/notification-bell.tsx` no cabeçalho do `AppShell` (consulta a cada 60 s e ao voltar para a aba; abrir a lista marca tudo como lido; clicar abre "Acompanhar aluno" com o aluno do aviso já no que ele descreve: aviso de bloco abre o pop-up da tarefa com as sessões, aviso de meta mostra a meta; pedido do Pedro). O pedido passa por `src/lib/plan-focus.ts` (`requestPlanFocus`): `PlansPage` abre o plano do aviso (mesmo do histórico) e `PlanDetailView` recebe `focus`. Se a tarefa ou meta não existe mais, a tela avisa. Textos em `src/lib/notification-text.ts`. Não funciona no `npm run dev` (sem Worker).

## Flashcards (estilo Anki)

- `migrations/0008_flashcards.sql`: tabelas `flashcards` e `flashcard_reviews`.
- Estatísticas: `src/lib/flashcard-stats.ts` (`computeFlashcardStats`, função pura) via RPC `flashcardStats(studentId?)`; tela em `src/components/flashcards/flashcard-stats-view.tsx` (aba Estatísticas). Acerto = `correct` (C/E e múltipla) ou avaliação > Errei (aberta); maduro = intervalo ≥ 21 dias.
- `worker/flashcards.ts`: `FlashcardService` e `FLASHCARD_RPC_METHODS` (passam por `/api/rpc`). Só o próprio aluno cria, estuda, suspende e apaga; o mentor lê e edita o conteúdo (`mentorUpdateFlashcard`).
- Visão do mentor (`mentor-flashcards-page.tsx`, `mentor-card-list.tsx`, `mentor-card-dialog.tsx`): não baixa o conteúdo de todos os cards. RPCs só de mentor: `mentorFlashcardDecks` (contagens), `mentorFlashcardPage` (linhas, 30 por vez, filtros), `mentorFlashcardDetail` (card completo ao abrir o pop-up) e `mentorUpdateFlashcard` (botão Editar, com o mesmo `CardEditorDialog` e a mesma validação do aluno; não mexe no agendamento nem no histórico, e a edição não fica registrada como do mentor). Aluno vinculado a outro mentor dá 404; sem mentor registrado continua visível (`mentorStudent`). "errou N×" conta todas as respostas erradas em `flashcard_reviews`, não `lapses`. `FlashcardsPage` é só do aluno; as partes comuns ficam em `deck-parts.tsx`.
- `src/lib/srs.ts`: SM-2 do Anki (passos 1 e 10 min, forma com 1 dia, Fácil 4 dias, facilidade inicial 2,5, Difícil ×1,2, lapso reaprende em 10 min). Nenhum intervalo passa do fim do dia da prova (`exams.exam_date` do concurso do aluno ou `plan_templates.exam_date` do plano ativo).
- `src/lib/card-html.ts`: higienização do HTML dos cards (negrito, itálico, sublinhado, tachado, listas, marca-texto e cor da letra só da paleta). O Worker higieniza ao gravar e o app de novo ao mostrar.
- Treino livre ("Treinar de novo"): quando os cards do assunto já estão em dia (nada para hoje), o bloco do plano e a aba Flashcards abrem a mesma sessão com `practice`, com todos os cards não suspensos (`practiceCards`). Nada vai ao Worker: não muda a agenda, as estatísticas nem os pontos do ranking. Card errado volta no fim do treino.
- `src/components/flashcards/`: página (baralhos por matéria/assunto do plano), editor com barra de formatação, sessão de estudo (Certo/Errado, múltipla escolha, pergunta aberta). Errou a questão: o card volta como "Errei" automaticamente.
- Plano semanal: após registrar uma sessão com erros, o aluno pode criar cards na hora; o card de Revisões mostra "Fazer Anki deste assunto".

## Banco de Questões

- `migrations/0025_question_bank.sql`: `question_laws` (lei, texto colado e bloco do modelo ligado), `questions` (Certo/Errado, `pending`/`approved`/`discarded`), `question_answers` (todas as respostas; vale a de maior id) e `question_reports`. Já traz 3 leis da PMAL sem texto. Os ids de modelo/bloco não têm FK: a lei pode existir antes do bloco. `questions.block_id` vazio = bloco da lei.
- Lei em mais de um bloco (pedido do Pedro): `question_law_blocks` (`migrations/0031_question_law_blocks.sql`) guarda os blocos extras da lei; as questões sem bloco próprio aparecem inteiras no bloco da lei e nos extras. `listSolveFilters` devolve uma linha só com `extra_blocks` (use `optionBlocks` de `solve-filter.ts`, para não contar em dobro). `answerQuestion` recebe o bloco aberto na tela, e a resposta conta uma vez: nele ou, se ele não aceita mais, no outro. Hoje nenhuma lei usa isso: o Código Penitenciário de PE (PPPE) usou até virar bloco único (0032).
- Aba Questões do aluno ligada para todos (pedido do Pedro): `STUDENT_QUESTIONS_ENABLED = true` em `src/lib/question-types.ts`; o aluno vê as questões aprovadas das leis do modelo do plano ativo e o botão "Questões" em todo bloco visível com questões. Se for desligada, o aluno só alcança o banco pelos blocos em que o mentor marcou **"Questões do banco do sistema"** (pop-up Editar tarefa; `plan_tasks.question_bank`, `migrations/0028_plan_task_question_bank.sql`): o botão "Questões" do bloco abre a tela Resolver filtrada no bloco e em "Não resolvidas" (desligada, com "Voltar ao plano"). `studentScope` limita o aluno a esses blocos (liberados).
- "Questões do banco" vale como caderno (`hasQuestionSource` em `plan-calc.ts`). Resposta do aluno no banco conta na meta do bloco: com a aba ligada, em qualquer bloco que ele enxerga; desligada, só nos marcados (pedido do Pedro, para não contar em dobro). Ela entra numa sessão automática do dia (`plan_sessions.from_question_bank = 1`, `PlanService.recordBankAnswer`) da primeira tarefa do bloco que ele enxerga, fora da fila e abaixo da meta de questões. O "Registrar sessão" avisa quantas questões do bloco já vieram do banco (`bankDone`); `question_answers.session_id` guarda a sessão, e desfazer tira dela (`removeBankAnswer`). Avisa o sininho como sessão normal.
- Total de questões do aluno: as respostas no banco que não entraram em sessão (bloco fora do plano, na fila ou já cheio) vêm em `planStudy().bank` (por dia em Maceió e matéria da lei; só alunos) e somam no rank, no acerto, nos dias seguidos (`rankInput`), no Desempenho e na Visão geral do mentor (`bankTotals`). Não contam nas metas.
- `worker/questions.ts`: `QuestionBankService` e `QUESTION_RPC_METHODS`. Com a tela ligada, o aluno só chama `STUDENT_QUESTION_METHODS` (`listSolveFilters`, `listSolveQuestions`, `answerQuestion`, `undoLastAnswer`, `resetDisciplineAnswers`, `reportQuestion`; travado também em `worker/app.ts`) e só vê questões aprovadas das leis cujo `template_id` é o do plano ativo dele (`studentScope`; sem plano ativo, nada). Os demais métodos chamam `requireMentor()` (devolvem o gabarito), e o teste percorre a lista com um aluno. Nada aqui altera metas nem sessões.
- Filtro da tela Resolver (`src/lib/solve-filter.ts`, `listSolveFilters`): Matéria, Assunto (lei) e Todas / Não resolvidas / Errei com contagens das respostas de quem pergunta; o bloco do link aparece como chip removível. Aba "Questões" do aluno (`StudentQuestionsPage`) e botão "Questões" nos blocos visíveis do plano dele (não nos da fila).
- O placar da tela Resolver conta cada questão uma vez (última resposta). Em questão já resolvida, a tela avisa, antes e depois de responder, que o total de Resolvidas não aumenta. No ranking, cada resposta conta, mesmo repetida (pedido do Pedro); a tela diz isso ao aluno (`ranked`).
- "Reiniciar matéria" (tela Resolver, aluno e mentor; pedido do Pedro): `resetDisciplineAnswers` marca `question_answers.reset_at` (`migrations/0035_reiniciar_questoes.sql`) nas respostas de quem pede, na matéria escolhida, e as questões voltam a "Não resolvidas". Nada é apagado: estatísticas, ranking, rank, metas e sessões leem todas as respostas. Só a última resposta da tela Resolver (`LAST_ANSWER`) e o desfazer ignoram as reiniciadas. Responder de novo soma no total.
- `worker/question-ai.ts`: geração com Workers AI. Manda um trecho de até 12.000 caracteres por chamada (sem cortar artigo), 10 questões por chamada, e `next_slice` guarda o próximo trecho. `sanitizeQuestions` descarta item incompleto, com gabarito fora de C/E ou cujo `law_excerpt` não esteja na lei, e corrige o artigo. O esquema JSON precisa de `minItems`: sem ele o modelo devolve lista vazia. Usa o `AI_LIMITER` (5 por minuto, o mesmo da importação de edital).
- Telas em `src/components/questions/`: `question-bank-page.tsx` e `solve-view.tsx` (Resolver; barra de baixo só com Anterior, Aleatório, Desfazer última ação e Próxima, a pedido do Pedro). O menu "Banco de questões" do mentor abre direto na tela Resolver: a tela de leis, geração com IA, revisão e erros reportados foi tirada de vez (pedido do Pedro). Os métodos continuam no Worker, sem tela.
- A tela Resolver tem endereço próprio (`src/lib/question-url.ts`): `/resolver?lei=&bloco=&materia=&filtro=nao-resolvidas|errei`. `bloco` é o id do bloco do modelo (`template_block_id`). O histórico do navegador fica em `useMentorNavigation` (`App.tsx`).
- No plano do mentor, bloco com lei ligada e questões aprovadas mostra "Questões" ao lado da tarefa (`onQuestions` em `plan-detail-view.tsx`).
- A tela do plano sabe quais blocos têm questões pelo `useQuestionBlocks` (`src/lib/use-question-blocks.ts`): busca ao abrir, a cada recarga do plano (registrar sessão, etc.) e na volta à aba, no máximo uma vez por minuto. Assim, questão importada com a página aberta ganha o botão sem o aluno recarregar (caso do aluno do PCPE em 22/12).
- Não funciona no `npm run dev` (sem Worker).

## TEC (teste só do mentor)

- A aba abre o iframe oficial do TEC. Aceita o endereço numérico do caderno (`/questoes/cadernos/<id>`), o link compartilhado (`/s/<código>`) e o código para incorporar. Se um bloco tiver vários links do TEC, a aba exibe cada caderno separadamente.
- `use-tec-capture.ts` pede compartilhamento da aba no Chrome ou Edge e recorta o quadro do TEC. O OCR roda localmente, sem gravar ou enviar imagens. A contagem usa a diferença entre o placar atual confirmado e o inicial. Se o placar recuar, a contagem exige conferência manual.
- No pop-up da tarefa (aluno e mentor), cada link do TEC ganha "Resolver aqui", que abre o caderno num quadro grande (`plans/tec-frame-dialog.tsx`, endereço de `tecEmbedUrl`: `/s/<código>` vira `/caderno/<código>`), com "Abrir no TEC" e, para o aluno, "Registrar sessão". Sem leitura do placar: essa continua só no teste do mentor.
- Mini tutorial do "Resolver aqui" (`plans/tec-tutorial.tsx`): na primeira vez que o aluno abre um bloco com caderno do TEC, o pop-up mostra 3 passos (abrir no quadro, entrar no TEC, registrar sessão) com "Experimentar agora" e "Entendi". Fica guardado no aparelho (`localStorage`, `mentoria:tutorial-resolver-aqui`); depois volta pelo link "Como funciona o Resolver aqui?". O mentor não vê.
- `tec-test-page.tsx` preenche o `SessionDialog` com os totais, que o mentor pode corrigir antes de registrar a sessão pelo aluno. O caderno avulso serve para testar a leitura sem gravar sessão.

## Estrutura de Arquivos

- `worker/`
  - `index.ts` — Entrada do Worker: `/api/*` vai para a API, o resto para os assets
  - `app.ts` — Rotas (`/api/auth/me|login|logout`, `/api/rpc`, `/api/parse-syllabus`), anti-CSRF, rate limiting e tratamento de erros
  - `service.ts` — Regras de negócio e autorização (`MentoriaService`, `RPC_METHODS`)
  - `auth.ts`, `crypto.ts` — Sessões e hash de senha
  - `ai.ts` — Organização de edital com Workers AI (JSON mode)
  - `db.ts` — Interface mínima do D1; `test/sqlite-d1.ts` é o adaptador de testes
- `migrations/` — `0001_schema.sql` (tabelas, índices e triggers), `0002_seed_editais.sql` (gerado por `scripts/generate-seed.ts`) e `0003_invites.sql` (convites)
- `scripts/` — `create-user.mjs` (cria mentor/aluno ou redefine senha) e `generate-seed.ts`
- `src/App.tsx` — Roteamento por papel (`mentor` / `student`) e abas principais (`MentoriaApp`)
- `src/components/shared/app-shell.tsx` — Sidebar desktop, barra mobile, seletor de aluno ativo (mentor) e troca de tema
- `src/components/mentor/`
  - `mentor-overview-page.tsx` — Visão geral, KPIs, orientação geral, meta semanal e seletor `gamification_mode`
  - `mentor-planning-page.tsx` — Fila sequencial de metas (criar, editar, reordenar, duplicar, copiar metas entre alunos)
  - `syllabus-import-dialog.tsx` — Importação de edital colado com parser heurístico (`parseSyllabusText`), edição em árvore e botão **Organizar com IA**
  - `student-manager-dialog.tsx` — Cadastro e vinculação de alunos a concursos
- `src/components/shared/` — `edital-view.tsx`, `performance-view.tsx`, `login-screen.tsx`, `status-badges.tsx`
- `src/components/student/` — `student-current-goal-page.tsx`, `student-goals-page.tsx`, `activity-card.tsx`, `quick-log-dialog.tsx`
- `src/lib/` — `api.ts` (cliente do Worker), `api-types.ts` (tipos compartilhados com o Worker), `local-dev-api.ts`, `mentoria-context.tsx`, `domain.ts`, `preset-editais.ts`, `syllabus-ai.ts`, `theme.tsx`
