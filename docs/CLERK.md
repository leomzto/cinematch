# Autenticação e Identidade com Clerk — CineMatch

O **CineMatch** utiliza o **Clerk** como provedor único e definitivo de autenticação (`@clerk/nextjs` no frontend e `@clerk/backend` no backend), mantendo a identidade visual **Golden-Amber** (`#0f1214`, `#161b20`, `#f5b727`, `#f8f7f4`) e preservando integralmente o `User.id` (`@db.Uuid`), `@username` e histórico de usuários no PostgreSQL.

> **Aplicação Clerk vinculada:** `app_3MtaXtb2G5SbHB8X9dPEBmXXezV` (instância de desenvolvimento `ins_3MtaXueAujPeg84EtjndY8oYicf`).
> **Segurança:** Nunca versione `.env`, `.env.local`, `CLERK_SECRET_KEY` ou `CLERK_WEBHOOK_SIGNING_SECRET`.

---

## 1. Variáveis de Ambiente

| Variável | Escopo | Obrigatória | Descrição |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Frontend / Backend | Sim | Chave pública do Clerk (`pk_test_...` / `pk_live_...`). O backend também deriva automaticamente o `CLERK_ISSUER` a partir dela quando `CLERK_ISSUER` não é informado. |
| `CLERK_PUBLISHABLE_KEY` | Backend | Opcional | Sobrescrita opcional no backend quando diferente de `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`. |
| `CLERK_SECRET_KEY` | Server-side (Next.js + NestJS) | Sim em produção | Chave secreta da API Clerk (`sk_test_...` / `sk_live_...`). Necessária no backend para consultar perfis, sincronizar `externalId`/`username`, executar o script de migração e suportar SSR/middleware no frontend. |
| `CLERK_WEBHOOK_SIGNING_SECRET` | Backend | Sim em produção com webhooks | Segredo Svix (`whsec_...`) usado para validar `POST /api/v1/webhooks/clerk`. |
| `CLERK_AUTHORIZED_PARTIES` | Backend | Recomendado | Origens autorizadas (`azp`) separadas por vírgula (ex.: `http://cinematch.localhost:3000,http://localhost:3000`). |
| `CLERK_JWT_KEY` | Backend | Opcional | Chave pública PEM para verificação local offline de tokens sem consulta JWKS. |
| `CLERK_ISSUER` / `CLERK_AUDIENCE` | Backend | Opcional | Sobrescritas explícitas para validação de `iss` e `aud` em tokens JWT RS256. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Frontend | Sim | Configurada como `/login`. |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Frontend | Sim | Configurada como `/cadastro`. |

Templates de referência: [.env.example](../.env.example), [apps/backend/.env.example](../apps/backend/.env.example) e [apps/frontend/.env.example](../apps/frontend/.env.example).

---

## 2. Arquitetura Frontend (Next.js 16 + Identidade Golden-Amber)

- **Middleware:** [apps/frontend/src/proxy.ts](../apps/frontend/src/proxy.ts) aplica `clerkMiddleware()` em todas as rotas de página, ignorando estáticos do Next.js e `/api/v1/*` (proxy para o NestJS).
- **Provider raiz:** [apps/frontend/src/app/layout.tsx](../apps/frontend/src/app/layout.tsx) envolve a aplicação com `<ClerkProvider>`.
- **Contexto de sessão e API:**
  - [apps/frontend/src/context/AuthContext.tsx](../apps/frontend/src/context/AuthContext.tsx) integra `useAuth` / `useUser` / `useClerk` do `@clerk/nextjs`, registra o provedor de token JWT em [apps/frontend/src/lib/api.ts](../apps/frontend/src/lib/api.ts) (`setAccessTokenProvider`) e sincroniza o perfil interno via `GET /api/v1/auth/me`.
  - [apps/frontend/src/lib/clerk-errors.ts](../apps/frontend/src/lib/clerk-errors.ts) traduz códigos de erro do Clerk para mensagens claras em português (`pt-BR`).
