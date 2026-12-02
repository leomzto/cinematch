/**
 * Templates HTML + texto plano do CineMatch seguindo a identidade visual Golden-Amber.
 */

export type SecurityAlertEventType =
  | 'ACCOUNT_LINKED'
  | 'DELETION_REQUESTED'
  | 'DELETION_CANCELLED'
  | 'NEW_DEVICE_LOGIN';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const DEFAULT_APP_URL = 'http://localhost:3000';

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/**
 * Escapa qualquer entrada de usuário antes de interpolar em HTML para prevenir HTML/XSS injection.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[&<>"'`]/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * Remove quebras de linha e caracteres de controle em assuntos para evitar header injection.
 */
export function sanitizeSubject(value: unknown, maxLength = 160): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Garante que URLs usadas em links de e-mail utilizem apenas http/https.
 */
export function sanitizeHttpUrl(rawUrl: string | null | undefined, fallback = DEFAULT_APP_URL): string {
  const candidate = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!candidate) {
    return fallback;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

/**
 * Monta URL segura de descadastro quando o usuário possui token configurado.
 */
export function buildUnsubscribeUrl(appUrl: string, token?: string | null): string | null {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken) {
    return null;
  }
  const baseUrl = sanitizeHttpUrl(appUrl, DEFAULT_APP_URL);
  return `${baseUrl}/api/v1/mail/unsubscribe?token=${encodeURIComponent(cleanToken)}`;
}

interface LayoutOptions {
  preheader: string;
  badge: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  footerNote: string;
  unsubscribeUrl?: string | null;
}

