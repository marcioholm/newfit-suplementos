import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronsUpDown,
  Download,
  Loader2,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  RotateCw,
  ShoppingBag,
  Trash2,
  Trophy,
  UserPlus,
  Volume2,
  VolumeX
} from 'lucide-react';
import { Personal, Sale, AppSettings, PodiumPrizes } from '../types';
import {
  formatCurrencyBRL,
  buildWhatsAppMessage,
  parseBRL,
  toLocalDateTimeInput,
  computeMonthStanding,
  toMonthKey,
  getAvailableMonths,
  formatMonthLabel
} from '../services/webhookService';
import { playSuccessChime } from '../services/audioService';
import {
  Avatar,
  BareInput,
  Button,
  EmptyState,
  FieldRow,
  Group,
  IconButton,
  Row,
  ScreenHeader,
  SearchField,
  Section,
  StatusBadge,
  cx
} from '../ui/components';
import { Sheet, SheetAction } from '../ui/Sheet';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { useToast } from '../ui/Toast';
import { haptic } from '../ui/motion';

interface LeoCounterViewProps {
  personais: Personal[];
  sales: Sale[];
  failedSales?: Sale[];
  settings: AppSettings;
  prizes?: PodiumPrizes;
  onUpdatePrizes: (prizes: PodiumPrizes) => void;
  onAddSale: (saleData: {
    personalId: string;
    clientName: string;
    value: number;
    notes: string;
    timestamp: string;
  }) => Promise<{ success: boolean; statusText: string }>;
  onUpdateSale?: (
    saleId: string,
    changes: { personalId: string; clientName: string; value: number; notes: string; timestamp: string }
  ) => void;
  onResendWebhook: (sale: Sale) => Promise<void>;
  onDeleteSale: (saleId: string) => void;
  preselectedPersonalId?: string;
  onNavigateToPersonais?: () => void;
  onLock?: () => void;
}

const QUICK_PRODUCTS = [
  '100% Whey Dux 900g',
  'Creatina Creapure 300g',
  'Pré-Treino Égide Max',
  'Iso Whey Adaptogen',
  'Pasta Dr. Peanut 600g',
  'Barra Proteína Caixa',
  'Ômega 3 Ultra Dux',
  'Beta Alanina Max 200g'
];

type PaymentMethodId = 'pix' | 'debito' | 'credito1x' | 'credito2x' | 'credito3x';

const PAYMENT_METHODS: { id: PaymentMethodId; label: string; rate: number }[] = [
  { id: 'pix', label: 'Pix', rate: 0 },
  { id: 'debito', label: 'Débito', rate: 1.75 },
  { id: 'credito1x', label: 'Créd. 1x', rate: 4.05 },
  { id: 'credito2x', label: 'Créd. 2x', rate: 6.69 },
  { id: 'credito3x', label: 'Créd. 3x', rate: 7.76 }
];