- **Telas customizadas Golden-Amber** (sem uso de `<SignIn />`, `<SignUp />`, `<UserButton />` ou `<UserProfile />` prontos):
  - `/login` ([apps/frontend/src/app/login/page.tsx](../apps/frontend/src/app/login/page.tsx)): e-mail ou `@username` + senha, desafio de código de verificação/MFA de 6 dígitos e OAuth social (Google e Apple).
  - `/cadastro` ([apps/frontend/src/app/cadastro/page.tsx](../apps/frontend/src/app/cadastro/page.tsx)): nome de exibição, `@username`, e-mail, senha (mínimo 8 caracteres), verificação por código de 6 dígitos e conclusão de `@username` pós-OAuth.
  - `/esqueci-senha` ([apps/frontend/src/app/esqueci-senha/page.tsx](../apps/frontend/src/app/esqueci-senha/page.tsx)) e `/redefinir-senha` ([apps/frontend/src/app/redefinir-senha/page.tsx](../apps/frontend/src/app/redefinir-senha/page.tsx)): fluxo unificado em [PasswordResetFlow.tsx](../apps/frontend/src/components/auth/PasswordResetFlow.tsx) com envio e digitação de código de 6 dígitos.
  - `/verificar-conta` ([apps/frontend/src/app/verificar-conta/page.tsx](../apps/frontend/src/app/verificar-conta/page.tsx)) e `/sso-callback` ([apps/frontend/src/app/sso-callback/page.tsx](../apps/frontend/src/app/sso-callback/page.tsx)): status de verificação e conclusão de callback OAuth via `<HandleSSOCallback />`.
  - `/configuracoes` ([apps/frontend/src/app/configuracoes/page.tsx](../apps/frontend/src/app/configuracoes/page.tsx)): seção **Contas e Métodos de Login** em [LinkedAccountsSection.tsx](../apps/frontend/src/components/settings/LinkedAccountsSection.tsx) para visualizar e gerenciar vínculos Google, Apple e credenciais locais.

---

## 3. Arquitetura Backend (NestJS 11 + Guards + WebSocket)

- **Verificação JWT RS256/JWKS:**
  - [ClerkTokenVerifierService](../apps/backend/src/modules/auth/clerk-token-verifier.service.ts) valida session tokens Bearer com `verifyToken` de `@clerk/backend`, verificando assinatura RS256/JWKS (ou `CLERK_JWT_KEY`), `iss`, `aud`, `azp` (`CLERK_AUTHORIZED_PARTIES`), expiração (`exp`) e status de sessão (`sts !== 'revoked'`).
  - Também fornece `fetchClerkUserProfile`, `setClerkExternalId` e `syncUsernameToClerk` para manter `externalId = User.id` e `@username` sincronizados.
- **Guards e WebSockets:**
  - [JwtAuthGuard](../apps/backend/src/common/jwt-auth.guard.ts) e [OptionalJwtAuthGuard](../apps/backend/src/common/optional-jwt-auth.guard.ts) autenticam requisições HTTP e injetam `AuthenticatedUser` (`@CurrentUser()`).
  - [CoopGateway](../apps/backend/src/modules/coop/coop.gateway.ts) valida o token Clerk no handshake Socket.IO (`/coop`) e desconecta sockets cujo token expirou.
- **Resolução de identidade e regras de segurança ([AuthService](../apps/backend/src/modules/auth/auth.service.ts)):**
  - Prioriza correspondência explícita por `User.clerkUserId` ou `User.id === claims.externalId` (preservando todo o histórico relacional do usuário).
  - **Anti-account-takeover:** nunca vincula automaticamente uma conta Clerk nova a um usuário existente apenas por coincidência de e-mail quando `clerkUserId` não confere e `externalId` está ausente.
  - **Apple Private Relay / e-mail oculto:** detecta endereços `@privaterelay.appleid.com` ou ausência de e-mail visível gerando endereço técnico interno seguro com `emailNotificationsEnabled = false`.
  - **`@username` público:** normalizado para `[a-z0-9_]{3,24}`, nunca usando IDs internos `user_...` como apelido padrão.
  - **Contas vinculadas:** expõe `GET /api/v1/auth/linked-accounts` via [AuthController](../apps/backend/src/modules/auth/auth.controller.ts).

---

## 4. Webhooks Clerk (`/api/v1/webhooks/clerk`)

