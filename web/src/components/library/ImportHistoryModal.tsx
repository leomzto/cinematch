'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  HelpCircle,
  Loader2,
  Upload,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { importLibraryFile } from '@/lib/api';
import type { LibraryImportRequest, LibraryImportResponse } from '@/lib/types';

export interface ImportHistoryModalProps {
  open: boolean;
  onClose: () => void;
  defaultMode?: 'HISTORY' | 'DATA' | 'BACKUP';
  onImported?: () => void;
}

const SUPPORTED_SERVICES: Array<{
  id: NonNullable<LibraryImportRequest['source']>;
  label: string;
  formats: string;
}> = [
  { id: 'AUTO', label: 'Detecção automática', formats: 'CSV / JSON' },
  { id: 'LETTERBOXD', label: 'Letterboxd', formats: 'diary.csv / watched.csv' },
  { id: 'IMDB', label: 'IMDb', formats: 'ratings.csv / watchlist.csv' },
  { id: 'TRAKT', label: 'Trakt', formats: 'history.json / watched.json' },
  { id: 'TVTIME', label: 'TV Time', formats: 'tracking CSV' },
  { id: 'NETFLIX', label: 'Netflix', formats: 'NetflixViewingHistory.csv' },
  { id: 'CINEMATCH_BACKUP', label: 'Backup Claquet', formats: 'claquet-library.json' },
];

const EXPRESS_SOURCES: Array<{
  id: 'LETTERBOXD' | 'IMDB' | 'NETFLIX';
  label: string;
  hint: string;
}> = [
  { id: 'LETTERBOXD', label: 'Letterboxd CSV', hint: 'ratings.csv / diary.csv' },
  { id: 'IMDB', label: 'IMDb ratings.csv', hint: 'ratings.csv' },
  { id: 'NETFLIX', label: 'Netflix ViewingActivity.csv', hint: 'ViewingActivity.csv' },
];

interface ExpressPreviewItem {
  title: string;
  year: number | null;
  ratingBucket: number | null;
}

