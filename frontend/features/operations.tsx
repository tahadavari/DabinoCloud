'use client';

import { useLocale } from '../lib/locale';
import { Clock3, Play, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { ActionButton, Feedback, Grid, IconTile, PageHeading, Panel, Result, Status, submitForm, timestamp, useAction, useRead } from './common';

interface OperationsData {
  utcNow: string;
  isSimulated: boolean;
  controlsEnabled: boolean;
  operations: { serverId: string; action: string; status: string; attempts: number; lastError?: string }[];
  failures: { resourceKind: string; resourceId: string; reason: string; retryAt: string }[];
}

export function Operations() {
  const { t } = useLocale();
  const query = useRead<OperationsData>('/ops', 3000);
  return <>
    <PageHeading title={t("Operations")} description={t("Run background jobs and inspect work that needs attention.")} />
    <Result query={query} loading={t("Loading operations…")}>{state => <div className="page-stack">
      <div className="detail-pair operations-pair">
        <ClockPanel state={state} />
        <JobsPanel />
      </div>
      <Panel title={t("Pending provider operations")} className="table-panel">
        <Grid headers={[t("Server ID"), t("Action"), t("Status"), t("Attempts"), t("Latest error")]} empty={t("No pending operations.")}
          rows={state.operations.map(row => [<Link className="mono" key={row.serverId} href={`/servers/${row.serverId}`}>{row.serverId}</Link>, t(row.action),
            <Status key="status" value={row.status} />, row.attempts, t(row.lastError ?? '—')])} />
      </Panel>
      <Panel title={t("Failed billing items")} className="table-panel">
        <Grid headers={[t("Resource"), t('ID'), t("Reason"), t("Retry (UTC)")]} empty={t("No failed billing items.")}
          rows={state.failures.map(row => [t(row.resourceKind), <span className="mono" key={row.resourceId}>{row.resourceId}</span>, t(row.reason), timestamp(row.retryAt)])} />
      </Panel>
      {state.controlsEnabled && <FailurePanel />}
    </div>}</Result>
  </>;
}

function ClockPanel({ state }: { state: OperationsData }) {
  const { t } = useLocale();
  const action = useAction();
  return <Panel title={t("Application clock")} actions={<Status value={state.isSimulated ? 'simulated' : 'real time'} />}>
    <div className="panel-body form-stack">
      <div className="clock-readout"><IconTile icon={Clock3} tone="blue" /><strong>{timestamp(state.utcNow)}</strong><span>UTC</span></div>
      {state.isSimulated && state.controlsEnabled && <form className="form-grid clock-form" onSubmit={event => submitForm(event, data => action.mutate({
        path: '/ops/clock', body: { minutes: Number(data.get('minutes')) * Number(data.get('unit')) },
      }))}>
        <label>{t("Advance by")}<input name="minutes" type="number" min="1" required defaultValue="1" /></label>
        <label>{t("Unit")}<select name="unit"><option value="1">{t("Minutes")}</option><option value="60">{t("Hours")}</option><option value="1440">{t("Days")}</option></select></label>
        <ActionButton busy={action.isPending}>{t("Advance clock")}</ActionButton>
      </form>}
      <Feedback action={action} success={t("Application clock advanced.")} />
    </div>
  </Panel>;
}

function JobsPanel() {
  const { t } = useLocale();
  const action = useAction();
  const status = action.data?.posted !== undefined
    ? t('{count} charges posted.', { count: action.data.posted })
    : t('{count} provider operations processed.', { count: action.data?.processed ?? 0 });
  return <Panel title={t("Background jobs")} className="jobs-panel">
    <div className="panel-body form-stack">
      <div className="job-row"><div><strong>{t("Hourly billing")}</strong><p>{t("Post charges for eligible resource hours.")}</p></div>
        <ActionButton className="button secondary" busy={action.isPending && action.variables?.path === '/ops/billing'} disabled={action.isPending}
          onClick={() => action.mutate({ path: '/ops/billing' })}><Play size={16} />{t("Run billing")}</ActionButton></div>
      <div className="job-row"><div><strong>{t("Provider reconciliation")}</strong><p>{t("Check pending operations against the provider.")}</p></div>
        <ActionButton className="button secondary" busy={action.isPending && action.variables?.path === '/ops/reconcile'} disabled={action.isPending}
          onClick={() => action.mutate({ path: '/ops/reconcile' })}><RefreshCw size={16} />{t("Run reconciliation")}</ActionButton></div>
      <Feedback action={action} success={status} />
    </div>
  </Panel>;
}

function FailurePanel() {
  const { t } = useLocale();
  const action = useAction();
  return <Panel title={t("Provider failure injection")} description={t("Demo controls. Apply a one-time fault or set ongoing failure rates.")}>
    <div className="panel-body form-stack">
      <form className="form-grid fault-form" onSubmit={event => submitForm(event, data => action.mutate({ path: '/ops/faults', method: 'PUT', body: {
        beforeRate: Number(data.get('before')), afterRate: Number(data.get('after')), latencySeconds: Number(data.get('latency')), nextFailure: data.get('next') || null,
      } }))}>
        <label>{t("Before-apply probability")}<input name="before" type="number" min="0" max="1" step="0.01" defaultValue="0" /></label>
        <label>{t("After-apply probability")}<input name="after" type="number" min="0" max="1" step="0.01" defaultValue="0" /></label>
        <label>{t("Response latency (seconds)")}<input name="latency" type="number" min="0" max="30" step="0.1" defaultValue="0" /></label>
        <label>{t("Next operation")}<select name="next"><option value="">{t("Use probabilities")}</option><option value="before">{t("Fail before applying")}</option><option value="after">{t("Fail after applying")}</option></select></label>
        <ActionButton busy={action.isPending}>{t("Set failure behavior")}</ActionButton>
      </form>
      <Feedback action={action} />
    </div>
  </Panel>;
}
