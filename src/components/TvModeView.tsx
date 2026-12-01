import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Loader2, RotateCw, Trophy, WifiOff, X } from 'lucide-react';
import { Personal, Sale, PodiumPrizes } from '../types';
import { formatCurrencyBRL, formatMonthLabel, getAvailableMonths, toMonthKey } from '../services/webhookService';
import { Avatar, Button, cx } from '../ui/components';
import { spring } from '../ui/motion';
import { NewFitLogo } from './NewFitLogo';

interface TvModeViewProps {
  personais: Personal[];
  sales: Sale[];
  onClose: () => void;
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  prizes?: PodiumPrizes;
}

const pts = (n: number) => n.toLocaleString('pt-BR');

const TvClock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <p className="font-semibold tabular-nums tracking-[-0.02em] leading-none text-[clamp(1.75rem,3.4vw,4rem)]">
      {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
    </p>
  );
};

/** Ranking em tela cheia para a TV da loja. Sempre escuro, legível à distância. */
export const TvModeView: React.FC<TvModeViewProps> = ({
  personais,
  sales,
  onClose,
  loading,
  failed,
  onRetry,
  prizes
}) => {
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const [selectedMonth, setSelectedMonth] = useState(() => toMonthKey(new Date()));
  const availableMonths = useMemo(() => getAvailableMonths(sales), [sales]);
  const activeMonth = availableMonths.includes(selectedMonth) ? selectedMonth : availableMonths[0];

  const leaderboard = useMemo(() => {
    const monthSales = sales.filter((s) => toMonthKey(s.timestamp) === activeMonth);
    const active = personais.filter((p) => p.active);
    const map = new Map<string, { salesCount: number; totalVolume: number; points: number }>();
    active.forEach((p) => map.set(p.id, { salesCount: 0, totalVolume: 0, points: 0 }));
    monthSales.forEach((s) => {
      const curr = map.get(s.personalId);
      if (curr) {
        curr.salesCount += 1;
        curr.totalVolume += s.value;
        curr.points += s.pointsAdded;
      }
    });
    return active
      .map((p) => ({ personal: p, ...(map.get(p.id) || { salesCount: 0, totalVolume: 0, points: 0 }) }))
      .sort((a, b) => (b.points !== a.points ? b.points - a.points : b.totalVolume - a.totalVolume))
      .map((e, i) => ({ ...e, rank: i + 1 }));
  }, [personais, sales, activeMonth]);

  const monthLabel = formatMonthLabel(activeMonth);
  const podium = [leaderboard[1], leaderboard[0], leaderboard[2]];

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Modo TV"
      className="theme-dark fixed inset-0 z-[90] bg-black text-white flex flex-col px-[4vw] py-[3.5vh] overflow-hidden select-none"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
    >
      <header className="flex items-start justify-between gap-6 shrink-0">
        <div className="flex items-center gap-[1.4vw]">
          <NewFitLogo variant="dark" className="h-[7vh] min-h-12" />
          <div>
            <h1 className="font-bold tracking-[-0.025em] leading-none text-[clamp(1.75rem,3.4vw,4rem)]">
              Ranking de Personais
            </h1>
            <p className="text-label-2 mt-[0.6vh] text-[clamp(0.95rem,1.4vw,1.6rem)] first-letter:uppercase">
              New Fit Suplementos · {monthLabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          {availableMonths.length > 1 && (
            <select
              aria-label="Selecionar mês na TV"
              value={activeMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-full bg-white/10 text-white/80 hover:text-white px-3.5 py-1.5 text-[clamp(0.8rem,1vw,1rem)] font-semibold outline-none cursor-pointer [color-scheme:dark]"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m} className="bg-[#18181b] text-white">
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          )}
          <TvClock />
          <button
            type="button"
            onClick={onClose}
            aria-label="Sair do Modo TV (Esc)"
            className="pressable w-10 h-10 rounded-full bg-white/10 text-white/70 hover:text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center" role="status">
          <Loader2 className="w-14 h-14 animate-spin text-tint mb-5" aria-hidden />
          <h2 className="text-[clamp(1.4rem,2.4vw,2.6rem)] font-bold tracking-[-0.02em]">Carregando ranking…</h2>
          <p className="text-label-2 mt-2 text-[clamp(1rem,1.3vw,1.4rem)]">Buscando dados atualizados da loja.</p>
        </div>
      ) : failed ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <WifiOff className="w-14 h-14 text-label-2 mb-5" aria-hidden />
          <h2 className="text-[clamp(1.4rem,2.4vw,2.6rem)] font-bold tracking-[-0.02em]">Não foi possível atualizar o ranking</h2>
          <p className="text-label-2 mt-2 mb-6 text-[clamp(1rem,1.3vw,1.4rem)]">
            Verifique a conexão da loja e tente novamente.
          </p>
          {onRetry && (
            <Button variant="filled" size="lg" icon={<RotateCw className="w-5 h-5" />} onClick={onRetry}>
              Tentar de novo
            </Button>
          )}
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <Trophy className="w-16 h-16 text-tint mb-6" aria-hidden />
          <h2 className="text-[clamp(1.5rem,2.6vw,3rem)] font-bold tracking-[-0.02em]">O ranking do mês começa na primeira venda</h2>
          <p className="text-label-2 mt-2 text-[clamp(1rem,1.4vw,1.5rem)]">
            Indique a New Fit para seus alunos e apareça aqui.
          </p>
        </div>
      ) : (
        <>
          {/* Pódio */}
          <div className="grid grid-cols-3 gap-[1.6vw] items-end mt-[4vh] shrink-0">
            {podium.map((entry, i) => {
              if (!entry) return <div key={`empty-${i}`} />;
              const isFirst = entry.rank === 1;
              const prizeText = (
                entry.rank === 1 ? prizes?.first : entry.rank === 2 ? prizes?.second : prizes?.third
              )?.trim();
              return (
                <motion.div
                  key={entry.personal.id}
                  layout
                  transition={spring.default}
                  className={cx(
                    'relative overflow-hidden rounded-[28px] bg-surface flex flex-col items-center text-center',
                    isFirst ? 'py-[3.4vh] px-[2vw]' : 'py-[2.4vh] px-[1.6vw]'
                  )}
                >
                  {isFirst && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ background: 'radial-gradient(90% 70% at 50% 0%, rgb(245 166 35 / 0.28), transparent 70%)' }}
                      aria-hidden
                    />
                  )}
                  <span
                    className={cx(
                      'relative font-bold tabular-nums leading-none',
                      isFirst ? 'text-tint text-[clamp(1.5rem,2.4vw,3rem)]' : 'text-label-2 text-[clamp(1.25rem,1.8vw,2.25rem)]'
                    )}
                  >
                    {entry.rank}º
                  </span>
                  <Avatar
                    personal={entry.personal}
                    size={isFirst ? 168 : 120}
                    ring={isFirst}
                    className={cx('relative mt-[2vh]', isFirst ? '!w-[9vw] !h-[9vw]' : '!w-[6.5vw] !h-[6.5vw]')}
                  />
                  <h2
                    className={cx(
                      'relative font-bold tracking-[-0.02em] truncate max-w-full mt-[1.8vh]',
                      isFirst ? 'text-[clamp(1.5rem,2.6vw,3.25rem)]' : 'text-[clamp(1.2rem,1.9vw,2.4rem)]'
                    )}
                  >
                    {entry.personal.name}
                  </h2>
                  <p className="relative text-label-2 truncate max-w-full text-[clamp(0.9rem,1.2vw,1.4rem)]">
                    {entry.personal.gym}
                  </p>
                  <p
                    className={cx(
                      'relative font-bold tabular-nums tracking-[-0.03em] leading-none mt-[2vh]',
                      isFirst ? 'text-[clamp(2.5rem,4.6vw,6rem)]' : 'text-[clamp(1.8rem,3vw,3.75rem)]'
                    )}
                  >
                    {pts(entry.points)}{' '}
                    <span
                      className={cx(
                        'font-normal tracking-normal text-label-2',
                        isFirst ? 'text-[clamp(0.95rem,1.25vw,1.5rem)]' : 'text-[clamp(0.8rem,1vw,1.15rem)]'
                      )}
                    >
                      pontos
                    </span>
                  </p>
                  {prizeText && (
                    <div
                      className={cx(
                        'relative mt-[1.4vh] inline-flex max-w-full items-center gap-2 rounded-full px-4 py-1.5 font-semibold',
                        isFirst
                          ? 'bg-tint/20 text-tint text-[clamp(0.95rem,1.25vw,1.5rem)]'
                          : 'bg-white/12 text-white text-[clamp(0.85rem,1.1vw,1.3rem)]'
                      )}
                    >
                      <span className="shrink-0">🏆</span>
                      <span className="truncate">{prizeText}</span>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>

          {/* Demais posições */}
          {leaderboard.length > 3 && (
            <div className="flex-1 min-h-0 mt-[3vh] rounded-[24px] bg-surface overflow-hidden">
              <ol className="h-full overflow-hidden grid grid-cols-2 auto-rows-min gap-x-[2vw] px-[2vw] py-[1.5vh]">
                {leaderboard.slice(3, 15).map((e) => {
                  const tvPrize = (e.rank === 4 ? prizes?.fourth : e.rank === 5 ? prizes?.fifth : '')?.trim();
                  const isPrizeHighlight = (e.rank === 4 || e.rank === 5) && Boolean(tvPrize);
                  return (
                    <motion.li
                      key={e.personal.id}
                      layout
                      transition={spring.default}
                      className={cx(
                        'flex items-center gap-[1.2vw] py-[1.1vh] border-b-[0.5px] border-white/10',
                        isPrizeHighlight && 'bg-tint/12 -mx-[1vw] px-[1vw] rounded-[14px] border-white/15'
                      )}
                    >
                      <span
                        className={cx(
                          'w-[2.6vw] font-semibold tabular-nums text-[clamp(1rem,1.5vw,1.8rem)]',
                          isPrizeHighlight ? 'text-tint' : 'text-label-2'
                        )}
                      >
                        {e.rank}
                      </span>
                      <Avatar personal={e.personal} size={56} className="!w-[3vw] !h-[3vw] min-w-9 min-h-9" />
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold truncate text-[clamp(1rem,1.5vw,1.8rem)]">{e.personal.name}</span>
                        <span className="block text-label-2 truncate text-[clamp(0.8rem,1vw,1.2rem)]">
                          {[e.personal.gym, formatCurrencyBRL(e.totalVolume)].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {tvPrize && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint/20 px-3 py-0.5 text-tint font-semibold text-[clamp(0.75rem,1vw,1.15rem)] max-w-[14vw] shrink-0">
                          <span className="shrink-0">🏆</span>
                          <span className="truncate">{tvPrize}</span>
                        </span>
                      )}
                      <span className="font-bold tabular-nums text-[clamp(1.1rem,1.7vw,2rem)]">{pts(e.points)}</span>
                    </motion.li>
                  );
                })}
              </ol>
            </div>
          )}
        </>
      )}
    </motion.div>,
    document.body
  );
};