const formatWhen = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${time}`;
};

const localDayStr = (d = new Date()) => toLocalDateTimeInput(d).slice(0, 10);
const localTimeStr = (d = new Date()) => toLocalDateTimeInput(d).slice(11, 16);

function buildSaleDate(day: string, time: string): Date {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!dm) return new Date();
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  const hh = tm ? Number(tm[1]) : 12;
  const mm = tm ? Number(tm[2]) : 0;
  const d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), hh, mm, 0, 0);
  return isNaN(d.getTime()) ? new Date() : d;
}

function describeFailure(raw?: string): string {
  if (!raw) return 'Não foi possível enviar para a planilha/WhatsApp.';
  const lower = raw.toLowerCase();
  if (lower.includes('text is required')) {
    return 'Mensagem do WhatsApp vazia. Verifique o modelo em Automação e clique em Reenviar.';
  }
  if (lower.includes('jid') || lower.includes('exists')) {
    return 'Número de WhatsApp inválido ou sem WhatsApp. Corrija o telefone na aba Personais e reenvie.';
  }
  return raw;
}

export const LeoCounterView: React.FC<LeoCounterViewProps> = ({
  personais,
  sales,
  failedSales,
  settings,
  prizes,
  onUpdatePrizes,
  onAddSale,
  onUpdateSale,
  onResendWebhook,
  onDeleteSale,
  preselectedPersonalId,
  onNavigateToPersonais,
  onLock
}) => {
  const toast = useToast();
  const activePersonais = useMemo(() => personais.filter((p) => p.active), [personais]);

  const initialPersonalId = useMemo(() => {
    if (preselectedPersonalId && activePersonais.some((p) => p.id === preselectedPersonalId)) {
      return preselectedPersonalId;
    }
    return activePersonais[0]?.id || '';
  }, [preselectedPersonalId, activePersonais]);

  // Formulário
  const [personalId, setPersonalId] = useState<string>(initialPersonalId);
  const [clientName, setClientName] = useState('');
  const [valueStr, setValueStr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('pix');
  const [notes, setNotes] = useState('');
  const [saleDay, setSaleDay] = useState(() => localDayStr());
  const [saleTime, setSaleTime] = useState(() => localTimeStr());
  const dateInputRef = useRef<HTMLInputElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const effectivePrizes: PodiumPrizes = prizes ?? settings.prizes ?? { first: '', second: '', third: '', fourth: '', fifth: '' };
  const [prizeDraft, setPrizeDraft] = useState<PodiumPrizes>({
    first: effectivePrizes.first || '',
    second: effectivePrizes.second || '',
    third: effectivePrizes.third || '',
    fourth: effectivePrizes.fourth || '',
    fifth: effectivePrizes.fifth || ''
  });

  useEffect(() => {
    setPrizeDraft({
      first: effectivePrizes.first || '',
      second: effectivePrizes.second || '',
      third: effectivePrizes.third || '',
      fourth: effectivePrizes.fourth || '',
      fifth: effectivePrizes.fifth || ''
    });
  }, [
    effectivePrizes.first,
    effectivePrizes.second,
    effectivePrizes.third,
    effectivePrizes.fourth,
    effectivePrizes.fifth
  ]);

  const prizesChanged =
    prizeDraft.first.trim() !== (effectivePrizes.first || '').trim() ||
    prizeDraft.second.trim() !== (effectivePrizes.second || '').trim() ||
    prizeDraft.third.trim() !== (effectivePrizes.third || '').trim() ||
    (prizeDraft.fourth || '').trim() !== (effectivePrizes.fourth || '').trim() ||
    (prizeDraft.fifth || '').trim() !== (effectivePrizes.fifth || '').trim();

  const handleSavePrizes = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdatePrizes({
      first: prizeDraft.first.trim(),
      second: prizeDraft.second.trim(),
      third: prizeDraft.third.trim(),
      fourth: (prizeDraft.fourth || '').trim(),
      fifth: (prizeDraft.fifth || '').trim()
    });
  };

  // Detalhe, edição e confirmação de exclusão de venda
  const [openSaleId, setOpenSaleId] = useState<string | null>(null);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [salesSearch, setSalesSearch] = useState('');
  const [salesLimit, setSalesLimit] = useState(20);
  const openSale = sales.find((s) => s.id === openSaleId) || null;

  const filteredHistory = useMemo(() => {
    const term = salesSearch.trim().toLowerCase();
    if (!term) return sales;
    return sales.filter(
      (s) =>
        s.personalName.toLowerCase().includes(term) ||
        s.clientName.toLowerCase().includes(term) ||
        s.notes.toLowerCase().includes(term) ||
        new Date(s.timestamp).toLocaleDateString('pt-BR').includes(term)
    );
  }, [sales, salesSearch]);

  useEffect(() => {
    if (!activePersonais.some((p) => p.id === personalId)) {
      setPersonalId(activePersonais[0]?.id || '');
    }
  }, [activePersonais, personalId]);

  const selectedPersonal = useMemo(
    () => activePersonais.find((p) => p.id === personalId) || activePersonais[0] || null,
    [activePersonais, personalId]
  );

  const parsedValue = useMemo(() => parseBRL(valueStr), [valueStr]);
  const selectedPayment = PAYMENT_METHODS.find((m) => m.id === paymentMethod) ?? PAYMENT_METHODS[0];
  const feeAmount = useMemo(
    () => Math.round(parsedValue * (selectedPayment.rate / 100) * 100) / 100,
    [parsedValue, selectedPayment.rate]
  );
  const netValue = useMemo(
    () => Math.max(0, Math.round((parsedValue - feeAmount) * 100) / 100),
    [parsedValue, feeAmount]
  );
  const calculatedPoints = Math.round(netValue);

  const currentMonthKey = toMonthKey(new Date());
  const [selectedStatsMonth, setSelectedStatsMonth] = useState(currentMonthKey);
  const availableMonths = useMemo(() => getAvailableMonths(sales), [sales]);
  const activeStatsMonth = availableMonths.includes(selectedStatsMonth) ? selectedStatsMonth : availableMonths[0];

  // Resumo do mês selecionado
  const month = useMemo(() => {
    const monthSales = sales.filter((s) => toMonthKey(s.timestamp) === activeStatsMonth);
    const total = monthSales.reduce((acc, s) => acc + s.value, 0);
    return {
      total,
      commission: total * (settings.commissionRate || 0.1),
      count: monthSales.length,
      ticket: monthSales.length ? total / monthSales.length : 0,
      monthSales
    };
  }, [sales, settings.commissionRate, activeStatsMonth]);

  const saleDateObj = useMemo(() => buildSaleDate(saleDay, saleTime), [saleDay, saleTime]);
  const todayDay = localDayStr();
  const yesterdayDay = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return localDayStr(d);
  }, [todayDay]);
  const isRetroactiveDay = saleDay !== todayDay;

  const setQuickDay = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    setSaleDay(localDayStr(d));
    if (offsetDays === 0) setSaleTime(localTimeStr(new Date()));
  };

  const openDatePicker = () => {
    const el = dateInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (el?.showPicker) {
      try {
        el.showPicker();
        return;
      } catch {
        /* fallback abaixo */
      }
    }
    el?.focus();
    el?.click();
  };

  // Posição e pontos do personal, iguais ao que será enviado no payload
  const standing = useMemo(() => {
    if (!selectedPersonal) return { rank: 1, points: 0 };
    if (calculatedPoints <= 0) {
      const s = computeMonthStanding(sales, personais, selectedPersonal.id, saleDateObj);
      return { rank: s.rank, points: s.monthPoints };
    }
    const virtualSale: Sale = {
      id: 'preview',
      personalId: selectedPersonal.id,
      personalName: selectedPersonal.name,
      clientName: clientName.trim() || 'Cliente Balcão',
      value: netValue,
      pointsAdded: calculatedPoints,
      notes: notes.trim(),
      timestamp: saleDateObj.toISOString(),
      webhookStatus: 'pending'
    };
    const s = computeMonthStanding([virtualSale, ...sales], personais, selectedPersonal.id, saleDateObj);
    return { rank: s.rank, points: s.monthPoints };
  }, [sales, personais, selectedPersonal, calculatedPoints, netValue, clientName, notes, saleDateObj]);

  const messagePreview = useMemo(() => {
    if (!selectedPersonal) return '';
    return buildWhatsAppMessage({
      template: settings.whatsappTemplate,
      personal: selectedPersonal,
      sale: {
        clientName: clientName.trim() || 'Nome do aluno',
        value: netValue || 0,
        notes: notes.trim() || 'Itens comprados',
        pointsAdded: calculatedPoints || 0
      },
      currentRank: standing.rank,
      totalPoints: standing.points
    });
  }, [selectedPersonal, clientName, netValue, notes, calculatedPoints, standing, settings.whatsappTemplate]);

  const whatsappUrl = selectedPersonal?.phone
    ? `https://wa.me/${selectedPersonal.phone.replace(/\D/g, '')}?text=${encodeURIComponent(messagePreview)}`
    : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPersonal || netValue <= 0) return;

    setIsSubmitting(true);
    try {
      const value = netValue;
      const result = await onAddSale({
        personalId: selectedPersonal.id,
        clientName: clientName.trim() || 'Cliente Balcão',
        value,
        notes: notes.trim() || 'Suplementos New Fit',
        timestamp: saleDateObj.toISOString()
      });

      const now = new Date();
      setClientName('');
      setValueStr('');
      setPaymentMethod('pix');
      setNotes('');
      setSaleDay(localDayStr(now));
      setSaleTime(localTimeStr(now));

      if (result.success) {
        // Som, vibração e aviso no mesmo instante
        if (soundEnabled) playSuccessChime();
        haptic('success');
        toast.show({
          kind: 'success',
          title: `${formatCurrencyBRL(value)} lançado`,
          message: `${selectedPersonal.firstName} será avisado pelo WhatsApp.`
        });
      } else {
        haptic('error');
        // Fica na tela até fechar: o personal NÃO foi avisado
        toast.show({
          kind: 'error',
          title: 'Venda salva, mas não enviada',
          message: `Não chegou à planilha nem ao WhatsApp. ${result.statusText}. Corrija e toque na venda para reenviar.`
        });
      }
    } catch (err: any) {
      toast.show({ kind: 'error', title: 'Erro ao registrar venda', message: err?.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const [resendingAll, setResendingAll] = useState(false);

  const handleResend = async (sale: Sale) => {
    setResendingId(sale.id);
    try {
      await onResendWebhook(sale);
    } finally {
      setResendingId(null);
    }
  };

  const handleResendAll = async () => {
    if (resendingAll || failedAlerts.length === 0) return;
    setResendingAll(true);
    try {
      for (let i = 0; i < failedAlerts.length; i++) {
        await onResendWebhook(failedAlerts[i]);
        if (i < failedAlerts.length - 1) {
          await new Promise((r) => setTimeout(r, 700));
        }
      }
    } finally {
      setResendingAll(false);
    }
  };

  // Comissões do mês em CSV (abre no Excel)
  const handleExportCommissionsCSV = () => {
    const map = new Map<string, { volume: number; count: number; points: number }>();
    personais.forEach((p) => map.set(p.id, { volume: 0, count: 0, points: 0 }));
    month.monthSales.forEach((s) => {
      const curr = map.get(s.personalId) || { volume: 0, count: 0, points: 0 };
      curr.volume += s.value;
      curr.count += 1;
      curr.points += s.pointsAdded;
      map.set(s.personalId, curr);
    });
    const ratePct = Math.round((settings.commissionRate || 0.1) * 100);
    const rows = [['Personal', 'Academia', 'WhatsApp', 'Cupom', 'Qtd Vendas', 'Faturamento R$', `Comissao R$ (${ratePct}%)`, 'Pontos']];
    personais.forEach((p) => {
      const stats = map.get(p.id) || { volume: 0, count: 0, points: 0 };
      rows.push([
        `"${p.name}"`,
        `"${p.gym}"`,
        `"${p.phone}"`,
        `"${p.code}"`,
        String(stats.count),
        stats.volume.toFixed(2).replace('.', ','),
        (stats.volume * (settings.commissionRate || 0.1)).toFixed(2).replace('.', ','),
        String(stats.points)
      ]);
    });
    const csv = 'data:text/csv;charset=utf-8,﻿' + rows.map((r) => r.join(';')).join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csv));
    const monthName = formatMonthLabel(activeStatsMonth).toLowerCase().replace(/\s+/g, '_');
    link.setAttribute('download', `comissoes_newfit_${monthName}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.show({ kind: 'success', title: 'Planilha de comissões baixada' });
  };

  const addQuickProduct = (name: string) => setNotes((prev) => (prev ? `${prev} + ${name}` : name));

  const headerActions = (
    <>
      <IconButton
        label={soundEnabled ? 'Desativar som de venda' : 'Ativar som de venda'}
        onClick={() => setSoundEnabled((v) => !v)}
        aria-pressed={soundEnabled}
      >
        {soundEnabled ? <Volume2 className="w-[18px] h-[18px]" /> : <VolumeX className="w-[18px] h-[18px]" />}
      </IconButton>
      <IconButton label="Exportar comissões do mês (CSV)" onClick={handleExportCommissionsCSV}>
        <Download className="w-[18px] h-[18px]" />
      </IconButton>
      {onLock && (
        <IconButton label="Bloquear" onClick={onLock} className="lg:hidden">
          <Lock className="w-[18px] h-[18px]" />
        </IconButton>
      )}
    </>
  );

  if (activePersonais.length === 0) {
    return (
      <div>
        <ScreenHeader title="Balcão" actions={headerActions} />
        <EmptyState
          icon={<ShoppingBag className="w-7 h-7" />}
          title="Nenhum personal ativo"
          message="Cadastre um personal parceiro para começar a lançar vendas."
          action={
            onNavigateToPersonais && (
              <Button variant="filled" icon={<UserPlus className="w-4 h-4" />} onClick={onNavigateToPersonais}>
                Cadastrar personal
              </Button>
            )
          }
        />
      </div>
    );
  }

  const canSubmit = !!selectedPersonal && netValue > 0;
  const failedAlerts = failedSales ?? sales.filter((s) => s.webhookStatus === 'failed');
  const failedById = useMemo(() => new Map(failedAlerts.map((s) => [s.id, s])), [failedAlerts]);

  return (
    <div>
      <ScreenHeader title="Balcão" subtitle="Venda indicada por personal" actions={headerActions} />

      {failedAlerts.length > 0 && (
        <div
          role="alert"
          className="mb-6 rounded-card bg-red-fill/12 border border-red-fill/30 p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red shrink-0 mt-0.5" aria-hidden />
            <div className="flex-1 min-w-0">
              <p className="type-headline text-red">
                {failedAlerts.length === 1
                  ? '1 lançamento não foi enviado'
                  : `${failedAlerts.length} lançamentos não foram enviados`}
              </p>
              <p className="type-footnote text-label-2 mt-0.5">
                Verifique o motivo abaixo. Se for número errado, corrija o telefone em Personais e clique em Reenviar.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {failedAlerts.length > 1 && (
                <Button
                  size="sm"
                  variant="filled"
                  loading={resendingAll}
                  icon={<RotateCw className="w-3.5 h-3.5" />}
                  onClick={handleResendAll}
                >
                  Reenviar todas
                </Button>
              )}
              {onNavigateToPersonais && (
                <Button size="sm" variant="gray" onClick={onNavigateToPersonais}>
                  Personais
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            {failedAlerts.slice(0, 5).map((sale) => (
              <div
                key={sale.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-surface/80 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="type-subhead font-semibold text-label truncate">
                    {sale.personalName || 'Personal'} · {formatCurrencyBRL(sale.value)}{' '}
                    <span className="font-normal text-label-2">({formatWhen(sale.timestamp)})</span>
                  </p>
                  <p className="type-footnote text-red truncate">{describeFailure(sale.webhookResponse)}</p>
                </div>
                <Button
                  size="sm"
                  variant="tinted"
                  loading={resendingId === sale.id}
                  icon={<RotateCw className="w-3.5 h-3.5" />}
                  onClick={() => handleResend(sale)}
                >
                  Reenviar
                </Button>
              </div>
            ))}
            {failedAlerts.length > 5 && (
              <p className="type-caption text-label-2 px-1">
                E mais {failedAlerts.length - 5} lançamento(s) com falha.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-x-8 items-start">
        {/* Formulário */}
        <form onSubmit={handleSubmit} className="lg:col-span-7" aria-label="Nova venda">
          <Section title="Nova venda">
            <Group>
              <FieldRow
                label="Personal"
                htmlFor="sale-personal"
                hint={
                  selectedPersonal &&
                  [selectedPersonal.gym, `cupom ${selectedPersonal.code}`].filter(Boolean).join(' · ')
                }
              >
                <div className="relative">
                  <select
                    id="sale-personal"
                    value={personalId}
                    onChange={(e) => setPersonalId(e.target.value)}
                    className="w-full appearance-none bg-transparent type-body text-label py-2.5 pr-7 outline-none cursor-pointer [color-scheme:dark]"
                    required
                  >
                    {activePersonais.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#18181b] text-white">
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <ChevronsUpDown
                    className="w-4 h-4 text-label-3 absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden
                  />
                </div>
              </FieldRow>

              <FieldRow label="Aluno" htmlFor="sale-client">
                <BareInput
                  id="sale-client"
                  placeholder="Opcional"
                  autoComplete="off"
                  autoCapitalize="words"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </FieldRow>

              <FieldRow
                label="Valor"
                htmlFor="sale-value"
                hint={
                  parsedValue > 0 ? (
                    feeAmount > 0 ? (
                      <span>
                        Taxa {selectedPayment.rate.toLocaleString('pt-BR')}% (-{formatCurrencyBRL(feeAmount)}) →{' '}
                        <strong className="text-label font-semibold">Líquido {formatCurrencyBRL(netValue)}</strong> ·{' '}
                        <span className="text-tint-text font-semibold">+{calculatedPoints.toLocaleString('pt-BR')} pts</span>
                      </span>
                    ) : (
                      <span>
                        Será registrado <strong className="text-label font-semibold">{formatCurrencyBRL(netValue)}</strong>{' '}
                        · <span className="text-tint-text font-semibold">+{calculatedPoints.toLocaleString('pt-BR')} pts</span>
                      </span>
                    )
                  ) : undefined
                }
              >
                <div className="flex items-center gap-1.5">
                  <span className="type-body text-label-2" aria-hidden>
                    R$
                  </span>
                  <BareInput
                    id="sale-value"
                    inputMode="decimal"
                    placeholder="0,00"
                    autoComplete="off"
                    value={valueStr}
                    onChange={(e) => setValueStr(e.target.value)}
                    className="tabular-nums font-semibold"
                    required
                  />
                </div>
              </FieldRow>

              <FieldRow label="Pagamento" align="start">
                <div className="flex flex-wrap gap-1.5 py-2" role="radiogroup" aria-label="Forma de pagamento">
                  {PAYMENT_METHODS.map((m) => {
                    const active = m.id === paymentMethod;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setPaymentMethod(m.id)}
                        className={cx(
                          'pressable h-7 px-2.5 rounded-full type-footnote font-medium',
                          active ? 'bg-tint text-on-tint font-semibold' : 'bg-fill/12 text-label'
                        )}
                      >
                        {m.label}
                        {m.rate > 0 && (
                          <span className={cx('ml-1 text-[0.7rem]', active ? 'opacity-80' : 'text-label-2')}>
                            {m.rate.toLocaleString('pt-BR')}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </FieldRow>

              <FieldRow
                label="Data"
                htmlFor="sale-date"
                align="start"
                hint={
                  isRetroactiveDay
                    ? `Será lançada em ${saleDateObj.toLocaleDateString('pt-BR')} (${formatMonthLabel(toMonthKey(saleDateObj))})`
                    : undefined
                }
              >
                <div className="flex items-center gap-2">
                  <BareInput
                    ref={dateInputRef}
                    id="sale-date"
                    type="date"
                    value={saleDay}
                    onChange={(e) => e.target.value && setSaleDay(e.target.value)}
                    className="tabular-nums flex-1 min-w-0 !pt-0 [color-scheme:dark]"
                    required
                  />
                  <BareInput
                    id="sale-time"
                    aria-label="Horário da venda"
                    type="time"
                    value={saleTime}
                    onChange={(e) => e.target.value && setSaleTime(e.target.value)}
                    className="tabular-nums w-[88px] shrink-0 !pt-0 text-label-2 [color-scheme:dark]"
                  />
                  <button
                    type="button"
                    onClick={openDatePicker}
                    aria-label="Abrir calendário"
                    className="pressable shrink-0 w-8 h-8 -mt-1 rounded-full bg-tint/15 text-tint-text flex items-center justify-center"
                  >
                    <Calendar className="w-4 h-4" aria-hidden />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 pb-2.5 pt-0.5" aria-label="Atalhos de data">
                  <button
                    type="button"
                    onClick={() => setQuickDay(0)}
                    className={cx(
                      'pressable h-7 px-2.5 rounded-full type-footnote font-medium',
                      saleDay === todayDay ? 'bg-tint text-on-tint' : 'bg-fill/12 text-label'
                    )}
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickDay(-1)}
                    className={cx(
                      'pressable h-7 px-2.5 rounded-full type-footnote font-medium',
                      saleDay === yesterdayDay ? 'bg-tint text-on-tint' : 'bg-fill/12 text-label'
                    )}
                  >
                    Ontem
                  </button>
                  <button
                    type="button"
                    onClick={openDatePicker}
                    className="pressable h-7 px-2.5 rounded-full bg-fill/12 text-label type-footnote font-medium"
                  >
                    Outro dia…
                  </button>
                </div>
              </FieldRow>

              <FieldRow label="Produtos" htmlFor="sale-notes" align="start">
                <BareInput
                  id="sale-notes"
                  placeholder="Opcional"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="!pt-0"
                />
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-3 -mr-4 pr-4" aria-label="Produtos rápidos">
                  {QUICK_PRODUCTS.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => addQuickProduct(name)}
                      className="pressable shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-fill/12 text-label type-footnote"
                    >
                      <Plus className="w-3 h-3 text-label-2" aria-hidden />
                      {name}
                    </button>
                  ))}
                </div>
              </FieldRow>
            </Group>
          </Section>

          <div className="-mt-3 mb-8">
            <Button type="submit" variant="filled" size="lg" fullWidth loading={isSubmitting} disabled={!canSubmit}>
              {isSubmitting ? 'Enviando…' : 'Lançar venda'}
            </Button>
            <p className="type-footnote text-label-2 text-center mt-2 px-4">
              Soma pontos no ranking, grava na planilha e avisa o personal pelo WhatsApp.
            </p>
          </div>
        </form>

        {/* Prévia da mensagem + resumo do mês */}
        <div className="lg:col-span-5 lg:sticky lg:top-8">
          {selectedPersonal && (
            <Section
              title={`Mensagem para ${selectedPersonal.firstName}`}
              footer={`Posição no mês: ${standing.rank}º · Total: ${standing.points.toLocaleString('pt-BR')} pts`}
            >
              <Group>
                <div className="p-3 bg-chat-bg">
                  <div className="ml-auto max-w-[92%] rounded-[14px] rounded-tr-[4px] px-3 py-2 bg-bubble-bg text-bubble-text shadow-[0_1px_0.5px_rgb(0_0_0/0.13)]">
                    <p className="type-subhead whitespace-pre-line break-words">{messagePreview}</p>
                    <p className="type-caption text-right opacity-60 mt-1 tabular-nums">
                      {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
                {whatsappUrl && (
                  <Row
                    href={whatsappUrl}
                    leading={<MessageCircle className="w-5 h-5 text-green" aria-hidden />}
                    title={<span className="text-tint-text">Abrir no WhatsApp</span>}
                    chevron
                  />
                )}
              </Group>
            </Section>
          )}

          <Section
            title={activeStatsMonth === currentMonthKey ? 'Este mês' : formatMonthLabel(activeStatsMonth)}
            action={
              availableMonths.length > 1 ? (
                <div className="relative inline-flex items-center">
                  <select
                    aria-label="Mês do resumo"
                    value={activeStatsMonth}
                    onChange={(e) => setSelectedStatsMonth(e.target.value)}
                    className="appearance-none bg-transparent type-footnote font-semibold text-tint-text pr-5 outline-none cursor-pointer [color-scheme:dark]"
                  >
                    {availableMonths.map((m) => (
                      <option key={m} value={m} className="bg-[#18181b] text-white">
                        {formatMonthLabel(m)}
                      </option>
                    ))}
                  </select>
                  <ChevronsUpDown className="w-3.5 h-3.5 text-tint-text absolute right-0 pointer-events-none" aria-hidden />
                </div>
              ) : undefined
            }
          >
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Vendido', value: formatCurrencyBRL(month.total) },
                {
                  label: `Comissão (${Math.round((settings.commissionRate || 0.1) * 100)}%)`,
                  value: formatCurrencyBRL(month.commission)
                },
                { label: 'Vendas', value: month.count.toLocaleString('pt-BR') },
                { label: 'Ticket médio', value: formatCurrencyBRL(month.ticket) }
              ].map((stat) => (
                <div key={stat.label} className="bg-surface rounded-card p-4">
                  <p className="type-footnote text-label-2">{stat.label}</p>
                  <p className="type-title-3 tabular-nums text-label mt-1 truncate">{stat.value}</p>
                </div>
              ))}
            </div>
          </Section>

          <Section
            title="Premiação do ranking"
            footer="Exibida nos cartões do Top 5 do ranking. Campos em branco ficam ocultos."
          >
            <form onSubmit={handleSavePrizes} className="space-y-3">
              <Group>
                {(
                  [
                    { key: 'first', id: 'prize-first', label: 'Prêmio 1º Lugar', placeholder: 'Ex.: Creatina' },
                    { key: 'second', id: 'prize-second', label: 'Prêmio 2º Lugar', placeholder: 'Ex.: T-shirt' },
                    { key: 'third', id: 'prize-third', label: 'Prêmio 3º Lugar', placeholder: 'Ex.: Shaker' },
                    { key: 'fourth', id: 'prize-fourth', label: 'Prêmio 4º Lugar', placeholder: 'Ex.: Coqueteleira' },
                    { key: 'fifth', id: 'prize-fifth', label: 'Prêmio 5º Lugar', placeholder: 'Ex.: Barra proteica' }
                  ] as const
                ).map((field) => (
                  <div key={field.key} className="ios-row w-full flex pl-4">
                    <div className="ios-row-inner flex-1 min-w-0 flex items-center gap-3 pr-4 min-h-[48px]">
                      <label htmlFor={field.id} className="type-body text-label w-[128px] shrink-0">
                        {field.label}
                      </label>
                      <div className="flex-1 min-w-0">
                        <BareInput
                          id={field.id}
                          type="text"
                          value={prizeDraft[field.key] ?? ''}
                          onChange={(e) => setPrizeDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={field.placeholder}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </Group>
              <Button
                type="submit"
                variant="tinted"
                fullWidth
                icon={<Trophy className="w-4 h-4" />}
                disabled={!prizesChanged}
              >
                Salvar prêmios
              </Button>
            </form>
          </Section>
        </div>
      </div>

      {/* Histórico */}
      <Section
        title={`Lançamentos${sales.length ? ` (${sales.length})` : ''}`}
        footer={
          filteredHistory.length > salesLimit
            ? `Mostrando os ${salesLimit} mais recentes.`
            : undefined
        }
      >
        {sales.length > 5 && (
          <SearchField
            value={salesSearch}
            onChange={setSalesSearch}
            placeholder="Buscar por personal, aluno, item ou data"
            className="mb-3"
          />
        )}
        <Group>
          {sales.length === 0 ? (
            <Row title={<span className="text-label-2">Nenhuma venda lançada ainda.</span>} />
          ) : filteredHistory.length === 0 ? (
            <Row title={<span className="text-label-2">Nenhum resultado para “{salesSearch}”.</span>} />
          ) : (
            filteredHistory.slice(0, salesLimit).map((sale) => {
              const failedMatch = failedById.get(sale.id);
              const ok = sale.webhookStatus === 'success' && !failedMatch;
              const personal = personais.find((p) => p.id === sale.personalId);
              return (
                <Row
                  key={sale.id}
                  onClick={() => setOpenSaleId(sale.id)}
                  ariaLabel={`Venda de ${formatCurrencyBRL(sale.value)} para ${sale.personalName}, ${ok ? 'enviada' : 'não enviada'}`}
                  leading={personal ? <Avatar personal={personal} size={36} /> : undefined}
                  title={sale.personalName}
                  subtitle={`${sale.clientName || 'Cliente Balcão'} · ${formatWhen(sale.timestamp)}`}
                  trailing={
                    <span className="flex flex-col items-end gap-0.5">
                      <span className="type-subhead font-semibold tabular-nums text-label">
                        {formatCurrencyBRL(sale.value)}
                      </span>
                      {!ok && <StatusBadge ok={false} />}
                    </span>
                  }
                  chevron
                />
              );
            })
          )}
        </Group>
        {filteredHistory.length > salesLimit && (
          <div className="pt-3">
            <Button variant="gray" fullWidth onClick={() => setSalesLimit((n) => n + 30)}>
              Mostrar mais ({filteredHistory.length - salesLimit} restantes)
            </Button>
          </div>
        )}
      </Section>

      {/* Detalhe da venda */}
      <Sheet
        open={!!openSale}
        onClose={() => setOpenSaleId(null)}
        title="Venda"
        trailing={
          openSale && onUpdateSale ? (
            <SheetAction onClick={() => setEditingSale(failedById.get(openSale.id) ?? openSale)}>
              Editar
            </SheetAction>
          ) : undefined
        }
      >
        {openSale && (
          <SaleDetail
            sale={failedById.get(openSale.id) ?? openSale}
            resending={resendingId === openSale.id}
            onEdit={onUpdateSale ? () => setEditingSale(failedById.get(openSale.id) ?? openSale) : undefined}
            onResend={() => handleResend(openSale)}
            onDelete={() => setConfirmDeleteId(openSale.id)}
          />
        )}
      </Sheet>

      {/* Edição da venda */}
      {onUpdateSale && (
        <EditSaleSheet
          sale={editingSale}
          personais={activePersonais}
          onClose={() => setEditingSale(null)}
          onSave={(saleId, changes) => {
            onUpdateSale(saleId, changes);
            setEditingSale(null);
            toast.show({ kind: 'success', title: 'Lançamento atualizado' });
          }}
        />
      )}

      <ConfirmSheet
        open={!!confirmDeleteId}
        title="Excluir lançamento?"
        message="A venda sai do ranking e dos lançamentos. Se o fluxo da planilha estiver atualizado, também será removida da planilha."
        confirmLabel="Excluir venda"
        onConfirm={() => {
          if (confirmDeleteId) onDeleteSale(confirmDeleteId);
          setOpenSaleId(null);
          setEditingSale(null);
          toast.show({ kind: 'info', title: 'Lançamento excluído' });
        }}
        onClose={() => setConfirmDeleteId(null)}
      />

      {isSubmitting && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center px-6"
          style={{ backgroundColor: 'rgb(var(--scrim) / var(--scrim-alpha))' }}
          role="status"
          aria-live="assertive"
        >
          <div className="material rounded-[20px] shadow-float px-7 py-6 flex flex-col items-center text-center max-w-[290px] w-full">
            <Loader2 className="w-8 h-8 animate-spin text-tint" aria-hidden />
            <p className="type-headline text-label mt-4">Registrando venda…</p>
            <p className="type-footnote text-label-2 mt-1">
              Confirmando na planilha e enviando WhatsApp{selectedPersonal ? ` para ${selectedPersonal.firstName}` : ''}.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

const SaleDetail: React.FC<{
  sale: Sale;
  resending: boolean;
  onEdit?: () => void;
  onResend: () => void;
  onDelete: () => void;
}> = ({ sale, resending, onEdit, onResend, onDelete }) => {
  const ok = sale.webhookStatus === 'success';
  return (
    <div className="pt-2">
      <div className="text-center pb-5">
        <p className="text-[2.25rem] leading-tight font-bold tracking-[-0.025em] tabular-nums text-label">
          {formatCurrencyBRL(sale.value)}
        </p>
        <p className="type-subhead text-tint-text font-semibold tabular-nums">
          +{sale.pointsAdded.toLocaleString('pt-BR')} pts
        </p>
      </div>

      <div>
        <Group>
          <Row title="Personal" trailing={<span className="text-label">{sale.personalName}</span>} />
          <Row title="Aluno" trailing={<span className="text-label">{sale.clientName || 'Cliente Balcão'}</span>} />
          <Row
            title="Data"
            trailing={
              <span className="text-label tabular-nums">
                {new Date(sale.timestamp).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            }
          />
          <Row title="Envio" trailing={<StatusBadge ok={ok} />} />
        </Group>
      </div>

      {sale.notes && (
        <>
          <h3 className="type-footnote uppercase text-label-2 px-4 pt-6 pb-1.5">Produtos</h3>
          <div className="bg-surface rounded-card px-4 py-3 type-body text-label">{sale.notes}</div>
        </>
      )}

      {!ok && sale.webhookResponse && (
        <p className="type-footnote text-red px-4 pt-3" role="note">
          {sale.webhookResponse}
        </p>
      )}

      <div className="space-y-2 pt-6">
        {onEdit && (
          <Button variant="tinted" size="lg" fullWidth icon={<Pencil className="w-4 h-4" />} onClick={onEdit}>
            Editar lançamento
          </Button>
        )}
        <Button
          variant={ok ? 'gray' : 'filled'}
          size="lg"
          fullWidth
          loading={resending}
          icon={<RotateCw className="w-4 h-4" />}
          onClick={onResend}
        >
          {ok ? 'Reenviar mensagem' : 'Tentar enviar de novo'}
        </Button>
        <Button variant="destructive" size="lg" fullWidth icon={<Trash2 className="w-4 h-4" />} onClick={onDelete}>
          Excluir venda
        </Button>
      </div>
    </div>
  );
};

const EditSaleSheet: React.FC<{
  sale: Sale | null;
  personais: Personal[];
  onClose: () => void;
  onSave: (
    saleId: string,
    changes: { personalId: string; clientName: string; value: number; notes: string; timestamp: string }
  ) => void;
}> = ({ sale, personais, onClose, onSave }) => {
  const toast = useToast();
  const [personalId, setPersonalId] = useState('');
  const [clientName, setClientName] = useState('');
  const [valueStr, setValueStr] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (sale) {
      const d = new Date(sale.timestamp);
      const valid = !isNaN(d.getTime()) ? d : new Date();
      setPersonalId(sale.personalId);
      setClientName(sale.clientName || '');
      setValueStr(sale.value.toFixed(2).replace('.', ','));
      setDay(localDayStr(valid));
      setTime(localTimeStr(valid));
      setNotes(sale.notes || '');
    }
  }, [sale]);

  const parsedValue = useMemo(() => parseBRL(valueStr), [valueStr]);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!sale) return;
    if (!personalId) {
      toast.show({ kind: 'error', title: 'Selecione o personal' });
      return;
    }
    if (parsedValue <= 0) {
      toast.show({ kind: 'error', title: 'Informe um valor maior que zero' });
      return;
    }
    const timestamp = buildSaleDate(day, time).toISOString();
    onSave(sale.id, {
      personalId,
      clientName: clientName.trim() || 'Cliente Balcão',
      value: parsedValue,
      notes: notes.trim() || 'Suplementos New Fit',
      timestamp
    });
  };

  return (
    <Sheet
      open={!!sale}
      onClose={onClose}
      title="Editar lançamento"
      leading={<SheetAction onClick={onClose}>Cancelar</SheetAction>}
      trailing={
        <SheetAction emphasized disabled={!sale} onClick={() => submit()}>
          Salvar
        </SheetAction>
      }
    >
      {sale && (
        <form onSubmit={submit} className="pt-3" aria-label="Editar lançamento">
          <Section footer="Ao salvar, a pontuação e o ranking são recalculados automaticamente.">
            <Group>
              <FieldRow label="Personal" htmlFor="edit-sale-personal">
                <div className="relative">
                  <select
                    id="edit-sale-personal"
                    value={personalId}
                    onChange={(e) => setPersonalId(e.target.value)}
                    className="w-full appearance-none bg-transparent type-body text-label py-2.5 pr-7 outline-none cursor-pointer [color-scheme:dark]"
                  >
                    {!personais.some((p) => p.id === personalId) && (
                      <option value={personalId} className="bg-[#18181b] text-white">
                        {sale.personalName || 'Personal'}
                      </option>
                    )}
                    {personais.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#18181b] text-white">
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <ChevronsUpDown
                    className="w-4 h-4 text-label-3 absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden
                  />
                </div>
              </FieldRow>

              <FieldRow label="Aluno" htmlFor="edit-sale-client">
                <BareInput
                  id="edit-sale-client"
                  placeholder="Opcional"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </FieldRow>

              <FieldRow label="Valor" htmlFor="edit-sale-value">
                <div className="flex items-center gap-1.5">
                  <span className="type-body text-label-2 select-none">R$</span>
                  <BareInput
                    id="edit-sale-value"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={valueStr}
                    onChange={(e) => setValueStr(e.target.value)}
                    className="tabular-nums font-semibold"
                    required
                  />
                </div>
              </FieldRow>

              <FieldRow label="Data" htmlFor="edit-sale-date">
                <div className="flex items-center gap-2">
                  <BareInput
                    id="edit-sale-date"
                    type="date"
                    value={day}
                    onChange={(e) => e.target.value && setDay(e.target.value)}
                    className="tabular-nums flex-1 min-w-0 [color-scheme:dark]"
                    required
                  />
                  <BareInput
                    id="edit-sale-time"
                    aria-label="Horário"
                    type="time"
                    value={time}
                    onChange={(e) => e.target.value && setTime(e.target.value)}
                    className="tabular-nums w-[88px] shrink-0 text-label-2 [color-scheme:dark]"
                  />
                </div>
              </FieldRow>

              <FieldRow label="Produtos" htmlFor="edit-sale-notes">
                <BareInput
                  id="edit-sale-notes"
                  placeholder="Opcional"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FieldRow>
            </Group>
          </Section>
          <div className="pt-4 pb-2">
            <Button type="submit" variant="filled" size="lg" fullWidth>
              Salvar alterações
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
};
