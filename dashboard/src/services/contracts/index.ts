/**
 * Service contracts. Pages depend ONLY on these interfaces; `services/index.ts` binds them to the mock
 * implementation (default) or to the HTTP adapters in `services/api` (VITE_API_MODE=api).
 */
import type {
  AccountStatus, AdminActivity, AdminNotification, AdminUser, AuditEntry, BookingRequest, Captain, CaptainSubscription,
  City, Conversation, Country, Customer, CustomerPackage, CustomerPackageStatus, DeliveryIssue, DeliveryIssueStatus,
  DiscoveryBanner, Governorate, NotificationCampaign, NotificationTemplate, PackageTemplate, Permission, PlatformSettings,
  Rating, Report, ReportStatus, RideBooking, Role, ServiceType, Shipment, ShipmentCategory, SubscriptionPlan,
  SubscriptionStatus, TransportMethodItem, Trip, VehicleType, Priority, EntityLink, ReportCategory, Audience,
} from '@/types/domain';
import type { DateRangeKey, ListParams, Paged } from './common';

export * from './common';

/* ---------------- View models ---------------- */
export interface PartyRef { id: string; name: string }
export interface TripRef { id: string; route: string; departAt: string; status: Trip['status']; transport: Trip['transport'] }

export interface CustomerRow extends Customer {
  cityName: string;
  bookingsCount: number;
  activeBookings: number;
  packageStatus: CustomerPackageStatus | 'none';
  ratingsGiven: number;
  openReports: number;
}
export interface CaptainRow extends Captain {
  cityName: string;
  subscriptionStatus: SubscriptionStatus;
  eligible: boolean;
  eligibilityReasons: string[];
  ratingAvg: number | null;
  ratingsCount: number;
  tripsCount: number;
  activeTrips: number;
}
export interface TripRow extends Trip {
  captainName: string;
  requestsCount: number;
  confirmedCount: number;
  seatsLeft: number | null;
  weightLeft: number | null;
}
export interface ShipmentRow extends Shipment {
  customerName: string;
  captainName: string;
  route: string;
  transport: Trip['transport'];
  publicTransportKind?: Trip['publicTransportKind'];
  categoryName: string;
  originCountry: string;
  destinationCountry: string;
  tripStatus: Trip['status'];
}
export interface RideRow extends RideBooking {
  customerName: string;
  captainName: string;
  route: string;
  departAt: string;
  vehicleLabel: string;
}
export interface RequestRow extends BookingRequest {
  customerName: string;
  captainName: string;
  route: string;
  departAt: string;
  currentAmount: number;
  initialAmount: number;
  offersCount: number;
}
export interface PackageRow extends CustomerPackage {
  customerName: string;
  templateName: string;
  status: CustomerPackageStatus;
  remaining: number | null;
  activatedByName: string;
}
export interface SubscriptionRow extends CaptainSubscription {
  captainName: string;
  captainVerified: boolean;
  planName: string;
  status: SubscriptionStatus;
  eligible: boolean;
  daysLeft: number | null;
}
export interface ReportRow extends Report { assigneeName?: string; reporterName: string }
export interface DeliveryIssueRow extends DeliveryIssue { shipment: ShipmentRow }
export interface RatingRow extends Rating { customerName: string; captainName: string }
export interface ConversationRow extends Omit<Conversation, 'messages'> {
  customerName: string;
  captainName: string;
  messagesCount: number;
  canReadContent: boolean;
  lastPreview?: string;
}
export interface AdminRow extends AdminUser { roleName: string }
export interface AuditRow extends AuditEntry { actorName: string }

export interface TimeBucket { key: string; label: string; start: string; end: string }
export interface SeriesPoint { label: string; [series: string]: number | string }

export interface OverviewData {
  range: DateRangeKey;
  generatedAt: string;
  kpis: Record<
    | 'customers' | 'captains' | 'verifiedCaptains' | 'pendingVerification' | 'activeShipments' | 'upcomingTrips'
    | 'ongoingTrips' | 'activeRides' | 'activePackages' | 'activeSubscriptions' | 'openReports' | 'openNegotiations',
    { value: number; delta: number | null; spark: number[] }
  >;
  bookingsSeries: SeriesPoint[];
  serviceSplit: { service: ServiceType; value: number }[];
  growthSeries: SeriesPoint[];
  completion: { service: ServiceType; completed: number; failed: number; rate: number }[];
  subscriptionSeries: SeriesPoint[];
  recentRequests: RequestRow[];
  verificationQueue: CaptainRow[];
  incidents: ReportRow[];
  deliveryIssues: DeliveryIssueRow[];
  activity: AdminActivity[];
  trackingSample: ShipmentRow[];
  todayHighlights: { departuresToday: number; deliveriesToday: number; newRequestsToday: number; trackingActive: number };
}

