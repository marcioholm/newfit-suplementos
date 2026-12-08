import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsUpDown, Loader2, RotateCw, Trophy, Tv, UserPlus, WifiOff } from 'lucide-react';
import { Personal, PodiumPrizes, Sale, PeriodFilter, LeaderboardEntry } from '../types';
import {
  formatBimesterLabel,
  formatCurrencyBRL,
  formatMonthLabel,
  getAvailableBimesters,
  getAvailableMonths,
  toBimesterKey,
  toMonthKey
} from '../services/webhookService';
import {
  Avatar,
  Button,
  EmptyState,
  Group,
  IconButton,
  Row,
  ScreenHeader,
  SearchField,
  Section,
  SegmentedControl,
  cx
} from '../ui/components';

interface LeaderboardViewProps {
  personais: Personal[];
  sales: Sale[];
  period: PeriodFilter;
  setPeriod: (p: PeriodFilter) => void;
  onSelectPersonalForSale?: (personalId: string) => void;
  onNavigateToPersonais?: () => void;
  onOpenTvMode?: () => void;
  /** Texto do estado vazio (o portal do personal usa outro) */
  emptyState?: { title: string; message: string };
  /** De onde vêm os dados (planilha ou aparelho) */
  sourceNote?: string;
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  prizes?: PodiumPrizes;
}

const PERIODS: { value: PeriodFilter; label: string }[] = [
  { value: '7d', label: '7 dias' },
  { value: 'month', label: 'Mês' },
  { value: 'bimonthly', label: 'Bimestre' }
];

