'use client';

import Link from 'next/link';
import { ArrowLeft, Film, FileText, Layers, Scale, Tv } from 'lucide-react';
import { APP_VERSION } from '@claquet/shared';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';

export default function TermosPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      <PageHeader
        eyebrow="TERMOS LEGAIS"
        title="Termos de Uso"
        subtitle={`Regras de utilização do Claquet (v${APP_VERSION}) e atribuições obrigatórias de dados de terceiros.`}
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
            <Scale className="h-5 w-5" aria-hidden="true" />
            <h2 className="font-display text-2xl font-semibold text-[var(--text)]">
              Condições gerais de uso
            </h2>
          </div>
          <Badge variant="primary">Claquet v{APP_VERSION}</Badge>
        </div>
        <p className="text-sm leading-relaxed text-[var(--text-muted)]">
          O Claquet é uma plataforma pessoal e colaborativa para descoberta, registro de
          exibições, acompanhamento de séries e organização de coleções audiovisuais. O Claquet
          não hospeda nem transmite arquivos de vídeo protegidos por direitos autorais; atuamos
          exclusivamente como guia e diário de catálogo.
        </p>
      </Card>

      <div className="space-y-5">
        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-[var(--primary)]">
            <FileText className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[var(--text)]">
              1. Conta, conteúdo do usuário e conduta
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Você é responsável pelas informações cadastradas em seu perfil, comentários, listas
            compartilhadas e interações no Claquet Match. Conteúdos ofensivos, automatizações abusivas
            ou tentativas de acesso não autorizado podem resultar na suspensão ou remoção da conta.
          </p>
        </Card>

        <Card className="space-y-4 border-[var(--primary)]/30 bg-[var(--primary-tint)]/30 p-6">
          <div className="flex items-center gap-2 text-[var(--primary)]">
            <Film className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold text-[var(--text)]">
              2. Atribuições de metadados e provedores
            </h2>
          </div>
          <div className="space-y-3 text-xs leading-relaxed text-[var(--text-muted)]">
            <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
              <p className="font-semibold text-[var(--text)]">
                TMDB (The Movie Database) — Licença CC BY-NC 4.0
              </p>
              <p className="mt-1">
                Este produto utiliza a API do TMDB, mas não é endossado nem certificado pelo TMDB.
                Sinopses, pôsteres, imagens de capa, créditos de elenco e metadados de produção são
                fornecidos pelo catálogo do TMDB sob a licença{' '}
                <strong className="text-[var(--text)]">CC BY-NC 4.0</strong>.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <Tv className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  <span>Watchmode</span>
                </div>
                <p className="mt-1">
                  Informações de disponibilidade em plataformas de streaming, aluguel, compra e
                  serviços gratuitos no Brasil são fornecidas via Watchmode e podem sofrer
                  variações conforme atualizações dos catálogos locais.
                </p>
              </div>

              <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <Layers className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  <span>Trakt</span>
                </div>
                <p className="mt-1">
                  Tendências comunitárias e a sincronização opcional de histórico assistido são
                  alimentadas pela integração com o Trakt, somente mediante autorização explícita do
                  usuário via OAuth.
                </p>
              </div>
            </div>
          </div>
        </Card>

        <Card className="space-y-3 p-6">
          <h2 className="font-display text-xl font-semibold text-[var(--text)]">
            3. Claquet TV+, add-ons de terceiros e disponibilidade
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            O módulo Claquet TV+ funciona como agregador de metadados e reprodutor de fontes
            configuradas pelo próprio usuário ou add-ons de terceiros, sem hospedar nem distribuir
            arquivos de vídeo protegidos. Recursos podem evoluir continuamente entre versões para
            melhorar precisão de filtros, recomendações e acessibilidade. Sempre que alterações
            relevantes ocorrerem, os termos serão atualizados nesta página com a versão
            correspondente do aplicativo.
          </p>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-4 border-[var(--border)] bg-[var(--bg-muted)]/40 p-5">
        <p className="text-xs text-[var(--text-muted)]">
          Quer saber como seus dados são tratados? Consulte nossa Política de Privacidade.
        </p>
        <Link href="/privacidade" className="text-xs font-semibold text-[var(--primary)] hover:underline">
          Ver Política de Privacidade →
        </Link>
      </Card>
    </div>
  );
}
