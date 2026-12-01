'use client';

import Link from 'next/link';
import {
  Award,
  BarChart3,
  Bell,
  BookmarkCheck,
  Compass,
  Dices,
  FolderHeart,
  GitCompare,
  History,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';

const MODULES = [
  {
    icon: Compass,
    title: '1. Descoberta e Swipe',
    description:
      'Cartões interativos para filmes e séries com gestos, atalhos de teclado, filtros por faixa etária BR e modo SMART.',
    href: '/descoberta',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: Search,
    title: '2. Busca Unificada',
    description:
      'Autocomplete de títulos, pessoas e franquias, filtros avançados, buscas salvas e histórico recente.',
    href: '/busca',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: BookmarkCheck,
    title: '3. Minha Biblioteca e Avaliações',
    description:
      'Assistidos (com tags Gostei e Não gostei), Watchlist e Favoritos independentes, avaliação de 1 a 5 pipocas e sessões de visualização.',
    href: '/biblioteca',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: Tv,
    title: '4. Sistema de Séries',
    description:
      'Acompanhamento por episódio e temporada, proteção contra spoilers, próximo episódio disponível e regras de status.',
    href: '/series',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: FolderHeart,
    title: '5. Coleções Manuais e SMART',
    description:
      'Organize listas temáticas com capa customizada, regras automáticas SMART, sugestões e link privado.',
    href: '/colecoes',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: Sparkles,
    title: '6. Recomendações Inteligentes',
    description:
      'Compatibilidade estimada transparente, explicação detalhada dos fatores e feedback de relevância.',
    href: '/recomendacoes',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: SlidersHorizontal,
    title: '7. Perfil de Gosto',
    description:
      'Controle fino de pesos aprendidos e manuais, clusters temáticos e histórico de snapshots do seu perfil.',
    href: '/perfil/gosto',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: History,
    title: '8. Linha do Tempo e Diário',
    description:
      'Histórico completo de atividades com restauração e diário pessoal com busca em português.',
    href: '/historico',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: BarChart3,
    title: '9. Estatísticas, Retrospectiva & Exportações',
    description:
      'Painéis anuais, distribuição de notas em pipocas, retrospectiva visual em PNG/PDF e exportação completa.',
    href: '/estatisticas',
    secondaryHref: '/retrospectiva',
    secondaryLabel: 'Abrir Retrospectiva',
  },
  {
    icon: Users,
    title: '10. Modo Coop: Cinema em Grupo',
    description:
      'Salas privadas em tempo real via Socket.IO com votos sincronizados, cálculo de quórum e sorteio do match.',
    href: '/coop',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: Bell,
    title: '11. Notificações & Alertas de Lançamento',
    description:
      'Central de avisos de novos episódios, temporadas e lançamentos futuros com alertas independentes por título (N6).',
    href: '/notificacoes',
    secondaryHref: null,
    secondaryLabel: null,
  },
  {
    icon: GitCompare,
    title: '12. Comparação & Sorteio da Watchlist',
    description:
      'Compare até 4 filmes ou séries lado a lado ou sorteie o que assistir da Watchlist com filtros inteligentes.',
    href: '/comparar',
    secondaryHref: '/sorteio',
    secondaryLabel: 'Abrir Sorteio',
  },
] as const;

export default function HomePage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="space-y-12">
      <section className="rounded-3xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 sm:p-10">
        <div className="max-w-2xl space-y-5">
          <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
            Todos os 12 módulos ativos — Plataforma CineMatch completa
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
            Descubra, avalie e organize seus filmes e séries em um só lugar.
          </h1>
          <p className="text-base leading-relaxed text-[var(--text-muted)]">
            O CineMatch centraliza descoberta interativa, listas pessoais independentes,
            avaliação em pipocas, sessões de visualização, estatísticas, modo coop em tempo real e
            alertas de lançamento.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            {isAuthenticated ? (
              <>
                <Link
                  href="/descoberta"
                  className="inline-flex items-center justify-center rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                >
                  Ir para Descoberta
                </Link>
                <Link
                  href="/coop"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <Users className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Modo Coop
                </Link>
                <Link
                  href="/estatisticas"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <Award className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Estatísticas
                </Link>
                <Link
                  href="/sorteio"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <Dices className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Sortear Watchlist
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/cadastro"
                  className="inline-flex items-center justify-center rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                >
                  Criar conta
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  Já tenho conta
                </Link>
                <Link
                  href="/comparar"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <GitCompare className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Comparar títulos
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      <section id="modulos" aria-labelledby="modulos-heading" className="space-y-5">
        <div>
          <h2 id="modulos-heading" className="text-xl font-semibold text-[var(--text)]">
            Módulos da plataforma
          </h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Todos os 12 módulos estão conectados à API do CineMatch.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(({ icon: Icon, title, description, href, secondaryHref, secondaryLabel }) => (
            <Card key={title} className="flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-muted)] text-[var(--primary)]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
                    Disponível
                  </Badge>
                </div>
                <h3 className="text-base font-semibold text-[var(--text)]">{title}</h3>
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">{description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={href}
                  className="inline-flex items-center text-sm font-medium text-[var(--primary)] hover:underline"
                >
                  Acessar módulo →
                </Link>
                {secondaryHref && secondaryLabel ? (
                  <Link
                    href={secondaryHref}
                    className="inline-flex items-center text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:underline"
                  >
                    {secondaryLabel} →
                  </Link>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
