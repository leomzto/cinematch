# CineMatch — Plano da Migration Inicial e Validação em PostgreSQL Real (Candidato v2)

## 1. Status e Escopo

> **Status:** **CANDIDATO v2 PARA REVISÃO E APROVAÇÃO HUMANA — NÃO EXECUTADO EM POSTGRESQL REAL.**  
> Nenhuma pasta `packages/database/prisma/migrations/` foi criada, nenhum container Docker foi iniciado e nenhum comando SQL foi executado contra um banco PostgreSQL nesta etapa.

- **Schema de referência (inalterado):** `packages/database/prisma/schema.prisma` (Revisão 7, SHA-256 `27F102B467F7`).
- **SQL manual candidato v2:** `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v2.sql`.
- **Arquivos originais preservados intactos:** `docs/PLANO_MIGRACAO_INICIAL.md`, `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.sql`, `packages/database/prisma/schema.prisma` e `docs/DOCUMENTACAO_CINEMATCH.md`.

---

## 2. Resumo das Correções frente ao Rascunho v1

Em relação ao rascunho `0001_post_init_constraints_and_search.sql` (v1), o candidato v2 aplica as seguintes correções e endurecimentos sem remover nenhuma regra nem alterar o `schema.prisma`:

1. **Coerência bidirecional em `CoopRound_quorum_check`:**
   - A v1 validava `("status" = 'ACTIVE' OR ("endedAt" IS NOT NULL AND "endReason" IS NOT NULL))`, permitindo que uma rodada `ACTIVE` tivesse `endedAt` ou `endReason` preenchidos.
   - A v2 exige `("status" = 'ACTIVE' AND "endedAt" IS NULL AND "endReason" IS NULL) OR ("status" = 'FINISHED' AND "endedAt" IS NOT NULL AND "endReason" IS NOT NULL)`, além de `"number" >= 1` e `"matchCount" >= 0`.
2. **Coerência bidirecional em `Collection_cover_and_kind_check`:**
   - A v1 validava `("kind" = 'SMART' OR "smartCriteria" IS NULL)`, permitindo `kind = 'SMART'` com `smartCriteria IS NULL`.
   - A v2 exige `(("kind" = 'SMART' AND "smartCriteria" IS NOT NULL) OR ("kind" = 'MANUAL' AND "smartCriteria" IS NULL))` e exige também `btrim("coverImageKey") <> ''` quando `coverMode = 'CUSTOM'`. Documenta ainda o cuidado operacional caso haja exclusão administrativa de `Content` com `coverMode = 'POSTER'` (`ON DELETE SET NULL` em `coverContentId`).
3. **Novos `CHECK` constraints de integridade faltantes:**
   - `WatchSession_interval_check`: `"startedAt" IS NULL OR "endedAt" IS NULL OR "endedAt" >= "startedAt"`.
   - `CoopRoom_status_closedAt_check`: `("status" = 'OPEN' AND "closedAt" IS NULL) OR ("status" = 'CLOSED' AND "closedAt" IS NOT NULL)`.
   - `CoopParticipant_anonymized_alias_check`: `"anonymizedAt" IS NULL OR ("alias" IS NOT NULL AND btrim("alias") <> '')` (sem amarrar `userId IS NULL`, evitando conflito com `ON DELETE SET NULL` em `User`).
   - `CoopRoundContent_counters_check`: `"position" >= 0 AND "likeCount" >= 0`.
4. **Endurecimento do bloco `DO $$ ... $$` de busca textual (PostgreSQL 15+):**
   - Qualificação de catálogo com `pg_catalog.*` (`pg_extension`, `pg_namespace`, `pg_ts_dict`, `pg_proc`, `pg_opclass`, `pg_am`, `pg_operator`) e `CREATE EXTENSION IF NOT EXISTS ... WITH SCHEMA public` com releitura do schema real.
   - Verificações *fail-fast* adicionais: presença da função `<v_unaccent_schema>.unaccent(regdictionary, text)` em `pg_proc`, confirmação de método `gin` em `pg_am` para `gin_trgm_ops` (tipo `text`), e confirmação dos operadores `%`, `<%` e `%>` (`text, text`) em `pg_operator` no `v_trgm_schema`.
   - Wrapper `public.immutable_unaccent(text)` explicitamente com `SECURITY INVOKER`, `SET search_path = ''`, `IMMUTABLE PARALLEL SAFE STRICT` e cast `::pg_catalog.regdictionary`.
   - Smoke checks com `IS DISTINCT FROM` (evita falso positivo com `NULL` no `IF v_sanity <> 'acao'`), teste em maiúsculas (`'ÁÉÍÓÚÇ' -> 'AEIOUC'`) e teste `STRICT` com `NULL`.
