-- ============================================================================
-- CineMatch — SQL MANUAL PÓS-MIGRATION INICIAL (Candidato v4 — Revisão 7)
-- ============================================================================
-- IMPORTANTE: Este arquivo NÃO é uma migration aplicada automaticamente e NÃO
-- foi executado em PostgreSQL real nesta etapa.
-- Inclui a solução aprovada Alternativa B1 (trigger BEFORE DELETE ON "Content")
-- para compatibilizar Collection.coverContentId (onDelete: SetNull) com o
-- CHECK Collection_cover_and_kind_check preservando o schema v7 intacto.
--
-- Após aprovação humana:
--   1. Gerar o DDL base sem aplicar:
--      npx prisma migrate dev --schema packages/database/prisma/schema.prisma --create-only --name init
--   2. Anexar este arquivo ao final do `migration.sql` gerado.
--   3. Aplicar via `prisma migrate deploy` e executar `prisma generate`
--      (NUNCA rodar `prisma migrate dev` sem `--create-only` após anexar este
--      SQL, pois o diff do shadow database tentaria derrubar os 9 índices
--      manuais e o NOT NULL dos 4 arrays).
--
-- Pré-requisito de execução: rodar imediatamente após o DDL gerado pelo Prisma
-- 6.19.3 (tabelas, enums, PKs, FKs e índices B-tree já criados na mesma migration).
-- ============================================================================

-- 1. Garantir NOT NULL nos 4 arrays TEXT[]
--    (Prisma 6.19.3 gera DEFAULT ARRAY[]::TEXT[] sem NOT NULL no DDL PostgreSQL)
ALTER TABLE "Content" ALTER COLUMN "originCountries" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "preferredCountries" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "preferredLanguages" SET NOT NULL;
ALTER TABLE "UserSettings" ALTER COLUMN "externalRatingSources" SET NOT NULL;

-- 2. CHECK constraints de notas (1..5 ou NULL; nunca 0 — RF031, RN004) e intervalos
ALTER TABLE "UserContent"
  ADD CONSTRAINT "UserContent_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "WatchSession"
  ADD CONSTRAINT "WatchSession_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 5));

ALTER TABLE "WatchSession"
  ADD CONSTRAINT "WatchSession_interval_check"
  CHECK (
    ("startedAt" IS NULL OR "endedAt" IS NULL OR "endedAt" >= "startedAt") AND
    ("status" <> 'OPEN' OR "endedAt" IS NULL)
  );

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

-- Este CHECK permanece estrito para qualquer INSERT/UPDATE em "Collection".
-- A compatibilidade com Collection.coverContentId (onDelete: SetNull no schema_v7) durante
-- um eventual DELETE em "Content" é garantida atomicamente na mesma transação pela trigger
-- idempotente "Content_reset_collection_poster_cover_trg" (Seção 9 — Alternativa B1), que
-- redefine apenas as coleções com coverMode = 'POSTER' para 'AUTO' e limpa coverContentId.
ALTER TABLE "Collection"
  ADD CONSTRAINT "Collection_cover_and_kind_check"
  CHECK (
    ("coverMode" <> 'POSTER' OR "coverContentId" IS NOT NULL) AND
    ("coverMode" <> 'CUSTOM' OR ("coverImageKey" IS NOT NULL AND btrim("coverImageKey") <> '')) AND
    (
      ("kind" = 'SMART' AND "smartCriteria" IS NOT NULL) OR
      ("kind" = 'MANUAL' AND "smartCriteria" IS NULL)
    )
  );

-- Nota PostgreSQL: em DOUBLE PRECISION, comparações >= 0 AND <= 10 (e <= 100) também
-- rejeitam 'NaN', '+Infinity' e '-Infinity' (em PG, NaN > +Infinity > finito > -Infinity).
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

-- 5. Invariantes do Modo Coop (RF153, RF157, RF161, RF163, RF167)
ALTER TABLE "CoopRoom"
  ADD CONSTRAINT "CoopRoom_status_closedAt_check"
  CHECK (
    ("status" = 'OPEN' AND "closedAt" IS NULL) OR
    ("status" = 'CLOSED' AND "closedAt" IS NOT NULL)
  );

