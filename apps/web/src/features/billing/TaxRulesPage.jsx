import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { productInfo } from '@/app/access';
import {
  Badge,
  Button,
  Card,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '@/components/ui';
import { CATEGORY, TAX_RULE_STATUS, billingApi } from './billing-api';

/**
 * Tax rules (HMS P3): the GST rate per kind of charge, as effective-dated data with a source.
 * Billing staff read them; only an owner or admin (tax_rules.manage) drafts, approves or ends one.
 * No rate is built into the software.
 */
export function TaxRulesPage() {
  const auth = useAuth();
  const writable = productInfo(auth, 'SUNTEK_OPS')?.writable !== false;
  const canManage = auth.can('tax_rules.manage') && writable;
  const rules = useQuery({ queryKey: ['billing', 'tax-rules'], queryFn: billingApi.taxRules });
  return (
    <>
      <PageHeader
        title="Tax rules"
        description="The GST rate used for each type of charge, from a date. Each bill line keeps the rate it was billed at."
        actions={
          <Link
            to="/billing"
            className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:underline"
          >
            Back to billing
          </Link>
        }
      />
      <Card title="Rules">
        {rules.isPending && <Spinner />}
        <ErrorMessage error={rules.error} />
        {rules.data?.data.length === 0 && (
          <p className="text-sm text-ink-500">
            No tax rules yet. Charges cannot be billed until an owner or admin adds them.
          </p>
        )}
        {rules.data?.data.length > 0 && (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase text-ink-500">
              <tr>
                <th className="py-2 pr-3">Charge type</th>
                <th className="py-2 pr-3 text-right">GST</th>
                <th className="py-2 pr-3">From</th>
                <th className="py-2 pr-3">Until</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2 pr-3">Status</th>
                {canManage && <th className="py-2 pr-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rules.data.data.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 font-medium">{CATEGORY[r.category] ?? r.category}</td>
                  <td className="py-2 pr-3 text-right">{r.ratePercent} %</td>
                  <td className="py-2 pr-3">{r.effectiveFrom}</td>
                  <td className="py-2 pr-3">{r.effectiveTo ?? 'No end date'}</td>
                  <td className="max-w-xs py-2 pr-3 text-xs text-ink-600">{r.sourceReference}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={TAX_RULE_STATUS[r.approvalStatus]?.tone}>
                      {TAX_RULE_STATUS[r.approvalStatus]?.label ?? r.approvalStatus}
                    </Badge>
                  </td>
                  {canManage && (
                    <td className="py-2 pr-3">
                      <RuleActions rule={r} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {canManage && (
        <div className="mt-6">
          <NewRuleForm />
        </div>
      )}
    </>
  );
}

const useRefresh = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['billing', 'tax-rules'] });
};

function RuleActions({ rule }) {
  const refresh = useRefresh();
  const [endOn, setEndOn] = useState('');
  const approve = useMutation({
    mutationFn: () => billingApi.approveTaxRule(rule.id),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => billingApi.deleteTaxRule(rule.id),
    onSuccess: refresh,
  });
  const end = useMutation({
    mutationFn: () => billingApi.endTaxRule(rule.id, endOn),
    onSuccess: refresh,
  });
  const error = approve.error ?? remove.error ?? end.error;
  return (
    <div className="space-y-2">
      <ErrorMessage error={error} />
      {rule.approvalStatus === 'draft' && (
        <span className="flex flex-wrap gap-2">
          <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate()}>
            Approve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete draft
          </Button>
        </span>
      )}
      {rule.approvalStatus === 'approved' && !rule.effectiveTo && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            end.mutate();
          }}
        >
          <Input
            type="date"
            aria-label={`Last day of ${CATEGORY[rule.category] ?? rule.category} ${rule.ratePercent} %`}
            className="w-40"
            required
            value={endOn}
            onChange={(e) => setEndOn(e.target.value)}
          />
          <Button size="sm" variant="secondary" type="submit" disabled={end.isPending}>
            End rule
          </Button>
        </form>
      )}
    </div>
  );
}

function NewRuleForm() {
  const refresh = useRefresh();
  const empty = {
    category: 'pharmacy',
    ratePercent: '',
    effectiveFrom: '',
    effectiveTo: '',
    sourceReference: '',
  };
  const [rule, setRule] = useState(empty);
  const save = useMutation({
    mutationFn: () =>
      billingApi.addTaxRule({
        category: rule.category,
        ratePercent: rule.ratePercent.trim(),
        effectiveFrom: rule.effectiveFrom,
        effectiveTo: rule.effectiveTo || null,
        sourceReference: rule.sourceReference.trim(),
      }),
    onSuccess: () => {
      refresh();
      setRule(empty);
    },
  });
  const set = (field) => (e) => setRule({ ...rule, [field]: e.target.value });
  return (
    <Card title="Add a tax rule (draft)">
      <ErrorMessage error={save.error} />
      <p className="mb-3 text-sm text-ink-600">
        Enter the rate your tax adviser confirmed and where it comes from. A draft is not used until
        it is approved; an approved rule never changes (end it and add a new one).
      </p>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Charge type" htmlFor="rule-category">
          <Select id="rule-category" value={rule.category} onChange={set('category')}>
            {Object.entries(CATEGORY).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="GST rate (%)" htmlFor="rule-rate">
          <Input
            id="rule-rate"
            inputMode="decimal"
            required
            pattern="\d{1,3}(\.\d{1,2})?"
            value={rule.ratePercent}
            onChange={set('ratePercent')}
          />
        </Field>
        <Field label="From" htmlFor="rule-from">
          <Input
            id="rule-from"
            type="date"
            required
            value={rule.effectiveFrom}
            onChange={set('effectiveFrom')}
          />
        </Field>
        <Field label="Until (optional)" htmlFor="rule-to">
          <Input id="rule-to" type="date" value={rule.effectiveTo} onChange={set('effectiveTo')} />
        </Field>
        <div className="sm:col-span-2">
          <Field
            label="Source reference"
            htmlFor="rule-source"
            hint="Notification, circular or adviser note"
          >
            <Input
              id="rule-source"
              required
              minLength={3}
              maxLength={500}
              value={rule.sourceReference}
              onChange={set('sourceReference')}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending}>
            Save draft
          </Button>
        </div>
      </form>
    </Card>
  );
}