const pts = (n: number) => n.toLocaleString('pt-BR');

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  personais,
  sales,
  period,
  setPeriod,
  onSelectPersonalForSale,
  onNavigateToPersonais,
  onOpenTvMode,
  emptyState,
  sourceNote,
  loading,
  failed,
  onRetry,
  prizes
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(() => toMonthKey(new Date()));
  const [selectedBimester, setSelectedBimester] = useState(() => toBimesterKey(new Date()));

  const availableMonths = useMemo(() => getAvailableMonths(sales), [sales]);
  const activeMonth = availableMonths.includes(selectedMonth) ? selectedMonth : availableMonths[0];

  const availableBimesters = useMemo(() => getAvailableBimesters(sales), [sales]);
  const activeBimester = availableBimesters.includes(selectedBimester) ? selectedBimester : availableBimesters[0];

  const rangePicker =
    period === 'month'
      ? {
          options: availableMonths,
          value: activeMonth,
          onChange: setSelectedMonth,
          format: formatMonthLabel,
          prevLabel: 'Mês anterior',
          nextLabel: 'Próximo mês',
          selectLabel: 'Selecionar mês'
        }
      : period === 'bimonthly'
      ? {
          options: availableBimesters,
          value: activeBimester,
          onChange: setSelectedBimester,
          format: formatBimesterLabel,
          prevLabel: 'Bimestre anterior',
          nextLabel: 'Próximo bimestre',
          selectLabel: 'Selecionar bimestre'
        }
      : null;

  const rangeIdx = rangePicker ? rangePicker.options.indexOf(rangePicker.value) : -1;
  const prevRange = rangePicker && rangeIdx >= 0 && rangeIdx < rangePicker.options.length - 1 ? rangePicker.options[rangeIdx + 1] : null;
  const nextRange = rangePicker && rangeIdx > 0 ? rangePicker.options[rangeIdx - 1] : null;

  // Vendas do período selecionado
  const filteredSales = useMemo(() => {
    const now = new Date();
    return sales.filter((s) => {
      if (period === '7d') {
        const saleDate = new Date(s.timestamp);
        return (now.getTime() - saleDate.getTime()) / (1000 * 3600 * 24) <= 7;
      }
      if (period === 'month') {
        return toMonthKey(s.timestamp) === activeMonth;
      }
      return toBimesterKey(s.timestamp) === activeBimester;
    });
  }, [sales, period, activeMonth, activeBimester]);

  // Pontuação de cada personal ativo
  const leaderboard: LeaderboardEntry[] = useMemo(() => {
    const active = personais.filter((p) => p.active);
    const map = new Map<string, { salesCount: number; totalVolume: number; points: number }>();
    active.forEach((p) => map.set(p.id, { salesCount: 0, totalVolume: 0, points: 0 }));
    filteredSales.forEach((s) => {
      const curr = map.get(s.personalId);
      if (curr) {
        curr.salesCount += 1;
        curr.totalVolume += s.value;
        curr.points += s.pointsAdded;
      }
    });
    const entries: LeaderboardEntry[] = active.map((p) => ({
      rank: 0,
      personal: p,
      ...(map.get(p.id) || { salesCount: 0, totalVolume: 0, points: 0 })
    }));
    entries.sort((a, b) => (b.points !== a.points ? b.points - a.points : b.totalVolume - a.totalVolume));
    entries.forEach((e, idx) => (e.rank = idx + 1));
    return entries;
  }, [personais, filteredSales]);

  const remainingEntries = useMemo(() => leaderboard.slice(5), [leaderboard]);

  const displayEntries = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return remainingEntries;
    return remainingEntries.filter(
      (e) =>
        e.personal.name.toLowerCase().includes(term) ||
        e.personal.gym.toLowerCase().includes(term) ||
        e.personal.code.toLowerCase().includes(term)
    );
  }, [remainingEntries, searchTerm]);

  const periodLabel =
    period === 'month'
      ? formatMonthLabel(activeMonth)
      : period === '7d'
      ? 'Últimos 7 dias'
      : formatBimesterLabel(activeBimester);

  const [first, second, third, fourth, fifth] = leaderboard;
  const totalVolume = leaderboard.reduce((acc, e) => acc + e.totalVolume, 0);
  const rankingFooter =
    [
      totalVolume > 0 ? `${formatCurrencyBRL(totalVolume)} em vendas indicadas no período.` : '',
      sourceNote ?? ''
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  const renderTopCard = (entry: LeaderboardEntry | undefined, rank: number, prizeRaw?: string) => {
    if (!entry) return null;
    const prizeText = prizeRaw?.trim();
    return (
      <div key={entry.personal.id} className="rounded-[16px] bg-surface p-4">
        <div className="flex items-center justify-between">
          <Avatar personal={entry.personal} size={44} />
          <span className="type-headline tabular-nums text-label-2">{rank}º</span>
        </div>
        <p className="type-headline text-label truncate mt-3">{entry.personal.name}</p>
        <p className="type-footnote text-label-2 truncate">{entry.personal.gym}</p>
        <p className="type-title-3 tabular-nums text-label mt-2">
          {pts(entry.points)}{' '}
          <span className="type-footnote text-label-2 font-normal tracking-normal">pontos</span>
        </p>
        {prizeText && (
          <div className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full bg-fill/12 px-2 py-0.5 type-caption font-semibold text-label">
            <span className="shrink-0">🏆</span>
            <span className="truncate">{prizeText}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <ScreenHeader
        title="Ranking"
        subtitle={<span className="first-letter:uppercase inline-block">{periodLabel}</span>}
        actions={
          onOpenTvMode && (
            <IconButton label="Modo TV" onClick={onOpenTvMode} className="lg:hidden">
              <Tv className="w-[18px] h-[18px]" />
            </IconButton>
          )
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <SegmentedControl
          label="Período do ranking"
          value={period}
          onChange={setPeriod}
          options={PERIODS}
          className="w-full sm:w-auto sm:min-w-[280px]"
        />
        {rangePicker && (
          <div className="inline-flex items-center gap-1 rounded-[10px] bg-fill/12 p-1">
            <button
              type="button"
              onClick={() => prevRange && rangePicker.onChange(prevRange)}
              disabled={!prevRange}
              aria-label={rangePicker.prevLabel}
              className="pressable w-8 h-7 rounded-[7px] flex items-center justify-center text-label disabled:opacity-30 disabled:cursor-not-allowed hover:bg-surface/60"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="relative flex items-center">
              <select
                aria-label={rangePicker.selectLabel}
                value={rangePicker.value}
                onChange={(e) => rangePicker.onChange(e.target.value)}
                className="appearance-none bg-transparent type-footnote font-semibold text-label pl-2 pr-6 py-1 outline-none cursor-pointer [color-scheme:dark]"
              >
                {rangePicker.options.map((opt) => (
                  <option key={opt} value={opt} className="bg-[#18181b] text-white">
                    {rangePicker.format(opt)}
                  </option>
                ))}
              </select>
              <ChevronsUpDown className="w-3.5 h-3.5 text-label-2 absolute right-1.5 pointer-events-none" aria-hidden />
            </div>
            <button
              type="button"
              onClick={() => nextRange && rangePicker.onChange(nextRange)}
              disabled={!nextRange}
              aria-label={rangePicker.nextLabel}
              className="pressable w-8 h-7 rounded-[7px] flex items-center justify-center text-label disabled:opacity-30 disabled:cursor-not-allowed hover:bg-surface/60"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="pt-20 pb-16 flex flex-col items-center text-center text-label-2" role="status" aria-live="polite">
          <Loader2 className="w-8 h-8 animate-spin text-tint" aria-hidden />
          <p className="type-headline text-label mt-4">Carregando ranking…</p>
          <p className="type-subhead text-label-2 mt-1">Aguardando dados atualizados da planilha.</p>
        </div>
      ) : failed ? (
        <EmptyState
          icon={<WifiOff className="w-7 h-7" />}
          title="Não foi possível carregar o ranking"
          message="Verifique a conexão e tente de novo para evitar mostrar dados desatualizados."
          action={
            onRetry && (
              <Button variant="filled" icon={<RotateCw className="w-4 h-4" />} onClick={onRetry}>
                Tentar de novo
              </Button>
            )
          }
        />
      ) : leaderboard.length === 0 ? (
        <EmptyState
          icon={<Trophy className="w-7 h-7" />}
          title={emptyState?.title ?? 'Nenhum personal ainda'}
          message={
            emptyState?.message ?? 'Cadastre os personais parceiros para começar a contar as indicações e montar o ranking.'
          }
          action={
            onNavigateToPersonais && (
              <Button variant="filled" icon={<UserPlus className="w-4 h-4" />} onClick={onNavigateToPersonais}>
                Cadastrar personal
              </Button>
            )
          }
        />
      ) : (
        <>
          {/* Pódio */}
          <div className="mb-8 space-y-3">
            {first && (
              <div className="relative overflow-hidden rounded-[20px] bg-surface p-5 sm:p-6">
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'radial-gradient(120% 80% at 100% 0%, rgb(var(--tint) / 0.22) 0%, rgb(var(--tint) / 0) 60%)'
                  }}
                  aria-hidden
                />
                <div className="relative flex items-center gap-4">
                  <Avatar personal={first.personal} size={64} ring />
                  <div className="flex-1 min-w-0">
                    <p className="type-footnote font-semibold text-tint-text flex items-center gap-1">
                      <Trophy className="w-3.5 h-3.5" aria-hidden /> 1º lugar
                    </p>
                    <h2 className="type-title-2 text-label truncate">{first.personal.name}</h2>
                    <p className="type-footnote text-label-2 truncate">{first.personal.gym}</p>
                  </div>
                </div>
                <div className="relative mt-5 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[2.75rem] leading-none font-bold tracking-[-0.03em] tabular-nums text-label">
                      {pts(first.points)}{' '}
                      <span className="type-subhead font-normal text-label-2 tracking-normal">pontos</span>
                    </p>
                    {prizes?.first?.trim() && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-tint/15 px-2.5 py-1 type-footnote font-semibold text-tint-text">
                        <span>🏆</span>
                        <span>{prizes.first.trim()}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="type-headline tabular-nums text-label">{formatCurrencyBRL(first.totalVolume)}</p>
                    <p className="type-footnote text-label-2">
                      {first.salesCount} {first.salesCount === 1 ? 'venda' : 'vendas'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {(second || third || fourth || fifth) && (
              <div className="grid grid-cols-2 gap-3 items-start">
                <div className="space-y-3">
                  {renderTopCard(second, 2, prizes?.second)}
                  {renderTopCard(third, 3, prizes?.third)}
                </div>
                <div className="space-y-3">
                  {renderTopCard(fourth, 4, prizes?.fourth)}
                  {renderTopCard(fifth, 5, prizes?.fifth)}
                </div>
              </div>
            )}
          </div>

          {/* Classificação a partir do 6º lugar */}
          {remainingEntries.length > 0 ? (
            <Section title="Classificação" footer={rankingFooter}>
              <SearchField
                value={searchTerm}
                onChange={setSearchTerm}
                placeholder="Buscar personal, academia ou cupom"
                className="mb-3"
              />
              <Group>
                {displayEntries.length === 0 ? (
                  <Row title={<span className="text-label-2">Nenhum resultado para “{searchTerm}”</span>} />
                ) : (
                  displayEntries.map((entry) => (
                    <Row
                      key={entry.personal.id}
                      leading={
                        <div className="flex items-center gap-3">
                          <span className="w-6 text-center type-subhead font-semibold tabular-nums text-label-2">
                            {entry.rank}
                          </span>
                          <Avatar personal={entry.personal} size={40} />
                        </div>
                      }
                      title={entry.personal.name}
                      subtitle={[entry.personal.gym, entry.personal.code].filter(Boolean).join(' · ')}
                      trailing={
                        <>
                          <span className="text-right">
                            <span className="block type-headline tabular-nums text-label">{pts(entry.points)}</span>
                            <span className="block type-caption text-label-2 -mt-0.5">pts</span>
                          </span>
                          {onSelectPersonalForSale && (
                            <Button
                              size="sm"
                              variant="tinted"
                              onClick={() => onSelectPersonalForSale(entry.personal.id)}
                              aria-label={`Lançar venda para ${entry.personal.name}`}
                              className="hidden sm:inline-flex"
                            >
                              Vender
                            </Button>
                          )}
                        </>
                      }
                    />
                  ))
                )}
              </Group>
            </Section>
          ) : (
            rankingFooter && <p className="type-footnote text-label-2 px-4 pb-2">{rankingFooter}</p>
          )}
        </>
      )}
    </div>
  );
};