function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function toBucketRating(raw: string | undefined, scaleMax: 5 | 10): number | null {
  if (!raw) return null;
  const num = Number(raw.replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return null;
  const normalized = Math.round((num / scaleMax) * 6);
  return Math.max(1, Math.min(6, normalized));
}

function parseExpressCsvPreview(
  text: string,
  source: NonNullable<LibraryImportRequest['source']>,
): ExpressPreviewItem[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const titleIdx = headers.findIndex((h) => h === 'name' || h === 'title');
  const yearIdx = headers.findIndex((h) => h === 'year');
  const ratingIdx = headers.findIndex((h) => h === 'rating' || h === 'your rating');
  const scaleMax: 5 | 10 =
    source === 'IMDB' || headers.includes('your rating') ? 10 : 5;

  const parsed: ExpressPreviewItem[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const rawTitle = titleIdx >= 0 ? cols[titleIdx] : cols[0];
    if (!rawTitle) continue;
    const rawYear = yearIdx >= 0 ? Number(cols[yearIdx]) : NaN;
    parsed.push({
      title: rawTitle,
      year: Number.isFinite(rawYear) && rawYear > 1880 ? rawYear : null,
      ratingBucket: ratingIdx >= 0 ? toBucketRating(cols[ratingIdx], scaleMax) : null,
    });
  }
  return parsed;
}

export function ImportHistoryModal({
  open,
  onClose,
  defaultMode = 'HISTORY',
  onImported,
}: ImportHistoryModalProps) {
  const [source, setSource] = useState<NonNullable<LibraryImportRequest['source']>>(
    defaultMode === 'BACKUP' ? 'CINEMATCH_BACKUP' : 'AUTO',
  );
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawContent, setRawContent] = useState<string>('');
  const [detectedFormat, setDetectedFormat] = useState<'CSV' | 'JSON'>('CSV');
  const [preview, setPreview] = useState<LibraryImportResponse | null>(null);
  const [expressPreview, setExpressPreview] = useState<ExpressPreviewItem[]>([]);
  const [result, setResult] = useState<LibraryImportResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetState() {
    setSource(defaultMode === 'BACKUP' ? 'CINEMATCH_BACKUP' : 'AUTO');
    setFileName(null);
    setRawContent('');
    setPreview(null);
    setExpressPreview([]);
    setResult(null);
    setError(null);
  }

  useEffect(() => {
    if (open) {
      setSource(defaultMode === 'BACKUP' ? 'CINEMATCH_BACKUP' : 'AUTO');
    }
  }, [open, defaultMode]);

  function handleClose() {
    resetState();
    onClose();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    setResult(null);
    setPreview(null);

    if (file.size > 4_000_000) {
      setError('O arquivo excede o tamanho máximo suportado de 4 MB.');
      return;
    }

    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      const fmt: 'CSV' | 'JSON' =
        lower.endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[')
          ? 'JSON'
          : 'CSV';

      setFileName(file.name);
      setRawContent(text);
      setDetectedFormat(fmt);
      if (fmt === 'CSV') {
        setExpressPreview(parseExpressCsvPreview(text, source));
      } else {
        setExpressPreview([]);
      }
      setLoadingPreview(true);

      const previewRes = await importLibraryFile({
        source,
        format: fmt,
        content: text,
        dryRun: true,
      });
      setPreview(previewRes);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível ler o arquivo selecionado. Verifique o formato.',
      );
    } finally {
      event.target.value = '';
      setLoadingPreview(false);
    }
  }

  async function handleConfirmImport() {
    if (!rawContent) return;
    setImporting(true);
    setError(null);
    try {
      const imported = await importLibraryFile({
        source,
        format: detectedFormat,
        content: rawContent,
        dryRun: false,
      });
      setResult(imported);
      onImported?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Falha ao importar os registros para sua biblioteca.',
      );
    } finally {
      setImporting(false);
    }
  }

  const title =
    defaultMode === 'BACKUP'
      ? 'Restaurar backup do Claquet'
      : defaultMode === 'DATA'
        ? 'Importar dados de outros apps'
        : 'Adicionar histórico de exibição';

  const subtitle =
    defaultMode === 'BACKUP'
      ? 'Restaure filmes, séries, notas e sessões a partir de um arquivo JSON exportado do Claquet.'
      : 'Traga seu histórico assistido, notas e watchlist de outros serviços em poucos passos.';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      description={subtitle}
      maxWidthClass="max-w-2xl"
      variant="sheet"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
          {['TV Time', 'IMDb', 'Letterboxd', 'Trakt', 'Netflix', 'Backup Claquet'].map((name) => (
            <Badge key={name} variant="default">
              {name}
            </Badge>
          ))}
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Importador Express 1-Clique
          </span>
          <div className="flex flex-wrap gap-2">
            {EXPRESS_SOURCES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSource(item.id)}
                className={`rounded-[8px] border px-3 py-1.5 text-left text-[12px] transition-colors ${
                  source === item.id
                    ? 'border-[var(--primary)] bg-[var(--primary-tint)] font-semibold text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <span className="block">{item.label}</span>
                <span className="block text-[10px] opacity-80">{item.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <ol className="grid gap-2.5 sm:grid-cols-3">
          <li className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-3">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--primary)]">
              1
            </span>
            <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">Exporte no app anterior</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Baixe sua lista ou histórico nas configurações da conta de origem.
            </p>
          </li>
          <li className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-3">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--primary)]">
              2
            </span>
            <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">Salve em CSV ou JSON</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Arquivos até 4 MB são analisados localmente com prévia antes de gravar.
            </p>
          </li>
          <li className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-3">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--primary)]">
              3
            </span>
            <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">Envie e confirme</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Seus registros existentes não são duplicados nem perdidos.
            </p>
          </li>
        </ol>

        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <div>
            <label
              htmlFor="import-source-select"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]"
            >
              Origem do arquivo
            </label>
            <select
              id="import-source-select"
              value={source}
              onChange={(e) =>
                setSource(e.target.value as NonNullable<LibraryImportRequest['source']>)
              }
              className="h-10 w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-[13px] text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
            >
              {SUPPORTED_SERVICES.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Selecionar arquivo (.csv ou .json)
            </span>
            <label className="flex h-10 cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-dashed border-[var(--primary)]/50 bg-[var(--primary-tint)]/40 px-3 text-[13px] text-[var(--text)] transition-colors hover:bg-[var(--primary-tint)]">
              <span className="flex items-center gap-2 truncate">
                <Upload className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                <span className="truncate font-medium">
                  {fileName ?? 'Escolher arquivo de exportação'}
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-semibold text-[var(--primary)]">
                Procurar
              </span>
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {error ? <AlertBanner variant="error" message={error} /> : null}

        {loadingPreview ? (
          <div className="flex items-center gap-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-4 text-[13px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" aria-hidden="true" />
            Analisando registros do arquivo selecionado...
          </div>
        ) : null}

        {expressPreview.length > 0 && !preview && !result ? (
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-3 text-[12px]">
            <p className="font-semibold text-[var(--text)]">
              Prévia Express local: {expressPreview.length} itens detectados
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              {expressPreview
                .slice(0, 3)
                .map(
                  (it) =>
                    `${it.title}${it.year ? ` (${it.year})` : ''}${it.ratingBucket ? ` · ${it.ratingBucket}/6` : ''}`,
                )
                .join(' · ')}
            </p>
          </div>
        ) : null}

        {preview && !result ? (
          <div className="space-y-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                <span className="text-[13px] font-semibold text-[var(--text)]">
                  Prévia da importação
                </span>
                <Badge variant="primary">{preview.detectedSource}</Badge>
              </div>
              <span className="text-[12px] text-[var(--text-muted)]">
                {preview.parsedCount} lidos · {preview.matchedCount} já no catálogo ·{' '}
                {preview.skippedCount} pendentes de busca TMDB
              </span>
            </div>

            {preview.preview.length > 0 ? (
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {preview.preview.slice(0, 15).map((item, idx) => (
                  <div
                    key={`${item.title}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text)]">
                        {item.title}
                        {item.year ? ` (${item.year})` : ''}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {item.watchedAt ? `Assistido em ${item.watchedAt}` : 'Sem data definida'}
                        {item.rating ? ` · ${item.rating}/6 baldes` : ''}
                      </p>
                    </div>
                    <Badge variant={item.status === 'matched' ? 'success' : 'default'}>
                      {item.status === 'matched' ? 'Reconhecido' : 'Buscar TMDB'}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" className="px-3 py-1.5 text-[12px]" onClick={resetState}>
                Trocar arquivo
              </Button>
              <Button
                type="button"
                variant="primary"
                className="px-3 py-1.5 text-[12px]"
                disabled={importing}
                onClick={() => void handleConfirmImport()}
              >
                {importing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Importando...
                  </>
                ) : (
                  `Confirmar importação (${preview.parsedCount})`
                )}
              </Button>
            </div>
          </div>
        ) : null}

        {result ? (
          <AlertBanner
            variant="success"
            message={`Importação concluída (${result.detectedSource}): ${result.importedCount} títulos importados de ${result.parsedCount} registros lidos (${result.skippedCount} não encontrados no catálogo).`}
          />
        ) : null}

        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/40">
          <button
            type="button"
            onClick={() => setHelpOpen((prev) => !prev)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-semibold text-[var(--text)]"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              Onde consigo meu arquivo de exportação?
            </span>
            {helpOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            )}
          </button>
          {helpOpen ? (
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] px-3.5 py-3 text-[12px] text-[var(--text-muted)]">
              <p>
                <strong className="text-[var(--text)]">Letterboxd:</strong> Settings → Import & Export → Export Your Data (`diary.csv` ou `watched.csv`).
              </p>
              <p>
                <strong className="text-[var(--text)]">IMDb:</strong> Sua conta → Your Ratings / Your Watchlist → Menu ⋮ → Export (`.csv`).
              </p>
              <p>
                <strong className="text-[var(--text)]">Netflix:</strong> Conta → Perfil → Histórico de visualização → Baixar tudo (`NetflixViewingHistory.csv`).
              </p>
              <p>
                <strong className="text-[var(--text)]">Trakt / TV Time:</strong> Exporte seu histórico em JSON ou CSV (ou use a conexão direta do Trakt em Configurações).
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
