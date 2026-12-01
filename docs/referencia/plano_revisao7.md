# CineMatch — Plano técnico, Revisão 7 (candidata para análise)

> **Estado:** **CANDIDATA PARA ANÁLISE — NÃO APROVADA e NÃO VALIDADA EM POSTGRESQL REAL.**  
> `schema_v7.prisma` foi validado sintática e estruturalmente com **Prisma 6.19.3** (`prisma validate`, `prisma generate`, `prisma migrate diff` e `test_v7.js`, todos com `EXIT=0`). Nenhuma migration definitiva foi criada, nenhum PostgreSQL/Docker foi instalado, nenhum código de backend/frontend foi implementado e nada foi escrito no repositório principal (`c:\Users\leopm\Desktop\CineMatch`).  
> **Revisões anteriores preservadas:** v4, v5, v6, 6.1, 6.2, 6.3 e `DOCUMENTACAO_CINEMATCH.md` permanecem intactos (hashes SHA-256 conferidos).

Artefatos da Revisão 7 (candidata):
- Schema v7: [schema_v7.prisma](file:///C:/Users/leopm/.gemini/antigravity/brain/528d748d-0392-48e8-b403-e632cf97302d/schema_v7.prisma)
- DDL gerado v7: [schema_v7_generated.sql](file:///C:/Users/leopm/.gemini/antigravity/brain/528d748d-0392-48e8-b403-e632cf97302d/schema_v7_generated.sql)
- Plano técnico v7: [plano_revisao7.md](file:///C:/Users/leopm/.gemini/antigravity/brain/528d748d-0392-48e8-b403-e632cf97302d/plano_revisao7.md)
- Matriz de rastreabilidade v7: [matriz_rastreabilidade_v7.md](file:///C:/Users/leopm/.gemini/antigravity/brain/528d748d-0392-48e8-b403-e632cf97302d/matriz_rastreabilidade_v7.md)
- Script de validação v7: [test_v7.js](file:///C:/Users/leopm/.gemini/antigravity/brain/528d748d-0392-48e8-b403-e632cf97302d/scratch/prisma-validation-v7/test_v7.js)

---

## 1. Alterações estruturais aplicadas em `schema_v7.prisma` (`S1–S5`)

1. **S1 — Arrays (`UserSettings`):**
   - `preferredLanguages` corrigido de `String[]` para `String[] @default([])`, alinhando todos os 4 campos de array (`Content.originCountries`, `UserSettings.preferredCountries`, `UserSettings.preferredLanguages` e `UserSettings.externalRatingSources`) com `TEXT[] DEFAULT ARRAY[]::TEXT[]` no DDL.
   - **Nota:** o Prisma 6.19.3 continua gerando `TEXT[] DEFAULT ARRAY[]::TEXT[]` sem `NOT NULL` no DDL; portanto, `ALTER TABLE ... ALTER COLUMN ... SET NOT NULL` permanece obrigatório na futura migration SQL manual.

2. **S2 — Alertas individuais de próximos lançamentos (`UserReleaseAlert`, N6):**
   - Criada a tabela `UserReleaseAlert` (`userId @db.Uuid`, `contentId Int`, `createdAt`, `@@id([userId, contentId])`, `@@index([contentId])`), com `onDelete: Cascade` para `User` e `onDelete: Restrict` para `Content`.
   - Impede duplicidade de inscrição no mesmo título pelo mesmo usuário e funciona independentemente da categoria global `NotificationPreference(UPCOMING_RELEASE)`.

3. **S3 — Classificação indicativa na escala brasileira (`N7`):**
   - **`ContentCertification`:** mantidos `country` e `certification` originais (cumprindo `RF024` — exibir selo do país de origem) e adicionado `brEquivalentAge Int?` (`0` = Livre, `10`, `12`, `14`, `16`, `18`; `NULL` = sem equivalência confiável) + `@@index([country, brEquivalentAge])`.
   - **`Content`:** adicionado `effectiveBrAge Int?` (calculado pela prioridade `BR oficial > país de origem > US > demais mapeados`, ou `NULL` se desconhecida/sem equivalência confiável) + `@@index([type, effectiveBrAge])` para filtrar diretamente na descoberta, busca e recomendações sem joins pesados por país.
   - **`UserSettings`:** removido `certificationCountry` (escala agora fixa na referência brasileira da N7) e alterados `maxCertificationMovie` e `maxCertificationSeries` de `String?` para `Int?` (`NULL` = sem limite).
   - **Representação de desconhecidas:** ausência de linha em `ContentCertification` ou `brEquivalentAge = NULL` resulta em `Content.effectiveBrAge = NULL`. Nunca é convertido para `0` (Livre). Quando o usuário tiver `maxCertification* != NULL`, títulos com `effectiveBrAge IS NULL` ficam **ocultos** (tratamento conservador); quando `maxCertification* IS NULL`, aparecem normalmente (`RF128`).

4. **S4 — Recuperação de senha (`PasswordResetToken`, N1):**
   - Criada a tabela `PasswordResetToken` (`id @default(uuid(7)) @db.Uuid`, `userId @db.Uuid`, `tokenHash @unique`, `expiresAt`, `usedAt`, `createdAt`, `@@index([userId, expiresAt])`, `onDelete: Cascade` para `User`).
   - Armazena **exclusivamente o hash** do token (ex.: SHA-256 ou HMAC), com expiração e controle de uso único (`usedAt`). Sem verificação de e-mail no MVP (`User.passwordHash` mantido como `String?` para futuro OAuth).

5. **S5 — Decisão sobre `Activity` (`N3`):**
   - **Mantida sem `seasonId` nem `collectionId`.** Como N3 definiu que **somente atividades de `WatchSession`** são editáveis (e eventos de lista, temporada, coleção e Coop são somente leitura), a FK opcional `Activity.sessionId` (`onDelete: SetNull`, `@@index([sessionId])`) já atende integralmente edição sincronizada e exclusão isolada. Adicionar `seasonId`/`collectionId` violaria a diretriz de não antecipar campos desnecessários; caso um dia seja preciso exibir relacionamento clicável estruturado para temporada/coleção, pode ser avaliado em revisão futura sem quebrar o modelo atual (que já usa `contentId` e `metadata`).

---

## 2. Consolidação funcional (`N1–N7`) e refinamento frente à `DOCUMENTACAO_CINEMATCH.md`

Sem sobrescrever `DOCUMENTACAO_CINEMATCH.md`, registra-se o refinamento acordado para três requisitos originais:
- **`RF037` (N2):** a nota principal editável em `UserContent.rating` tem prioridade; quando `UserContent.rating IS NULL`, aplica-se fallback para a média calculada das `WatchSession.rating` avaliadas (em ordenações `RF033`, estatísticas `RF142` e SMART `RF094`). Sem nenhuma das duas, o conteúdo permanece sem nota (`NULL`).
- **`RF082` / `RF091` (N4):** série entra em Assistidos ao atingir `UserSeries.status = COMPLETED`. O lançamento de nova temporada **não altera automaticamente** `COMPLETED`; apenas quando o usuário assistir a novos episódios o status pode mudar para `WATCHING`, mantendo a série em Assistidos (`UserContent.isWatched = true`). A remoção manual de Assistidos preserva `UserEpisodeProgress` e sessões.
- **`RF034` (N5):** remover filme de Assistidos preserva `WatchSession`, avaliações das sessões, `UserContent.rating`, histórico e estatísticas. Estatísticas de filmes únicos assistidos (`RF142`/`RF150`) devem contar a união de conteúdos com histórico de visualização (ex.: `WatchSession` ou registro de assistido no histórico), e não apenas `UserContent.isWatched = true`.

---

## 3. Regras que dependem do SQL manual (futura migration) vs transações/serviços NestJS

### 3.1. SQL manual da futura migration inicial
*(Mantém integralmente a base da Revisão 6.2 + adições de v7:)*
1. **`SET NOT NULL` nos 4 arrays `TEXT[]`:** `Content.originCountries`, `UserSettings.preferredCountries`, `UserSettings.preferredLanguages`, `UserSettings.externalRatingSources`.
2. **`CHECK` constraints de v7 e anteriores:**
   - Notas `1..5` ou `NULL` (`UserContent`, `WatchSession`, `UserEpisodeProgress`, `UserSeasonRating`, `Activity`).
   - **Novos `CHECK`s (S3/N7):** `Content.effectiveBrAge`, `ContentCertification.brEquivalentAge`, `UserSettings.maxCertificationMovie` e `UserSettings.maxCertificationSeries` com `IS NULL OR IN (0, 10, 12, 14, 16, 18)`.
   - `UserEpisodeProgress`: `watched = false OR watchedAt IS NOT NULL`.
   - `BlockedEntity`: exatamente 1 FK preenchida e coerente com `target`.
   - `CoopRound`: `participantCount >= 2`, `requiredVotes = (3 * participantCount + 3) / 4`, coerência de `status = 'FINISHED'` com `endedAt`/`endReason`.
   - `Collection`: coerência de `coverMode` e `kind = 'SMART'`.
   - `UserSettings` (`skipReappearDays >= 1`, `abandonAfterDays >= 1`, `minExternalRating` `0..10`) e `Recommendation.score` (`>= 0 AND <= 100`).
3. **Índices únicos parciais:** `TasteProfile(userId) WHERE kind = 'GENERAL'` e `CoopRound(roomId) WHERE status = 'ACTIVE'`.
4. **Busca textual (Opção A + T11):** `pg_trgm` e `unaccent` com detecção independente de schema + qualificação explícita dos 4 componentes + fail-fast; `public.immutable_unaccent`; 5 índices GIN trigram; 2 índices funcionais GIN `to_tsvector('simple', public.immutable_unaccent(...))` em `ContentTranslation.overview` e `DiaryEntry.body`; `REINDEX INDEX CONCURRENTLY` fora de transação.

### 3.2. Regras garantidas exclusivamente em transações/serviços NestJS
1. **N1 (Recuperação de senha):** geração criptográfica de token, gravação apenas de `tokenHash`, consumo atômico (`UPDATE "PasswordResetToken" SET "usedAt" = now() WHERE "tokenHash" = $1 AND "usedAt" IS NULL AND "expiresAt" > now()`), atualização de `passwordHash` e revogação dos `RefreshToken` ativos na mesma transação.
2. **N2 (Avaliação efetiva):** query/helper `COALESCE("UserContent".rating, AVG("WatchSession".rating))` aplicado de forma consistente em ordenações, estatísticas e cálculo de pesos do SMART.
3. **N3 (Timeline):** validação de que somente `Activity` com `sessionId != NULL` (e origem existente) pode ser editada, atualizando `WatchSession` + `Activity` na mesma transação; edição direta em `WatchSession` atualiza apenas `Activity` com `deletedAt IS NULL`; exclusão de `Activity` nunca apaga `WatchSession`.
4. **N4 (Séries):** atualização automática de `UserContent.isWatched = true` ao atingir `COMPLETED`; não reabrir `COMPLETED` automaticamente ao ingerir novos episódios; manter `isWatched = true` ao transicionar para `WATCHING` quando o usuário assistir novo episódio.
5. **N5 (Remoção de filmes):** limpar apenas `isWatched = false` / `watchedAddedAt = null` em `UserContent` (preservando `rating`, `WatchSession` e `Activity`); consultas de filmes únicos nas estatísticas consideram o histórico de visualização.
6. **N6 (Alertas de lançamento):** consultar união (`UserReleaseAlert` ∪ usuários com `NotificationPreference(UPCOMING_RELEASE).enabled = true`) usando exatamente a mesma `Notification.dedupeKey` (`release:<contentId>:<marco>:<YYYY-MM-DD>`) nos 3 marcos (anúncio/alteração de data oficial, D-1, D0), evitando duplicatas via `@@unique([userId, dedupeKey])`.
7. **N7 (Classificação indicativa):** normalização na ingestão TMDB pela prioridade `BR > país de origem > US > outros mapeados` para popular `brEquivalentAge` e `effectiveBrAge`; na descoberta/busca/recomendações com limite ativo (`maxAge`), filtrar `effectiveBrAge IS NOT NULL AND effectiveBrAge <= maxAge`.
8. **Coop (Revisão 6.2):** ordem única de bloqueio `BEGIN` → `CoopRoom (FOR UPDATE)` → `CoopRound (FOR UPDATE)` (+ `ORDER BY id ASC` multi-sala), prioridade `TARGET_REACHED` → `ROOM_CLOSED` → `INSUFFICIENT_PARTICIPANTS` → viabilidade (`activeUnvoted` estrito) → `CATALOG_EXHAUSTED`/`QUORUM_UNREACHABLE`, e atualização transacional de `CoopRoundContent.likeCount` tendo `CoopVote` como fonte de verdade.

---

## 4. Comparativo v6 × v7 (evidências do DDL gerado)

| Métrica (`analyze_ddl.py`) | Revisão 6 (`schema_v6`) | Revisão 7 (`schema_v7`) | Diferença |
|---|---|---|---|
| Tabelas / PKs | 53 / 53 | **55 / 55** | **`+2`** (`PasswordResetToken`, `UserReleaseAlert`) |
| Enums (`CREATE TYPE`) | 37 | 37 | `0` |
| FKs | 81 | **84** | **`+3`** (`PasswordResetToken.userId`, `UserReleaseAlert.userId`, `UserReleaseAlert.contentId`) |
| Índices totais (`unique` / não-`unique`) | 82 (29 / 53) | **87** (**30** / **57**) | **`+5`** (`+1` unique `tokenHash`; `+4` não-unique) |
| Colunas `UUID` nativo | 67 | **70** | **`+3`** (`PasswordResetToken.id/userId`, `UserReleaseAlert.userId`) |
| Campos `@default(uuid(7))` | 23 | **24** | **`+1`** (`PasswordResetToken.id`) |
| Colunas `INTEGER` | 80 | **85** | **`+5`** (`effectiveBrAge`, `brEquivalentAge`, `maxCertification*` String→Int) |
| Colunas `TIMESTAMP(3)` | 83 | **87** | **`+4`** (`PasswordResetToken` ×3, `UserReleaseAlert.createdAt`) |
| Maior identificador | 57 bytes | 57 bytes | `<= 63` bytes; `0` duplicados |
| `TEXT[]` com `DEFAULT ARRAY[]::TEXT[]` | 3 de 4 | **4 de 4** | **`+1`** (`UserSettings.preferredLanguages`) |

---

## 5. Riscos técnicos identificados

1. **Validação ainda não executada em PostgreSQL real:** `validate`, `generate`, `migrate diff` e `test_v7.js` (com mock driver adapter) confirmam apenas consistência estrutural/Prisma; `CHECK`s, `SET NOT NULL` dos 4 arrays, persistência `@db.Uuid` com UUID v7, drift da Opção A no `prisma migrate dev` e concorrência `SELECT ... FOR UPDATE` ainda exigem validação contra PostgreSQL 15+ real.
2. **Mudança futura na tabela de equivalência de classificações (N7):** como `effectiveBrAge` e `brEquivalentAge` ficam materializados, qualquer ampliação futura no mapa de equivalências internacionais exigirá job de reprocessamento das linhas existentes em `ContentCertification` e `Content`.
3. **Ausência de verificação de e-mail no MVP (N1):** exige atenção redobrada com *rate limiting* e prevenção de enumeração de contas no cadastro, login e solicitação de `PasswordResetToken` (retornar resposta genérica no "esqueci minha senha").
4. **Limitação de `'simple'` no diário (T11):** busca em `DiaryEntry.body` não faz *stemming* em português (ex.: singular/plural distintos), assumido como trade-off para notas multilíngues.
5. **Estatísticas em `RF142`/`RF150` sem filme em `UserContent.isWatched` (N5):** filmes assistidos apenas via `WatchSession` (após remoção de Assistidos) exigem consulta `UNION` / subconsulta combinando `WatchSession` e registros históricos, evitando dupla contagem.
