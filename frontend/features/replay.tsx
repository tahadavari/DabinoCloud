'use client';

import { useLocale } from '../lib/locale';
import { ArrowDownLeft, ArrowLeftRight, ChevronLeft, ChevronRight, Clock3, History, Network, Server, Wallet } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import { Empty, IconTile, PageHeading, Panel, Result, minor, useRead } from './common';

interface Entry {
  id: string; customerId: string; customerName: string; kind: string; amount: string;
  occurredAt: string; originalEntryId: string | null; actor: string | null; note: string | null;
}
interface Hour {
  ledgerEntryId: string; resourceKind: 'ip' | 'server'; resourceId: string; resourceName: string;
  hourStart: string; hourEnd: string; customerId: string; customerName: string; price: string;
  assignmentId: string | null; serverId: string; serverName: string;
}
interface Assignment {
  id: string; ipId: string; address: string; serverId: string; serverName: string;
  customerId: string; customerName: string; startsAt: string; endsAt: string | null;
}
interface ServerRecord {
  id: string; name: string; state: string; createdAt: string; runningAt: string | null; stoppedAt: string | null;
}
interface Timeline {
  anchor: Hour; window: number; startsAt: string; endsAt: string; observedAt: string;
  hasPrevious: boolean; hasNext: boolean; hours: Hour[]; servers: ServerRecord[]; assignments: Assignment[];
}
interface Replay { entry: Entry; original: Entry | null; timeline: Timeline | null }

export function ReplayLink({ id }: { id: string }) {
  const { t } = useLocale();
  return <Link className="button ghost replay-link" href={`/billing/replay/${id}`}><History size={17} aria-hidden="true" />{t("Replay")}</Link>;
}

const entryLabels: Record<string, string> = { top_up: 'Wallet top-up', refund: 'Refund', ip_charge: 'IP usage charge', server_charge: 'Server usage charge' };
const timestamp = (value: string) => value.slice(0, 19).replace('T', ' ');

export function BillingReplay({ id }: { id: string }) {
  const { t } = useLocale();
  const search = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const window = search.get('window') ?? '0';
  const data = useRead<Replay>(`/ledger/${encodeURIComponent(id)}/replay?window=${encodeURIComponent(window)}`);

  function navigate(values: Record<string, string | null>, replace = false) {
    const next = new URLSearchParams(search.toString());
    Object.entries(values).forEach(([key, value]) => value === null ? next.delete(key) : next.set(key, value));
    const href = next.size ? `${path}?${next}` : path;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  }

  return <Result query={data} loading={t("Loading billing evidence…")}>{({ entry, original, timeline }) => <>
    <PageHeading title={t("Billing Replay")} description={timeline
      ? <><bdi>{timeline.anchor.resourceName}</bdi> · {t(entryLabels[entry.kind] ?? entry.kind)}</>
      : t(entryLabels[entry.kind] ?? entry.kind)}
      back={{ href: `/customers/${entry.customerId}#ledger`, label: t("Customer ledger") }} />
    <div className="page-stack replay-page">
      <Transaction entry={entry} original={original} />
      {timeline ? <UsageReplay timeline={timeline} selectedId={search.get('hour')} selectedIp={search.get('ip')} navigate={navigate} /> :
        entry.kind === 'top_up' ? <Panel title={t("Ledger event")}><div className="panel-body replay-ledger-event"><IconTile icon={ArrowDownLeft} tone="green" />
          <div><h3>{t("Wallet credited")}</h3><p>{t("This entry records a wallet credit. The resource timeline is available on usage charges and their refunds.")}</p></div>
        </div></Panel> : <Panel title={t("Usage evidence")}><Empty title={t("No recorded resource hour for this entry.")} /></Panel>}
    </div>
  </>}</Result>;
}