5. **Ajuste de expressão no índice FTS `DiaryEntry_body_fts_idx`:**
   - Como `DiaryEntry.body` é `NOT NULL` no `schema.prisma`, removeu-se `coalesce("body", '')` (mantido apenas em `ContentTranslation.overview`, que é anulável) e qualificou-se `'pg_catalog.simple'::regconfig` nos dois índices FTS para evitar armadilha de correspondência entre query e índice.

---

## 3. Procedimento Completo de Geração e Aplicação da Migration Inicial

> **Nota importante do Prisma 6.19.3:** até mesmo `prisma validate` e `prisma migrate diff --from-empty` exigem a variável de ambiente `DATABASE_URL` definida. Antes de rodar os comandos abaixo, garanta um `.env` válido na raiz ou exporte `DATABASE_URL`.

1. **Configurar ambiente e subir apenas os serviços de infraestrutura:**
   ```bash
   cp .env.example .env
   docker compose up -d postgres redis
   docker compose ps
   ```
2. **Pré-verificação do DDL base gerado pelo schema v7:**
   ```bash
   npx prisma validate --schema packages/database/prisma/schema.prisma
   npx prisma migrate diff --from-empty --to-schema-datamodel packages/database/prisma/schema.prisma --script
   ```
3. **Gerar a migration inicial sem aplicá-la (`--create-only`):**
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name init
   ```
4. **Anexar o SQL manual candidato v2 ao final do `migration.sql` gerado:**
   - Abrir o arquivo criado em `packages/database/prisma/migrations/<timestamp>_init/migration.sql` e anexar integralmente o conteúdo de `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v2.sql` ao final do arquivo.
   - Garantir que o bloco Prisma e o bloco manual formem um único arquivo `migration.sql` válido (sem `BEGIN/COMMIT` manuais extras que colidam com o controle transacional do `prisma migrate`).
5. **Aplicar a migration no banco de desenvolvimento local:**
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma
   ```
6. **Validar aplicação limpa do zero (`prisma migrate deploy`):**
   - Em um segundo banco vazio (ou após `prisma migrate reset --force` em ambiente local descartável):
   ```bash
   npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
   npx prisma migrate status --schema packages/database/prisma/schema.prisma
   ```

---

## 4. Matriz de Drift Prisma 6.19.3 × SQL Manual e Governança de Migrations Futuras

O Prisma 6.19.3 não representa em PSL (`schema.prisma`): `CHECK` constraints, `NOT NULL` em arrays PostgreSQL (`String[]`), índices únicos parciais (`WHERE ...`), índices funcionais GIN/trigram/FTS ou extensões/funções sem `previewFeatures`. Por isso, **é esperado haver diferença entre o DDL puro do `schema.prisma` e o estado real do PostgreSQL**.

| Categoria do SQL Manual | Quantidade | Comportamento do `prisma migrate diff` / `migrate dev` | Risco de Drift Destrutivo | Ação Obrigatória em Migrations Futuras |
|---|---|---|---|---|
| `SET NOT NULL` em colunas `TEXT[]` (`originCountries`, `preferredCountries`, `preferredLanguages`, `externalRatingSources`) | 4 colunas | Prisma emite `TEXT[] DEFAULT ARRAY[]::TEXT[]` anulável; ao comparar com o banco/shadow DB, pode gerar `ALTER TABLE ... ALTER COLUMN ... DROP NOT NULL` | **ALTO** | Sempre usar `--create-only` e **remover** qualquer `DROP NOT NULL` indevido nessas 4 colunas |
| Índices únicos parciais (`TasteProfile_userId_general_unique`, `CoopRound_roomId_active_unique`) | 2 índices | Prisma não os enxerga no PSL e gera `DROP INDEX "TasteProfile_userId_general_unique";` / `DROP INDEX "CoopRound_roomId_active_unique";` | **ALTO** | Sempre usar `--create-only` e **remover** esses `DROP INDEX` antes de aplicar |
| Índices funcionais GIN (`*_trgm_idx` ×5 e `*_fts_idx` ×2) | 7 índices | Prisma não os enxerga no PSL e gera `DROP INDEX` para os 7 índices no diff contra banco/shadow DB | **ALTO** | Sempre usar `--create-only` e **remover** esses `DROP INDEX` antes de aplicar |
| `CHECK` constraints | 19 constraints | Introspecção/diff padrão do Prisma Migrate ignora `CHECK` constraints | **BAIXO** | Conferir o `migration.sql` gerado; se alguma coluna de `CHECK` for alterada/renomeada, recriar o `CHECK` manualmente |
| Extensões (`unaccent`, `pg_trgm`) e função `public.immutable_unaccent` | 2 ext. + 1 fn | Ignorados no diff sem `postgresqlExtensions`, mas o bloco `DO` roda no *shadow database* durante `migrate dev` | **MÉDIO** (privilégios) | Garantir que o usuário de migração consiga criar/detectar as extensões no *shadow DB* |

