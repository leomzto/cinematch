# CineMatch — Plano da Migration Inicial e Validação em PostgreSQL Real (Candidato v3)

## 1. Status e Escopo

> **Status:** **CANDIDATO v3 PARA REVISÃO E APROVAÇÃO HUMANA — NÃO EXECUTADO EM POSTGRESQL REAL.**  
> Nenhuma pasta `packages/database/prisma/migrations/` foi criada, nenhum container Docker foi iniciado e nenhum comando SQL foi executado contra um banco PostgreSQL nesta etapa.

- **Schema de referência (inalterado):** `packages/database/prisma/schema.prisma` (Revisão 7, SHA-256 `27F102B467F7`).
- **SQL manual candidato v3:** `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v3.sql`.
- **Artefatos anteriores preservados intactos:** `docs/PLANO_MIGRACAO_INICIAL.md`, `docs/PLANO_MIGRACAO_INICIAL_CANDIDATO_V2.md`, `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.sql`, `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v2.sql`, `packages/database/prisma/schema.prisma` e `docs/DOCUMENTACAO_CINEMATCH.md`.

---

## 2. Correções da Segunda Auditoria Independente (v2 → v3)

| Severidade | Origem | Problema encontrado na v2 | Solução aplicada na v3 |
|---|---|---|---|
| **ALTA** | Procedimento v2 §3 | Orientava `cp .env.example .env` sem checar se `.env` já existia (risco de sobrescrever segredos locais como chaves de API) | Passo 1 agora cria `.env` a partir de `.env.example` **somente se não existir**, sem sobrescrever `.env` local existente |
| **ALTA** | Procedimento v2 §3 | Passo 5 mandava aplicar a migration inicial editada via `prisma migrate dev` (sem `--create-only`), o que aciona imediatamente o *shadow database* e dispara drift destrutivo contra os 9 índices manuais e 4 arrays `TEXT[]` | Passo 6 corrigido para aplicar a migration inicial via **`prisma migrate deploy`** + **`prisma generate`**, reservando `prisma migrate dev --create-only` apenas para detecção controlada ou criação de futuras migrations |
| **MÉDIA** | Schema v7 × `CHECK` | `Collection.coverContentId` usa `ON DELETE SET NULL` no `schema.prisma`, mas `Collection_cover_and_kind_check` exige `coverContentId IS NOT NULL` quando `coverMode = 'POSTER'` | Documentado explicitamente no SQL (`candidate_v3.sql`) e na Seção 6 deste plano: manter `schema_v7` intacto agora e garantir redefinição de `coverMode = 'AUTO'` antes de qualquer eventual `DELETE` em `Content` (ou migrar para `onDelete: Restrict` em revisão futura) |
| **MÉDIA** | Procedimento v2 §4 | Usava `$DATABASE_URL` e `$SHADOW_DATABASE_URL` no mesmo bloco sem explicar diferenças PowerShell vs Bash e sem comando prévio de criação do banco shadow temporário | Comandos de auditoria de drift atualizados para criação/remoção explícita de `cinematch_shadow`, com variantes claras para PowerShell e Bash |
| **MÉDIA** | SQL v2 (`CoopRound`, `WatchSession`) | `CoopRound_quorum_check` não vinculava `TARGET_REACHED` ↔ `matchCount >= targetMatches` nem proibia `chosenContentId`/`chosenMethod`/`chosenAt` enquanto `status = 'ACTIVE'`; `WatchSession_interval_check` não proibia `endedAt` preenchido com `status = 'OPEN'` | Endurecidos `CoopRound_quorum_check` (alinhado à prioridade da Revisão 6.1/6.2 e `RF161`) e `WatchSession_interval_check` (`status <> 'OPEN' OR endedAt IS NULL`) sem conflitar com `ON DELETE SET NULL` |
| **MÉDIA** | SQL v2 (Índices GIN `<%`) | Seção 5 citava `<%` e recomendava `OPERATOR(<schema>.<%)`, mas não alertava suficientemente para o risco de inversão de operandos nem destacava a alternativa direta `%>` | Seção 5 atualizada recomendando preferencialmente `%>` (`coluna OPERATOR(<schema>.%>) termo`) ou ordem estrita em `<%`, além de documentar limitação de termos `< 3` caracteres |
| **BAIXA** | SQL v2 (`pg_proc`, `COMMENT`, `REINDEX`) | Check de `pg_proc` não validava `prokind = 'f'` nem `prorettype = 'pg_catalog.text'`; função sem `COMMENT ON FUNCTION`; nota de `REINDEX` não mencionava upgrades de `glibc`/ICU collation | Adicionados `prokind = 'f'` e `prorettype = 'pg_catalog.text'`, `COMMENT ON FUNCTION public.immutable_unaccent(text)` e menção explícita a upgrades de collation `glibc`/ICU |

