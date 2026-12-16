# Integração dos planos PCPE e PPPE ao sistema de mentoria

Você é o desenvolvedor responsável pelo meu sistema de mentoria já existente. Quero integrar os dois planos contidos em `planos_mentoria_pcpe_pppe.json`, sem reconstruir o aplicativo ou introduzir complexidade desnecessária.

## 1. Antes de alterar
- Analise o repositório, o modelo de dados, a autenticação, as telas e o fluxo de metas existentes.
- Reaproveite a stack, os componentes, as convenções, as permissões e o banco de dados existentes. Se o projeto usa shadcn/ui, preserve esse padrão.
- Não apague dados de alunos, metas ou revisões existentes. Não execute migrações destrutivas. Se houver necessidade de migração, use uma migração incremental e reversível quando possível.
- O JSON é uma versão de trabalho dos planos pedagógicos, não um espelho certificado do edital. Não anuncie cobertura integral oficialmente verificada; mantenha as datas e assuntos editáveis pelo mentor. Os blocos de leis descritos como metades devem permitir que eu defina intervalos de artigos. Não invente links de questões nem intervalos legais.

## 2. Importar dois modelos reutilizáveis
- PCPE 2027 — Agente de Polícia: 12 metas semanais, 10 disciplinas, 12.600 questões-base, 12 redações.
- PPPE 2027 — Policial Penal: 14 metas semanais, 11 disciplinas, 14.700 questões-base, 14 redações.
- Use os IDs estáveis do JSON (ou mantenha um mapeamento deles para os IDs internos). A importação deve ser idempotente: executá-la novamente não pode criar duplicatas, apagar ajustes do mentor ou sobrescrever o progresso do aluno.
- Importe todas as 26 metas, 274 tarefas de disciplinas e 26 temas de redação. O catálogo de blocos é a fonte dos assuntos; cada tarefa aponta para o bloco correspondente e contém o número da volta.
- Não crie uma nova arquitetura só para esses dois planos. Adapte o formato aos modelos existentes. Se for necessário, crie apenas as tabelas/campos realmente essenciais.
- Permita ao mentor selecionar um plano e atribuí-lo ao aluno, criando uma instância independente do modelo. Por padrão, apenas um planejamento principal por aluno; não some automaticamente PCPE e PPPE. Preserve o histórico se houver troca de plano.

## 3. Regras pedagógicas
- Estudo reverso por questões; média-base de 150 questões/dia e 1.050 por semana. Não imponha divisão diária rígida por matéria.
- Todas as disciplinas do plano devem estar presentes em cada meta semanal. Cada disciplina tem uma sequência própria de blocos; ao chegar ao fim, volta ao bloco 1, aumentando o número do ciclo. O avanço de uma não depende do ciclo das outras.
- As metas do JSON já trazem a sequência calculada. Caso seja necessário regenerá-las, para semana de índice zero `i` e disciplina com `n` blocos, use `bloco = i % n` e `volta = floor(i / n) + 1`. Isso descreve o calendário planejado, não o progresso real: nunca marque tarefas automaticamente como concluídas nem faça o aluno pular blocos pendentes. Mantenha pendências visíveis e permita ao mentor ajustar a sequência ou o prazo.
- O mentor cadastra links de cadernos de questões, instruções e ajustes de volume por tarefa. Links inicialmente vazios são intencionais.
- Revisões são exclusivamente manuais. Não gere revisões automáticas de 24h/7d/30d. Revisões não avançam o ciclo principal.
- Questões complementares também são cadastradas pelo mentor. Se a meta-base acabar antes do fim da semana, pode-se mostrar uma sugestão de 150 questões por dia restante, considerando datas locais (America/Maceio), sem criar tarefa automaticamente. Exemplo: concluída no quarto dia, sugere 450 extras; a meta-base continua 1.050 e o total com essas extras passa a 1.500. Isso é intensidade adicional, não uma média de 150/dia.
- Revisões e complementares devem ficar separadas das tarefas-base. Ao registrar uma sessão, contabilize-a uma única vez; não some novamente o total da sessão em diferentes categorias. Permita ao mentor decidir se uma atividade manual substitui parte de uma tarefa-base ou se é adicional, sem duplicar contagens.
- Uma redação semanal, com registro simples de entrega. Não confunda a entrega da redação com a contagem de questões. Para a sugestão de questões extras, considere a conclusão de todas as tarefas-base de questões; acompanhe a redação separadamente.

## 4. Fluxo e telas (reutilize o que já existe)
**Mentor:** área de planos com dois modelos, ação de atribuir plano, seleção da meta semanal, edição de assuntos/quantidades/links, adicionar revisão ou complemento manual e acompanhamento de progresso/acertos/erros por disciplina e volta.
**Aluno:** meta atual com assuntos, número da volta, questões previstas, realizadas e pendentes; botão de abrir caderno quando houver link; registro simples de sessão (questões resolvidas, acertos, erros e, se aplicável, em branco); redação e atividades manuais. Permita várias sessões por tarefa.
**Histórico:** metas anteriores, cobertura dos blocos distintos da primeira volta, progresso nas voltas seguintes e aproveitamento por assunto. Preserve dados mesmo se o mentor alterar a configuração futura. Evite excesso de menus, dashboards e recursos.

## 5. Cálculos e segurança
- Valide valores inteiros não negativos; resolvidas = acertos + erros + em branco (quando houver em branco). Aproveitamento = acertos / resolvidas, sem divisão por zero. Não confunda cobertura (blocos distintos já concluídos) com percentual de questões.
- Progresso de questões-base = soma de min(realizadas na tarefa, meta vigente) / soma das metas-base vigentes; atividades extras não devem mascarar tarefas pendentes. Uma tarefa-base só é concluída quando atingir seu volume e o aluno confirmar que corrigiu as questões. Registre data de conclusão. Mantenha controle separado de cobertura e de redações.
- Use autenticação/autorização existente: apenas mentor pode atribuir planos e alterar metas/links, aluno acessa seus próprios dados. Valide também no servidor, caso haja backend.
- Não adicione serviços pagos, IA, automações externas ou dependências desnecessárias.

## 6. Critérios de aceite
1. Os dois planos aparecem corretamente, com 12 e 14 semanas.
2. A meta-base de cada semana soma 1.050 questões; as 26 metas e 274 tarefas foram importadas sem duplicatas.
3. Na PCPE, Estatística e Constitucional voltam ao bloco 1 na meta 5; Penal volta ao bloco 1 na meta 9. Na PPPE, Ética volta ao bloco 1 na meta 4 e Legislação Estadual na meta 9.
4. Na última semana, todas as disciplinas continuam presentes.
5. Uma tarefa pendente nunca é considerada concluída por mudança de semana. Progresso e histórico persistem após recarregar a página.
6. Revisões e complementos só são criados pelo mentor, e não avançam a sequência normal.
7. Aluno que termina a meta-base no dia 4 pode receber 450 questões adicionais, sem modificar a meta-base ou duplicar registros.
8. Importar os modelos novamente não duplica os dados nem apaga o progresso e as personalizações existentes.
9. Testes existentes continuam passando; teste também os cálculos, permissões, persistência e fluxo de atribuição/importação. Execute os comandos de lint, testes e build disponíveis no repositório.

Implemente efetivamente no projeto, não apenas descreva uma solução. Ao terminar, informe os arquivos alterados, como importar/atribuir os planos, quais testes foram executados e eventuais limitações ou pendências. Se não houver acesso ao repositório, explique isso em vez de fingir que fez alterações.
