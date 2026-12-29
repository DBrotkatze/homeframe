/**
 * Allowance wallets (#136), on the Chores page: per child, off until a parent
 * makes one. A wallet is a record of what a child is owed (points traded for
 * money at the parent's rate, an allowance that lands by itself, adjustments
 * with a note) and of when it was handed over. It moves no money and talks to
 * no bank or payment service, and the section says so.
 *
 * Allowance money (#346, an opt-in beta feature switched here): a savings
 * goal per wallet, a payout of part of what is owed in cash or by a
 * transfer, and (on the chore form) chores that pay a set amount.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import { ApiError } from '../../api';
import { api } from '../../api';
import { choresApi, type ChoreMember, type ChoreOptions, type PayoutMethod, type Wallet, type WalletLedger } from '../../api/chores';
import { BetaNote } from '../features/BetaBadge';
import { featureById, refreshFeatures, useFeatures } from '../features/useFeatures';
import { RowMenu } from '../RowMenu';
import { Section } from '../Shell';
import { Button, Check, Chip, Empty, EmptyState, Field, FIELD_FLOW, Input, RowForm, Select, Status, Table } from '../ui/ad';
import { isolate } from '../../../src/core/format.js';
import { formatLocale, t } from '../../../src/core/i18n.js';
import { formatMoney, fromMinor, toMinor } from '../../../src/core/money.js';

type Feedback = { tone: 'ok' | 'error' | 'busy'; message: string } | null;
type Doing = { kind: 'edit' | 'payout' | 'adjust' | 'trade'; person: string | null } | null;

/** The feature this section switches (features/registry.yaml). */
export const MONEY_FEATURE = 'allowance_money';

/** "Bike · $20.00", "$20.00", or a dash for no goal. */
export function goalWords(wallet: Wallet, currency: string): string {
  if (!wallet.goal_amount) return '—';
  const name = wallet.goal_name?.trim() ?? '';
  return t('admin.chores.wallet.goal.words', { has: name ? 'yes' : 'no', name: isolate(name), amount: formatMoney(wallet.goal_amount, currency) });
}

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

/** Where Intl cannot list its currencies (older browsers): the common ones. */
const COMMON_CURRENCIES = ['AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP', 'HKD', 'INR', 'JPY',
  'KRW', 'MXN', 'NOK', 'NZD', 'PLN', 'SAR', 'SEK', 'SGD', 'TRY', 'USD', 'ZAR'];