---

## 3. Procedimento Seguro e Reprodutível da Migration Inicial

> **Nota sobre leitura de `.env` no Prisma 6.19.3:** executar `npx prisma ... --schema packages/database/prisma/schema.prisma` a partir da **raiz do repositório** lê automaticamente o `.env` da raiz. Já o script `npm run db:validate` (que roda dentro do workspace `packages/database/`) não encontra o `.env` da raiz sozinho e requer `DATABASE_URL` exportado no shell (ou `.env` carregado pelo ambiente).

1. **Verificar `.env` local na raiz (sem sobrescrever chaves existentes):**
   - Bash / Git Bash:
     ```bash
     test -f .env || cp .env.example .env
     ```
   - PowerShell:
     ```powershell
     if (-not (Test-Path .env)) { Copy-Item .env.example .env }
     ```
   - Confirmar que `.env` contém `DATABASE_URL` apontando para o PostgreSQL local (`postgresql://cinematch:cinematch@localhost:5432/cinematch?schema=public`).

2. **Subir infraestrutura local (`postgres:16-alpine` e `redis:7-alpine`):**
   ```bash
   docker compose up -d postgres redis
   docker compose ps
   ```

3. **Validar schema e inspecionar DDL base antes de criar a pasta `migrations/`:**
   ```bash
   npx prisma validate --schema packages/database/prisma/schema.prisma
   npx prisma migrate diff --from-empty --to-schema-datamodel packages/database/prisma/schema.prisma --script
   ```

