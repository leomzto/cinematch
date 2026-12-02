export const USERNAME_RULES_REGEX = /^[a-z0-9_]{3,24}$/;

export function normalizeCineMatchUsername(input: string): string {
  return input
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
}

export function validateCineMatchUsername(input: string): {
  normalized: string;
  error: string | null;
} {
  const normalized = normalizeCineMatchUsername(input);
  if (normalized.length < 3) {
    return {
      normalized,
      error: 'O @username deve ter pelo menos 3 caracteres.',
    };
  }
  if (normalized.length > 24) {
    return {
      normalized,
      error: 'O @username deve ter no máximo 24 caracteres.',
    };
  }
  if (!USERNAME_RULES_REGEX.test(normalized)) {
    return {
      normalized,
      error: 'Use apenas letras minúsculas, números e underline (_) no @username.',
    };
  }
  return { normalized, error: null };
}

interface ClerkLikeErrorItem {
  code?: unknown;
  message?: unknown;
  longMessage?: unknown;
}

const CLERK_ERROR_PT_BR: Record<string, string> = {
  form_identifier_not_found: 'Nenhuma conta encontrada com esse identificador.',
  form_password_incorrect: 'Senha incorreta. Verifique e tente novamente.',
  form_identifier_exists: 'Já existe uma conta cadastrada com este e-mail ou @username.',
  form_username_invalid_character:
    'Use apenas letras, números e underline (_) no @username.',
  form_username_invalid_length:
    'O @username deve ter entre 3 e 24 caracteres.',
  form_password_pwned:
    'Esta senha foi exposta em vazamentos públicos. Escolha uma senha mais segura.',
  form_password_length_too_short:
    'A senha deve ter pelo menos 8 caracteres.',
  form_param_format_invalid:
    'Formato inválido nos dados informados. Confira os campos e tente novamente.',
  form_param_nil: 'Preencha todos os campos obrigatórios.',
  form_code_incorrect: 'Código de verificação inválido. Confira os 6 dígitos e tente novamente.',
  verification_expired:
    'O código de verificação expirou. Solicite um novo código.',
  verification_failed:
    'Muitas tentativas inválidas. Solicite um novo código para continuar.',
  too_many_requests:
    'Muitas tentativas em sequência. Aguarde alguns minutos antes de tentar novamente.',
  user_locked:
    'Conta temporariamente bloqueada por excesso de tentativas. Aguarde antes de tentar novamente.',
  session_exists:
    'Você já possui uma sessão ativa neste navegador.',
  external_account_exists:
    'Esta conta Google ou Apple já está vinculada a outro usuário.',
  oauth_access_denied:
    'A autorização com o provedor foi cancelada.',
  not_allowed_access:
    'Este acesso não está permitido no momento.',
  captcha_invalid:
    'Não foi possível validar a proteção anti-bot. Recarregue a página e tente novamente.',
};

function extractFirstClerkError(err: unknown): ClerkLikeErrorItem | null {
  if (!err || typeof err !== 'object') return null;

  const candidate = err as {
    code?: unknown;
    message?: unknown;
    longMessage?: unknown;
    errors?: unknown[];
    fields?: Record<string, ClerkLikeErrorItem | null | undefined>;
    global?: Array<ClerkLikeErrorItem | null | undefined>;
    raw?: Array<ClerkLikeErrorItem | null | undefined>;
  };

  if (Array.isArray(candidate.errors) && candidate.errors.length > 0) {
    const first = candidate.errors[0];
    if (first && typeof first === 'object') return first as ClerkLikeErrorItem;
  }

  if (Array.isArray(candidate.global) && candidate.global.length > 0) {
    const first = candidate.global.find(Boolean);
    if (first) return first;
  }

  if (candidate.fields && typeof candidate.fields === 'object') {
    for (const fieldErr of Object.values(candidate.fields)) {
      if (fieldErr) return fieldErr;
    }
  }

  if (Array.isArray(candidate.raw) && candidate.raw.length > 0) {
    const first = candidate.raw.find(Boolean);
    if (first) return first;
  }

  if (typeof candidate.code === 'string' || typeof candidate.message === 'string') {
    return candidate;
  }

  return null;
}

export function translateClerkError(
  err: unknown,
  fallback = 'Não foi possível concluir a autenticação. Tente novamente.',
): string {
  if (typeof err === 'string' && err.trim().length > 0) {
    return err.trim();
  }

  const item = extractFirstClerkError(err);
  if (item) {
    const code = typeof item.code === 'string' ? item.code.trim() : '';
    if (code && CLERK_ERROR_PT_BR[code]) {
      return CLERK_ERROR_PT_BR[code];
    }
    const longMsg = typeof item.longMessage === 'string' ? item.longMessage.trim() : '';
    const msg = typeof item.message === 'string' ? item.message.trim() : '';
    if (longMsg) return longMsg;
    if (msg) return msg;
  }

  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }

  return fallback;
}
