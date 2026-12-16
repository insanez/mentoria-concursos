# Sistema de Mentoria Individual para Concursos

Sistema web minimalista para acompanhar a preparação de alunos por um mentor, com edital verticalizado, fila de metas, registro rápido de estudos e painel de desempenho.

## Stack (100% Cloudflare)

- **Front-end:** React + Vite + TypeScript + Tailwind CSS + shadcn/ui + Recharts
- **Hospedagem e API:** um único Cloudflare **Worker** (`worker/`) que serve o app (Static Assets) e a API em `/api/*`
- **Banco de dados:** Cloudflare **D1** (SQLite), migrations em `migrations/`
- **Login:** próprio, com e-mail e senha (hash PBKDF2) e cookie de sessão HttpOnly guardado no D1
- **IA:** Cloudflare **Workers AI** para organizar o edital colado (sem chave externa)
- **Proteção:** **Rate Limiting** do Workers no login e na IA; logs em **Workers Observability**

Não há segredos para configurar: o Worker usa apenas *bindings* (D1, AI, Rate Limiting).

## 1. Desenvolvimento local

```bash
npm install
npm run dev        # só o front-end, modo de teste em localStorage (admin/admin, aluno/aluno)
```

Para rodar o sistema completo (Worker + D1 local):

```bash
npm run db:migrate:local
npm run user:create -- --local mentor voce@email.com "Seu Nome" "uma-senha-forte"
npm run cf:dev     # abre em http://localhost:8787
```

A importação com IA usa o Workers AI de verdade, então no `cf:dev` ela só funciona depois de `npx wrangler login`.

## 2. Testes e build

```bash
npm test           # inclui os testes da API do Worker sobre SQLite
npm run build      # checa tipos (app, Worker, vite.config) e gera dist/
npm run lint
```

## 3. Publicar na Cloudflare (primeira vez)

```bash
npx wrangler login
npx wrangler d1 create mentoria-concursos
```

1. Copie o `database_id` mostrado e cole em `wrangler.jsonc` (campo `d1_databases[0].database_id`).
2. Crie as tabelas e carregue os editais PCPE/PCAL:
   ```bash
   npm run db:migrate:remote
   ```
3. Crie a sua conta de mentor: abra o site e use a tela de **Primeiro acesso** (só aceita o e-mail de `BOOTSTRAP_MENTOR_EMAIL` (em `.dev.vars` no local; no painel da Cloudflare em produção) e some depois que o mentor existe). Pelo terminal também funciona:
   ```bash
   npm run user:create -- --remote mentor voce@email.com "Seu Nome" "uma-senha-forte"
   ```
4. Publique:
   ```bash
   npm run cf:deploy
   ```
   O endereço aparece no final (`https://mentoria-concursos.<sua-conta>.workers.dev`). Para usar um domínio próprio, adicione em **Workers & Pages → mentoria-concursos → Settings → Domains & Routes**.

### Alunos entram por convite

No painel do mentor, em **Gerenciar alunos → Convidar aluno**, gere um link (vale 7 dias, uso único) e envie ao aluno, por exemplo pelo WhatsApp. O aluno abre o link, informa nome, e-mail e uma senha (mínimo 4 caracteres) e já entra no painel dele, vinculado ao concurso escolhido (e, se você marcou, com as metas copiadas de outro aluno). Dá para restringir o convite a um e-mail e cancelar convites pendentes.

## 4. Atualizações

```bash
git pull --ff-only          # sempre antes de mexer
npm test && npm run build
npm run db:migrate:remote   # só quando houver migration nova, antes do push
git push                    # push na main publica o site
```

O Workers Builds está conectado a este repositório: cada push na `main` roda `npm run build` e `npx wrangler deploy`. Para acompanhar, abra **Workers & Pages → mentoria-concursos → Settings → Builds** no painel. `npm run cf:deploy` fica só para emergência.

## Esqueci a senha / trocar senha

```bash
npm run user:create -- --remote student aluno@email.com "Nome do Aluno" "nova-senha"
```

O comando cria o usuário ou, se o e-mail já existir, redefine nome, papel e senha.

## Editais pré-carregados

`migrations/0002_seed_editais.sql` é gerado a partir de `src/lib/preset-editais.ts`:

```bash
npm run db:seed:generate
```

## Planos semanais (PCPE, PPPE, PMPE e PMAL 2027)

Os modelos ficam em `worker/data/planos_mentoria_pcpe_pppe.json` e as tabelas na migração `0004_plans.sql`.

1. Aplique a migração: `npm run db:migrate:remote` (ou `:local`).
2. Entre como mentor, abra **Planos semanais** e clique em **Importar modelos**. Repetir a importação não duplica nada e não apaga ajustes nem progresso.
3. Selecione o aluno e clique em **Atribuir plano**. O aluno recebe uma cópia independente; se já tinha um plano, o anterior vai para o histórico.
4. Em **Blocos e artigos**, defina os intervalos de artigos dos blocos de lei divididos em metades. Os links de cadernos e as instruções são cadastrados por tarefa (botão Editar).

Regras: a tarefa-base conclui quando as sessões registradas atingem a meta de questões (registrar já vale como corrigido); revisões e complementos são só manuais e contados à parte (ou dentro da tarefa-base, quando o mentor marca que substituem parte dela); a sugestão de extras é 150 × dias restantes após concluir a meta-base, sem criar tarefa. Datas locais em America/Maceio. Os planos não funcionam no modo `npm run dev` (localStorage); use `npm run cf:dev`.