4. **Gerar a migration inicial sem aplicá-la (`--create-only`):**
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name init
   ```

5. **Anexar o SQL manual candidato v3 ao final do `migration.sql` gerado:**
   - Abrir `packages/database/prisma/migrations/<timestamp>_init/migration.sql` e anexar integralmente o conteúdo de `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v3.sql` ao final do arquivo.
   - Não inserir `BEGIN;` ou `COMMIT;` dentro do `migration.sql` (o Prisma executa cada migration dentro de sua própria transação).

6. **Aplicar a migration no banco local usando `migrate deploy` (CORREÇÃO CRÍTICA):**
   ```bash
   npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
   npx prisma generate --schema packages/database/prisma/schema.prisma
   ```
   > **Por que `migrate deploy` e NÃO `migrate dev` aqui?** Se `prisma migrate dev` rodar sem `--create-only` após a edição manual do `init/migration.sql`, o Prisma executará o diff entre o *shadow database* (que reproduz a migration editada) e o `schema.prisma`, detectará ausência dos 9 índices manuais e dos 4 `NOT NULL` em arrays no PSL e gerará uma segunda migration destrutiva com `DROP INDEX` / `DROP NOT NULL`.

7. **Conferir status de migrations aplicadas:**
   ```bash
   npx prisma migrate status --schema packages/database/prisma/schema.prisma
   ```

8. **Validar reprodutibilidade em banco limpo (`cinematch_clean`):**
   ```bash
   docker compose exec -T postgres psql -U cinematch -d postgres -c "CREATE DATABASE cinematch_clean;"
   ```
   - Executar `prisma migrate deploy` apontando temporariamente `DATABASE_URL` para `cinematch_clean` e depois remover o banco de teste (`DROP DATABASE cinematch_clean;`).

---

## 4. Matriz de Drift Prisma 6.19.3 × SQL Manual e Auditoria Controlada

| Categoria do SQL Manual | Quantidade | Comportamento do `prisma migrate diff` / `migrate dev` | Risco de Drift Destrutivo | Ação Obrigatória em Migrations Futuras |
|---|---|---|---|---|
| `SET NOT NULL` em colunas `TEXT[]` (`originCountries`, `preferredCountries`, `preferredLanguages`, `externalRatingSources`) | 4 colunas | Prisma emite `TEXT[] DEFAULT ARRAY[]::TEXT[]` anulável; ao comparar com o banco/shadow DB, pode gerar `ALTER TABLE ... ALTER COLUMN ... DROP NOT NULL` | **ALTO** | Sempre usar `--create-only` e **remover** qualquer `DROP NOT NULL` indevido nessas 4 colunas |
| Índices únicos parciais (`TasteProfile_userId_general_unique`, `CoopRound_roomId_active_unique`) | 2 índices | Prisma não os enxerga no PSL e gera `DROP INDEX` para ambos | **ALTO** | Sempre usar `--create-only` e **remover** esses `DROP INDEX` antes de aplicar |
| Índices funcionais GIN (`*_trgm_idx` ×5 e `*_fts_idx` ×2) | 7 índices | Prisma não os enxerga no PSL e gera `DROP INDEX` para os 7 índices no diff contra banco/shadow DB | **ALTO** | Sempre usar `--create-only` e **remover** esses `DROP INDEX` antes de aplicar |
| `CHECK` constraints | 19 constraints | Introspecção/diff padrão do Prisma Migrate ignora `CHECK` constraints | **BAIXO** | Conferir o `migration.sql` gerado; se alguma coluna de `CHECK` for alterada/renomeada, recriar o `CHECK` manualmente |
| Extensões (`unaccent`, `pg_trgm`) e função `public.immutable_unaccent` | 2 ext. + 1 fn | Ignorados no diff sem `postgresqlExtensions`, mas o bloco `DO $$` executa no *shadow database* durante `migrate dev` | **MÉDIO** (privilégios) | Garantir permissão de criação/detecção das extensões e da função no *shadow DB* |

### Comandos portáveis de auditoria controlada de drift

- **PowerShell (carregar `DATABASE_URL` do `.env` ou definir na sessão):**
  ```powershell
  $dbUrl = "postgresql://cinematch:cinematch@localhost:5432/cinematch?schema=public"
  $shadowUrl = "postgresql://cinematch:cinematch@localhost:5432/cinematch_shadow?schema=public"
  npx prisma migrate diff --from-url $dbUrl --to-schema-datamodel packages/database/prisma/schema.prisma --script
  ```
- **Auditoria do histórico `migrations/` contra `schema.prisma` usando shadow DB explícito:**
  ```bash
  docker compose exec -T postgres psql -U cinematch -d postgres -c "DROP DATABASE IF EXISTS cinematch_shadow; CREATE DATABASE cinematch_shadow;"
  npx prisma migrate diff --from-migrations packages/database/prisma/migrations --to-schema-datamodel packages/database/prisma/schema.prisma --shadow-database-url "postgresql://cinematch:cinematch@localhost:5432/cinematch_shadow?schema=public" --script
  docker compose exec -T postgres psql -U cinematch -d postgres -c "DROP DATABASE IF EXISTS cinematch_shadow;"
  ```
  *(Resultado esperado: exclusivamente os `DROP INDEX` dos 9 índices manuais e eventuais `DROP NOT NULL` nos 4 arrays `TEXT[]`; qualquer outro `DROP`/`ALTER` indica erro real.)*
- **Simulação controlada com `migrate dev --create-only`:**
  ```bash
  npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name drift_check
  ```
  Inspecionar `packages/database/prisma/migrations/<timestamp>_drift_check/migration.sql` e **apagar** a pasta temporária `*_drift_check` após confirmar o comportamento do *shadow database*.
- **Governança para futuras migrations e CI:**
  - **Regra inegociável:** toda nova alteração de schema deve usar `npx prisma migrate dev --create-only --name <nome>`, remover `DROP INDEX` dos 9 índices manuais e `DROP NOT NULL` dos 4 `TEXT[]` antes de aplicar com `prisma migrate deploy` (ou `migrate dev` após limpeza).
  - **Guardrail de CI recomendado:** verificar em PRs que nenhum arquivo `migrations/*/migration.sql` contenha `DROP INDEX` para os 9 índices manuais ou `DROP NOT NULL` para as 4 colunas `TEXT[]` sem justificativa aprovada.

---

## 5. Correspondência Exata dos 7 Índices GIN e Consultas SQL (`$queryRaw`)

No PostgreSQL 15/16, o planejador só usa um índice funcional GIN se a expressão da query e os operadores corresponderem ao índice:

| Índice GIN | Expressão Exata no Índice (`candidate_v3.sql`) | Expressão / Predicado Obrigatório nas Consultas `$queryRaw` | Observações |
|---|---|---|---|
| `Content_originalTitle_trgm_idx` | `public.immutable_unaccent(lower("originalTitle")) <v_trgm_schema>.gin_trgm_ops` | `public.immutable_unaccent(lower("originalTitle")) LIKE '%' \|\| $term \|\| '%' ESCAPE '\'` ou `OPERATOR(<v_trgm_schema>.%)` ou `OPERATOR(<v_trgm_schema>.%>)` | Preferir `%>` (coluna à esquerda, termo à direita) ou `<%` com termo à esquerda |
| `ContentTranslation_title_trgm_idx` | `public.immutable_unaccent(lower("title")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("title"))` | Para autocomplete (`RF043`), `LIKE $term \|\| '%' ESCAPE '\'` também aproveita o GIN trigram |
| `Person_name_trgm_idx` | `public.immutable_unaccent(lower("name")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("name"))` | Usar `<v_trgm_schema>.similarity(...)` / `word_similarity(...)` apenas no `ORDER BY` após filtro no `WHERE` |
| `Franchise_name_trgm_idx` | `public.immutable_unaccent(lower("name")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("name"))` | Evita *Seq Scan* em buscas por franquia (`RF042`) |
| `Keyword_name_trgm_idx` | `public.immutable_unaccent(lower("name")) <v_trgm_schema>.gin_trgm_ops` | Idem sobre `public.immutable_unaccent(lower("name"))` | Evita *Seq Scan* em buscas por palavras-chave (`RF042`) |
| `ContentTranslation_overview_fts_idx` | `to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(coalesce("overview", '')))` | `to_tsvector('simple', public.immutable_unaccent(coalesce("overview", ''))) @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))` | **Obrigatório manter `coalesce("overview", '')`**, pois `overview` é anulável |
| `DiaryEntry_body_fts_idx` | `to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent("body"))` | `to_tsvector('simple', public.immutable_unaccent("body")) @@ websearch_to_tsquery('simple', public.immutable_unaccent($1))` | **Sem `coalesce`**, pois `body` é `NOT NULL` (T11); em queries por usuário pode combinar com `DiaryEntry_userId_entryDate_idx` via `BitmapAnd` |

- **Semântica crítica de `<%` vs `%>` no `pg_trgm`:**
  - `termo <% coluna` testa se `termo` é aproximadamente uma substring/palavra dentro de `coluna`, e **usa o índice GIN somente quando `coluna` está do lado direito de `<%`**.
  - Como inverter operandos em `<%` (`coluna <% termo`) quebra o uso do índice e inverte o cálculo semântico, **recomenda-se utilizar `coluna OPERATOR(<v_trgm_schema>.%>) termo`** (comutador oficial de `<%`), mantendo a coluna indexada à esquerda de forma consistente com `=` e `LIKE`.
- **Limitação natural para termos curtos (`< 3` caracteres):** trigramas exigem pelo menos 3 caracteres para máxima seletividade. Em queries com 1–2 caracteres (`RF043` autocomplete), `LIKE $term || '%'` ou limiares curtos geram poucas chaves trigram no GIN (ou fallback para filtro/seq scan em tabelas pequenas), comportamento esperado e não redundante com nenhum índice B-tree do `schema_v7.prisma` (nenhuma das 7 colunas possui índice B-tree no schema).

---

## 6. Compatibilidade PostgreSQL 15/16, Segurança de `immutable_unaccent` e Conflitos Conhecidos

1. **Validade de declarar `IMMUTABLE` em `public.immutable_unaccent(text)`:**
   - No PostgreSQL, `unaccent(regdictionary, text)` é marcada como `STABLE` por padrão porque o arquivo `.rules` do dicionário pode ser editado no servidor.
   - Declarar o wrapper SQL `public.immutable_unaccent(text)` como `IMMUTABLE PARALLEL SAFE STRICT SECURITY INVOKER SET search_path = ''` passando `::pg_catalog.regdictionary` qualificado é **aceitável e padrão** para índices funcionais no PostgreSQL 15/16, **desde que** exista política operacional de executar `REINDEX INDEX CONCURRENTLY` (em *autocommit*, fora de transação) nos 7 índices GIN caso o dicionário `unaccent`, a versão *major* do PostgreSQL ou a collation `glibc`/ICU do SO sejam atualizados (para `lower()` nos 5 índices trigram).
   - Como a função possui `SET search_path = ''`, o planejador não realiza *inlining* inseguro, bloqueia hijacking de `search_path`, garante `NULL -> NULL` via `STRICT` e usa `SECURITY INVOKER` (menor privilégio).
2. **Detecção independente de schemas fora de `public` (ex.: `extensions`):**
   - `pg_catalog.pg_extension` + `pg_catalog.pg_namespace` capturam o schema real de `unaccent` e `pg_trgm` mesmo se forem diferentes entre si ou diferentes de `public`.
   - Em bancos gerenciados (PG 15+, onde `PUBLIC` não tem `CREATE` em `public`), o bloco só executa `CREATE EXTENSION` se a extensão não existir; se já estiver instalada pelo provedor em outro schema, preserva esse schema e exige apenas `USAGE` nos schemas detectados e permissão para criar/executar `public.immutable_unaccent`.
3. **Conflito conhecido documentado (`Collection.coverContentId` `ON DELETE SET NULL` × `CHECK`):**
   - No `schema.prisma` v7, `Collection.coverContentId` possui `onDelete: SetNull`, enquanto `Collection_cover_and_kind_check` exige `"coverContentId" IS NOT NULL` sempre que `"coverMode" = 'POSTER'`.
   - Na operação normal do CineMatch, o catálogo global (`Content`) não é apagado. Porém, uma remoção administrativa de `Content` ou limpeza direta em testes de integração causará erro `23514` (`check_violation`) se houver coleção com `coverMode = 'POSTER'` apontando para aquele `Content`. Caso ocorra, redefinir `coverMode = 'AUTO'` antes do `DELETE` (ou reavaliar `onDelete: Restrict` em futura revisão de schema).

---

## 7. Validação Pós-Migration em PostgreSQL Real (Queries e Testes Negativos)

### 7.1. Auditoria de catálogo (`psql`)

```sql
-- 1) 4 arrays TEXT[] NOT NULL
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

-- 2) 19 CHECK constraints esperadas
SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype = 'c'
  AND connamespace = 'public'::regnamespace
ORDER BY conrelid::regclass::text, conname;

-- 3) 2 índices únicos parciais + 7 índices funcionais GIN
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

-- 4) Extensões e atributos de segurança/imutabilidade de public.immutable_unaccent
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

### 7.2. Testes negativos obrigatórios (em transação revertida via `BEGIN; ... ROLLBACK;`)

Confirmar rejeição explícita (`23502`, `23505`, `23514`) para todos os invariantes, incluindo os reforçados na v3:
- `NULL` em qualquer um dos 4 campos `TEXT[]` (`23502`).
- `UserContent.rating = 0` ou `6`; `WatchSession` com `status = 'OPEN'` e `endedAt` preenchido, ou `endedAt < startedAt` (`23514`).
- `Content.effectiveBrAge = 15`, `UserSettings.maxCertificationMovie = 13`, `UserSettings.minExternalRating = 'NaN'` (`23514`).
- `UserEpisodeProgress` com `watched = true` e `watchedAt IS NULL`; `BlockedEntity` com 2 FKs ou FK incompatível com `target` (`23514`).
- `Collection` com `kind = 'SMART'` e `smartCriteria IS NULL`, ou `coverMode = 'CUSTOM'` com `coverImageKey = '   '` (`23514`).
- `CoopRoom` com `status = 'CLOSED'` e `closedAt IS NULL`; `CoopParticipant` com `anonymizedAt = now()` e `alias = '   '` (`23514`).
- `CoopRound` com `participantCount = 4, requiredVotes = 2`, `status = 'ACTIVE'` com `endReason` preenchido, `endReason = 'TARGET_REACHED'` com `matchCount < targetMatches`, ou `status = 'ACTIVE'` com `chosenContentId IS NOT NULL` (`23514`).
- Duplicidade de `CoopRound` `ACTIVE` na mesma sala e duplicidade de `TasteProfile` `GENERAL` por usuário (`23505`).

### 7.3. Checklist complementar em PostgreSQL real

- [ ] **UUID v7 real (`@db.Uuid`):** persistir e ler registros via `@cinematch/database` confirmando ordenação crescente e tipo nativo `uuid`.
- [ ] **`EXPLAIN (ANALYZE, BUFFERS)`:** validar uso de `Bitmap Index Scan` / `Index Scan` nos 7 índices GIN (incluindo `%>` e `websearch_to_tsquery('simple', ...)`).
- [ ] **Concorrência Coop:** testar transações paralelas com ordem única `CoopRoom (FOR UPDATE)` → `CoopRound ativa (FOR UPDATE)` e invariante `CoopVote` ↔ `likeCount` ↔ `matchCount`.
