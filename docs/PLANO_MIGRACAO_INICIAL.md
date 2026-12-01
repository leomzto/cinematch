# CineMatch — Plano da Migration Inicial e Validação em PostgreSQL Real

> **Status:** este documento descreve o procedimento **ainda não executado** para criação e validação da migration inicial. Nenhuma pasta `prisma/migrations` foi criada nesta etapa porque não há PostgreSQL/Docker ativo e o SQL manual precisa de revisão prévia.

## 1. Estratégia para criação da migration inicial

1. Subir os serviços locais (`postgres:16-alpine` e `redis:7-alpine`) via `docker compose up -d`.
2. Configurar `DATABASE_URL` no `.env` apontando para o PostgreSQL local.
3. Gerar a migration inicial **sem aplicá-la automaticamente** (`--create-only`), evitando drift posterior e permitindo anexar o SQL manual:
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name init
   ```
4. Anexar ao final do arquivo `packages/database/prisma/migrations/<timestamp>_init/migration.sql` o conteúdo revisado de:
   - `packages/database/prisma/manual-sql/0001_post_init_constraints_and_search.sql`
5. Aplicar a migration no banco local:
   ```bash
   npx prisma migrate dev --schema packages/database/prisma/schema.prisma
   ```

## 2. Conteúdo coberto pelo SQL manual (`0001_post_init_constraints_and_search.sql`)

1. **`SET NOT NULL` nos 4 arrays `TEXT[]`:** `Content.originCountries`, `UserSettings.preferredCountries`, `UserSettings.preferredLanguages` e `UserSettings.externalRatingSources`.
2. **`CHECK` constraints:**
   - Notas `1..5` (ou `NULL`) em `UserContent`, `WatchSession`, `UserEpisodeProgress`, `UserSeasonRating` e `Activity`.
   - Escala numérica brasileira (`0, 10, 12, 14, 16, 18` ou `NULL`) em `Content.effectiveBrAge`, `ContentCertification.brEquivalentAge`, `UserSettings.maxCertificationMovie` e `UserSettings.maxCertificationSeries`.
   - `UserEpisodeProgress` (`watched = false OR watchedAt IS NOT NULL`).
   - `BlockedEntity` (exatamente 1 FK preenchida coerente com `target`).
   - `Collection` (`coverMode` e `smartCriteria`), `UserSettings` (faixas válidas) e `Recommendation.score` (`0..100`).
   - `CoopRound` (`participantCount >= 2`, `requiredVotes = (3*participantCount+3)/4`, coerência de `status = 'FINISHED'`).
3. **Índices únicos parciais:** `TasteProfile(userId) WHERE kind = 'GENERAL'` e `CoopRound(roomId) WHERE status = 'ACTIVE'`.
4. **Busca textual (Opção A + T11 + Revisão 6.2):**
   - Detecção independente dos schemas de instalação de `unaccent` e `pg_trgm` via `pg_extension`/`pg_namespace` (criando em `public` se ausentes).
   - Verificação fail-fast (`RAISE EXCEPTION`) da existência do dicionário `<v_unaccent_schema>.unaccent` (`pg_ts_dict`) e da opclass `<v_trgm_schema>.gin_trgm_ops` (`pg_opclass`).
   - Função `public.immutable_unaccent(text)` (`IMMUTABLE PARALLEL SAFE STRICT SET search_path = ''`) com função e `::regdictionary` qualificados + smoke check `'ação' -> 'acao'`.
   - 5 índices GIN trigram (`Content.originalTitle`, `ContentTranslation.title`, `Person.name`, `Franchise.name`, `Keyword.name`).
   - 2 índices funcionais GIN `to_tsvector('simple', public.immutable_unaccent(...))` (`ContentTranslation.overview` e `DiaryEntry.body`), sem colunas extras e sem triggers.

## 3. Checklist obrigatório de validação em PostgreSQL real (antes da aprovação)

- [ ] Executar `prisma migrate deploy` em um banco vazio e confirmar saída sem erros.
- [ ] Rodar `npx prisma migrate dev --schema packages/database/prisma/schema.prisma` uma **segunda vez** sem alterações para verificar se o *shadow database* detecta **drift** com os índices funcionais GIN da Opção A (conforme risco registrado na Revisão 6.2).
- [ ] Testar inserção real via `@cinematch/database` (`PrismaClient`) validando geração e persistência de **UUID v7** nas colunas `@db.Uuid`.
- [ ] Validar rejeição de cada `CHECK` constraint (ex.: nota `0`, `effectiveBrAge = 15`, `BlockedEntity` com 2 FKs, `CoopRound` com quórum inválido) e rejeição de `NULL` nos 4 arrays.
- [ ] Validar `EXPLAIN (ANALYZE, BUFFERS)` nas buscas trigram (`OPERATOR(<schema>.%)` / `<%`) e `to_tsvector('simple', ...)`.
- [ ] Testar concorrência transacional do Coop (`CoopRoom` → `CoopRound` `FOR UPDATE`) com múltiplas requisições paralelas.
- [ ] Garantir que qualquer operação futura de `REINDEX INDEX CONCURRENTLY` seja executada **fora** de transações (autocommit).