### Comandos exatos de detecção e auditoria de drift pós-migration

1. **Inspecionar exatamente o que o Prisma enxerga de diferença entre o banco real e o `schema.prisma`:**
   ```bash
   npx prisma migrate diff \
     --from-url "$DATABASE_URL" \
     --to-schema-datamodel packages/database/prisma/schema.prisma \
     --script
   ```
   *(Saída esperada: exclusivamente os `DROP INDEX` dos 9 índices manuais e eventuais `DROP NOT NULL` dos 4 `TEXT[]` — nunca deve aparecer divergência estrutural não explicada nas 55 tabelas, 37 enums ou 87 índices do Prisma.)*

2. **Inspecionar diferença entre o histórico de migrations (`migrations/`) e o `schema.prisma` (usando shadow DB):**
   ```bash
   npx prisma migrate diff \
     --from-migrations packages/database/prisma/migrations \
     --to-schema-datamodel packages/database/prisma/schema.prisma \
     --shadow-database-url "$SHADOW_DATABASE_URL" \
     --script
   ```

3. **Simular uma segunda geração de migration para confirmar o comportamento real do `shadow database`:**
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name drift_check
   ```
   - Inspecionar `packages/database/prisma/migrations/<timestamp>_drift_check/migration.sql`.
   - Confirmar se aparecem apenas os itens mapeados na matriz acima; em seguida, **apagar a pasta temporária `*_drift_check`** antes de prosseguir.

4. **Regra inegociável de governança:** **nunca** executar `prisma migrate dev` sem `--create-only` em futuras alterações de schema. Todo `migration.sql` futuro deve passar por revisão manual removendo `DROP INDEX` dos 9 índices manuais e `DROP NOT NULL` dos 4 arrays `TEXT[]`.

---

## 5. Correspondência Exata entre os 7 Índices GIN e as Consultas SQL (`$queryRaw`)

No PostgreSQL, índices funcionais GIN só são utilizados pelo planejador quando a expressão indexada e a configuração/classe de operadores são equivalentes às da consulta SQL.

| Índice GIN | Expressão Exata no Índice (`candidate_v2.sql`) | Expressão / Predicado Obrigatório nas Consultas `$queryRaw` | Observações de Uso |
|---|---|---|---|
| `Content_originalTitle_trgm_idx` | `public.immutable_unaccent(lower("originalTitle")) <v_trgm_schema>.gin_trgm_ops` | `public.immutable_unaccent(lower("originalTitle")) LIKE '%' \|\| public.immutable_unaccent(lower($1)) \|\| '%'` ou `OPERATOR(<v_trgm_schema>.%)` / `OPERATOR(<v_trgm_schema>.<%)` | Escapar `%`, `_` e `\` no `LIKE` (com `ESCAPE '\'`). |
| `ContentTranslation_title_trgm_idx` | `public.immutable_unaccent(lower("title")) <v_trgm_schema>.gin_trgm_ops` | `public.immutable_unaccent(lower("title"))` comparado com `LIKE`, `OPERATOR(<v_trgm_schema>.%)` ou termo à esquerda de `OPERATOR(<v_trgm_schema>.<%)` | Usar `SET LOCAL pg_trgm.similarity_threshold = ...` na transação se ajustar limiar. |
| `Person_name_trgm_idx` | `public.immutable_unaccent(lower("name")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("name"))` | Usar `<v_trgm_schema>.similarity(...)` apenas no `ORDER BY` após filtro indexável no `WHERE`. |
| `Franchise_name_trgm_idx` | `public.immutable_unaccent(lower("name")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("name"))` | Evita *Seq Scan* em buscas por franquia (`RF042`). |
| `Keyword_name_trgm_idx` | `public.immutable_unaccent(lower("name")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("name"))` | Evita *Seq Scan* em buscas por palavras-chave (`RF042`). |
| `ContentTranslation_overview_fts_idx` | `to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(coalesce("overview", '')))` | `to_tsvector('simple', public.immutable_unaccent(coalesce("overview", ''))) @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))` | **Obrigatório manter `coalesce("overview", '')`** no `WHERE`, pois `overview` é anulável. |
| `DiaryEntry_body_fts_idx` | `to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent("body"))` | `to_tsvector('simple', public.immutable_unaccent("body")) @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))` | **Não usar `coalesce`**, pois `body` é `NOT NULL`; garante uso do índice com sintaxe natural (T11). |

