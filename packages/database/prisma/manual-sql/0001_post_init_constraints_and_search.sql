-- ============================================================================
-- CineMatch — RASCUNHO DE SQL MANUAL PÓS-MIGRATION INICIAL (Revisão 7)
-- ============================================================================
-- IMPORTANTE: Este arquivo NÃO é uma migration aplicada automaticamente.
-- Ele deve ser revisado e anexado ao arquivo `migration.sql` gerado por:
--   npx prisma migrate dev --create-only --name init
-- antes da aplicação em PostgreSQL 15+ real.
-- ============================================================================

-- 1. Garantir NOT NULL nos 4 arrays TEXT[] (o Prisma 6.19.3 gera DEFAULT ARRAY[]::TEXT[] sem NOT NULL)
ALTER TABLE "Content" ALTER COLUMN "originCountries" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "preferredCountries" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "preferredLanguages" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "externalRatingSources" SET NOT NULL;

-- 2. CHECK constraints de notas (1..5 ou NULL; nunca 0 — RF031, RN004)
ALTER TABLE "UserContent"
  ADD CONSTRAINT "UserContent_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "WatchSession"
  ADD CONSTRAINT "WatchSession_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "UserEpisodeProgress"
  ADD CONSTRAINT "UserEpisodeProgress_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "UserSeasonRating"
  ADD CONSTRAINT "UserSeasonRating_rating_check"
  CHECK ("rating" >= 1 AND "rating" <= 5);

ALTER TABLE "Activity"
  ADD CONSTRAINT "Activity_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

-- 3. CHECK constraints da escala numérica brasileira (S3 / N7: 0=L, 10, 12, 14, 16, 18 ou NULL)
ALTER TABLE "Content"
  ADD CONSTRAINT "Content_effectiveBrAge_check"
  CHECK ("effectiveBrAge" IS NULL OR "effectiveBrAge" IN (0, 10, 12, 14, 16, 18));

ALTER TABLE "ContentCertification"
  ADD CONSTRAINT "ContentCertification_brEquivalentAge_check"
  CHECK ("brEquivalentAge" IS NULL OR "brEquivalentAge" IN (0, 10, 12, 14, 16, 18));

ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_maxCertificationMovie_check"
  CHECK ("maxCertificationMovie" IS NULL OR "maxCertificationMovie" IN (0, 10, 12, 14, 16, 18));

ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_maxCertificationSeries_check"
  CHECK ("maxCertificationSeries" IS NULL OR "maxCertificationSeries" IN (0, 10, 12, 14, 16, 18));

-- 4. Integridade de episódios, bloqueios, coleções, configurações e recomendações
ALTER TABLE "UserEpisodeProgress"
  ADD CONSTRAINT "UserEpisodeProgress_watched_requires_date_check"
  CHECK ("watched" = false OR "watchedAt" IS NOT NULL);

ALTER TABLE "BlockedEntity"
  ADD CONSTRAINT "BlockedEntity_single_target_check"
  CHECK (
    (
      ("target" = 'CONTENT' AND "contentId" IS NOT NULL AND "personId" IS NULL AND "franchiseId" IS NULL) OR
      ("target" = 'PERSON' AND "personId" IS NOT NULL AND "contentId" IS NULL AND "franchiseId" IS NULL) OR
      ("target" = 'FRANCHISE' AND "franchiseId" IS NOT NULL AND "contentId" IS NULL AND "personId" IS NULL)
    )
  );

ALTER TABLE "Collection"
  ADD CONSTRAINT "Collection_cover_and_kind_check"
  CHECK (
    ("coverMode" <> 'POSTER' OR "coverContentId" IS NOT NULL) AND
    ("coverMode" <> 'CUSTOM' OR "coverImageKey" IS NOT NULL) AND
    ("kind" = 'SMART' OR "smartCriteria" IS NULL)
  );

ALTER TABLE "UserSettings"
  ADD CONSTRAINT "UserSettings_ranges_check"
  CHECK (
    "skipReappearDays" >= 1 AND
    ("abandonAfterDays" IS NULL OR "abandonAfterDays" >= 1) AND
    ("minExternalRating" IS NULL OR ("minExternalRating" >= 0 AND "minExternalRating" <= 10))
  );

ALTER TABLE "Recommendation"
  ADD CONSTRAINT "Recommendation_score_range_check"
  CHECK ("score" >= 0 AND "score" <= 100);