- [main.ts](../apps/backend/src/main.ts) preserva `req.rawBody` no parser JSON.
- [ClerkWebhookController](../apps/backend/src/modules/auth/clerk-webhook.controller.ts) e [ClerkWebhookService](../apps/backend/src/modules/auth/clerk-webhook.service.ts) verificam a assinatura criptográfica Svix usando `verifyWebhook` de `@clerk/backend/webhooks`.
- **Idempotência:** cada entrega é registrada na tabela `ClerkWebhookEvent` usando o cabeçalho `svix-id`.
- **Eventos tratados:**
  - `user.created` / `user.updated`: sincroniza perfil, e-mails, contas externas em `UserAuthIdentity` e `@username`.
  - `user.deleted`: executa desvinculação não destrutiva (`clerkUserId = null`, `externalAuthUnlinkedAt = now()`), mantendo o histórico do usuário preservado no PostgreSQL conforme modelo LGPD do CineMatch.

### Túnel Local com ngrok (Desenvolvimento)

Para que o Clerk envie eventos de webhook até o backend local enquanto você desenvolve:

1. Autentique o `ngrok` localmente uma única vez (nunca versione ou exponha seu authtoken):
   ```powershell
   ngrok config add-authtoken <SEU_AUTHTOKEN>
   ```
2. Com o backend rodando (`npm run dev:backend`), abra outro terminal e execute:
   ```powershell
   npm run tunnel:backend
   ```
   O script [apps/backend/scripts/start-tunnel.ps1](../apps/backend/scripts/start-tunnel.ps1) identifica a porta real do backend (`PORT` em `.env`, atualmente `3001`), inicia o túnel HTTPS e exibe a URL completa do webhook (`https://<subdominio-ngrok>/api/v1/webhooks/clerk`).
3. No **Clerk Dashboard → Configure → Webhooks → Add Endpoint**, informe exatamente a URL exibida + `/api/v1/webhooks/clerk`, selecione apenas os eventos `user.created`, `user.updated` e `user.deleted` (este endpoint é exclusivo para sincronização de usuários com o Clerk, distinto de eventuais webhooks do Resend), copie o **Signing Secret** (`whsec_...`) para `CLERK_WEBHOOK_SIGNING_SECRET` no `.env` da raiz e reinicie o backend.

---

## 5. Banco de Dados & Script de Migração de Usuários

- **Modelos Prisma ([schema.prisma](../packages/database/prisma/schema.prisma)):**
  - `User.clerkUserId` (`@unique`) e `User.externalAuthUnlinkedAt`
  - `UserAuthIdentity` (`clerkUserId`, `externalAccountId`, `provider`, `emailAddress`, `isPrivateRelay`)
  - `ClerkWebhookEvent` (`id`, `eventType`, `clerkUserId`, `status`)
- **Script de migração:** [scripts/clerk-migrate-users.mjs](../scripts/clerk-migrate-users.mjs)
  - Simulação segura (padrão):
    ```bash
    node scripts/clerk-migrate-users.mjs --dry-run
    ```
  - Aplicação real (requer `DATABASE_URL` e `CLERK_SECRET_KEY`):
    ```bash
    node scripts/clerk-migrate-users.mjs --apply
    ```
  - Cria/vincula usuários no Clerk preservando `externalId = User.id`, `username` e hashes `bcrypt` existentes (`passwordDigest` + `passwordHasher: 'bcrypt'`).

---

## 6. Checklist para Produção

1. **Instância de produção no Clerk Dashboard:** configure a instância de produção da aplicação `app_3MtaXtb2G5SbHB8X9dPEBmXXezV` com domínio customizado próprio (ex.: `clerk.cinematch.app`) e adicione as chaves `pk_live_...` / `sk_live_...` no gerenciador de segredos do deploy.
2. **Provedores OAuth em produção:** substitua as credenciais compartilhadas de dev por credenciais próprias do **Google OAuth** e **Apple Developer Services ID / Sign in with Apple Key** na instância de produção do Clerk.
3. **Webhook endpoint:** registre `https://<seu-backend>/api/v1/webhooks/clerk` no Clerk Dashboard assinando `user.created`, `user.updated` e `user.deleted`, e configure `CLERK_WEBHOOK_SIGNING_SECRET=whsec_...` no backend.
4. **`CLERK_AUTHORIZED_PARTIES` e `CORS_ORIGIN`:** defina apenas os domínios HTTPS oficiais de produção (não utilize `*`).
5. **Rotação de segredos:** rotacione no Clerk Dashboard qualquer `CLERK_SECRET_KEY` que tenha sido exposta em ambiente local/compartilhado durante testes.
