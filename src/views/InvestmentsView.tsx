import React, { useMemo, useState } from 'react';
import {
  useAddInvestmentTransaction,
  useAddInvestmentValuation,
  useCreateInvestment,
  useDeleteInvestment,
  useInvestments,
  useInvestmentSummary,
  useUpdateInvestment,
} from '@/src/hooks/useInvestments';
import { useAccounts } from '@/src/hooks/useAccounts';
import {
  CreateInvestmentHoldingDTO,
  CreateInvestmentTransactionDTO,
  CreateInvestmentValuationDTO,
  InvestmentHolding,
  InvestmentType,
} from '@/src/types/investment';
import { PageHeader } from '@/src/components/shared/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '@/src/components/ui/card';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Badge } from '@/src/components/ui/badge';
import { Progress } from '@/src/components/ui/progress';
import { CurrencyInput } from '@/src/components/shared/CurrencyInput';
import { DecimalInput } from '@/src/components/shared/DecimalInput';
import { MoneyDisplay } from '@/src/components/shared/MoneyDisplay';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/src/components/ui/dialog';
import { ConfirmDialog } from '@/src/components/shared/ConfirmDialog';
import { LoadingState } from '@/src/components/shared/LoadingState';
import { EmptyState } from '@/src/components/shared/EmptyState';
import { formatCurrency, formatDate, formatPrice } from '@/src/lib/utils';
import {
  Plus,
  TrendingUp,
  Coins,
  BarChart3,
  RefreshCw,
  Edit2,
  Trash2,
  ArrowUpCircle,
  ArrowDownCircle,
  Wallet,
  Landmark,
  Gem,
  CircleDollarSign,
} from 'lucide-react';

const TYPE_LABELS: Record<InvestmentType, string> = {
  mutual_fund: 'Reksa Dana',
  gold: 'Emas',
  stock: 'Saham',
  bond: 'Obligasi',
  crypto: 'Kripto',
  deposit: 'Deposito',
  other: 'Lainnya',
};

const TYPE_ICONS: Record<InvestmentType, React.ReactNode> = {
  mutual_fund: <BarChart3 className="h-4 w-4" />,
  gold: <Gem className="h-4 w-4" />,
  stock: <TrendingUp className="h-4 w-4" />,
  bond: <Landmark className="h-4 w-4" />,
  crypto: <CircleDollarSign className="h-4 w-4" />,
  deposit: <Wallet className="h-4 w-4" />,
  other: <Coins className="h-4 w-4" />,
};

const EMPTY_HOLDING_FORM = {
  name: '',
  type: 'mutual_fund' as InvestmentType,
  platform: '',
  unit: 'unit',
  quantity: 0,
  totalCost: 0,
  currentValue: 0,
  notes: '',
};