export interface CustomerDetail {
  customer: CustomerRow;
  requests: RequestRow[];
  shipments: ShipmentRow[];
  rides: RideRow[];
  packages: PackageRow[];
  ratings: RatingRow[];
  reports: ReportRow[];
  activity: AuditRow[];
}
export interface CaptainDetail {
  captain: CaptainRow;
  subscription: SubscriptionRow;
  trips: TripRow[];
  requests: RequestRow[];
  shipments: ShipmentRow[];
  rides: RideRow[];
  ratings: RatingRow[];
  reports: ReportRow[];
}
export interface CapacitySummary {
  seats: { total: number; confirmed: number; requested: number; remaining: number };
  weight: { total: number; confirmed: number; requested: number; remaining: number };
  pieces: { total: number; confirmed: number; remaining: number };
  counts: { confirmed: number; negotiating: number; new: number };
}
export interface TripDetail {
  trip: TripRow;
  captain: CaptainRow;
  requests: RequestRow[];
  shipments: ShipmentRow[];
  rides: RideRow[];
  capacity: CapacitySummary;
  categories: ShipmentCategory[];
  reports: ReportRow[];
}
export interface ShipmentDetail {
  shipment: ShipmentRow;
  trip: TripRow;
  request?: RequestRow;
  issue?: DeliveryIssueRow;
  reports: ReportRow[];
  rating?: RatingRow;
  conversationId?: string;
}
export interface RideDetail { ride: RideRow; trip: TripRow; request?: RequestRow; reports: ReportRow[]; rating?: RatingRow; conversationId?: string }
export interface ReportDetail { report: ReportRow; linked: { kind: EntityLink['kind']; id: string; title: string; subtitle: string; href: string }[]; conversationId?: string; issueId?: string }

export type AnalyticsSection = 'customers' | 'captains' | 'verification' | 'shipments' | 'rides' | 'trips' | 'subscriptions' | 'packages' | 'incidents';
export interface AnalyticsData {
  section: AnalyticsSection;
  range: DateRangeKey;
  summary: { label: string; value: string; hint?: string }[];
  series: SeriesPoint[];
  seriesKeys: { key: string; label: string }[];
  breakdown: { label: string; value: number }[];
  table: { columns: string[]; rows: (string | number)[][] };
}

export interface SearchResult { kind: 'customer' | 'captain' | 'trip' | 'shipment' | 'ride' | 'request' | 'report'; id: string; title: string; subtitle: string; href: string }

export interface Session {
  token: string;
  adminId: string;
  issuedAt: string;
  expiresAt: string;
  remember: boolean;
  demo: true;
}

