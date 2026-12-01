# CineMatch — Plano da Migration Inicial e Validação em PostgreSQL Real (Candidato v4)

## 1. Status e Escopo

> **Status:** **CANDIDATO v4 PARA REVISÃO E APROVAÇÃO HUMANA — NÃO EXECUTADO EM POSTGRESQL REAL.**  
> Nenhuma pasta `packages/database/prisma/migrations/` foi criada, nenhum container Docker foi iniciado e nenhum comando SQL foi executado contra um banco PostgreSQL nesta etapa.

- **Schema de referência (inalterado):** [schema.prisma](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/prisma/schema.prisma) (Revisão 7, SHA-256 `27F102B467F7`).
- **SQL manual candidato v4 (com Alternativa B1 aprovada):** [0001_post_init_constraints_and_search.candidate_v4.sql](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v4.sql).
- **Suíte automatizada de testes PostgreSQL (revisada offline, não executada):** `packages/database/tests/pg/` (`01-migration-catalog.pg.spec.ts` a `04-shadow-drift-guardrail.pg.spec.ts`).
- **Artefatos anteriores preservados intactos:** v1 ([PLANO_MIGRACAO_INICIAL.md](file:///c:/Users/leopm/Desktop/CineMatch/docs/PLANO_MIGRACAO_INICIAL.md) e `0001_post_init_constraints_and_search.sql`), v2 ([PLANO_MIGRACAO_INICIAL_CANDIDATO_V2.md](file:///c:/Users/leopm/Desktop/CineMatch/docs/PLANO_MIGRACAO_INICIAL_CANDIDATO_V2.md) e `candidate_v2.sql`), v3 ([PLANO_MIGRACAO_INICIAL_CANDIDATO_V3.md](file:///c:/Users/leopm/Desktop/CineMatch/docs/PLANO_MIGRACAO_INICIAL_CANDIDATO_V3.md) e `candidate_v3.sql`) e [DOCUMENTACAO_CINEMATCH.md](file:///c:/Users/leopm/Desktop/CineMatch/docs/DOCUMENTACAO_CINEMATCH.md).

---

## 2. Solução Aprovada para `Collection.coverContent` — Alternativa B1

### 2.1. Justificativa individual da trigger

- **Decisão arquitetural aprovada:** preservar o [schema.prisma](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/prisma/schema.prisma) v7 sem alterações (mantendo `Collection.coverContentId` com `onDelete: SetNull`), preservar integralmente o `CHECK` `Collection_cover_and_kind_check` e resolver o conflito no nível SQL com a trigger idempotente `BEFORE DELETE ON "Content"`.
- **Implementação em [0001_post_init_constraints_and_search.candidate_v4.sql](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v4.sql) (Seção 9):**
  - Função `public.reset_collection_poster_cover_on_content_delete()` (`RETURNS trigger`, `LANGUAGE plpgsql`, `SECURITY INVOKER`, `SET search_path = ''`, casts explícitos `::public."CoverMode"`).
  - Trigger `Content_reset_collection_poster_cover_trg` (`BEFORE DELETE ON "Content" FOR EACH ROW`), criada de forma idempotente (`CREATE OR REPLACE FUNCTION` + `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`).
  - Quando um `Content` está sendo excluído, atualiza `"coverMode" = 'AUTO'::public."CoverMode"`, `"coverContentId" = NULL` e `"updatedAt" = CURRENT_TIMESTAMP` **exclusivamente** nas linhas de `"Collection"` onde `"coverContentId" = OLD."id" AND "coverMode" = 'POSTER'::public."CoverMode"`.
  - Coleções com `coverMode = 'AUTO'`, `coverMode = 'CUSTOM'` ou apontando para outros `Content` permanecem intocadas pela trigger (se uma coleção `AUTO`/`CUSTOM` tiver referência residual ao `OLD.id`, o próprio `ON DELETE SET NULL` zera `coverContentId` sem alterar `coverMode`).
  - Cumpre `RF059` (retorno à capa automática quando o pôster escolhido deixa de existir) e impede que `INSERT`/`UPDATE` incorretos na aplicação violem `Collection_cover_and_kind_check`.

### 2.2. Análise de concorrência e integridade referencial

1. **Atomicidade transacional e rollback com `ON DELETE RESTRICT`:**
   - No PostgreSQL, triggers `BEFORE DELETE` executam dentro da **mesma transação** do `DELETE`.
   - Caso o `Content` excluído ainda seja referenciado por outra tabela com `ON DELETE RESTRICT` (`CollectionItem`, `UserContent`, `WatchSession`, `Swipe`, `Activity`, `DiaryEntry`, `Recommendation`, `RecommendationFeedback`, `UserReleaseAlert`, `CoopRoundContent`), o `AFTER` FK check aborta o `DELETE` (`23503`) e o PostgreSQL desfaz automaticamente o `UPDATE` realizado pela trigger em `"Collection"`.
2. **Concorrência entre `DELETE FROM "Content"` e `UPDATE "Collection"`:**
   - O `DELETE` em `"Content"` adquire lock exclusivo na linha `Content(X)` antes de disparar `Content_reset_collection_poster_cover_trg`, enquanto `UPDATE "Collection"` adquire lock em `Collection(C)` e depois `FOR KEY SHARE` em `Content(X)` para validar a FK.
   - Se `DELETE` ocorrer primeiro, `UPDATE "Collection"` aguarda o término da transação e falha com `23503` ao tentar referenciar o `Content` já removido.
   - Se `UPDATE "Collection"` bloquear `Collection(C)` antes de o `DELETE` adquirir `Content(X)`, o PostgreSQL detecta a espera cruzada (`40P01` deadlock) e aborta uma das transações com segurança sem corromper integridade (cenário puramente teórico em eventual expurgo administrativo, pois o catálogo global não é apagado em fluxo normal).
3. **Efeitos colaterais:** nenhum em operações de leitura/escrita normais; a trigger dispara somente em `DELETE ON "Content"`, tocando apenas as coleções `POSTER` vinculadas àquele `OLD.id`.

---

## 3. Política Obrigatória do Prisma Migrate 6.19.3 e Proteção de Objetos Manuais

### 3.1. Papéis distintos (não confundir `migrate deploy` com validação de drift)

| Comando | O que faz | Usa Shadow DB? | Detecta drift? | Uso correto no CineMatch |
|---|---|---|---|---|
| `prisma migrate dev --create-only` | Reproduz `migrations/` no *shadow DB*, compara com `schema.prisma` e gera arquivo SQL **sem aplicar** | **Sim** | Gera diff `migrations/ → schema` | Gerar `init` e futuras migrations para revisão manual |
| `prisma migrate deploy` | Aplica `migrations/*/migration.sql` pendentes em transação única e registra checksum em `_prisma_migrations` | **Não** | **Não** | Aplicar `init` (após anexar `candidate_v4.sql`), aplicar futuras migrations revisadas e deploy em produção |
| `prisma migrate status` | Compara `_prisma_migrations` com o diretório `migrations/` | **Não** | Verifica pendentes/falhas | Conferência pós-apply |
| `prisma migrate diff --from-migrations ... --to-url ... --shadow-database-url ... --exit-code` | Compara `migrations/` (via shadow DB) contra o banco real | **Sim** | **Sim (drift real de ambiente)** | Auditoria e CI (**deve retornar `EXIT 0`**) |
| `prisma migrate diff --from-migrations ... --to-schema-datamodel ... --shadow-database-url ... --script` | Compara `migrations/` (via shadow DB) contra `schema.prisma` | **Sim** | **Gap esperado PSL × SQL manual** | Auditoria somente leitura do diff esperado pelo PSL |

> **Importante:** `prisma migrate deploy` **não detecta drift**. A detecção de drift entre o histórico versionado e o banco real depende exclusivamente de `prisma migrate diff --from-migrations ... --to-url ... --shadow-database-url ... --exit-code`.

### 3.2. Procedimento seguro e reproduzível (desenvolvimento e produção)

1. **Verificar `.env` sem sobrescrever segredos existentes:**
   - PowerShell: `if (-not (Test-Path .env)) { Copy-Item .env.example .env }`
   - Bash: `test -f .env || cp .env.example .env`
2. **Subir serviços de banco e cache:**
   ```bash
   docker compose up -d postgres redis
   ```
3. **Validar schema e inspecionar DDL base:**
   ```bash
   npx prisma validate --schema packages/database/prisma/schema.prisma
   npx prisma migrate diff --from-empty --to-schema-datamodel packages/database/prisma/schema.prisma --script
   ```
4. **Gerar a migration inicial sem aplicar (`--create-only`):**
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name init
   ```
5. **Anexar [0001_post_init_constraints_and_search.candidate_v4.sql](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.candidate_v4.sql) ao final de `packages/database/prisma/migrations/<timestamp>_init/migration.sql`** (sem `BEGIN`/`COMMIT` extras).
6. **Aplicar via `migrate deploy` e gerar o client (`prisma generate`):**
   ```bash
   npx prisma migrate deploy --schema packages/database/prisma/schema.prisma
   npx prisma generate --schema packages/database/prisma/schema.prisma
   npx prisma migrate status --schema packages/database/prisma/schema.prisma
   ```

### 3.3. Como proteger os 9 índices manuais, os 4 arrays `NOT NULL`, os 19 `CHECK`s e a trigger em migrations futuras

Como o Prisma 6.19.3 não modela em `schema.prisma` os **9 índices manuais** (2 parciais + 7 GIN), o **`NOT NULL` dos 4 arrays `TEXT[]`**, os **19 `CHECK`s**, a **trigger `BEFORE DELETE`**, a **função `immutable_unaccent`** nem as **extensões**, toda migration futura deve obedecer rigorosamente a esta pipeline:

1. **Criar sempre com `--create-only`:** `npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name <descricao>`.
2. **Revisão manual obrigatória do `migration.sql` gerado:**
   - Remover quaisquer `DROP INDEX "TasteProfile_userId_general_unique";`, `DROP INDEX "CoopRound_roomId_active_unique";` e `DROP INDEX` dos 7 índices GIN (`*_trgm_idx` / `*_fts_idx`) que o Prisma gerar.
   - Remover quaisquer `ALTER TABLE ... ALTER COLUMN ... DROP NOT NULL;` nas 4 colunas `TEXT[]` (`Content.originCountries`, `UserSettings.preferredCountries`, `UserSettings.preferredLanguages`, `UserSettings.externalRatingSources`).
   - Se uma coluna protegida por `CHECK` ou pela trigger sofrer recriação/alteração estrutural pela migration, recriar manualmente o `CHECK` ou a trigger no mesmo `migration.sql`.
3. **Aplicar sempre com `prisma migrate deploy` e depois `prisma generate`** (nunca aplicar com `prisma migrate dev` sem `--create-only`).
4. **Guardrail automatizado e CI:** a suíte [04-shadow-drift-guardrail.pg.spec.ts](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/tests/pg/04-shadow-drift-guardrail.pg.spec.ts) valida estaticamente todas as `migration.sql` contra `DROP INDEX`, `DROP NOT NULL`, `DROP CONSTRAINT`, `DROP TRIGGER` e `DROP FUNCTION` indevidos, além de auditar o *shadow database* com `prisma migrate diff`.

---

## 4. Revisão da Suíte Automatizada de Testes PostgreSQL (`packages/database/tests/pg/`)

Todos os arquivos de teste foram auditados e corrigidos (ainda **não executados** contra PostgreSQL real):

1. **[pg-test-harness.ts](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/tests/pg/pg-test-harness.ts):**
   - **Proteção contra uso acidental em dev/produção:** mantém `RUN_PG_TESTS=true`, restringe hosts permitidos a `localhost`/`127.0.0.1`/`::1` (salvo `ALLOW_REMOTE_PG_TESTS=true`), garante `dbName !== baseDbName` e `testDbUrl !== baseUrl`, e aplica prefixo estrito `/^(?:cinematch_pgtest|cinematch_shadow)_[a-z0-9_]+$/` + blocklist (`cinematch`, `postgres`, `template0`, `template1`, `baseDbName`) antes de qualquer `DROP DATABASE`.
   - **Execução segura do Prisma CLI:** chama `node` + `node_modules/prisma/build/index.js` diretamente (`shell: false`), eliminando riscos de quoting no `cmd.exe` do Windows com `&`/`?` em URLs.
   - Exporta `createDedicatedClient(url, 1)` para abrir conexões dedicadas independentes nos testes de concorrência.
2. **[01-migration-catalog.pg.spec.ts](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/tests/pg/01-migration-catalog.pg.spec.ts):**
   - Valida também a trigger `Content_reset_collection_poster_cover_trg` (`pg_trigger`, `pg_get_triggerdef`) e `public.reset_collection_poster_cover_on_content_delete()` (`pg_proc`: `SECURITY INVOKER`, `search_path=''`).
   - Adiciona inserções válidas positivas para notas, escala BR, coleções e quóruns Coop (`n = 2..5`).
   - **Estabilidade dos testes GIN:** semeia 300 linhas determinísticas por tabela + linhas acentuadas-alvo, executa `ANALYZE`, valida `indisvalid`/`indisready`, testa resultados concretos para `LIKE`, `%`, `%>`, `<%` (com termo à esquerda) e `to_tsvector('simple', ...)` em `overview` e `body`, e checa os 7 índices no `EXPLAIN (FORMAT JSON)` (inclusive `<%`).
   - **Limitação documentada:** em testes com ~300 linhas, o planejador do PostgreSQL normalmente prefere *Seq Scan* por custo estimado; por isso o teste de `EXPLAIN` usa `SET LOCAL enable_seqscan = off`, `enable_tidscan = off` e `plan_cache_mode = force_custom_plan` especificamente para provar elegibilidade estrutural dos 7 índices GIN para as expressões do sistema.
3. **[02-uuid-referential-anonymization.pg.spec.ts](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/tests/pg/02-uuid-referential-anonymization.pg.spec.ts):**
   - Inclui testes completos da Alternativa B1: exclusão de `Content` referenciado por coleção `POSTER` retorna `coverMode` para `'AUTO'` e limpa `coverContentId = null`; coleções `POSTER` de outro conteúdo, `AUTO`, `CUSTOM` e `AUTO` com FK residual preservam seus modos originais intactos; exclusão de `Content` com `CollectionItem` (`Restrict`) falha com `23503` e reverte atomicamente a alteração da trigger na coleção; `UPDATE` direto para `POSTER` com `coverContentId = null` continua barrado por `Collection_cover_and_kind_check` (`23514`).
4. **[03-coop-concurrency.pg.spec.ts](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/tests/pg/03-coop-concurrency.pg.spec.ts):**
   - **Concorrência real com 4 conexões independentes:** abre 4 instâncias `PrismaClient` dedicadas (`connection_limit=1`), coleta `pg_backend_pid()` distintos (`size === 4`), aplica `pg_sleep(0.08)` dentro da seção crítica sob `CoopRoom FOR UPDATE` → `CoopRound FOR UPDATE` e valida sobreposição temporal de início, tempo total serializado (`>= 240ms`), `likeCount === 4` e voto duplicado (`23505`) de forma determinística.
   - **Limitação documentada:** usa `pg_sleep(0.08)` curto em ambiente controlado para garantir janela de contenção real entre os 4 backends do PostgreSQL.
5. **[04-shadow-drift-guardrail.pg.spec.ts](file:///c:/Users/leopm/Desktop/CineMatch/packages/database/tests/pg/04-shadow-drift-guardrail.pg.spec.ts):**
   - Substitui o regex cartesiano por validador exato par-a-par `(table, column)` aceitando multi-cláusulas `ALTER TABLE`, e protege também os 19 `CHECK`s, a trigger `Content_reset_collection_poster_cover_trg` e as funções `immutable_unaccent` e `reset_collection_poster_cover_on_content_delete` contra remoção indevida em migrations futuras.