- **Equivalência de `'pg_catalog.simple'::regconfig` vs `'simple'`:** no PostgreSQL, `'simple'` como constante literal em `to_tsvector('simple', ...)` resolve para o mesmo OID de `pg_catalog.simple::regconfig` quando `pg_catalog` está no caminho padrão, permitindo o casamento do índice funcional mesmo com escrita legível `'simple'` nas queries e mantendo o índice imune a sombras de configuração no `search_path`.
- **Atenção para `<%` (`word_similarity`):** na consulta com `OPERATOR(<v_trgm_schema>.<%)`, o **termo buscado fica à esquerda** e a **expressão da coluna indexada fica à direita** (`$termo_normalizado OPERATOR(<v_trgm_schema>.<%) public.immutable_unaccent(lower("title"))`), ou inverter para `OPERATOR(<v_trgm_schema>.%>)` caso a coluna fique à esquerda.
- **Bootstrap no NestJS (`onModuleInit`):** consultar `pg_extension`/`pg_namespace` para descobrir `v_trgm_schema`, validar o nome contra `/^[a-z_][a-z0-9_]*$/` antes de interpolar no `OPERATOR(<schema>.%)` e verificar `public.immutable_unaccent(text)` em `pg_proc`.

---

## 6. Compatibilidade com PostgreSQL 15+ e Pré-requisitos de Segurança/Privilégios

1. **Extensões *trusted* (`PG 13+`, alvo `PG 15+` / `postgres:16-alpine`):** `unaccent` e `pg_trgm` são extensões confiáveis (*trusted*), não exigindo superusuário caso o usuário tenha `CREATE` no banco/schema de destino.
2. **Mudança de privilégios no PostgreSQL 15+ (`public` schema):** a partir do PostgreSQL 15, o role `PUBLIC` não possui mais `CREATE` no schema `public` por padrão.
   - No `docker-compose.yml` local (`postgres:16-alpine`), `POSTGRES_USER` é o dono do banco/role inicial e consegue executar `CREATE EXTENSION ... WITH SCHEMA public` e `CREATE OR REPLACE FUNCTION public.immutable_unaccent`.
   - Em PostgreSQL gerenciado (ex.: RDS, Cloud SQL, Supabase, Neon), se `unaccent` e `pg_trgm` já estiverem pré-instaladas em outro schema (ex.: `extensions`), o bloco `DO $$` preserva automaticamente esse schema em `v_unaccent_schema` / `v_trgm_schema`, exigindo apenas que o role da aplicação/migration tenha `USAGE` nesses schemas e permissão para criar a função `public.immutable_unaccent` (ou que ela seja criada pelo role administrador).
3. **`SECURITY INVOKER` + `SET search_path = ''`:** `public.immutable_unaccent` roda com os privilégios do chamador e `search_path` vazio, usando schema qualificado tanto para a função (`%I.unaccent`) quanto para o dicionário (`%I.unaccent::pg_catalog.regdictionary`). Isso evita hijacking de `search_path` mantendo compatibilidade com `IMMUTABLE` exigida por índices funcionais.
4. **Manutenção operacional (`REINDEX`):** alterações no arquivo de regras do `unaccent` ou upgrade de versão *major* do PostgreSQL exigem executar `REINDEX INDEX CONCURRENTLY "<nome_do_indice>";` para os 7 índices GIN **fora de transação** (autocommit / nunca dentro de uma migration do Prisma).