-- Nota: não amarra userId IS NULL a anonymizedAt IS NOT NULL para evitar conflito durante
-- DELETE em User (ON DELETE SET NULL), mas exige alias não vazio sempre que anonimizado.
ALTER TABLE "CoopParticipant"
  ADD CONSTRAINT "CoopParticipant_anonymized_alias_check"
  CHECK ("anonymizedAt" IS NULL OR ("alias" IS NOT NULL AND btrim("alias") <> ''));

ALTER TABLE "CoopRound"
  ADD CONSTRAINT "CoopRound_quorum_check"
  CHECK (
    "number" >= 1 AND
    "participantCount" >= 2 AND
    "requiredVotes" = ((3 * "participantCount") + 3) / 4 AND
    "targetMatches" >= 1 AND
    "matchCount" >= 0 AND
    (
      ("status" = 'ACTIVE' AND "endedAt" IS NULL AND "endReason" IS NULL) OR
      ("status" = 'FINISHED' AND "endedAt" IS NOT NULL AND "endReason" IS NOT NULL)
    ) AND
    (
      "endReason" IS NULL OR
      ("endReason" = 'TARGET_REACHED' AND "matchCount" >= "targetMatches") OR
      ("endReason" <> 'TARGET_REACHED' AND "matchCount" < "targetMatches")
    ) AND
    (
      "status" = 'FINISHED' OR
      ("chosenContentId" IS NULL AND "chosenMethod" IS NULL AND "chosenAt" IS NULL)
    )
  );

ALTER TABLE "CoopRoundContent"
  ADD CONSTRAINT "CoopRoundContent_counters_check"
  CHECK ("position" >= 0 AND "likeCount" >= 0);

-- 6. Índices únicos parciais
--    (Não suportados no PSL do Prisma 6.19.3 — revisar drift via --create-only em migrations futuras)
CREATE UNIQUE INDEX "TasteProfile_userId_general_unique"
  ON "TasteProfile"("userId")
  WHERE "kind" = 'GENERAL';

CREATE UNIQUE INDEX "CoopRound_roomId_active_unique"
  ON "CoopRound"("roomId")
  WHERE "status" = 'ACTIVE';

-- 7. Busca textual — Opção A + T11 + Revisão 6.2
--    Detecção independente dos schemas de unaccent e pg_trgm, verificação fail-fast de
--    dicionário, função, opclass GIN e operadores (% / <% / %>), wrapper IMMUTABLE seguro
--    (SET search_path = '', SECURITY INVOKER) e criação dos 5 índices GIN trigram.
DO $$
DECLARE
  v_unaccent_schema text;
  v_trgm_schema text;
  v_has_dict boolean;
  v_has_unaccent_fn boolean;
  v_has_opclass boolean;
  v_has_op_sim boolean;
  v_has_op_wsim boolean;
  v_has_op_wsim_comm boolean;
  v_sanity text;
  v_sanity_upper text;
