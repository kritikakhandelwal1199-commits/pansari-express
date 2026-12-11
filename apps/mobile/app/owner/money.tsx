/** Owner · money on the phone: this month's profit, quick expense entry, what you owe suppliers. */
import * as React from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { EXPENSE_CATEGORIES, EXPENSE_LABEL, PAY_METHOD_LABEL, PAY_METHODS, type ExpenseCategory, type SupplierPayMethod } from '@pansari/shared';
import type { SupplierRow } from '@pansari/client';
import { Text } from '@/components/text';
import { Sheet, toPaise } from '@/components/role';
import { Button, Card, ErrorText, Field, rs } from '@/components/ui';
import { errMsg, useData, useResource } from '@/lib/data';

const IST = 330 * 60_000;
const monthStart = () => {
  const d = new Date(Date.now() + IST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST;
};

function Chips<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} className={`rounded-full px-3 py-1.5 ${o.value === value ? 'bg-kum' : 'border border-line bg-surface'}`}>
          <Text className={`text-[13px] font-semibold ${o.value === value ? 'text-white' : 'text-ink'}`}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function OwnerMoney() {
  const { client } = useData();
  const from = monthStart();
  const pnl = useResource(() => client.profitAndLoss({ fromMs: from, toMs: Date.now() }), [client]);
  const sups = useResource(() => client.listSuppliers(), [client]);
  const exps = useResource(() => client.listExpenses({ fromMs: from, toMs: Date.now() }), [client]);
  const [sheet, setSheet] = React.useState<'expense' | SupplierRow | null>(null);
  const [amount, setAmount] = React.useState('');
  const [cat, setCat] = React.useState<ExpenseCategory>('OTHER');
  const [method, setMethod] = React.useState<SupplierPayMethod>('CASH');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const reload = () => (pnl.reload(), sups.reload(), exps.reload());
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const paise = toPaise(amount) ?? -1;
      if (sheet === 'expense') await client.saveExpense({ category: cat, amount: paise, dateMs: Date.now(), note, paidBy: method });
      else if (sheet) await client.paySupplier({ supplierId: sheet.supplierId, amount: paise, method, reference: note });
      setSheet(null);
      setAmount('');
      setNote('');
      reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const p = pnl.data;
  const owed = (sups.data ?? []).reduce((a, s) => a + Math.max(0, s.balance), 0);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={pnl.loading} onRefresh={reload} />}>
      {pnl.error ? <ErrorText>{pnl.error}</ErrorText> : null}
      {p ? (
        <Card className="gap-2">
          <Text className="text-[16px] font-bold text-ink">This month</Text>
          {[
            ['Net sales', p.netSales],
            ['Cost of goods sold', -p.cogs],
            ['Gross profit', p.grossProfit],
            ['Expenses', -p.expenses],
          ].map(([l, v]) => (
            <View key={l as string} className="flex-row justify-between">
              <Text className="text-ink">{l as string}</Text>
              <Text className="text-ink">{(v as number) < 0 ? `− ${rs(-(v as number))}` : rs(v as number)}</Text>
            </View>
          ))}
          <View className="flex-row justify-between border-t border-line pt-2">
            <Text className="text-lg font-extrabold text-ink">Net profit</Text>
            <Text className={`text-lg font-extrabold ${p.netProfit < 0 ? 'text-danger' : 'text-leaf'}`}>{rs(p.netProfit)}</Text>
          </View>
          <Text className="text-xs text-muted">Before GST · {p.netMarginPct}% of sales · full report and Excel / Tally files on the web portal</Text>
        </Card>
      ) : null}
      <Button title="Add expense" onPress={() => (setErr(null), setMethod('CASH'), setSheet('expense'))} />
      {exps.data?.slice(0, 5).map((e) => (
        <View key={e.expenseId} className="flex-row justify-between border-b border-line pb-1.5">
          <Text className="flex-1 text-sm text-ink">{EXPENSE_LABEL[e.category]}{e.note ? ` · ${e.note}` : ''}</Text>
          <Text className="text-sm font-bold text-ink">{rs(e.amount)}</Text>
        </View>
      ))}
      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">You owe suppliers · {rs(owed)}</Text>
        {(sups.data ?? []).filter((s) => s.balance > 0).map((s) => (
          <View key={s.supplierId} className="flex-row items-center justify-between gap-2 border-t border-line pt-2">
            <View className="flex-1">
              <Text className="font-bold text-ink">{s.name}</Text>
              <Text className="text-sm text-kum">{rs(s.balance)}</Text>
            </View>
            <Button variant="outline" title="Pay" onPress={() => (setErr(null), setMethod('UPI'), setSheet(s))} />
          </View>
        ))}
        {sups.data && !sups.data.some((s) => s.balance > 0) ? <Text className="text-sm text-muted">Nothing due. Purchase orders are made on the web portal.</Text> : null}
      </Card>
      <Sheet open={!!sheet} title={sheet === 'expense' ? 'Add expense' : sheet ? `Pay ${sheet.name}` : ''} onClose={() => setSheet(null)}>
        <View className="gap-3">
          {sheet === 'expense' ? <Chips value={cat} onChange={setCat} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_LABEL[c] }))} /> : null}
          <Field label="Amount ₹" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <Chips value={method} onChange={setMethod} options={PAY_METHODS.map((m) => ({ value: m, label: PAY_METHOD_LABEL[m] }))} />
          <Field label={sheet === 'expense' ? 'Note' : 'UTR / cheque no. (optional)'} value={note} onChangeText={setNote} maxLength={120} />
          {err ? <ErrorText>{err}</ErrorText> : null}
          <Button title="Save" busy={busy} onPress={save} />
        </View>
      </Sheet>
    </ScrollView>
  );
}