function renderGoldenAmberLayout(options: LayoutOptions): string {
  const safePreheader = escapeHtml(options.preheader);
  const safeBadge = escapeHtml(options.badge);
  const safeHeading = escapeHtml(options.heading);
  const safeCtaLabel = escapeHtml(options.ctaLabel);
  const safeCtaUrl = escapeHtml(sanitizeHttpUrl(options.ctaUrl, DEFAULT_APP_URL));
  const safeFooterNote = escapeHtml(options.footerNote);
  const safeUnsubscribeUrl = options.unsubscribeUrl
    ? escapeHtml(sanitizeHttpUrl(options.unsubscribeUrl, DEFAULT_APP_URL))
    : null;

  const unsubscribeBlock = safeUnsubscribeUrl
    ? `
      <p style="margin: 12px 0 0 0; font-size: 12px; line-height: 1.5; color: #9ca3af;">
        Não deseja mais receber e-mails de novidades e alertas?
        <a href="${safeUnsubscribeUrl}" style="color: #f5b727; text-decoration: underline;">Cancelar inscrição</a>.
      </p>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="dark" />
    <meta name="supported-color-schemes" content="dark" />
    <title>${safeHeading}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #0f1214; color: #f8f7f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; color: transparent;">
      ${safePreheader}
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0f1214; width: 100%; border-collapse: collapse;">
      <tr>
        <td align="center" style="padding: 32px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; width: 100%; background-color: #161b20; border: 1px solid #262d35; border-radius: 16px; overflow: hidden; border-collapse: separate;">
            <tr>
              <td style="padding: 28px 32px 20px 32px; border-bottom: 1px solid #232a32; background-color: #181c20;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td>
                      <span style="display: inline-block; font-size: 20px; font-weight: 800; letter-spacing: 0.4px; color: #f8f7f4;">
                        Cine<span style="color: #f5b727;">Match</span>
                      </span>
                    </td>
                    <td align="right">
                      <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: rgba(245, 183, 39, 0.14); border: 1px solid rgba(245, 183, 39, 0.4); color: #f5b727; font-size: 11px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase;">
                        ${safeBadge}
                      </span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding: 32px;">
                <h1 style="margin: 0 0 16px 0; font-size: 24px; line-height: 1.3; font-weight: 700; color: #f8f7f4;">
                  ${safeHeading}
                </h1>
                <div style="font-size: 15px; line-height: 1.65; color: #f8f7f4;">
                  ${options.bodyHtml}
                </div>
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top: 28px;">
                  <tr>
                    <td style="border-radius: 10px; background-color: #f5b727;">
                      <a href="${safeCtaUrl}" style="display: inline-block; padding: 13px 24px; font-size: 15px; font-weight: 700; color: #0f1214; text-decoration: none; border-radius: 10px;">
                        ${safeCtaLabel}
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding: 20px 32px 28px 32px; border-top: 1px solid #232a32; background-color: #13171b;">
                <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #9ca3af;">
                  ${safeFooterNote}
                </p>
                ${unsubscribeBlock}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface WelcomeTemplateParams {
  recipientName: string;
  appUrl: string;
  unsubscribeUrl?: string | null;
}

export function renderWelcomeEmail(params: WelcomeTemplateParams): RenderedEmail {
  const safeBaseUrl = sanitizeHttpUrl(params.appUrl, DEFAULT_APP_URL);
  const rawName = params.recipientName.trim() || 'cinéfilo';
  const safeName = escapeHtml(rawName);
  const subject = 'Bem-vindo ao CineMatch!';

  const bodyHtml = `
    <p style="margin: 0 0 14px 0; color: #f8f7f4;">
      Olá, <strong style="color: #f5b727;">${safeName}</strong>! Sua conta no CineMatch está pronta.
    </p>
    <p style="margin: 0 0 14px 0; color: #d1d5db;">
      Descubra filmes e séries feitos para o seu gosto, organize sua watchlist e crie salas no
      <strong style="color: #f8f7f4;">Modo Coop</strong> para dar match no próximo título com amigos.
    </p>
    <div style="margin-top: 18px; padding: 14px 16px; border-radius: 10px; background-color: #181c20; border: 1px solid #2a323b;">
      <p style="margin: 0 0 6px 0; font-size: 13px; font-weight: 700; color: #f5b727;">
        Primeiros passos recomendados:
      </p>
      <p style="margin: 0; font-size: 13px; line-height: 1.55; color: #9ca3af;">
        1. Avalie alguns títulos para calibrar suas recomendações.<br />
        2. Configure seus streamings favoritos para ver onde assistir.<br />
        3. Ative alertas de estreia para não perder nenhum lançamento.
      </p>
    </div>
  `;

  const html = renderGoldenAmberLayout({
    preheader: 'Sua conta no CineMatch foi criada. Explore recomendações personalizadas e salas Coop.',
    badge: 'Boas-vindas',
    heading: 'Bem-vindo ao CineMatch',
    bodyHtml,
    ctaLabel: 'Explorar CineMatch',
    ctaUrl: safeBaseUrl,
    footerNote: 'Este e-mail foi enviado porque você criou uma conta no CineMatch.',
    unsubscribeUrl: params.unsubscribeUrl,
  });

  const textLines = [
    `Olá, ${rawName}! Bem-vindo ao CineMatch!`,
    '',
    'Sua conta está pronta. Descubra filmes e séries sob medida, organize sua watchlist e convide amigos no Modo Coop.',
    '',
    `Acessar o CineMatch: ${safeBaseUrl}`,
  ];
  if (params.unsubscribeUrl) {
    textLines.push('', `Cancelar inscrição de notificações por e-mail: ${params.unsubscribeUrl}`);
  }

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}

export interface SecurityAlertTemplateParams {
  recipientName: string;
  eventType: SecurityAlertEventType;
  details?: string;
  appUrl: string;
}

const SECURITY_EVENT_COPY: Record<
  SecurityAlertEventType,
  { subject: string; badge: string; heading: string; summary: string }
> = {
  ACCOUNT_LINKED: {
    subject: 'Aviso de segurança: nova conta vinculada ao CineMatch',
    badge: 'Segurança',
    heading: 'Nova conta vinculada ao seu perfil',
    summary: 'Um novo método de autenticação foi vinculado à sua conta do CineMatch.',
  },
  DELETION_REQUESTED: {
    subject: 'Aviso de segurança: solicitação de exclusão de conta',
    badge: 'Exclusão',
    heading: 'Solicitação de exclusão registrada',
    summary:
      'Recebemos uma solicitação para excluir a sua conta do CineMatch. Caso não reconheça essa ação, cancele imediatamente nas configurações.',
  },
  DELETION_CANCELLED: {
    subject: 'Aviso de segurança: exclusão de conta cancelada',
    badge: 'Segurança',
    heading: 'Exclusão de conta cancelada',
    summary: 'A solicitação de exclusão da sua conta do CineMatch foi cancelada e seu perfil permanece ativo.',
  },
  NEW_DEVICE_LOGIN: {
    subject: 'Aviso de segurança: novo acesso detectado no CineMatch',
    badge: 'Novo acesso',
    heading: 'Novo acesso detectado na sua conta',
    summary: 'Identificamos um novo login na sua conta do CineMatch.',
  },
};

export function renderSecurityAlertEmail(params: SecurityAlertTemplateParams): RenderedEmail {
  const safeBaseUrl = sanitizeHttpUrl(params.appUrl, DEFAULT_APP_URL);
  const rawName = params.recipientName.trim() || 'usuário';
  const safeName = escapeHtml(rawName);
  const copy = SECURITY_EVENT_COPY[params.eventType];
  const cleanDetails = params.details?.trim();
  const safeDetails = cleanDetails ? escapeHtml(cleanDetails) : null;

  const detailsHtml = safeDetails
    ? `
      <div style="margin-top: 16px; padding: 14px 16px; border-radius: 10px; background-color: #181c20; border: 1px solid rgba(245, 183, 39, 0.35);">
        <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #f5b727;">
          Detalhes do evento
        </p>
        <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #f8f7f4;">
          ${safeDetails}
        </p>
      </div>
    `
    : '';

  const bodyHtml = `
    <p style="margin: 0 0 14px 0; color: #f8f7f4;">
      Olá, <strong style="color: #f5b727;">${safeName}</strong>.
    </p>
    <p style="margin: 0 0 12px 0; color: #d1d5db;">
      ${escapeHtml(copy.summary)}
    </p>
    ${detailsHtml}
    <p style="margin: 16px 0 0 0; font-size: 13px; color: #9ca3af;">
      Se você não reconhece esta atividade, altere sua senha e revise suas sessões ativas imediatamente.
    </p>
  `;

  const settingsUrl = `${safeBaseUrl}/configuracoes`;

  const html = renderGoldenAmberLayout({
    preheader: copy.summary,
    badge: copy.badge,
    heading: copy.heading,
    bodyHtml,
    ctaLabel: 'Revisar segurança da conta',
    ctaUrl: settingsUrl,
    footerNote:
      'Este é um aviso crítico de segurança da sua conta CineMatch e é enviado independentemente das preferências de notificação.',
    unsubscribeUrl: null,
  });

  const textLines = [
    `Olá, ${rawName}.`,
    '',
    copy.heading,
    copy.summary,
  ];
  if (cleanDetails) {
    textLines.push('', `Detalhes: ${cleanDetails}`);
  }
  textLines.push(
    '',
    `Revisar configurações de segurança: ${settingsUrl}`,
    '',
    'Aviso crítico de segurança enviado independentemente das preferências de opt-out.',
  );

  return {
    subject: copy.subject,
    html,
    text: textLines.join('\n'),
  };
}

export interface ReleaseAlertTemplateParams {
  recipientName: string;
  title: string;
  contentType: 'MOVIE' | 'SERIES';
  contentId?: number;
  releaseDate?: string | null;
  episodeLabel?: string | null;
  appUrl: string;
  unsubscribeUrl?: string | null;
}

export function renderReleaseAlertEmail(params: ReleaseAlertTemplateParams): RenderedEmail {
  const safeBaseUrl = sanitizeHttpUrl(params.appUrl, DEFAULT_APP_URL);
  const rawName = params.recipientName.trim() || 'cinéfilo';
  const safeName = escapeHtml(rawName);
  const cleanTitle = sanitizeSubject(params.title) || 'Novo lançamento';
  const safeTitle = escapeHtml(params.title);
  const cleanEpisode = params.episodeLabel?.trim() || null;
  const safeEpisode = cleanEpisode ? escapeHtml(cleanEpisode) : null;
  const cleanReleaseDate = params.releaseDate?.trim() || null;
  const safeReleaseDate = cleanReleaseDate ? escapeHtml(cleanReleaseDate) : null;
  const typeLabel = params.contentType === 'SERIES' ? 'Série' : 'Filme';

  const subject = cleanEpisode
    ? sanitizeSubject(`Novo episódio: ${cleanTitle} (${cleanEpisode})`)
    : sanitizeSubject(`Lançamento no CineMatch: ${cleanTitle}`);

  const ctaUrl =
    typeof params.contentId === 'number' && Number.isInteger(params.contentId) && params.contentId > 0
      ? `${safeBaseUrl}/conteudo/${params.contentId}`
      : safeBaseUrl;

  const metaParts: string[] = [`Tipo: <strong style="color: #f8f7f4;">${typeLabel}</strong>`];
  if (safeEpisode) {
    metaParts.push(`Episódio: <strong style="color: #f5b727;">${safeEpisode}</strong>`);
  }
  if (safeReleaseDate) {
    metaParts.push(`Data: <strong style="color: #f8f7f4;">${safeReleaseDate}</strong>`);
  }

  const bodyHtml = `
    <p style="margin: 0 0 14px 0; color: #f8f7f4;">
      Olá, <strong style="color: #f5b727;">${safeName}</strong>! O título que você acompanhou já está disponível:
    </p>
    <div style="padding: 18px; border-radius: 12px; background-color: #181c20; border: 1px solid rgba(245, 183, 39, 0.35);">
      <p style="margin: 0 0 8px 0; font-size: 18px; font-weight: 700; color: #f5b727;">
        ${safeTitle}
      </p>
      <p style="margin: 0; font-size: 13px; line-height: 1.6; color: #9ca3af;">
        ${metaParts.join(' &nbsp;•&nbsp; ')}
      </p>
    </div>
  `;

  const html = renderGoldenAmberLayout({
    preheader: `${cleanTitle} chegou conforme seu alerta no CineMatch.`,
    badge: 'Alerta de estreia',
    heading: cleanEpisode ? 'Novo episódio disponível' : 'Lançamento disponível',
    bodyHtml,
    ctaLabel: 'Ver título no CineMatch',
    ctaUrl,
    footerNote: 'Você recebeu este alerta porque ativou notificações de lançamento no CineMatch.',
    unsubscribeUrl: params.unsubscribeUrl,
  });

  const textLines = [
    `Olá, ${rawName}!`,
    '',
    `${cleanTitle} (${typeLabel}) já está disponível.`,
  ];
  if (cleanEpisode) {
    textLines.push(`Episódio: ${cleanEpisode}`);
  }
  if (cleanReleaseDate) {
    textLines.push(`Data de lançamento: ${cleanReleaseDate}`);
  }
  textLines.push('', `Ver no CineMatch: ${ctaUrl}`);
  if (params.unsubscribeUrl) {
    textLines.push('', `Cancelar inscrição: ${params.unsubscribeUrl}`);
  }

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}

export interface CoopInviteTemplateParams {
  inviterName: string;
  roomCode: string;
  roomTitle?: string | null;
  appUrl: string;
  unsubscribeUrl?: string | null;
}

export function renderCoopInviteEmail(params: CoopInviteTemplateParams): RenderedEmail {
  const safeBaseUrl = sanitizeHttpUrl(params.appUrl, DEFAULT_APP_URL);
  const cleanInviter = sanitizeSubject(params.inviterName, 80) || 'Alguém';
  const safeInviter = escapeHtml(params.inviterName.trim() || 'Alguém');
  const cleanCode = sanitizeSubject(params.roomCode, 32);
  const safeCode = escapeHtml(cleanCode);
  const cleanRoomTitle = params.roomTitle?.trim() || null;
  const safeRoomTitle = cleanRoomTitle ? escapeHtml(cleanRoomTitle) : null;

  const subject = sanitizeSubject(`${cleanInviter} convidou você para uma sala Coop no CineMatch`);
  const joinUrl = `${safeBaseUrl}/coop/${encodeURIComponent(cleanCode)}`;

  const roomTitleHtml = safeRoomTitle
    ? `<p style="margin: 0 0 8px 0; font-size: 14px; color: #d1d5db;">Sala: <strong style="color: #f8f7f4;">${safeRoomTitle}</strong></p>`
    : '';

  const bodyHtml = `
    <p style="margin: 0 0 14px 0; color: #f8f7f4;">
      <strong style="color: #f5b727;">${safeInviter}</strong> convidou você para escolher um título juntos no
      <strong style="color: #f8f7f4;">Modo Coop</strong> do CineMatch!
    </p>
    <div style="padding: 18px; border-radius: 12px; background-color: #181c20; border: 1px solid rgba(245, 183, 39, 0.35);">
      ${roomTitleHtml}
      <p style="margin: 0 0 6px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.6px; color: #9ca3af;">
        Código da sala
      </p>
      <p style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: 2px; color: #f5b727;">
        ${safeCode}
      </p>
    </div>
  `;

  const html = renderGoldenAmberLayout({
    preheader: `${cleanInviter} enviou um convite para a sala Coop ${cleanCode}.`,
    badge: 'Modo Coop',
    heading: 'Convite para sala Coop',
    bodyHtml,
    ctaLabel: 'Entrar na sala Coop',
    ctaUrl: joinUrl,
    footerNote: 'Convite enviado através do CineMatch Modo Coop.',
    unsubscribeUrl: params.unsubscribeUrl,
  });

  const textLines = [
    `${cleanInviter} convidou você para uma sala Coop no CineMatch!`,
    '',
  ];
  if (cleanRoomTitle) {
    textLines.push(`Sala: ${cleanRoomTitle}`);
  }
  textLines.push(`Código da sala: ${cleanCode}`, '', `Entrar na sala: ${joinUrl}`);
  if (params.unsubscribeUrl) {
    textLines.push('', `Cancelar inscrição: ${params.unsubscribeUrl}`);
  }

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}