/** "US Dollar (USD)", in the admin's language; the code alone where it has no name. */
export function currencyName(code: string): string {
  try {
    const name = new Intl.DisplayNames([formatLocale()], { type: 'currency' }).of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

/** Every currency the browser knows, by name, with `keep` (the saved one) always there. */
export function currencyChoices(keep: string | null): { code: string; name: string }[] {
  let codes: string[] = COMMON_CURRENCIES;
  try {
    const listed = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('currency');
    if (listed?.length) codes = listed;
  } catch { /* the common ones */ }
  const all = new Set(codes);
  if (keep) all.add(keep);
  return [...all].map((code) => ({ code, name: currencyName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, formatLocale()));
}

/** "Saturday", in the admin's language (1 January 2024 was a Monday). */
function weekday(day: number): string {
  return new Date(2024, 0, 1 + day).toLocaleDateString(formatLocale(), { weekday: 'long' });
}

/** "$5.00 every Saturday, if 50% of chores were done", or a dash for none. */
export function allowanceWords(wallet: Wallet, currency: string): string {
  if (!wallet.allowance) return '—';
  return t('admin.chores.wallet.allowance.words', {
    amount: formatMoney(wallet.allowance, currency), every: wallet.every,
    day: wallet.every === 'weekly' ? weekday(wallet.day) : wallet.day, share: wallet.needs_share,
  });
}

function WalletForm({ initial, isNew, people, currency, money, onSave, onCancel }: {
  initial: Wallet; isNew: boolean; people: ChoreMember[]; currency: string; money: boolean;
  onSave: (wallet: Wallet) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [rate, setRate] = useState(fromMinor(initial.point_value, currency));
  const [amount, setAmount] = useState(fromMinor(initial.allowance, currency));
  const [goal, setGoal] = useState(fromMinor(initial.goal_amount ?? 0, currency));
  const pointValue = toMinor(rate || '0', currency);
  const allowance = toMinor(amount || '0', currency);
  const goalAmount = toMinor(goal || '0', currency);
  const ok = Boolean(draft.person) && pointValue !== null && pointValue >= 0 && allowance !== null && allowance >= 0
    && (!money || (goalAmount !== null && goalAmount >= 0));
  const bad = t('admin.chores.wallet.money.bad');
  return (
    <RowForm title={isNew ? t('admin.chores.wallet.form.new') : t('admin.chores.wallet.form', { name: isolate(people.find((p) => p.id === draft.person)?.name ?? draft.person) })}
      hint={t('admin.chores.wallet.form.hint')}>
      <div className={FIELD_FLOW}>
        {isNew && (
          <Field label={t('admin.chores.wallet.person')}>
            <Select value={draft.person} onChange={(event) => setDraft({ ...draft, person: event.target.value })}>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label={t('admin.chores.wallet.rate', { currency })} hint={t('admin.chores.wallet.rate.hint')} error={pointValue === null || pointValue < 0 ? bad : undefined}>
          <Input inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
        </Field>
      </div>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.wallet.allowance', { currency })} hint={t('admin.chores.wallet.allowance.hint')} error={allowance === null || allowance < 0 ? bad : undefined}>
          <Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        <Field label={t('admin.chores.wallet.every')}>
          <Select value={draft.every} onChange={(event) => {
            const every = event.target.value as Wallet['every'];
            setDraft({ ...draft, every, day: every === 'weekly' ? 5 : 1 });
          }}>
            <option value="weekly">{t('admin.chores.wallet.every.option', { every: 'weekly' })}</option>
            <option value="monthly">{t('admin.chores.wallet.every.option', { every: 'monthly' })}</option>
          </Select>
        </Field>
        <Field label={t('admin.chores.wallet.day', { every: draft.every })}>
          <Select value={String(draft.day)} onChange={(event) => setDraft({ ...draft, day: Number(event.target.value) })}>
            {(draft.every === 'weekly' ? DAYS : MONTH_DAYS).map((day) => (
              <option key={day} value={day}>{draft.every === 'weekly' ? weekday(day) : day}</option>
            ))}
          </Select>
        </Field>
        <Field label={t('admin.chores.wallet.share')} hint={t('admin.chores.wallet.share.hint')}>
          <Input type="number" inputMode="numeric" min={0} max={100} value={draft.needs_share}
            onChange={(event) => setDraft({ ...draft, needs_share: Math.min(100, Math.max(0, Math.round(Number(event.target.value) || 0))) })} />
        </Field>
      </div>
      {money && (
        <div className={FIELD_FLOW}>
          <Field label={t('admin.chores.wallet.goal.name')}>
            <Input value={draft.goal_name ?? ''} maxLength={40} placeholder={t('admin.chores.wallet.goal.name.placeholder')}
              onChange={(event) => setDraft({ ...draft, goal_name: event.target.value })} />
          </Field>
          <Field label={t('admin.chores.wallet.goal.amount', { currency })} hint={t('admin.chores.wallet.goal.amount.hint')}
            error={goalAmount === null || goalAmount < 0 ? bad : undefined}>
            <Input inputMode="decimal" value={goal} onChange={(event) => setGoal(event.target.value)} />
          </Field>
        </div>
      )}
      <div className="flex flex-wrap gap-xs">
        <Button variant="primary" disabled={!ok} onClick={() => onSave({
          ...draft, point_value: pointValue ?? 0, allowance: allowance ?? 0,
          ...(money ? { goal_name: (draft.goal_name ?? '').trim(), goal_amount: goalAmount ?? 0 } : {}),
        })}>{t('admin.chores.house.action.save')}</Button>
        <Button variant="quiet" onClick={onCancel}>{t('admin.chores.house.action.cancel')}</Button>
      </div>
    </RowForm>
  );
}

/** Paid out, an adjustment, or points traded: one small form each, under the table. */
function WalletAction({ kind, name, owed, points, wallet, currency, money, onDone, onCancel }: {
  kind: 'payout' | 'adjust' | 'trade'; name: string; owed: number; points: number; wallet: Wallet | undefined; currency: string;
  /** Allowance money (#346): a payout may be part of what is owed, in cash or by a transfer. */
  money: boolean;
  onDone: (value: number, note: string, method: PayoutMethod) => void; onCancel: () => void;
}) {
  const [value, setValue] = useState(kind === 'payout' ? fromMinor(owed, currency) : '');
  const [note, setNote] = useState('');
  const [method, setMethod] = useState<PayoutMethod>('cash');
  const amount = kind === 'adjust' || (kind === 'payout' && money) ? toMinor(value, currency) : null;
  const traded = kind === 'trade' ? Math.round(Number(value)) : 0;
  const paidOk = !money || (amount !== null && amount >= 1 && amount <= owed);
  const ok = kind === 'payout' ? owed > 0 && paidOk
    : kind === 'adjust' ? Boolean(amount) && note.trim().length > 0
      : traded >= 1 && traded <= points;
  const who = isolate(name);
  return (
    <RowForm title={t('admin.chores.wallet.action.title', { kind, name: who, amount: formatMoney(owed, currency) })}
      hint={t('admin.chores.wallet.action.hint', { kind })}>
      <div className="flex flex-wrap items-end gap-sm">
        {kind === 'adjust' && (
          <Field label={t('admin.chores.wallet.adjust.amount', { currency })} hint={t('admin.chores.wallet.adjust.amount.hint')}>
            <Input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
          </Field>
        )}
        {kind === 'payout' && money && (
          <>
            <Field label={t('admin.chores.wallet.payout.amount', { currency })} hint={t('admin.chores.wallet.payout.amount.hint')}
              error={paidOk ? undefined : t('admin.chores.wallet.payout.bad', { amount: formatMoney(owed, currency) })}>
              <Input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
            </Field>
            <Field label={t('admin.chores.wallet.payout.method')}>
              <Select value={method} onChange={(event) => setMethod(event.target.value as PayoutMethod)}>
                <option value="cash">{t('admin.chores.wallet.method.cash')}</option>
                <option value="transfer">{t('admin.chores.wallet.method.transfer')}</option>
              </Select>
            </Field>
          </>
        )}
        {kind === 'trade' && (
          <Field label={t('admin.chores.wallet.trade.points')}
            hint={t('admin.chores.wallet.trade.hint', { points, worth: formatMoney((traded > 0 ? traded : 0) * (wallet?.point_value ?? 0), currency) })}>
            <Input type="number" inputMode="numeric" min={1} max={points} value={value} onChange={(event) => setValue(event.target.value)} />
          </Field>
        )}
        {kind !== 'trade' && (
          <Field label={t('admin.chores.wallet.note', { kind })}>
            <Input value={note} maxLength={80} onChange={(event) => setNote(event.target.value)} />
          </Field>
        )}
        <Button variant="primary" disabled={!ok} onClick={() => onDone(kind === 'trade' ? traded : amount ?? 0, note.trim(), method)}>
          {t('admin.chores.wallet.action.do', { kind })}
        </Button>
        <Button variant="quiet" onClick={onCancel}>{t('admin.chores.house.action.cancel')}</Button>
      </div>
    </RowForm>
  );
}

export function Wallets({ people, wallets, currencyChoice, onWalls, version, onChanged, setOption, moneyOn = false }: {
  people: ChoreMember[]; wallets: Wallet[]; currencyChoice: string | null; onWalls: boolean;
  /** Allowance money (#346) is switched on (the setup's `money.on`). */
  moneyOn?: boolean;
  /** Changes when the page reloads its setup, so the ledger is read again with it. */
  version: number;
  onChanged: () => Promise<void>; setOption: (options: ChoreOptions) => Promise<boolean>;
}) {
  const [book, setBook] = useState(null as WalletLedger | null);
  const [doing, setDoing] = useState(null as Doing);
  const [status, setStatus] = useState(null as Feedback);
  const [code, setCode] = useState(currencyChoice ?? '');
  const choices = useMemo(() => currencyChoices(currencyChoice), [currencyChoice]);
  // Its beta note, as the Features page says it.
  const moneyInfo = featureById(useFeatures(), MONEY_FEATURE);

  const read = useCallback(async () => {
    try {
      setBook(await choresApi.walletLedger());
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    }
  }, []);
  useEffect(() => {
    void read();
  }, [read, version]);
  useEffect(() => setCode(currencyChoice ?? ''), [currencyChoice]);

  const currency = book?.currency ?? 'USD';
  const owed = (person: string) => book?.owed[person] ?? 0;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const without = people.filter((p) => !wallets.some((w) => w.person === p.id));
  const editing = doing?.kind === 'edit'
    ? wallets.find((w) => w.person === doing.person)
      ?? { person: without.find((p) => p.kid)?.id ?? without[0]?.id ?? '', active: true, point_value: 0, allowance: 0, every: 'weekly' as const, day: 5, needs_share: 0 }
    : null;
  const acting = doing && doing.kind !== 'edit' && doing.person ? { kind: doing.kind, person: doing.person } : null;

  async function run(action: () => Promise<unknown>, message: string) {
    try {
      await action();
      setDoing(null);
      setStatus({ tone: 'ok', message });
      await onChanged();
      await read();
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    }
  }

  const act = (kind: 'payout' | 'adjust' | 'trade', person: string, value: number, note: string, method: PayoutMethod) => {
    const name = isolate(nameOf(person));
    if (kind === 'payout' && moneyOn) {
      // All of it is sent as "all", so what lands since the form opened is not left behind by a rounding.
      const part = value === owed(person) ? null : value;
      return run(() => choresApi.walletPayout(person, note, part, method), t('admin.chores.wallet.saved.payout', { name, amount: formatMoney(value, currency) }));
    }
    if (kind === 'payout') return run(() => choresApi.walletPayout(person, note), t('admin.chores.wallet.saved.payout', { name, amount: formatMoney(owed(person), currency) }));
    if (kind === 'adjust') return run(() => choresApi.walletAdjust(person, value, note), t('admin.chores.wallet.saved.adjust', { name, amount: formatMoney(value, currency) }));
    return run(() => choresApi.walletConvert(person, value), t('admin.chores.wallet.saved.trade', { name, points: value }));
  };

  const switchMoney = async (on: boolean) => {
    try {
      await api.switchFeature(MONEY_FEATURE, on);
      void refreshFeatures();
      setStatus({ tone: 'ok', message: t('admin.chores.money.saved', { on: on ? 'yes' : 'no' }) });
      await onChanged();
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    }
  };

  const add = without.length > 0 ? <Button onClick={() => setDoing({ kind: 'edit', person: null })}>{t('admin.chores.wallet.add')}</Button> : undefined;
  return (
    <Section id="chores-wallets" title={t('admin.chores.wallet.title')} hint={t('admin.chores.wallet.hint')} actions={add}>
      {wallets.length === 0 ? (
        <EmptyState title={t('admin.chores.wallet.empty.title')}
          action={without.length > 0 ? <Button variant="primary" onClick={() => setDoing({ kind: 'edit', person: null })}>{t('admin.chores.wallet.add')}</Button> : undefined}>
          {t('admin.chores.wallet.empty')}
        </EmptyState>
      ) : (
        <Table>
          <thead><tr>
            <th scope="col">{t('admin.chores.wallet.col.person')}</th><th scope="col" className="hda-num">{t('admin.chores.wallet.col.owed')}</th>
            <th scope="col">{t('admin.chores.wallet.col.rate')}</th><th scope="col">{t('admin.chores.wallet.col.allowance')}</th>
            {moneyOn && <th scope="col">{t('admin.chores.wallet.col.goal')}</th>}
            <th scope="col"><span className="hda-sr-only">{t('admin.chores.house.col.actions')}</span></th>
          </tr></thead>
          <tbody>
            {wallets.map((w) => (
              <tr key={w.person}>
                <td><span className="hda-table__name" dir="auto">{nameOf(w.person)}</span> {!w.active && <Chip tone="idle">{t('admin.chores.wallet.paused')}</Chip>}</td>
                <td className="hda-num">{formatMoney(owed(w.person), currency)}</td>
                <td>{w.point_value ? t('admin.chores.wallet.rate.words', { amount: formatMoney(w.point_value, currency) }) : '—'}</td>
                <td>{allowanceWords(w, currency)}</td>
                {moneyOn && <td dir="auto">{goalWords(w, currency)}</td>}
                <td><div className="hda-table__actions">
                  <Button size="tiny" disabled={owed(w.person) <= 0} onClick={() => setDoing({ kind: 'payout', person: w.person })}>{t('admin.chores.wallet.payout')}</Button>
                  <Button size="tiny" onClick={() => setDoing({ kind: 'edit', person: w.person })}>{t('admin.chores.house.action.edit')}</Button>
                  <RowMenu name={nameOf(w.person)} actions={[
                    { label: t('admin.chores.wallet.trade'), disabled: !w.point_value || !w.active, onSelect: () => setDoing({ kind: 'trade', person: w.person }) },
                    { label: t('admin.chores.wallet.adjust'), onSelect: () => setDoing({ kind: 'adjust', person: w.person }) },
                    { label: w.active ? t('admin.chores.house.action.pause') : t('admin.chores.house.action.resume'),
                      onSelect: () => void run(() => choresApi.saveWallet({ ...w, active: !w.active }), t('admin.chores.wallet.saved', { name: isolate(nameOf(w.person)) })) },
                    { label: t('admin.chores.wallet.remove'), danger: true,
                      onSelect: () => void run(() => choresApi.deleteWallet(w.person), t('admin.chores.wallet.removed', { name: isolate(nameOf(w.person)) })) },
                  ]} />
                </div></td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && (
        <WalletForm key={`${doing?.person ?? 'new'}:${currency}`} initial={editing} isNew={!doing?.person} people={doing?.person ? people : without} currency={currency} money={moneyOn}
          onSave={(wallet) => void run(() => choresApi.saveWallet(wallet), t('admin.chores.wallet.saved', { name: isolate(nameOf(wallet.person)) }))}
          onCancel={() => setDoing(null)} />
      )}
      {acting && (
        <WalletAction key={`${acting.kind}:${acting.person}`} kind={acting.kind} name={nameOf(acting.person)} owed={owed(acting.person)}
          points={people.find((p) => p.id === acting.person)?.points ?? 0} wallet={wallets.find((w) => w.person === acting.person)} currency={currency} money={moneyOn}
          onDone={(value, note, method) => void act(acting.kind, acting.person, value, note, method)} onCancel={() => setDoing(null)} />
      )}
      {wallets.length > 0 && (
        <div className="flex flex-wrap items-end gap-sm">
          <Field label={t('admin.chores.wallet.currency')} hint={t('admin.chores.wallet.currency.hint')}>
            <Select value={code} onChange={(event) => setCode(event.target.value)}>
              <option value="">{t('admin.chores.wallet.currency.house', { currency: currencyName(book?.house_currency ?? currency) })}</option>
              {choices.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </Select>
          </Field>
          <Button disabled={code === (currencyChoice ?? '')}
            onClick={() => void setOption({ currency: code }).then((saved) => { if (saved) void read(); })}>{t('admin.chores.wallet.currency.save')}</Button>
        </div>
      )}
      {wallets.length > 0 && (
        <Field label={t('admin.chores.wallet.walls.title')} as="div" hint={t('admin.chores.wallet.walls.hint')}>
          <Check label={t('admin.chores.wallet.walls.label')} checked={onWalls} onChange={(event) => void setOption({ wallets_on_walls: event.target.checked })} />
        </Field>
      )}
      {wallets.length > 0 && (
        <Field label={t('admin.chores.money.title')} as="div" hint={t('admin.chores.money.hint')}>
          <Check label={t('admin.chores.money.label')} checked={moneyOn} onChange={(event) => void switchMoney(event.target.checked)} />
          {moneyInfo && <BetaNote feature={moneyInfo} />}
        </Field>
      )}
      {(book?.entries.length ?? 0) > 0 && (
        <Table>
          <thead><tr>
            <th scope="col">{t('admin.chores.wallet.ledger.when')}</th><th scope="col">{t('admin.chores.wallet.col.person')}</th>
            <th scope="col">{t('admin.chores.wallet.ledger.what')}</th><th scope="col" className="hda-num">{t('admin.chores.wallet.ledger.amount')}</th>
          </tr></thead>
          <tbody>
            {book!.entries.map((e) => (
              <tr key={e.id}>
                <td>{new Date(e.at).toLocaleDateString(formatLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                <td dir="auto">{nameOf(e.person)}</td>
                <td dir="auto">{t('admin.chores.wallet.ledger.kind', { kind: e.kind })}{e.method ? ` · ${t(e.method === 'transfer' ? 'admin.chores.wallet.method.transfer' : 'admin.chores.wallet.method.cash')}` : ''}{e.note ? ` · ${isolate(e.note)}` : ''}</td>
                <td className="hda-num">{formatMoney(e.amount, currency)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {wallets.length > 0 && (book?.entries.length ?? 0) === 0 && <Empty nothingToDo>{t('admin.chores.wallet.ledger.empty')}</Empty>}
      <Status status={status} />
    </Section>
  );
}
