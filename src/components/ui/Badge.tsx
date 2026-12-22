import type { ReactNode } from 'react';
import { Car, Plane, TrainFront, Package, Globe2, Users, FlaskConical, Hourglass } from 'lucide-react';
import type {
  AccountStatus, CustomerPackageStatus, DeliveryIssueStatus, OfferStatus, Priority, ReportStatus, RequestStage,
  RideStatus, ServiceType, SharingState, ShipmentStatus, SubscriptionStatus, TrackingState, TransportMethod, TripStatus,
  VerificationAttemptResult, VerificationStatus, PublicTransportKind,
} from '@/types/domain';
import { t } from '@/i18n';

/**
 * Status chip tones follow the Figma "request status" component set:
 * tint = soft background, outline = bordered, solid = strongest confirmation.
 */
export type Tone = 'info' | 'success' | 'warning' | 'error' | 'neutral' | 'outline' | 'outlineAction' | 'solidSuccess' | 'brand';

const toneCls: Record<Tone, string> = {
  info: 'bg-highlight text-action border-transparent',
  success: 'bg-success-bg text-success-text border-transparent',
  warning: 'bg-warning-bg text-warning-text border-transparent',
  error: 'bg-error-bg text-error-text border-transparent',
  neutral: 'bg-neutral-bg text-ink-2s border-transparent',
  outline: 'bg-transparent text-ink-2s border-line-strong',
  outlineAction: 'bg-transparent text-action border-action/60',
  solidSuccess: 'bg-success text-white border-transparent dark:text-[#06131f]',
  brand: 'bg-brand text-white border-transparent dark:text-brand-deep',
};
const dotCls: Partial<Record<Tone, string>> = {
  info: 'bg-action', success: 'bg-success', warning: 'bg-warning', error: 'bg-error', neutral: 'bg-ink-2', outline: 'bg-ink-2', outlineAction: 'bg-action',
};

export function Badge({ tone = 'neutral', children, dot, icon, className = '', title }: { tone?: Tone; children: ReactNode; dot?: boolean; icon?: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={`inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-bold leading-none ${toneCls[tone]} ${className}`}>
      {dot && <span className={`size-1.5 rounded-full ${dotCls[tone] ?? 'bg-current'}`} aria-hidden />}
      {icon}
      {children}
    </span>
  );
}

const tones = {
  requestStage: {
    new: 'info', negotiating: 'warning', price_agreed: 'success', awaiting_final_confirmation: 'outlineAction', confirmed: 'solidSuccess',
    rejected: 'error', cancelled_by_customer: 'neutral', confirmation_failed: 'error', insufficient_capacity: 'warning',
  } satisfies Record<RequestStage, Tone>,
  shipmentStatus: {
    confirmed: 'info', awaiting_pickup: 'outline', ready_for_pickup: 'outlineAction', picked_up: 'info', in_transit: 'info', arrived: 'info',
    awaiting_delivery_confirmation: 'warning', verifying: 'outlineAction', delivered: 'success', pickup_failed: 'error', delivery_failed: 'error', cancelled: 'neutral',
  } satisfies Record<ShipmentStatus, Tone>,
  rideStatus: { confirmed: 'info', upcoming: 'outlineAction', ongoing: 'info', completed: 'success', cancelled: 'neutral', failed: 'error' } satisfies Record<RideStatus, Tone>,
  tripStatus: { upcoming: 'outlineAction', ongoing: 'info', completed: 'success', cancelled: 'neutral' } satisfies Record<TripStatus, Tone>,
  accountStatus: { active: 'success', suspended: 'error' } satisfies Record<AccountStatus, Tone>,
  verificationStatus: { new_pending: 'outline', under_review: 'info', needs_completion: 'warning', verified: 'success' } satisfies Record<VerificationStatus, Tone>,
  trackingState: { not_started: 'outline', updating: 'info', last_known: 'outlineAction', paused: 'warning', unavailable: 'neutral', ended: 'neutral' } satisfies Record<TrackingState, Tone>,
  sharingState: { not_enabled: 'outline', active: 'success', paused: 'warning', stopped: 'neutral', permission_denied: 'error', declined: 'neutral' } satisfies Record<SharingState, Tone>,
  attemptResult: { success: 'success', wrong_code: 'error', expired: 'warning', service_unavailable: 'neutral' } satisfies Record<VerificationAttemptResult, Tone>,
  packageStatus: { active: 'success', near_expiry: 'warning', exhausted: 'neutral', expired: 'neutral', deactivated: 'error' } satisfies Record<CustomerPackageStatus, Tone>,
  subscriptionStatus: { not_activated: 'outline', active: 'success', expiring: 'warning', expired: 'neutral', suspended: 'error' } satisfies Record<SubscriptionStatus, Tone>,
  reportStatus: { open: 'info', in_review: 'outlineAction', awaiting_info: 'warning', resolved: 'success', closed: 'neutral' } satisfies Record<ReportStatus, Tone>,
  priority: { low: 'neutral', medium: 'info', high: 'warning', critical: 'error' } satisfies Record<Priority, Tone>,
  deliveryIssueStatus: { open: 'info', under_review: 'outlineAction', escalated: 'error', resolved: 'success' } satisfies Record<DeliveryIssueStatus, Tone>,
  offerStatus: { current: 'outlineAction', accepted: 'success', rejected: 'error', superseded: 'neutral' } satisfies Record<OfferStatus, Tone>,
};
export type StatusKind = keyof typeof tones;
type ValueOf<K extends StatusKind> = keyof (typeof tones)[K];

