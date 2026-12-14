'use client';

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
  const query = useRead<OperationsData>('/ops', 3000);
  return <>
    <PageHeading title="Operations" description="Run background jobs and inspect work that needs attention." />
    <Result query={query} loading="Loading operations…">{state => <div className="page-stack">
      <div className="detail-pair operations-pair">
        <ClockPanel state={state} />
        <JobsPanel />
      </div>
      <Panel title="Pending provider operations" className="table-panel">
        <Grid headers={['Server ID', 'Action', 'Status', 'Attempts', 'Latest error']} empty="No pending operations."
          rows={state.operations.map(row => [<Link className="mono" key={row.serverId} href={`/servers/${row.serverId}`}>{row.serverId}</Link>, row.action,
            <Status key="status" value={row.status} />, row.attempts, row.lastError ?? '—'])} />
      </Panel>
      <Panel title="Failed billing items" className="table-panel">
        <Grid headers={['Resource', 'ID', 'Reason', 'Retry (UTC)']} empty="No failed billing items."
          rows={state.failures.map(row => [row.resourceKind, <span className="mono" key={row.resourceId}>{row.resourceId}</span>, row.reason, timestamp(row.retryAt)])} />
      </Panel>
      {state.controlsEnabled && <FailurePanel />}
    </div>}</Result>
  </>;
}

function ClockPanel({ state }: { state: OperationsData }) {
  const action = useAction();
  return <Panel title="Application clock" actions={<Status value={state.isSimulated ? 'simulated' : 'real time'} />}>
    <div className="panel-body form-stack">
      <div className="clock-readout"><IconTile icon={Clock3} tone="blue" /><strong>{timestamp(state.utcNow)}</strong><span>UTC</span></div>
      {state.isSimulated && state.controlsEnabled && <form className="form-grid clock-form" onSubmit={event => submitForm(event, data => action.mutate({
        path: '/ops/clock', body: { minutes: Number(data.get('minutes')) * Number(data.get('unit')) },
      }))}>
        <label>Advance by<input name="minutes" type="number" min="1" required defaultValue="1" /></label>
        <label>Unit<select name="unit"><option value="1">Minutes</option><option value="60">Hours</option><option value="1440">Days</option></select></label>
        <ActionButton busy={action.isPending}>Advance clock</ActionButton>
      </form>}
      <Feedback action={action} success="Application clock advanced." />
    </div>
  </Panel>;
}

function JobsPanel() {
  const action = useAction();
  const status = action.data?.posted !== undefined ? `${action.data.posted} charges posted.` : `${action.data?.processed ?? 0} provider operations processed.`;
  return <Panel title="Background jobs" className="jobs-panel">
    <div className="panel-body form-stack">
      <div className="job-row"><div><strong>Hourly billing</strong><p>Post charges for eligible resource hours.</p></div>
        <ActionButton className="button secondary" busy={action.isPending && action.variables?.path === '/ops/billing'} disabled={action.isPending}
          onClick={() => action.mutate({ path: '/ops/billing' })}><Play size={16} />Run billing</ActionButton></div>
      <div className="job-row"><div><strong>Provider reconciliation</strong><p>Check pending operations against the provider.</p></div>
        <ActionButton className="button secondary" busy={action.isPending && action.variables?.path === '/ops/reconcile'} disabled={action.isPending}
          onClick={() => action.mutate({ path: '/ops/reconcile' })}><RefreshCw size={16} />Run reconciliation</ActionButton></div>
      <Feedback action={action} success={status} />
    </div>
  </Panel>;
}

function FailurePanel() {
  const action = useAction();
  return <Panel title="Provider failure injection" description="Demo controls. Apply a one-time fault or set ongoing failure rates.">
    <div className="panel-body form-stack">
      <form className="form-grid fault-form" onSubmit={event => submitForm(event, data => action.mutate({ path: '/ops/faults', method: 'PUT', body: {
        beforeRate: Number(data.get('before')), afterRate: Number(data.get('after')), latencySeconds: Number(data.get('latency')), nextFailure: data.get('next') || null,
      } }))}>
        <label>Before-apply probability<input name="before" type="number" min="0" max="1" step="0.01" defaultValue="0" /></label>
        <label>After-apply probability<input name="after" type="number" min="0" max="1" step="0.01" defaultValue="0" /></label>
        <label>Response latency (seconds)<input name="latency" type="number" min="0" max="30" step="0.1" defaultValue="0" /></label>
        <label>Next operation<select name="next"><option value="">Use probabilities</option><option value="before">Fail before applying</option><option value="after">Fail after applying</option></select></label>
        <ActionButton busy={action.isPending}>Set failure behavior</ActionButton>
      </form>
      <Feedback action={action} />
    </div>
  </Panel>;
}
