# Integração de E-mails Transacionais com Resend (`MailModule`)

O módulo `MailModule` (`apps/backend/src/modules/mail/`) centraliza o envio de e-mails transacionais do **CineMatch** usando o SDK oficial [`resend`](https://resend.com/), com inicialização segura, idempotência em banco (`EmailLog`), proteção contra HTML/XSS injection, retry em falhas transitórias e suporte nativo a descadastro (opt-out).

> **Aviso de Segurança:** Nunca versione chaves reais (`RESEND_API_KEY`), tokens de descadastro ou credenciais no repositório. Mantenha `.env` fora do controle de versão e utilize apenas placeholders no `.env.example`.

---

## 1. Variáveis de Ambiente

Configure no `.env` da raiz (ou no gerenciador de segredos do ambiente de deploy):

| Variável | Obrigatória | Padrão | Descrição |
| --- | --- | --- | --- |
| `RESEND_API_KEY` | Opcional em dev | — | Chave da API do Resend (`re_...`). Se ausente, vazia ou igual ao placeholder `re_your_resend_api_key`, o `MailService` entra em modo *graceful no-op* (`SKIPPED_NOT_CONFIGURED`) sem impedir o boot da aplicação. |
| `EMAIL_FROM` | Não | `CineMatch <onboarding@resend.dev>` | Remetente padrão exibido nos e-mails enviados. |
| `APP_URL` / `APP_BASE_URL` | Não | `http://localhost:3000` | URL base da aplicação usada nos botões CTA e nos links de descadastro (validada para aceitar apenas `http://` ou `https://`). |

---

## 2. Domínio Sandbox (`onboarding@resend.dev`) vs. Domínio Próprio

### Ambiente de Desenvolvimento / Sandbox
- O remetente padrão `CineMatch <onboarding@resend.dev>` permite testar disparos imediatamente sem configurar DNS.
- **Limitação do sandbox do Resend:** enquanto utilizar `onboarding@resend.dev`, o Resend restringe os envios apenas ao endereço de e-mail do proprietário da conta Resend.

### Produção (Domínio Próprio + SPF/DKIM/DMARC)
Para enviar para qualquer usuário em produção:
1. No painel do Resend (**Domains → Add Domain**), cadastre seu domínio (ex.: `cinematch.app` ou subdomínio dedicado `mail.cinematch.app`).
2. Adicione os registros DNS fornecidos pelo Resend no seu provedor DNS:
   - **DKIM (`TXT` / `CNAME`):** assina criptograficamente cada mensagem para comprovar autenticidade.
   - **SPF (`MX` / `TXT`):** autoriza os servidores da infraestrutura do Resend a enviar em nome do domínio.
   - **DMARC (`TXT` em `_dmarc.<dominio>`):** define a política de alinhamento e proteção contra *spoofing* (ex.: `v=DMARC1; p=quarantine; rua=mailto:postmaster@seudominio.com`).
3. Aguarde o status **Verified** no painel do Resend.
4. Atualize `EMAIL_FROM` para um endereço do domínio verificado, por exemplo:
   ```env
   EMAIL_FROM="CineMatch <no-reply@mail.cinematch.app>"
   ```

---

## 3. Arquitetura e Templates Implementados

O `MailModule` é marcado com `@Global()`, expondo o `MailService` para `AuthModule`, `NotificationsModule`, `CoopModule` e demais módulos da API.

Todos os templates em `apps/backend/src/modules/mail/mail.templates.ts`:
- Seguem a identidade visual **Golden-Amber** do CineMatch (`#0f1214` fundo, `#161b20` card, `#f5b727` destaque/CTA, `#f8f7f4` texto principal, `#9ca3af` texto secundário).
- Geram simultaneamente versão **`html`** responsiva e versão **`text`** (texto plano).
- Escapam rigorosamente todos os campos dinâmicos (`escapeHtml`, `sanitizeSubject`, `sanitizeHttpUrl`) para prevenir **HTML/XSS injection** e **header injection**.

### Catálogo de Templates e Fluxos

| Template (`EmailLog.template`) | Método `MailService` | Respeita Opt-Out? | `dedupeKey` | Comportamento |
| --- | --- | --- | --- | --- |
| `WELCOME` | `sendWelcomeEmail(user)` | Sim | `welcome:<user.id>` | Envia boas-vindas e, quando `SENT`, atualiza `User.welcomeEmailSentAt`. |
| `SECURITY_ALERT` | `sendSecurityAlertEmail(params)` | **Não** (crítico) | Opcional (`params.dedupeKey`) | Notifica eventos críticos (`ACCOUNT_LINKED`, `DELETION_REQUESTED`, `DELETION_CANCELLED`, `NEW_DEVICE_LOGIN`) mesmo se `emailNotificationsEnabled = false`. |
| `RELEASE_ALERT` | `sendReleaseAlertEmail(params)` | Sim | Obrigatório (`params.dedupeKey`) | Alerta sobre estreia de filme/série ou novo episódio (`MOVIE` / `SERIES`). |
| `COOP_INVITE` | `sendCoopInviteEmail(params)` | Sim (quando `userId` informado) | Opcional (`params.dedupeKey`) | Envia código e link direto da sala do Modo Coop (`/coop?code=...`). |

---

## 4. Idempotência, Retry e Auditoria (`EmailLog`)

### Idempotência (`dedupeKey`)
- Antes de qualquer envio, se `dedupeKey` for informado, o `MailService` consulta `prisma.emailLog.findUnique({ where: { dedupeKey } })`.
- Se existir um registro com `status === 'SENT'`, o envio é ignorado e o método retorna:
  ```json
  { "status": "SKIPPED_DUPLICATE", "skipped": true }
  ```
- Caso uma tentativa anterior tenha terminado em `FAILED` ou `SKIPPED_NOT_CONFIGURED`, o mesmo registro é atualizado na nova tentativa.

### Política de Retry
- **Erros transitórios** (`429 Rate Limit`, status `>= 500`, falhas de rede / timeout / `application_error` sem status HTTP): até **2 tentativas extras** (total de **3 tentativas**) com *backoff* exponencial configurável (`retryDelayMs`).
- **Erros permanentes 4xx** (exceto `429`, ex.: `400`, `403`, `422`): falham **imediatamente sem retry**.

### Registro em `EmailLog`
Toda tentativa é persistida na tabela `EmailLog` com:
- `status`: `SENT`, `SKIPPED_NOT_CONFIGURED`, `SKIPPED_UNSUBSCRIBED` ou `FAILED`
- `providerMessageId`: identificador retornado pelo Resend quando `SENT`
- `errorMessage`: mensagem sanitizada (chaves `re_*`, tokens `Bearer`, parâmetros `?token=` e tags HTML são removidos automaticamente)
- **Nunca** são gravados segredos, `RESEND_API_KEY`, tokens de descadastro ou HTML bruto.

---

## 5. Descadastro (Opt-Out)

- E-mails não críticos (`WELCOME`, `RELEASE_ALERT`, `COOP_INVITE`) incluem no rodapé o link:
  ```text
  <APP_URL>/api/v1/mail/unsubscribe?token=<emailUnsubscribeToken>
  ```
- Endpoint público:
  ```http
  GET /api/v1/mail/unsubscribe?token=<token>
  ```
  - **200 OK:** `{ "success": true, "alreadyUnsubscribed": false, "message": "..." }` (atualiza `User.emailNotificationsEnabled = false` de forma idempotente).
  - **400 Bad Request:** token ausente ou em formato inválido.
  - **404 Not Found:** token não encontrado na base de usuários.

---

## 6. Convivência com o Clerk (E-mails de Autenticação vs. Transacionais)

- Os e-mails nativos de verificação por código, redefinição de senha por código e login via OTP são disparados pelo **Clerk** (aplicação `app_3MtaXtb2G5SbHB8X9dPEBmXXezV`).
- Os e-mails de produto e segurança próprios do CineMatch (`WELCOME`, alertas `ACCOUNT_LINKED` / exclusão LGPD, lançamentos/episódios e convites do Modo Coop) são enviados diretamente pelo `MailModule` via **Resend**, usando `EmailLog` para auditoria e idempotência.
- O envio de boas-vindas (`sendWelcomeEmail`) é disparado no backend ao provisionar novos usuários e controlado por `User.welcomeEmailSentAt` e `dedupeKey: welcome:<user.id>` para evitar duplicidades.

---

## 7. Testes Automatizados

Os testes unitários ficam em `apps/backend/src/modules/mail/mail.service.spec.ts` utilizando mocks do Prisma e do cliente Resend (sem chamadas externas à internet):

```bash
npm test --workspace=@cinematch/backend -- mail.service.spec
```