export function statusTone<K extends StatusKind>(kind: K, value: ValueOf<K>): Tone {
  return (tones[kind] as Record<string, Tone>)[value as string] ?? 'neutral';
}
export function statusLabel<K extends StatusKind>(kind: K, value: ValueOf<K>): string {
  return ((t as unknown as Record<string, Record<string, string>>)[kind] ?? {})[value as string] ?? String(value);
}

export function StatusBadge<K extends StatusKind>({ kind, value, dot = true, className }: { kind: K; value: ValueOf<K>; dot?: boolean; className?: string }) {
  const tone = statusTone(kind, value);
  return (
    <Badge tone={tone} dot={dot && !tone.startsWith('solid') && tone !== 'brand'} className={className}>
      {statusLabel(kind, value)}
    </Badge>
  );
}

const svcVar: Record<ServiceType, string> = { local_shipping: 'var(--kh-svc-local)', international_shipping: 'var(--kh-svc-intl)', passenger_rides: 'var(--kh-svc-ride)' };
const svcIcon = { local_shipping: Package, international_shipping: Globe2, passenger_rides: Users } satisfies Record<ServiceType, unknown>;
export const serviceColorVar = (s: ServiceType) => svcVar[s];

/** Service chip — colour carries identity, icon + label carry meaning (never colour alone). */
export function ServiceBadge({ service, short }: { service: ServiceType; short?: boolean }) {
  const Icon = svcIcon[service];
  return (
    <span className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-card px-2.5 text-xs font-bold text-ink-2s">
      <Icon className="size-3.5" style={{ color: svcVar[service] }} aria-hidden />
      {short ? t.services[service].replace('شحن ', '') : t.services[service]}
    </span>
  );
}

export function TransportBadge({ transport, kind }: { transport: TransportMethod; kind?: PublicTransportKind }) {
  const Icon = transport === 'flight' ? Plane : transport === 'public_transport' ? TrainFront : Car;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-2s">
      <Icon className="size-3.5 text-ink-2" aria-hidden />
      {t.transport[transport]}
      {kind && <span className="text-ink-2">· {t.publicTransportKind[kind]}</span>}
    </span>
  );
}

/** Marks admin capabilities that are proposals (not confirmed SRS requirements). */
export function ProposedBadge({ label = t.app.proposed, title = 'قدرة إدارية مقترحة — ليست متطلبًا مؤكدًا في SRS' }: { label?: string; title?: string }) {
  return (
    <Badge tone="outline" title={title} icon={<FlaskConical className="size-3" aria-hidden />}>
      {label}
    </Badge>
  );
}
/** Marks areas whose behaviour depends on an unresolved SRS decision (DEC-xx). */
export function PendingDecisionBadge({ dec, title }: { dec: string; title?: string }) {
  return (
    <Badge tone="warning" title={title ?? `قرار معلّق في SRS: ${dec}`} icon={<Hourglass className="size-3" aria-hidden />}>
      <span className="ltr-run">{dec}</span>
      <span>معلّق</span>
    </Badge>
  );
}