function Transaction({ entry, original }: { entry: Entry; original: Entry | null }) {
  const { t } = useLocale();
  return <Panel title={t("Transaction")} actions={<IconTile icon={Wallet} tone="blue" />}>
    <div className="panel-body replay-transaction">
      <div><span className="replay-caption">{t(entryLabels[entry.kind] ?? entry.kind)}</span><strong className="replay-amount">{minor(entry.amount)}</strong></div>
      <dl className="replay-facts"><div><dt>{t("Customer")}</dt><dd><Link href={`/customers/${entry.customerId}#ledger`}>{entry.customerName}</Link></dd></div>
        <div><dt>{t("Ledger time (UTC)")}</dt><dd>{timestamp(entry.occurredAt)}</dd></div>
        {entry.actor && <div><dt>{t("Recorded by")}</dt><dd>{entry.actor}</dd></div>}
        {entry.note && <div><dt>{t("Note")}</dt><dd>{entry.note}</dd></div>}
      </dl>
      {original && <div className="replay-original"><span>{t("Replays the original debit of")} {minor(original.amount)}.</span>
        <Link href={`/billing/replay/${original.id}`}>{t("Open original charge")}</Link></div>}
    </div>
  </Panel>;
}

function UsageReplay({ timeline, selectedId, selectedIp, navigate }: {
  timeline: Timeline; selectedId: string | null; selectedIp: string | null;
  navigate: (values: Record<string, string | null>, replace?: boolean) => void;
}) {
  const { t } = useLocale();
  const active = timeline.hours.find(hour => hour.ledgerEntryId === selectedId) ??
    timeline.hours.find(hour => hour.ledgerEntryId === timeline.anchor.ledgerEntryId) ??
    timeline.hours.find(hour => hour.resourceId === timeline.anchor.resourceId) ?? timeline.hours[0];
  const resourceId = active?.resourceId ?? timeline.anchor.resourceId;
  const scopeHours = timeline.hours.filter(hour => hour.resourceId === resourceId);
  const resources = new Map(timeline.hours.map(hour => [hour.resourceId, hour.resourceName]));
  const addresses = new Map(timeline.assignments.map(item => [item.ipId, item.address]));
  if (timeline.anchor.resourceKind === 'ip') addresses.set(timeline.anchor.resourceId, timeline.anchor.resourceName);
  if (active?.resourceKind === 'ip') addresses.set(active.resourceId, active.resourceName);
  const ipId = (selectedIp && addresses.has(selectedIp) ? selectedIp : null) ??
    (active?.resourceKind === 'ip' ? active.resourceId : addresses.keys().next().value);
  const assignments = timeline.assignments.filter(item => item.ipId === ipId);
  const serverIds = new Set([timeline.anchor.serverId, ...assignments.map(item => item.serverId)]);
  if (active) serverIds.add(active.serverId);
  const servers = timeline.servers.filter(server => serverIds.has(server.id));
  const navigateWindow = (window: number) => navigate({ window: window ? String(window) : null, hour: null });
  const selectHour = (hour: Hour) => navigate({ hour: hour.ledgerEntryId, ip: hour.resourceKind === 'ip' ? hour.resourceId : selectedIp }, true);

  return <>
    <Panel title={t("Usage timeline")} description={`${timestamp(timeline.startsAt)} – ${timestamp(timeline.endsAt)} UTC`} actions={<div className="replay-window-controls">
      <button className="button secondary icon-button" aria-label={t("Previous six hours")} disabled={!timeline.hasPrevious} onClick={() => navigateWindow(timeline.window - 1)}><ChevronLeft size={18} /></button>
      <button className="button secondary icon-button" aria-label={t("Next six hours")} disabled={!timeline.hasNext} onClick={() => navigateWindow(timeline.window + 1)}><ChevronRight size={18} /></button>
      {timeline.window !== 0 && <button className="button ghost" onClick={() => navigateWindow(0)}>{t("Back to charge")}</button>}
    </div>}>
      <div className="panel-body replay-timeline">
        <a href="#replay-hours" className="replay-mobile-jump">{t("Browse recorded hours")}</a>
        <div className="replay-axis" aria-hidden="true">{[0, 2, 4, 6].map(offset =>
          <span key={offset}>{new Date(Date.parse(timeline.startsAt) + offset * 3_600_000).toISOString().slice(11, 16)}</span>)}</div>
        {servers.map(server => {
          const stopPending = server.state === 'terminating' && !server.stoppedAt;
          return <Track key={server.id} title={<Link href={`/servers/${server.id}`}>{server.name}</Link>}
            caption={stopPending ? t("Server runtime · stop pending") : t("Server runtime")} icon="server">
            {server.runningAt && <Segment timeline={timeline} startsAt={server.runningAt} endsAt={server.stoppedAt ?? timeline.observedAt}
              label={stopPending ? t("Stop time awaiting provider confirmation") : t("Running")} tone={stopPending ? 'runtime-pending' : 'runtime'} />}
          </Track>;
        })}
        {ipId && <Track title={<Link href={`/ips?ip=${ipId}`}>{addresses.get(ipId)}</Link>} caption={t("IP ownership")} icon="ip">
          {assignments.map((item, index) => <Segment key={item.id} timeline={timeline} startsAt={item.startsAt} endsAt={item.endsAt ?? timeline.observedAt}
            label={item.customerName} tone={index % 2 ? 'assignment-alt' : 'assignment'} />)}
        </Track>}
        <Track title={active?.resourceName ?? timeline.anchor.resourceName} caption={t("Paid hours")} icon="hours">
          {scopeHours.map(hour => <Segment key={hour.ledgerEntryId} timeline={timeline} startsAt={hour.hourStart} endsAt={hour.hourEnd}
            label={hour.customerName} tone={hour.ledgerEntryId === active?.ledgerEntryId ? 'selected' : 'charge'} />)}
        </Track>
        {addresses.size > 1 && <label className="replay-select">{t("IP to inspect")}<select value={ipId ?? ''} onChange={event => navigate({ ip: event.target.value }, true)}>
          {[...addresses].map(([id, address]) => <option key={id} value={id}>{address}</option>)}</select></label>}
      </div>
    </Panel>
    <div className="replay-evidence-grid">
      <div id="replay-hours"><Panel title={t("Recorded hours")} description={t("Select an hour to inspect its payer and the evidence behind it.")}>
        <div className="panel-body replay-hour-picker">
          {resources.size > 1 && <label className="replay-select">{t("Billed resource")}<select value={resourceId} onChange={event => {
            const hour = timeline.hours.find(item => item.resourceId === event.target.value);
            if (hour) selectHour(hour);
          }}>{[...resources].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
          {scopeHours.length ? <ul className="replay-hour-list">{scopeHours.map(hour =>
            <li key={hour.ledgerEntryId}><button className="replay-hour" aria-pressed={hour.ledgerEntryId === active?.ledgerEntryId} onClick={() => selectHour(hour)}>
              <span><strong>{timestamp(hour.hourStart)} UTC</strong><small>{hour.customerName}</small></span><b>{minor(hour.price)}</b>
            </button></li>)}</ul> : <Empty title={t("No paid hours in this range.")} description={t("Choose another range to see recorded charges.")} />}
        </div>
      </Panel></div>
      {active && <HourExplanation hour={active} anchor={timeline.anchor} server={timeline.servers.find(server => server.id === active.serverId)} />}
    </div>
    {ipId && <AssignmentEvents assignments={assignments} timeline={timeline} address={addresses.get(ipId) ?? ''} />}
  </>;
}

function Track({ title, caption, icon, children }: { title: ReactNode; caption: string; icon: 'server' | 'ip' | 'hours'; children: ReactNode }) {
  const Icon = icon === 'server' ? Server : icon === 'ip' ? Network : Clock3;
  return <div className="replay-track-row">
    <div className="replay-track-title"><Icon size={16} aria-hidden="true" /><div><small>{caption}</small><strong>{title}</strong></div></div>
    <div className="replay-track" aria-hidden="true">{children}</div>
  </div>;
}

function Segment({ timeline, startsAt, endsAt, label, tone }: { timeline: Timeline; startsAt: string; endsAt: string; label: string; tone: string }) {
  const start = Date.parse(timeline.startsAt);
  const end = Date.parse(timeline.endsAt);
  const left = Math.max(start, Date.parse(startsAt));
  const right = Math.min(end, Date.parse(endsAt));
  if (right <= left) return null;
  const style = { '--start': `${100 * (left - start) / (end - start)}%`, '--width': `${100 * (right - left) / (end - start)}%` } as CSSProperties;
  return <span className="replay-segment" data-tone={tone} style={style} title={`${label} · ${timestamp(startsAt)} – ${timestamp(endsAt)} UTC`} />;
}

function HourExplanation({ hour, anchor, server }: { hour: Hour; anchor: Hour; server?: ServerRecord }) {
  const { locale, t } = useLocale();
  const serverLink = <Link href={`/servers/${hour.serverId}`}><bdi>{hour.serverName}</bdi></Link>;
  return <Panel title={t("Why this payer?")} actions={<IconTile icon={hour.resourceKind === 'ip' ? Network : Server} tone="blue" />}>
    <div className="panel-body replay-explanation" aria-live="polite">
      <div><span className="replay-caption">{t("Payer at the start of the hour")}</span><strong>{hour.customerName}</strong></div>
      <p>{locale === 'fa'
        ? hour.resourceKind === 'ip'
          ? <>در ابتدای این ساعت، نشانی به سرور {serverLink} برای مشتری <bdi>{hour.customerName}</bdi> تخصیص داشت. همان مشتری هزینهٔ کل ساعت را می‌پردازد. انتقال در میانهٔ ساعت از اولین ساعت مشمول بعدی در صورتحساب اثر می‌گذارد.</>
          : <>در ابتدای این ساعت، سرور {serverLink} برای مشتری <bdi>{hour.customerName}</bdi> فعال بود. هزینهٔ کل ساعت از همان مشتری دریافت می‌شود.</>
        : hour.resourceKind === 'ip'
          ? <>The address was assigned to {serverLink} for <bdi>{hour.customerName}</bdi> when this rolling hour began. That customer pays for the full hour. A transfer within the purchased hour takes effect for billing at the next eligible hour.</>
          : <>{serverLink} was running for <bdi>{hour.customerName}</bdi> when this rolling hour began. That customer pays for the full started hour.</>}</p>
      <dl className="replay-facts"><div><dt>{t("Charge window (UTC)")}</dt><dd>{timestamp(hour.hourStart)} – {timestamp(hour.hourEnd)}</dd></div>
        <div><dt>{t("Recorded rate")}</dt><dd>{minor(hour.price)} {t("per hour")}</dd></div>
        {server?.runningAt && <div><dt>{t("Server confirmed running (UTC)")}</dt><dd>{timestamp(server.runningAt)}</dd></div>}
        {server?.stoppedAt && <div><dt>{t("Server confirmed stopped (UTC)")}</dt><dd>{timestamp(server.stoppedAt)}</dd></div>}
      </dl>
      {hour.ledgerEntryId !== anchor.ledgerEntryId && <Link className="section-link" href={`/billing/replay/${hour.ledgerEntryId}`}>{t("Open this charge")}</Link>}
    </div>
  </Panel>;
}

function AssignmentEvents({ assignments, timeline, address }: { assignments: Assignment[]; timeline: Timeline; address: string }) {
  const { t } = useLocale();
  // The API serializes UTC timestamps. Normalizing the fraction preserves sub-millisecond boundary order.
  const order = (value: string) => value.slice(0, 19) + value.slice(19, -1).replace('.', '').padEnd(7, '0');
  const inside = (value: string) => order(value) >= order(timeline.startsAt) && order(value) < order(timeline.endsAt);
  const events = assignments.flatMap((item, index) => {
    const previous = assignments[index - 1];
    const next = assignments[index + 1];
    const from = previous?.endsAt === item.startsAt ? previous : null;
    const rows = [];
    if (inside(item.startsAt)) rows.push({ key: `${item.id}-start`, at: item.startsAt, title: from ? t("Assignment changed") : t("IP assigned"),
      detail: from ? `${from.serverName} (${from.customerName}) → ${item.serverName} (${item.customerName})` : `${item.serverName} · ${item.customerName}` });
    if (item.endsAt && inside(item.endsAt) && next?.startsAt !== item.endsAt) rows.push({
      key: `${item.id}-end`, at: item.endsAt, title: t("IP released"), detail: `${item.serverName} · ${item.customerName}`,
    });
    return rows;
  });
  const carried = assignments.find(item => order(item.startsAt) < order(timeline.startsAt) && (!item.endsAt || order(item.endsAt) > order(timeline.startsAt)));

  return <Panel title={t('IP assignment history · {address}', { address })} className="replay-events-panel">
    <div className="panel-body">
      {carried && <p className="replay-carried">{t("At range start:")} <strong>{carried.serverName}</strong> · {carried.customerName}</p>}
      {events.length ? <ol className="replay-events">{events.map(event => <li key={event.key}>
        <IconTile icon={ArrowLeftRight} tone="purple" /><div><strong>{event.title}</strong><p>{event.detail}</p></div>
        <time dateTime={event.at}>{timestamp(event.at)} UTC</time>
      </li>)}</ol> : <Empty title={t("No assignment changes in this range.")} />}
    </div>
  </Panel>;
}