---

## 7. Validação Pós-Migration em PostgreSQL Real

### 7.1. Consultas de inspeção do catálogo (`psql`)

```sql
-- 1) Conferir NOT NULL nos 4 arrays TEXT[]
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('Content', 'originCountries'),
    ('UserSettings', 'preferredCountries'),
    ('UserSettings', 'preferredLanguages'),
    ('UserSettings', 'externalRatingSources')
  )
ORDER BY table_name, column_name;

-- 2) Conferir as 19 CHECK constraints esperadas
SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype = 'c'
  AND connamespace = 'public'::regnamespace
ORDER BY conrelid::regclass::text, conname;

-- 3) Conferir os 2 índices únicos parciais + 7 índices funcionais GIN
SELECT c.relname AS index_name, t.relname AS table_name, i.indisunique, pg_get_indexdef(c.oid) AS index_def
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'TasteProfile_userId_general_unique',
    'CoopRound_roomId_active_unique',
    'Content_originalTitle_trgm_idx',
    'ContentTranslation_title_trgm_idx',
    'Person_name_trgm_idx',
    'Franchise_name_trgm_idx',
    'Keyword_name_trgm_idx',
    'ContentTranslation_overview_fts_idx',
    'DiaryEntry_body_fts_idx'
  )
ORDER BY c.relname;

-- 4) Conferir extensões instaladas e função public.immutable_unaccent
SELECT e.extname, n.nspname AS ext_schema, e.extversion
FROM pg_catalog.pg_extension e
JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname IN ('unaccent', 'pg_trgm')
ORDER BY e.extname;

SELECT p.proname, p.provolatile, p.proparallel, p.proisstrict, p.prosecdef, p.proconfig
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'immutable_unaccent';
```

### 7.2. Testes negativos obrigatórios (via `BEGIN; ... ROLLBACK;` após carga mínima)

Validar que o PostgreSQL rejeita explicitamente com `23514` (`check_violation`), `23502` (`not_null_violation`) ou `23505` (`unique_violation`):
- Inserção/atualização com `NULL` em cada um dos 4 campos `TEXT[]` (`23502`).
- `UserContent.rating = 0` ou `6`; `WatchSession.endedAt < startedAt` (`23514`).
- `Content.effectiveBrAge = 15`, `UserSettings.maxCertificationMovie = 13` (`23514`).
- `UserEpisodeProgress` com `watched = true` e `watchedAt IS NULL` (`23514`).
- `BlockedEntity` com `target = 'CONTENT'` e `personId IS NOT NULL` (`23514`).
- `Collection` com `kind = 'SMART'` e `smartCriteria IS NULL`, ou `coverMode = 'CUSTOM'` e `coverImageKey = '   '` (`23514`).
- `CoopRoom` com `status = 'CLOSED'` e `closedAt IS NULL`; `CoopParticipant` com `anonymizedAt = now()` e `alias = NULL` (`23514`).
- `CoopRound` com `participantCount = 4, requiredVotes = 2`, ou `status = 'ACTIVE'` com `endReason = 'TARGET_REACHED'` (`23514`).
- Duplicidade de `CoopRound` com `status = 'ACTIVE'` na mesma `CoopRoom` e duplicidade de `TasteProfile` com `kind = 'GENERAL'` para o mesmo `User` (`23505`).

### 7.3. Checklist complementar em PostgreSQL real

- [ ] **UUID v7 real (`@db.Uuid`):** inserir registros via `@cinematch/database` (`PrismaClient`) em `User`, `PasswordResetToken`, `CoopRoom`, etc., confirmando armazenamento nativo `uuid` no PostgreSQL e preservação da ordenação temporal.
- [ ] **`EXPLAIN (ANALYZE, BUFFERS)`:** validar uso de `Bitmap Index Scan` / `Index Scan` nos 7 índices GIN em massa representativa (e em ambiente vazio/pequeno validar elegibilidade do plano com `SET LOCAL enable_seqscan = off`).
- [ ] **Concorrência do Modo Coop:** validar em transações concorrentes a ordem única `CoopRoom (FOR UPDATE)` → `CoopRound ativa (FOR UPDATE)` sem deadlocks e consistência `CoopVote` ↔ `CoopRoundContent.likeCount` ↔ `CoopRound.matchCount`.