export const InvestmentsView: React.FC = () => {
  const { data: holdings, isLoading } = useInvestments(false);
  const { data: summary } = useInvestmentSummary();
  const { data: accounts } = useAccounts();
  const createMutation = useCreateInvestment();
  const updateMutation = useUpdateInvestment();
  const deleteMutation = useDeleteInvestment();
  const addTransactionMutation = useAddInvestmentTransaction();
  const addValuationMutation = useAddInvestmentValuation();

  const [holdingModalOpen, setHoldingModalOpen] = useState(false);
  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
  const [valuationModalOpen, setValuationModalOpen] = useState(false);
  const [selectedHolding, setSelectedHolding] = useState<InvestmentHolding | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InvestmentHolding | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  // Holding form
  const [form, setForm] = useState(EMPTY_HOLDING_FORM);

  // Transaction form
  const [txnType, setTxnType] = useState<'buy' | 'sell'>('buy');
  const [txnInputMode, setTxnInputMode] = useState<'unit' | 'amount'>('unit');
  const [txnDate, setTxnDate] = useState(new Date().toISOString().slice(0, 10));
  const [txnQuantity, setTxnQuantity] = useState<number>(1);
  const [txnAmount, setTxnAmount] = useState<number>(0);
  const [txnPrice, setTxnPrice] = useState<number>(0);
  const [txnFee, setTxnFee] = useState<number>(0);
  const [txnAccountId, setTxnAccountId] = useState('');
  const [txnNotes, setTxnNotes] = useState('');

  // Valuation form
  const [valuationValue, setValuationValue] = useState<number>(0);
  const [valuationPrice, setValuationPrice] = useState<number>(0);
  const [valuationDate, setValuationDate] = useState(new Date().toISOString().slice(0, 10));
  const [valuationNotes, setValuationNotes] = useState('');

  const hasHoldings = Boolean(holdings && holdings.length > 0);

  const allocationMax = useMemo(
    () => Math.max(1, ...(summary?.allocation.map((a) => a.percentage) ?? [1])),
    [summary],
  );

  const openCreateModal = () => {
    setSelectedHolding(null);
    setForm(EMPTY_HOLDING_FORM);
    setErrorMessage('');
    setHoldingModalOpen(true);
  };

  const openEditModal = (holding: InvestmentHolding) => {
    setSelectedHolding(holding);
    setForm({
      name: holding.name,
      type: holding.type,
      platform: holding.platform || '',
      unit: holding.unit,
      quantity: holding.quantity,
      totalCost: holding.totalCost,
      currentValue: holding.currentValue,
      notes: holding.notes || '',
    });
    setErrorMessage('');
    setHoldingModalOpen(true);
  };

  const openTransactionModal = (holding: InvestmentHolding, type: 'buy' | 'sell') => {
    setSelectedHolding(holding);
    setTxnType(type);
    setTxnDate(new Date().toISOString().slice(0, 10));
    setTxnInputMode('unit');
    setTxnQuantity(1);
    setTxnAmount(0);
    setTxnPrice(holding.currentPrice);
    setTxnFee(0);
    setTxnAccountId(accounts && accounts.length > 0 ? accounts[0].id : '');
    setTxnNotes(type === 'buy' ? `Beli ${holding.name}` : `Jual ${holding.name}`);
    setErrorMessage('');
    setTransactionModalOpen(true);
  };

  const handleValuationValueChange = (value: number) => {
    setValuationValue(value);
    if (selectedHolding && selectedHolding.quantity > 0 && value > 0) {
      setValuationPrice(Math.round((value / selectedHolding.quantity) * 10000) / 10000);
    }
  };

  const handleValuationPriceChange = (value: number) => {
    setValuationPrice(value);
    if (selectedHolding && selectedHolding.quantity > 0 && value > 0) {
      setValuationValue(Math.round(value * selectedHolding.quantity));
    }
  };

  const openValuationModal = (holding: InvestmentHolding) => {
    setSelectedHolding(holding);
    setValuationValue(holding.currentValue);
    setValuationPrice(holding.currentPrice);
    setValuationDate(new Date().toISOString().slice(0, 10));
    setValuationNotes('');
    setErrorMessage('');
    setValuationModalOpen(true);
  };

  const handleSubmitHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    try {
      if (selectedHolding) {
        await updateMutation.mutateAsync({
          id: selectedHolding.id,
          dto: {
            name: form.name,
            type: form.type,
            platform: form.platform || undefined,
            unit: form.unit || 'unit',
            notes: form.notes || undefined,
          },
        });
      } else {
        const dto: CreateInvestmentHoldingDTO = {
          name: form.name,
          type: form.type,
          platform: form.platform || undefined,
          unit: form.unit || 'unit',
          quantity: Number(form.quantity) || 0,
          totalCost: Number(form.totalCost) || 0,
          currentValue: Number(form.currentValue) || 0,
          notes: form.notes || undefined,
        };
        await createMutation.mutateAsync(dto);
      }
      setHoldingModalOpen(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menyimpan aset investasi.');
    }
  };

  const handleSubmitTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHolding) return;
    setErrorMessage('');

    const price = Number(txnPrice) || 0;
    const quantity =
      txnInputMode === 'amount'
        ? price > 0
          ? Math.round((Number(txnAmount) / price) * 100000000) / 100000000
          : 0
        : Number(txnQuantity);

    if (price <= 0) {
      setErrorMessage('Isi harga per unit terlebih dahulu.');
      return;
    }
    if (quantity <= 0) {
      setErrorMessage(
        txnInputMode === 'amount' ? 'Isi nominal rupiah terlebih dahulu.' : 'Isi jumlah unit terlebih dahulu.',
      );
      return;
    }

    try {
      const dto: CreateInvestmentTransactionDTO = {
        type: txnType,
        quantity,
        price,
        ...(txnInputMode === 'amount' ? { amount: Number(txnAmount) } : {}),
        fee: Number(txnFee) || 0,
        date: txnDate,
        accountId: txnAccountId || undefined,
        notes: txnNotes || undefined,
      };
      await addTransactionMutation.mutateAsync({ id: selectedHolding.id, dto });
      setTransactionModalOpen(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menyimpan transaksi investasi.');
    }
  };

  const handleSubmitValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHolding) return;
    setErrorMessage('');
    try {
      const dto: CreateInvestmentValuationDTO = {
        value: Number(valuationValue) || undefined,
        price: Number(valuationPrice) || undefined,
        date: valuationDate,
        notes: valuationNotes || undefined,
      };
      await addValuationMutation.mutateAsync({ id: selectedHolding.id, dto });
      setValuationModalOpen(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menyimpan nilai pasar.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setErrorMessage('');
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Gagal menghapus aset investasi.');
    }
  };

  const txnGross =
    txnInputMode === 'amount'
      ? Number(txnAmount) || 0
      : Math.round((Number(txnQuantity) || 0) * (Number(txnPrice) || 0));
  const txnCash = txnType === 'buy' ? txnGross + (Number(txnFee) || 0) : txnGross - (Number(txnFee) || 0);
  const computedUnits =
    txnInputMode === 'amount' && Number(txnPrice) > 0
      ? Number(txnAmount) / Number(txnPrice)
      : 0;

  if (isLoading) return <LoadingState rows={4} />;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Portofolio Investasi"
        description="Pantau nilai pasar, modal, dan keuntungan aset investasi Anda."
        action={
          <Button onClick={openCreateModal} size="sm" className="gap-1.5">
            <Plus className="h-4 w-4" />
            <span>Aset Baru</span>
          </Button>
        }
      />

      {errorMessage && !holdingModalOpen && !transactionModalOpen && !valuationModalOpen && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          {errorMessage}
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-zinc-400 font-semibold">Nilai Pasar</p>
          <MoneyDisplay amount={summary?.totalValue ?? 0} type="balance" className="text-lg sm:text-xl block mt-1" />
        </Card>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-zinc-400 font-semibold">Total Modal</p>
          <MoneyDisplay amount={summary?.totalCost ?? 0} className="text-lg sm:text-xl block mt-1" />
        </Card>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-zinc-400 font-semibold">Untung / Rugi</p>
          <MoneyDisplay
            amount={summary?.unrealizedPnl ?? 0}
            type={(summary?.unrealizedPnl ?? 0) >= 0 ? 'income' : 'expense'}
            className="text-lg sm:text-xl block mt-1"
          />
          <span className={`text-[11px] font-semibold ${(summary?.unrealizedPct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {(summary?.unrealizedPct ?? 0) >= 0 ? '+' : ''}{(summary?.unrealizedPct ?? 0).toFixed(1)}%
          </span>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wide text-zinc-400 font-semibold">Realisasi</p>
          <MoneyDisplay
            amount={summary?.realizedPnl ?? 0}
            type={(summary?.realizedPnl ?? 0) >= 0 ? 'income' : 'expense'}
            className="text-lg sm:text-xl block mt-1"
          />
          <span className="text-[11px] text-zinc-400">{summary?.holdingCount ?? 0} aset aktif</span>
        </Card>
      </div>

      {!hasHoldings ? (
        <EmptyState
          title="Belum Ada Aset Investasi"
          description="Tambahkan reksa dana, emas, saham, atau deposito untuk mulai memantau portofolio Anda."
          actionText="+ Tambah Aset Investasi"
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Holdings list */}
          <div className="lg:col-span-2 space-y-4">
            {holdings?.map((holding) => {
              const pnl = holding.currentValue - holding.totalCost;
              const pnlPct = holding.totalCost > 0 ? (pnl / holding.totalCost) * 100 : 0;
              const lastTxn = holding.transactions[0];

              return (
                <Card key={holding.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                        {TYPE_ICONS[holding.type]}
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="text-sm font-semibold truncate">{holding.name}</CardTitle>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <Badge variant="secondary" className="text-[10px]">
                            {TYPE_LABELS[holding.type]}
                          </Badge>
                          {holding.platform && (
                            <span className="text-[11px] text-zinc-400">{holding.platform}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => openEditModal(holding)}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        title="Ubah aset"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setDeleteTarget(holding)}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20"
                        title="Hapus aset"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-zinc-400">Nilai Pasar</p>
                      <MoneyDisplay amount={holding.currentValue} className="font-bold text-sm block mt-0.5" />
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-zinc-400">Modal</p>
                      <MoneyDisplay amount={holding.totalCost} className="font-semibold block mt-0.5" />
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-zinc-400">Untung / Rugi</p>
                      <MoneyDisplay
                        amount={pnl}
                        type={pnl >= 0 ? 'income' : 'expense'}
                        className="font-semibold block mt-0.5"
                      />
                      <span className={`text-[10px] ${pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {pnl >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-zinc-400">Kepemilikan</p>
                      <p className="font-semibold text-zinc-700 dark:text-zinc-300 mt-0.5">
                        {holding.quantity.toLocaleString('id-ID', { maximumFractionDigits: 8 })} {holding.unit}
                      </p>
                      <p className="text-[10px] text-zinc-400">
                        @ {formatPrice(holding.currentPrice)}
                      </p>
                    </div>
                  </div>

                  {lastTxn && (
                    <p className="mt-3 text-[11px] text-zinc-400">
                      Transaksi terakhir: {lastTxn.type === 'buy' ? 'Beli' : 'Jual'} {formatDate(lastTxn.date)}{' '}
                      • {formatCurrency(lastTxn.amount)}
                    </p>
                  )}

                  <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-xs h-8"
                      onClick={() => openTransactionModal(holding, 'buy')}
                    >
                      <ArrowDownCircle className="h-3.5 w-3.5 text-emerald-600" />
                      Beli
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-xs h-8"
                      onClick={() => openTransactionModal(holding, 'sell')}
                      disabled={holding.quantity <= 0}
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5 text-amber-600" />
                      Jual
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-xs h-8"
                      onClick={() => openValuationModal(holding)}
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-sky-600" />
                      Perbarui Nilai
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Allocation sidebar */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold">Alokasi Aset</CardTitle>
                <p className="text-xs text-zinc-500">Berdasarkan nilai pasar</p>
              </CardHeader>
              <CardContent className="space-y-3">
                {summary?.allocation.length ? (
                  summary.allocation.map((item) => (
                    <div key={item.type} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
                          {TYPE_ICONS[item.type]}
                          {TYPE_LABELS[item.type]}
                        </span>
                        <span className="text-zinc-500">{item.percentage.toFixed(1)}%</span>
                      </div>
                      <Progress value={(item.percentage / allocationMax) * 100} variant="success" className="h-2" />
                      <p className="text-[10px] text-zinc-400 text-right">{formatCurrency(item.value)}</p>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-zinc-400 text-center py-4">Belum ada alokasi.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold">Ringkasan</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Total P/L</span>
                  <MoneyDisplay
                    amount={summary?.totalPnl ?? 0}
                    type={(summary?.totalPnl ?? 0) >= 0 ? 'income' : 'expense'}
                    className="font-semibold"
                  />
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Jumlah transaksi</span>
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    {holdings?.reduce((n, h) => n + h.transactions.length, 0) ?? 0}
                  </span>
                </div>
                <p className="pt-2 text-[10px] leading-relaxed text-zinc-400">
                  Pembelian dan penjualan yang memilih rekening akan otomatis tercatat sebagai arus
                  kas investasi — tidak dihitung sebagai pengeluaran konsumsi.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Holding form modal */}
      <Dialog open={holdingModalOpen} onOpenChange={setHoldingModalOpen}>
        <DialogHeader>
          <DialogTitle>{selectedHolding ? 'Ubah Aset Investasi' : 'Aset Investasi Baru'}</DialogTitle>
          <DialogDescription>
            Tambahkan reksa dana, emas, saham, atau aset lain. Isi kepemilikan awal jika aset sudah ada.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitHolding} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Nama Aset *
            </label>
            <Input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Contoh: Reksa Dana Jago, Emas Antam"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Jenis Aset
              </label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as InvestmentType })}
                className="w-full h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 text-xs"
              >
                {Object.entries(TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Platform / Penerbit
              </label>
              <Input
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
                placeholder="Contoh: Jago, Bibit, Antam"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Satuan
              </label>
              <Input
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="unit / gram / lembar"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Jumlah Awal
              </label>
              <DecimalInput
                prefix=""
                maxDecimals={8}
                value={form.quantity || undefined}
                onChange={(v) => setForm({ ...form, quantity: v ?? 0 })}
                disabled={Boolean(selectedHolding)}
                placeholder="0"
              />
            </div>
          </div>

          {!selectedHolding && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Modal Awal (Rp)
                </label>
                <CurrencyInput
                  value={form.totalCost}
                  onChange={(v) => setForm({ ...form, totalCost: v ?? 0 })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Nilai Pasar Saat Ini (Rp)
                </label>
                <CurrencyInput
                  value={form.currentValue}
                  onChange={(v) => setForm({ ...form, currentValue: v ?? 0 })}
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Catatan
            </label>
            <Input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Opsional"
            />
          </div>

          {errorMessage && <p className="text-xs text-rose-600">{errorMessage}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setHoldingModalOpen(false)}>
              Batal
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={createMutation.isPending || updateMutation.isPending}
            >
              Simpan Aset
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Buy / Sell modal */}
      <Dialog open={transactionModalOpen} onOpenChange={setTransactionModalOpen}>
        <DialogHeader>
          <DialogTitle>
            {txnType === 'buy' ? 'Beli' : 'Jual'} {selectedHolding?.name}
          </DialogTitle>
          <DialogDescription>
            Catat transaksi investasi. Pilih rekening agar arus kas ikut tercatat.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitTransaction} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg">
            {(['buy', 'sell'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setTxnType(type)}
                className={`py-1.5 text-xs font-semibold rounded-md transition ${
                  txnType === type
                    ? type === 'buy'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-600 text-white'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {type === 'buy' ? 'Beli' : 'Jual'}
              </button>
            ))}
          </div>

          <div className="flex gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-xs">
            {([
              { key: 'unit', label: 'Berdasarkan Unit' },
              { key: 'amount', label: 'Berdasarkan Rupiah' },
            ] as const).map((mode) => (
              <button
                key={mode.key}
                type="button"
                onClick={() => setTxnInputMode(mode.key)}
                className={`flex-1 py-1.5 font-semibold rounded-md transition ${
                  txnInputMode === mode.key
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                {txnInputMode === 'amount'
                  ? 'Nominal (Rp) *'
                  : `Jumlah (${selectedHolding?.unit || 'unit'}) *`}
              </label>
              {txnInputMode === 'amount' ? (
                <CurrencyInput value={txnAmount} onChange={(v) => setTxnAmount(v ?? 0)} />
              ) : (
                <DecimalInput
                  prefix=""
                  maxDecimals={8}
                  value={txnQuantity || undefined}
                  onChange={(v) => setTxnQuantity(v ?? 0)}
                  required
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Harga per {selectedHolding?.unit || 'unit'} (Rp) *
              </label>
              <DecimalInput
                maxDecimals={4}
                value={txnPrice || undefined}
                onChange={(v) => setTxnPrice(v ?? 0)}
                required
                placeholder="Contoh: 2.181.374 atau 1.573,58"
              />
            </div>
          </div>

          {txnInputMode === 'amount' && computedUnits > 0 && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              Setara {computedUnits.toLocaleString('id-ID', { maximumFractionDigits: 8 })}{' '}
              {selectedHolding?.unit || 'unit'}.
            </p>
          )}

          <p className="text-[11px] text-zinc-400">
            Emas: harga per gram. Reksa dana: harga = NAV per unit. Isi nominal rupiah bila tidak
            ingin menghitung unit sendiri.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Biaya / Fee (Rp)
              </label>
              <CurrencyInput value={txnFee} onChange={(v) => setTxnFee(v ?? 0)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Tanggal
              </label>
              <Input type="date" value={txnDate} onChange={(e) => setTxnDate(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Rekening Sumber / Tujuan
            </label>
            <select
              value={txnAccountId}
              onChange={(e) => setTxnAccountId(e.target.value)}
              className="w-full h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 text-xs"
            >
              <option value="">Tidak mencatat arus kas</option>
              {accounts?.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Catatan
            </label>
            <Input value={txnNotes} onChange={(e) => setTxnNotes(e.target.value)} />
          </div>

          <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/60 p-3 text-xs flex items-center justify-between">
            <span className="text-zinc-500">Total {txnType === 'buy' ? 'keluar' : 'masuk'}</span>
            <MoneyDisplay
              amount={txnCash}
              type={txnType === 'buy' ? 'expense' : 'income'}
              forceShow
              className="font-bold"
            />
          </div>

          {errorMessage && <p className="text-xs text-rose-600">{errorMessage}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setTransactionModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" size="sm" isLoading={addTransactionMutation.isPending}>
              Simpan Transaksi
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Valuation modal */}
      <Dialog open={valuationModalOpen} onOpenChange={setValuationModalOpen}>
        <DialogHeader>
          <DialogTitle>Perbarui Nilai Pasar</DialogTitle>
          <DialogDescription>
            Sesuaikan nilai aset dengan harga pasar saat ini. Tidak dihitung sebagai pengeluaran.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitValuation} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Nilai Pasar Total (Rp) *
            </label>
            <CurrencyInput value={valuationValue} onChange={(v) => handleValuationValueChange(v ?? 0)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Harga per {selectedHolding?.unit || 'unit'}
              </label>
              <DecimalInput
                maxDecimals={4}
                value={valuationPrice || undefined}
                onChange={(v) => handleValuationPriceChange(v ?? 0)}
                placeholder="Contoh: 2.181.374 atau 1.573,58"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Tanggal
              </label>
              <Input
                type="date"
                value={valuationDate}
                onChange={(e) => setValuationDate(e.target.value)}
              />
            </div>
          </div>
          <p className="text-[11px] text-zinc-400">
            Isi salah satu: total nilai pasar atau harga per unit. Untuk reksa dana, harga = NAV
            per unit. Nilai lainnya dihitung otomatis dari kepemilikan saat ini.
          </p>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Catatan
            </label>
            <Input
              value={valuationNotes}
              onChange={(e) => setValuationNotes(e.target.value)}
              placeholder="Contoh: harga jual emas hari ini / NAV terbaru"
            />
          </div>

          {errorMessage && <p className="text-xs text-rose-600">{errorMessage}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setValuationModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" size="sm" isLoading={addValuationMutation.isPending}>
              Simpan Nilai
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Hapus Aset Investasi?"
        description={`Hapus "${deleteTarget?.name}" beserta riwayat transaksi investasinya? Arus kas yang sudah tercatat di rekening tidak ikut terhapus.`}
        confirmText="Hapus Aset"
        isLoading={deleteMutation.isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
};