/* ---------------- Service interfaces ---------------- */
export interface AuthService {
  login(email: string, password: string, remember: boolean): Promise<{ session: Session; admin: AdminRow }>;
  me(adminId: string): Promise<AdminRow>;
  requestPasswordReset(email: string): Promise<{ simulated: true }>;
}
export interface DashboardService {
  overview(range: DateRangeKey): Promise<OverviewData>;
}
export interface CustomersService {
  list(p: ListParams): Promise<Paged<CustomerRow>>;
  get(id: string): Promise<CustomerDetail>;
  setStatus(id: string, status: AccountStatus, reason?: string): Promise<void>;
}
export interface CaptainsService {
  list(p: ListParams): Promise<Paged<CaptainRow>>;
  get(id: string): Promise<CaptainDetail>;
  setStatus(id: string, status: AccountStatus, reason?: string): Promise<void>;
}
export type VerificationDecision = 'start_review' | 'approve' | 'request_completion';
export interface VerificationService {
  queue(p: ListParams): Promise<Paged<CaptainRow>>;
  decide(captainId: string, decision: VerificationDecision, note: string, missingItems?: string[]): Promise<void>;
  addNote(captainId: string, note: string): Promise<void>;
}
export interface TripsService {
  list(p: ListParams): Promise<Paged<TripRow>>;
  get(id: string): Promise<TripDetail>;
}
export interface ShipmentsService {
  list(p: ListParams): Promise<Paged<ShipmentRow>>;
  get(id: string): Promise<ShipmentDetail>;
  logReceiverAccess(id: string): Promise<void>;
}
export interface RidesService {
  list(p: ListParams): Promise<Paged<RideRow>>;
  get(id: string): Promise<RideDetail>;
}
export interface NegotiationsService {
  list(p: ListParams): Promise<Paged<RequestRow>>;
  get(id: string): Promise<{ request: RequestRow; trip: TripRow; capacity: CapacitySummary; reports: ReportRow[] }>;
  stageCounts(): Promise<Record<BookingRequest['stage'], number>>;
}
export interface PackagesService {
  templates(): Promise<(PackageTemplate & { activeCount: number; totalActivations: number })[]>;
  saveTemplate(t: Omit<PackageTemplate, 'createdAt'> & { createdAt?: string }): Promise<void>;
  activations(p: ListParams): Promise<Paged<PackageRow>>;
  activate(input: { customerId: string; templateId: string; startDate: string; usageLimit: number | null; validityDays: number; note?: string }): Promise<PackageRow>;
  deactivate(id: string, reason: string): Promise<void>;
  extend(id: string, extraDays: number): Promise<void>;
}
export interface SubscriptionsService {
  list(p: ListParams): Promise<Paged<SubscriptionRow>>;
  plans(): Promise<(SubscriptionPlan & { subscribers: number })[]>;
  savePlan(p: SubscriptionPlan): Promise<void>;
  activate(captainId: string, planId: string): Promise<void>;
  renew(captainId: string): Promise<void>;
  setSuspended(captainId: string, suspended: boolean): Promise<void>;
  revenue(range: DateRangeKey): Promise<{ series: SeriesPoint[]; total: number; byPlan: { label: string; value: number }[] }>;
}
export interface TrackingService {
  list(p: ListParams): Promise<Paged<ShipmentRow>>;
}
export interface DeliveryIssuesService {
  list(p: ListParams): Promise<Paged<DeliveryIssueRow>>;
  setStatus(id: string, status: DeliveryIssueStatus, note?: string): Promise<void>;
  addNote(id: string, note: string): Promise<void>;
  requestReissue(id: string, note: string): Promise<void>;
  linkReport(id: string): Promise<string>;
}
export interface ReportsService {
  list(p: ListParams): Promise<Paged<ReportRow>>;
  get(id: string): Promise<ReportDetail>;
  assign(id: string, adminId: string): Promise<void>;
  addNote(id: string, text: string): Promise<void>;
  setStatus(id: string, status: ReportStatus, resolution?: string): Promise<void>;
  setPriority(id: string, priority: Priority): Promise<void>;
  create(input: { category: ReportCategory; title: string; description: string; priority: Priority; links: EntityLink[] }): Promise<string>;
}
export interface RatingsService {
  list(p: ListParams): Promise<Paged<RatingRow>>;
  moderate(id: string, decision: 'kept' | 'hidden'): Promise<void>;
  summary(): Promise<{ avg: number; count: number; distribution: { score: number; count: number }[]; flagged: number; byService: { service: ServiceType; avg: number; count: number }[] }>;
}
export interface NotificationsService {
  campaigns(p: ListParams): Promise<Paged<NotificationCampaign & { createdByName: string }>>;
  templates(): Promise<NotificationTemplate[]>;
  saveTemplate(t: Omit<NotificationTemplate, 'updatedAt'>): Promise<void>;
  deleteTemplate(id: string): Promise<void>;
  send(input: { title: string; body: string; audience: Audience; recipientIds?: string[]; scheduleAt?: string }): Promise<NotificationCampaign>;
  audienceSize(audience: Audience, recipientIds?: string[]): Promise<number>;
  inbox(): Promise<AdminNotification[]>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
}
export interface SupportService {
  list(p: ListParams, canReadContent: boolean): Promise<Paged<ConversationRow>>;
  get(id: string, canReadContent: boolean): Promise<{ conversation: ConversationRow; messages: Conversation['messages'] | null; report?: ReportRow }>;
}
export interface MasterData {
  countries: Country[];
  governorates: Governorate[];
  cities: City[];
  transportMethods: TransportMethodItem[];
  vehicleTypes: VehicleType[];
  categories: ShipmentCategory[];
  banners: DiscoveryBanner[];
}
export type MasterCollection = keyof MasterData;
export interface MasterDataService {
  all(): Promise<MasterData>;
  upsert<K extends MasterCollection>(collection: K, item: MasterData[K][number]): Promise<void>;
  toggle(collection: MasterCollection, id: string): Promise<void>;
  remove(collection: MasterCollection, id: string): Promise<void>;
}
export interface AnalyticsService {
  section(section: AnalyticsSection, range: DateRangeKey): Promise<AnalyticsData>;
}
export interface AdminsService {
  list(p: ListParams): Promise<Paged<AdminRow>>;
  save(a: Omit<AdminUser, 'createdAt'> & { createdAt?: string }): Promise<void>;
  setStatus(id: string, status: AdminUser['status']): Promise<void>;
  roles(): Promise<(Role & { members: number })[]>;
  saveRole(r: Role): Promise<void>;
  setPermission(roleId: string, permission: Permission, enabled: boolean): Promise<void>;
  audit(p: ListParams): Promise<Paged<AuditRow>>;
}
export interface SettingsService {
  get(): Promise<PlatformSettings>;
  update<K extends keyof PlatformSettings>(section: K, value: PlatformSettings[K]): Promise<void>;
}
export interface SearchService {
  search(q: string): Promise<SearchResult[]>;
}
export interface DemoService {
  reset(): Promise<void>;
}

export interface Services {
  auth: AuthService;
  dashboard: DashboardService;
  customers: CustomersService;
  captains: CaptainsService;
  verification: VerificationService;
  trips: TripsService;
  shipments: ShipmentsService;
  rides: RidesService;
  negotiations: NegotiationsService;
  packages: PackagesService;
  subscriptions: SubscriptionsService;
  tracking: TrackingService;
  deliveryIssues: DeliveryIssuesService;
  reports: ReportsService;
  ratings: RatingsService;
  notifications: NotificationsService;
  support: SupportService;
  masterData: MasterDataService;
  analytics: AnalyticsService;
  admins: AdminsService;
  settings: SettingsService;
  search: SearchService;
  demo: DemoService;
}
