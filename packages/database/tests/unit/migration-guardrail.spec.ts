import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isAllowedManualDiffStatement,
  validateMigrationSqlGuardrail,
} from '../pg/migration-guardrail';
import { PACKAGE_ROOT } from '../pg/pg-test-harness';

describe('Migration Guardrail Unit Suite (Offline)', () => {
  it('deve aprovar integralmente o SQL candidato v4 sem falsos positivos', () => {
    const v4Path = path.join(
      PACKAGE_ROOT,
      'prisma',
      'manual-sql',
      '0001_post_init_constraints_and_search.candidate_v4.sql',
    );
    const v4Sql = fs.readFileSync(v4Path, 'utf-8');
    expect(validateMigrationSqlGuardrail(v4Sql, 'candidate_v4')).toEqual([]);
  });

  describe('Variações sintáticas de DROP INDEX', () => {
    it('deve bloquear todas as combinações de CONCURRENTLY, IF EXISTS, schema e nome em 3 partes', () => {
      const variants = [
        'DROP INDEX "Person_name_trgm_idx";',
        'DROP INDEX IF EXISTS "Person_name_trgm_idx";',
        'DROP INDEX CONCURRENTLY "Person_name_trgm_idx";',
        'DROP INDEX CONCURRENTLY IF EXISTS "Person_name_trgm_idx";',
        'DROP INDEX public."Person_name_trgm_idx";',
        'DROP INDEX IF EXISTS public."Person_name_trgm_idx";',
        'DROP INDEX CONCURRENTLY IF EXISTS "public"."Person_name_trgm_idx" CASCADE;',
        'DROP INDEX cinematch.public."Person_name_trgm_idx";',
        'DROP /* comentario /* aninhado */ */ INDEX CONCURRENTLY IF EXISTS public."Person_name_trgm_idx", "Keyword_name_trgm_idx";',
        'ALTER INDEX public."Person_name_trgm_idx" RENAME TO "Person_name_trgm_idx_old";',
      ];

      for (const sql of variants) {
        const violations = validateMigrationSqlGuardrail(sql, 'idx_variant');
        expect(violations.some((v) => v.includes('Person_name_trgm_idx'))).toBe(true);
      }
    });

    it('deve bloquear duas remoções de índice quando apenas uma tiver autorização específica', () => {
      const sql = `
        -- cinematch-allow-manual-drop: INDEX:Keyword_name_trgm_idx reason=Substituido por indice composto aprovado na ADR-012
        DROP INDEX CONCURRENTLY IF EXISTS public."Keyword_name_trgm_idx", public."Franchise_name_trgm_idx";
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'idx_two');
      expect(violations.some((v) => v.includes('Keyword_name_trgm_idx'))).toBe(false);
      expect(violations.some((v) => v.includes('Franchise_name_trgm_idx'))).toBe(true);
    });
  });

  describe('Variações sintáticas de NOT NULL, DROP COLUMN e RENAME', () => {
    it('deve bloquear ALTER TABLE / ONLY / schema / nome em 3 partes / U& e múltiplas cláusulas', () => {
      const variants = [
        'ALTER TABLE "Content" ALTER COLUMN "originCountries" DROP NOT NULL;',
        'ALTER TABLE public."Content" ALTER COLUMN "originCountries" DROP NOT NULL;',
        'ALTER TABLE "public"."Content" ALTER "originCountries" DROP NOT NULL;',
        'ALTER TABLE ONLY "Content" ALTER COLUMN "originCountries" DROP NOT NULL;',
        'ALTER TABLE IF EXISTS ONLY public."Content" ALTER COLUMN "originCountries" DROP NOT NULL;',
        'ALTER TABLE cinematch.public."Content" ALTER COLUMN "originCountries" DROP NOT NULL;',
        'ALTER TABLE U&"Content" ALTER COLUMN U&"originCountries" DROP NOT NULL;',
        'ALTER TABLE ONLY public."UserSettings" ALTER COLUMN "preferredCountries" DROP NOT NULL, ALTER COLUMN "preferredLanguages" DROP NOT NULL;',
        'ALTER TABLE public."Content" DROP COLUMN IF EXISTS "originCountries" CASCADE;',
        'ALTER TABLE ONLY "Content" RENAME COLUMN "originCountries" TO "oldOriginCountries";',
      ];

      for (const sql of variants) {
        const violations = validateMigrationSqlGuardrail(sql, 'not_null_variant');
        expect(violations.length).toBeGreaterThanOrEqual(1);
      }
    });

    it('deve bloquear a segunda alteração de NOT NULL quando apenas a primeira estiver autorizada na mesma cláusula', () => {
      const sql = `
        -- cinematch-allow-manual-drop: NOT_NULL:UserSettings.preferredCountries reason=Coluna sera substituida na migracao da tabela auxiliar
        ALTER TABLE ONLY public."UserSettings"
          ALTER COLUMN "preferredCountries" DROP NOT NULL,
          ALTER COLUMN "preferredLanguages" DROP NOT NULL;
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'two_not_null');
      expect(violations.some((v) => v.includes('UserSettings.preferredCountries'))).toBe(false);
      expect(violations.some((v) => v.includes('UserSettings.preferredLanguages'))).toBe(true);
    });
  });

  describe('Variações sintáticas de CHECK constraints', () => {
    it('deve bloquear DROP CONSTRAINT e RENAME CONSTRAINT com schema, ONLY, IF EXISTS e múltiplas cláusulas', () => {
      const variants = [
        'ALTER TABLE "UserContent" DROP CONSTRAINT "UserContent_rating_check";',
        'ALTER TABLE public."UserContent" DROP CONSTRAINT "UserContent_rating_check";',
        'ALTER TABLE ONLY "UserContent" DROP CONSTRAINT IF EXISTS "UserContent_rating_check" CASCADE;',
        'ALTER TABLE IF EXISTS ONLY public."UserContent" DROP CONSTRAINT IF EXISTS "UserContent_rating_check", DROP CONSTRAINT IF EXISTS "Outra_check";',
        'ALTER TABLE "UserContent" RENAME CONSTRAINT "UserContent_rating_check" TO "old_rating_check";',
      ];

      for (const sql of variants) {
        const violations = validateMigrationSqlGuardrail(sql, 'check_variant');
        expect(violations.some((v) => v.includes('UserContent.UserContent_rating_check'))).toBe(
          true,
        );
      }
    });

    it('deve liberar apenas o CHECK autorizado e manter outro CHECK bloqueado', () => {
      const sql = `
        -- cinematch-allow-manual-drop: CHECK:UserContent.UserContent_rating_check reason=Nova escala decimal sera aplicada em seguida
        ALTER TABLE ONLY public."UserContent" DROP CONSTRAINT "UserContent_rating_check";
        ALTER TABLE public."WatchSession" DROP CONSTRAINT IF EXISTS "WatchSession_interval_check";
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'two_checks');
      expect(violations.some((v) => v.includes('UserContent_rating_check'))).toBe(false);
      expect(violations.some((v) => v.includes('WatchSession_interval_check'))).toBe(true);
    });
  });

  describe('Trigger B1, extensões e funções protegidas', () => {
    it('deve aceitar DROP TRIGGER seguido imediatamente de CREATE TRIGGER válido (idempotente)', () => {
      const sql = `
        DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON public."Content";
        CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
          BEFORE DELETE ON public."Content"
          FOR EACH ROW
          EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      expect(validateMigrationSqlGuardrail(sql, 'trg_idempotent')).toEqual([]);
    });

    it('deve aceitar CREATE TRIGGER sem DROP anterior', () => {
      const sql = `
        CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
          BEFORE DELETE ON "Content"
          FOR EACH ROW
          EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      expect(validateMigrationSqlGuardrail(sql, 'trg_create_only')).toEqual([]);
    });

    it('deve bloquear recriação neutralizada da trigger (WHEN false ou FOR EACH STATEMENT)', () => {
      const neuteredWhen = `
        DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON "Content";
        CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
          BEFORE DELETE ON "Content"
          FOR EACH ROW
          WHEN (false)
          EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      const neuteredStmt = `
        DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON "Content";
        CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
          BEFORE DELETE ON "Content"
          FOR EACH STATEMENT
          EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      expect(validateMigrationSqlGuardrail(neuteredWhen, 'trg_when_false')).toHaveLength(1);
      expect(validateMigrationSqlGuardrail(neuteredStmt, 'trg_stmt')).toHaveLength(1);
    });

    it('deve bloquear quando houver dois DROP TRIGGER e apenas um CREATE TRIGGER ao final', () => {
      const sql = `
        DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON "Content";
        DROP TRIGGER IF EXISTS "Content_reset_collection_poster_cover_trg" ON public."Content";
        CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
          BEFORE DELETE ON "Content"
          FOR EACH ROW
          EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'trg_two_drops_one_create');
      expect(violations).toHaveLength(1);
      expect(violations[0]).toContain('Content_reset_collection_poster_cover_trg');
    });

    it('deve bloquear DROP TRIGGER quando houver outro comando entre DROP e CREATE', () => {
      const sql = `
        DROP TRIGGER "Content_reset_collection_poster_cover_trg" ON "Content";
        DELETE FROM "Content" WHERE id = 1;
        CREATE TRIGGER "Content_reset_collection_poster_cover_trg"
          BEFORE DELETE ON "Content"
          FOR EACH ROW
          EXECUTE FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'trg_gap_between');
      expect(violations).toHaveLength(1);
      expect(violations[0]).toContain('Content_reset_collection_poster_cover_trg');
    });

    it('deve bloquear DISABLE TRIGGER, RENAME TRIGGER, DROP/RENAME FUNCTION e DROP EXTENSION CASCADE', () => {
      const sql = `
        ALTER TABLE ONLY public."Content" DISABLE TRIGGER "Content_reset_collection_poster_cover_trg";
        ALTER TABLE "Content" DISABLE TRIGGER ALL;
        ALTER TRIGGER "Content_reset_collection_poster_cover_trg" ON "Content" RENAME TO "trg_old";
        DROP FUNCTION IF EXISTS public.immutable_unaccent(text) CASCADE;
        DROP ROUTINE IF EXISTS "public"."reset_collection_poster_cover_on_content_delete"();
        ALTER FUNCTION public.immutable_unaccent(text) RENAME TO "old_unaccent";
        DROP EXTENSION IF EXISTS pg_trgm CASCADE;
        DROP EXTENSION IF EXISTS unaccent CASCADE;
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'trg_fn_ext_variants');
      expect(
        violations.filter((v) => v.includes('Content_reset_collection_poster_cover_trg')).length,
      ).toBe(3);
      expect(violations.filter((v) => v.includes('immutable_unaccent')).length).toBeGreaterThanOrEqual(
        2,
      );
      expect(violations.some((v) => v.includes('pg_trgm'))).toBe(true);
      expect(violations.some((v) => v.includes("'unaccent'"))).toBe(true);
    });
  });

  describe('Comentários, strings literais, blocos DO e bypass malformado', () => {
    it('não deve gerar falso positivo para comandos DROP dentro de comentários ou strings literais', () => {
      const sql = `
        -- DROP INDEX "Person_name_trgm_idx";
        /*
          DROP TRIGGER "Content_reset_collection_poster_cover_trg" ON "Content";
          /* comentario aninhado com ALTER TABLE "Content" ALTER COLUMN "originCountries" DROP NOT NULL; */
          DROP FUNCTION public.immutable_unaccent(text);
        */
        COMMENT ON TABLE "Content" IS 'Não executar DROP INDEX "Person_name_trgm_idx" nem ALTER TABLE "Content" DROP CONSTRAINT "Content_effectiveBrAge_check"';
        INSERT INTO "DiaryEntry" ("id", "userId", "body")
        VALUES ('01941234-0000-7000-8000-000000000001', '01941234-0000-7000-8000-000000000002', E'Texto com DROP TABLE e ''DROP INDEX "Person_name_trgm_idx"'' e ALTER TABLE "Content" ALTER COLUMN "originCountries" DROP NOT NULL');
        SELECT U&'DROP INDEX \\0050erson_name_trgm_idx';
        DO $$
        DECLARE
          v_doc text := $txt$DROP FUNCTION public.immutable_unaccent(text);$txt$;
        BEGIN
          RAISE NOTICE 'DROP TRIGGER "Content_reset_collection_poster_cover_trg" ON "Content"; %', v_doc;
        END $$;
      `;
      expect(validateMigrationSqlGuardrail(sql, 'comments_and_strings')).toEqual([]);
    });

    it('deve detectar DDL destrutivo em blocos DO $$ / DO single-quoted / aninhados / com IF THEN e U&', () => {
      const doDollarIf = `
        DO $$
        BEGIN
          IF true THEN
            DROP INDEX CONCURRENTLY IF EXISTS public."Person_name_trgm_idx";
          END IF;
        END $$;
      `;
      const doSingleQuoted = `
        DO LANGUAGE plpgsql 'BEGIN DROP INDEX "Keyword_name_trgm_idx"; END;';
      `;
      const doNested = `
        DO $a$
        BEGIN
          DO $b$
          BEGIN
            ALTER TABLE ONLY public."Content" DROP CONSTRAINT IF EXISTS "Content_effectiveBrAge_check";
          END $b$;
        END $a$;
      `;
      const unicodeIdent = `
        DROP INDEX U&"\\0050erson_name_trgm_idx";
      `;

      expect(validateMigrationSqlGuardrail(doDollarIf, 'do_if')[0]).toContain(
        'Person_name_trgm_idx',
      );
      expect(validateMigrationSqlGuardrail(doSingleQuoted, 'do_sq')[0]).toContain(
        'Keyword_name_trgm_idx',
      );
      expect(validateMigrationSqlGuardrail(doNested, 'do_nested')[0]).toContain(
        'Content_effectiveBrAge_check',
      );
      expect(validateMigrationSqlGuardrail(unicodeIdent, 'u_ident')[0]).toContain(
        'Person_name_trgm_idx',
      );
    });

    it('deve ignorar -- cinematch-allow-manual-drop dentro de /* ... */ ou string literal', () => {
      const sql = `
        /*
          -- cinematch-allow-manual-drop: INDEX:Person_name_trgm_idx reason=Tentativa escondida em comentario de bloco
        */
        SELECT '-- cinematch-allow-manual-drop: INDEX:Keyword_name_trgm_idx reason=Tentativa escondida em string';
        DROP INDEX "Person_name_trgm_idx";
        DROP INDEX "Keyword_name_trgm_idx";
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'hidden_auth');
      expect(violations.some((v) => v.includes('Person_name_trgm_idx'))).toBe(true);
      expect(violations.some((v) => v.includes('Keyword_name_trgm_idx'))).toBe(true);
    });

    it('deve rejeitar bypass genérico, curinga, sem reason, reason trivial ou alvo desconhecido', () => {
      const sql = `
        -- cinematch-allow-manual-drop
        -- cinematch-allow-manual-drop: INDEX:* reason=Remover indices antigos de busca
        -- cinematch-allow-manual-drop: INDEX:Person_name_trgm_idx
        -- cinematch-allow-manual-drop: INDEX:Keyword_name_trgm_idx reason=ok
        -- cinematch-allow-manual-drop: INDEX:Unknown_idx reason=Motivo longo mas indice nao existe
        DROP INDEX "Person_name_trgm_idx";
        DROP INDEX "Keyword_name_trgm_idx";
      `;
      const violations = validateMigrationSqlGuardrail(sql, 'malformed_auths');
      expect(violations.some((v) => v.includes('malformada'))).toBe(true);
      expect(violations.some((v) => v.includes('insuficiente'))).toBe(true);
      expect(violations.some((v) => v.includes('alvo desconhecido'))).toBe(true);
      expect(violations.some((v) => v.includes('Person_name_trgm_idx'))).toBe(true);
      expect(violations.some((v) => v.includes('Keyword_name_trgm_idx'))).toBe(true);
    });

    it('deve aceitar autorização específica para todos os tipos suportados', () => {
      const sql = `
        -- cinematch-allow-manual-drop: INDEX:DiaryEntry_body_fts_idx reason=Recriado com nova configuracao de dicionario aprovada
        -- cinematch-allow-manual-drop: NOT_NULL:Content.originCountries reason=Migracao para tipo estruturado aprovada
        -- cinematch-allow-manual-drop: CHECK:WatchSession.WatchSession_interval_check reason=Regra suspensa temporariamente durante backfill
        -- cinematch-allow-manual-drop: TRIGGER:Content_reset_collection_poster_cover_trg reason=Substituida por logica versionada V2
        -- cinematch-allow-manual-drop: FUNCTION:reset_collection_poster_cover_on_content_delete reason=Removida junto com a trigger V1
        DROP INDEX IF EXISTS public."DiaryEntry_body_fts_idx";
        ALTER TABLE ONLY public."Content" ALTER COLUMN "originCountries" DROP NOT NULL;
        ALTER TABLE public."WatchSession" DROP CONSTRAINT IF EXISTS "WatchSession_interval_check";
        DROP TRIGGER "Content_reset_collection_poster_cover_trg" ON public."Content";
        DROP FUNCTION public.reset_collection_poster_cover_on_content_delete();
      `;
      expect(validateMigrationSqlGuardrail(sql, 'valid_overrides')).toEqual([]);
    });
  });

  describe('isAllowedManualDiffStatement', () => {
    it('deve aceitar variantes válidas de drift esperado e rejeitar comandos fora da superfície protegida', () => {
      expect(isAllowedManualDiffStatement('DROP INDEX "DiaryEntry_body_fts_idx"')).toBe(true);
      expect(
        isAllowedManualDiffStatement('DROP INDEX CONCURRENTLY IF EXISTS public."Person_name_trgm_idx"'),
      ).toBe(true);
      expect(
        isAllowedManualDiffStatement(
          'ALTER TABLE ONLY public."UserSettings" ALTER COLUMN "preferredCountries" DROP NOT NULL, ALTER "preferredLanguages" DROP NOT NULL',
        ),
      ).toBe(true);
      expect(isAllowedManualDiffStatement('DROP INDEX "SomeOther_idx"')).toBe(false);
      expect(
        isAllowedManualDiffStatement(
          'ALTER TABLE "UserSettings" ALTER COLUMN "originCountries" DROP NOT NULL',
        ),
      ).toBe(false);
      expect(isAllowedManualDiffStatement('DROP TABLE "_cinematch_drift_probe"')).toBe(false);
    });
  });
});