-- 5. Invariantes do Modo Coop (RF153, RF157)
ALTER TABLE "CoopRound"
  ADD CONSTRAINT "CoopRound_quorum_check"
  CHECK (
    "participantCount" >= 2 AND
    "requiredVotes" = ((3 * "participantCount") + 3) / 4 AND
    "targetMatches" >= 1 AND
    ("status" = 'ACTIVE' OR ("endedAt" IS NOT NULL AND "endReason" IS NOT NULL))
  );

-- 6. Índices únicos parciais
CREATE UNIQUE INDEX "TasteProfile_userId_general_unique"
  ON "TasteProfile"("userId")
  WHERE "kind" = 'GENERAL';

CREATE UNIQUE INDEX "CoopRound_roomId_active_unique"
  ON "CoopRound"("roomId")
  WHERE "status" = 'ACTIVE';

-- 7. Busca textual — Opção A + T11 + Revisão 6.2 (qualificação independente e fail-fast)
DO $$
DECLARE
  v_unaccent_schema text;
  v_trgm_schema text;
  v_has_dict boolean;
  v_has_opclass boolean;
  v_sanity text;
BEGIN
  SELECT n.nspname INTO v_unaccent_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'unaccent';

  IF v_unaccent_schema IS NULL THEN
    CREATE EXTENSION unaccent WITH SCHEMA public;
    v_unaccent_schema := 'public';
  END IF;

  SELECT n.nspname INTO v_trgm_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';

  IF v_trgm_schema IS NULL THEN
    CREATE EXTENSION pg_trgm WITH SCHEMA public;
    v_trgm_schema := 'public';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_ts_dict d
    JOIN pg_namespace n ON n.oid = d.dictnamespace
    WHERE n.nspname = v_unaccent_schema AND d.dictname = 'unaccent'
  ) INTO v_has_dict;

  IF NOT v_has_dict THEN
    RAISE EXCEPTION 'Dicionário %.unaccent não encontrado.', v_unaccent_schema;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_opclass oc
    JOIN pg_namespace n ON n.oid = oc.opcnamespace
    WHERE n.nspname = v_trgm_schema AND oc.opcname = 'gin_trgm_ops'
  ) INTO v_has_opclass;

  IF NOT v_has_opclass THEN
    RAISE EXCEPTION 'Classe de operadores %.gin_trgm_ops não encontrada.', v_trgm_schema;
  END IF;

  EXECUTE format(
    $f$
      CREATE OR REPLACE FUNCTION public.immutable_unaccent(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE PARALLEL SAFE STRICT
      SET search_path = ''
      AS $inner$
        SELECT %I.unaccent(%L::regdictionary, $1);
      $inner$;
    $f$,
    v_unaccent_schema,
    format('%I.unaccent', v_unaccent_schema)
  );

  SELECT public.immutable_unaccent('ação') INTO v_sanity;
  IF v_sanity <> 'acao' THEN
    RAISE EXCEPTION 'Falha no smoke test de public.immutable_unaccent: esperado acao, obtido %', v_sanity;
  END IF;

  EXECUTE format(
    'CREATE INDEX "Content_originalTitle_trgm_idx" ON "Content" USING GIN (public.immutable_unaccent(lower("originalTitle")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "ContentTranslation_title_trgm_idx" ON "ContentTranslation" USING GIN (public.immutable_unaccent(lower("title")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "Person_name_trgm_idx" ON "Person" USING GIN (public.immutable_unaccent(lower("name")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "Franchise_name_trgm_idx" ON "Franchise" USING GIN (public.immutable_unaccent(lower("name")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
  EXECUTE format(
    'CREATE INDEX "Keyword_name_trgm_idx" ON "Keyword" USING GIN (public.immutable_unaccent(lower("name")) %I.gin_trgm_ops)',
    v_trgm_schema
  );
END $$;

-- Índices funcionais GIN to_tsvector('simple', ...) sem colunas extras e sem triggers (Opção A + T11)
CREATE INDEX "ContentTranslation_overview_fts_idx"
  ON "ContentTranslation"
  USING GIN (to_tsvector('simple', public.immutable_unaccent(coalesce("overview", ''))));

CREATE INDEX "DiaryEntry_body_fts_idx"
  ON "DiaryEntry"
  USING GIN (to_tsvector('simple', public.immutable_unaccent(coalesce("body", ''))));

-- ATENÇÃO OPERACIONAL: Caso o dicionário unaccent seja alterado no servidor no futuro,
-- executar REINDEX INDEX CONCURRENTLY para cada índice acima FORA de transação (autocommit).