BEGIN
  -- 7.1 Detectar ou instalar unaccent (extensão trusted no PostgreSQL 15+)
  SELECT n.nspname INTO v_unaccent_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'unaccent';

  IF v_unaccent_schema IS NULL THEN
    CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
    SELECT n.nspname INTO v_unaccent_schema
    FROM pg_catalog.pg_extension e
    JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'unaccent';
  END IF;

  IF v_unaccent_schema IS NULL THEN
    RAISE EXCEPTION 'Extensão unaccent não encontrada após tentativa de instalação.';
  END IF;

  -- 7.2 Detectar ou instalar pg_trgm (extensão trusted no PostgreSQL 15+)
  SELECT n.nspname INTO v_trgm_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';

  IF v_trgm_schema IS NULL THEN
    CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
    SELECT n.nspname INTO v_trgm_schema
    FROM pg_catalog.pg_extension e
    JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm';
  END IF;

  IF v_trgm_schema IS NULL THEN
    RAISE EXCEPTION 'Extensão pg_trgm não encontrada após tentativa de instalação.';
  END IF;

  -- 7.3 Fail-fast: dicionário <v_unaccent_schema>.unaccent
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_ts_dict d
    JOIN pg_catalog.pg_namespace n ON n.oid = d.dictnamespace
    WHERE n.nspname = v_unaccent_schema AND d.dictname = 'unaccent'
  ) INTO v_has_dict;

  IF NOT v_has_dict THEN
    RAISE EXCEPTION 'Dicionário %.unaccent não encontrado em pg_ts_dict.', v_unaccent_schema;
  END IF;

  -- 7.4 Fail-fast: função <v_unaccent_schema>.unaccent(regdictionary, text) -> text
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = v_unaccent_schema
      AND p.proname = 'unaccent'
      AND p.prokind = 'f'
      AND p.pronargs = 2
      AND p.prorettype = 'pg_catalog.text'::regtype
      AND p.proargtypes[0] = 'pg_catalog.regdictionary'::regtype
      AND p.proargtypes[1] = 'pg_catalog.text'::regtype
  ) INTO v_has_unaccent_fn;

  IF NOT v_has_unaccent_fn THEN
    RAISE EXCEPTION 'Função %.unaccent(regdictionary, text) não encontrada em pg_proc.', v_unaccent_schema;
  END IF;

  -- 7.5 Fail-fast: opclass <v_trgm_schema>.gin_trgm_ops para método GIN e tipo text
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_opclass oc
    JOIN pg_catalog.pg_namespace n ON n.oid = oc.opcnamespace
    JOIN pg_catalog.pg_am am ON am.oid = oc.opcmethod
    WHERE n.nspname = v_trgm_schema
      AND oc.opcname = 'gin_trgm_ops'
      AND am.amname = 'gin'
      AND oc.opcintype = 'pg_catalog.text'::regtype
  ) INTO v_has_opclass;

  IF NOT v_has_opclass THEN
    RAISE EXCEPTION 'Classe de operadores GIN %.gin_trgm_ops (text) não encontrada em pg_opclass.', v_trgm_schema;
  END IF;

  -- 7.6 Fail-fast: operadores trigram %, <% e %> (text, text) no schema detectado
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_operator o
    JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
    WHERE n.nspname = v_trgm_schema
      AND o.oprname = '%'
      AND o.oprleft = 'pg_catalog.text'::regtype
      AND o.oprright = 'pg_catalog.text'::regtype
  ) INTO v_has_op_sim;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_operator o
    JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
    WHERE n.nspname = v_trgm_schema
      AND o.oprname = '<%'
      AND o.oprleft = 'pg_catalog.text'::regtype
      AND o.oprright = 'pg_catalog.text'::regtype
  ) INTO v_has_op_wsim;

  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_operator o
    JOIN pg_catalog.pg_namespace n ON n.oid = o.oprnamespace
    WHERE n.nspname = v_trgm_schema
      AND o.oprname = '%>'
      AND o.oprleft = 'pg_catalog.text'::regtype
      AND o.oprright = 'pg_catalog.text'::regtype
  ) INTO v_has_op_wsim_comm;

  IF NOT (v_has_op_sim AND v_has_op_wsim AND v_has_op_wsim_comm) THEN
    RAISE EXCEPTION 'Operadores trigram %%, <%% ou %%> (text, text) ausentes no schema %.', v_trgm_schema;
  END IF;

  -- 7.7 Criar wrapper IMMUTABLE seguro (sem inlining, search_path vazio, SECURITY INVOKER)
  EXECUTE format(
    $f$
      CREATE OR REPLACE FUNCTION public.immutable_unaccent(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE PARALLEL SAFE STRICT
      SECURITY INVOKER
      SET search_path = ''
      AS $inner$
        SELECT %I.unaccent(%L::pg_catalog.regdictionary, $1);
      $inner$;
    $f$,
    v_unaccent_schema,
    format('%I.unaccent', v_unaccent_schema)
  );

  -- 7.8 Smoke tests (IS DISTINCT FROM evita bypass silencioso por NULL)
  SELECT public.immutable_unaccent('ação') INTO v_sanity;
  IF v_sanity IS DISTINCT FROM 'acao' THEN
    RAISE EXCEPTION 'Falha no smoke test de public.immutable_unaccent(''ação''): esperado ''acao'', obtido %', v_sanity;
  END IF;

  SELECT public.immutable_unaccent('ÁÉÍÓÚÇ') INTO v_sanity_upper;
  IF v_sanity_upper IS DISTINCT FROM 'AEIOUC' THEN
    RAISE EXCEPTION 'Falha no smoke test de public.immutable_unaccent(''ÁÉÍÓÚÇ''): esperado ''AEIOUC'', obtido %', v_sanity_upper;
  END IF;

  IF public.immutable_unaccent(NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Falha no smoke test STRICT de public.immutable_unaccent(NULL): esperado NULL.';
  END IF;

  -- 7.9 5 índices GIN trigram (todas as 5 colunas são TEXT NOT NULL)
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

COMMENT ON FUNCTION public.immutable_unaccent(text)
  IS 'Wrapper IMMUTABLE seguro para unaccent(regdictionary, text) usado em índices funcionais GIN. Requer REINDEX INDEX CONCURRENTLY fora de transação após mudanças no dicionário unaccent ou upgrade major/collation do PostgreSQL.';

-- 8. Índices funcionais GIN to_tsvector('pg_catalog.simple'::regconfig, ...) — Opção A + T11
--    ContentTranslation.overview é NULLABLE -> usa coalesce("overview", '') (consultas DEVEM usar a mesma expressão).
--    DiaryEntry.body é NOT NULL -> dispensa coalesce redundante, permitindo que consultas naturais
--    com to_tsvector('simple', public.immutable_unaccent("body")) utilizem o índice GIN.
CREATE INDEX "ContentTranslation_overview_fts_idx"
  ON "ContentTranslation"
  USING GIN (to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent(coalesce("overview", ''))));

CREATE INDEX "DiaryEntry_body_fts_idx"
  ON "DiaryEntry"
  USING GIN (to_tsvector('pg_catalog.simple'::regconfig, public.immutable_unaccent("body")));

-- 9. Trigger Alternativa B1 — Retorno automático de capa POSTER -> AUTO em Collection (RF059)
--    Justificativa individual: schema_v7.prisma mantém Collection.coverContentId com
--    onDelete: SetNull e Collection_cover_and_kind_check exige coverContentId NOT NULL
--    quando coverMode = 'POSTER'. Como o gatilho interno RI_FKey_setnull_del do PostgreSQL
--    roda em AFTER DELETE, esta trigger BEFORE DELETE redefine coverMode = 'AUTO' e limpa
--    coverContentId atomicamente na mesma transação apenas para linhas com coverMode = 'POSTER'
--    e coverContentId = OLD.id, sem afetar outros modos de capa e sofrendo rollback automático
--    caso outra FK ON DELETE RESTRICT aborte a exclusão de Content.
CREATE OR REPLACE FUNCTION public.reset_collection_poster_cover_on_content_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  UPDATE public."Collection"
  SET
    "coverMode" = 'AUTO'::public."CoverMode",
    "coverContentId" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP
  WHERE "coverContentId" = OLD."id"
    AND "coverMode" = 'POSTER'::public."CoverMode";

  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION public.reset_collection_poster_cover_on_content_delete()
  IS 'Alternativa B1 (RF059): antes de DELETE em Content, redefine para AUTO e limpa coverContentId apenas nas coleções com coverMode = POSTER vinculadas ao conteúdo removido, mantendo Collection_cover_and_kind_check íntegro.';

DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON "Content";
CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
  BEFORE DELETE ON "Content"
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();

COMMENT ON TRIGGER "Content_reset_collection_poster_cover_trg" ON "Content"
  IS 'Garante compatibilidade entre Collection.coverContentId (ON DELETE SET NULL) e Collection_cover_and_kind_check na mesma transação do DELETE.';

-- ATENÇÃO OPERACIONAL: Caso o dicionário unaccent seja alterado, haja upgrade major do PostgreSQL
-- ou atualização de collation da libc (glibc)/ICU do sistema operacional (que também afeta lower()
-- nos 5 índices trigram), executar REINDEX INDEX CONCURRENTLY para cada um dos 7 índices GIN acima
-- FORA de transação (autocommit).
