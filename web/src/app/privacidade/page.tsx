'use client';

import Link from 'next/link';
import { ArrowLeft, Database, Lock, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { APP_VERSION } from '@claquet/shared';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';

export default function PrivacidadePage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      <PageHeader
        eyebrow="TRANSPARÊNCIA & LGPD"
        title="Política de Privacidade"
        subtitle={`Como o Claquet (v${APP_VERSION}) coleta, utiliza, protege e permite exportar ou excluir seus dados.`}
        actions={
          <Link
            href="/configuracoes"
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Voltar às configurações
          </Link>
        }
      />

      <Card className="space-y-4 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
          <div className="flex items-center gap-2 text-[var(--primary)]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            <h2 className="font-display text-2xl font-semibold text-[var(--text)]">
              Resumo de privacidade
            </h2>
          </div>
          <Badge variant="primary">Claquet v{APP_VERSION}</Badge>
        </div>
        <p className="text-sm leading-relaxed text-[var(--text-muted)]">
          O Claquet foi projetado para respeitar a sua autonomia sobre o seu histórico cultural.
          Em conformidade com a Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018), você
          mantém controle total sobre o que é compartilhado, exportado ou removido.
        </p>
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-[var(--primary)]">
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[var(--text)]">
              1. Identidade e autenticação (Clerk)
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Sua autenticação é gerenciada via <strong className="text-[var(--text)]">Clerk</strong>.
            Sincronizamos apenas os dados essenciais para identificar sua sessão no Claquet:
            identificador único, e-mail, nome de exibição, <code className="text-[var(--text)]">@username</code> e provedores vinculados (como Google ou Apple).
          </p>
        </Card>

        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-[var(--primary)]">
            <Database className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[var(--text)]">
              2. Biblioteca, histórico e gosto
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Filmes e séries marcados como assistidos, watchlist, avaliações em baldes (1–6),
            coleções, sessões de exibição, diário e preferências de streaming/gêneros são usados
            exclusivamente para organizar sua biblioteca e alimentar recomendações do{' '}
            <strong className="text-[var(--text)]">Modo SMART</strong>.
          </p>
        </Card>

        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-[var(--primary)]">
            <Lock className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[var(--text)]">
              3. Perfil privado e atividade
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Você pode ativar o modo <strong className="text-[var(--text)]">Perfil privado</strong> e
            controlar o compartilhamento de atividade a qualquer momento na página{' '}
            <Link href="/perfil" className="font-semibold text-[var(--primary)] hover:underline">
              Meu perfil
            </Link>
            . Preferências visuais (tema, Preto Puro OLED e ordem da página inicial) são salvas na
            sua conta e armazenadas localmente no navegador para carregamento instantâneo.
          </p>
        </Card>

        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-[var(--danger-text)]">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[var(--text)]">
              4. Portabilidade e exclusão (LGPD)
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Em{' '}
            <Link
              href="/configuracoes"
              className="font-semibold text-[var(--primary)] hover:underline"
            >
              Configurações → Dados & Importação
            </Link>
            , você pode baixar um backup completo em <strong className="text-[var(--text)]">JSON</strong>{' '}
            ou exportar seu histórico em <strong className="text-[var(--text)]">CSV</strong>, limpar
            escopos seletivos (histórico, watchlist, listas) ou excluir permanentemente sua conta.
          </p>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-4 border-[var(--border)] bg-[var(--bg-muted)]/40 p-5">
        <div className="space-y-1">
          <p className="text-xs text-[var(--text-muted)]">
            Ao utilizar o Claquet, você também concorda com os nossos termos e atribuições de catálogo.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Encarregado de Dados (DPO · LGPD Art. 41): <strong className="text-[var(--text)]">privacidade@claquet.app</strong>
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-semibold">
          <Link href="/termos" className="text-[var(--primary)] hover:underline">
            Ver Termos de Uso →
          </Link>
        </div>
      </Card>
    </div>
  );
}
