/* Khodny Maak — admin domain model (conceptual model: SRS §9). ISO date strings throughout. */

export type ISODate = string;

/** Exactly three primary services (SRS §1.4). Trips are NOT a service. */
export type ServiceType = 'local_shipping' | 'international_shipping' | 'passenger_rides';
export const SERVICES: ServiceType[] = ['local_shipping', 'international_shipping', 'passenger_rides'];

export type TransportMethod = 'private_vehicle' | 'public_transport' | 'flight';
export type PublicTransportKind = 'train' | 'bus' | 'microbus' | 'other';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Place {
  countryId: string;
  governorateId?: string;
  cityId: string;
  label: string;
}

/* ---------------- Master data ---------------- */
export interface Country { id: string; name: string; code: string; dialCode: string; active: boolean; geo: GeoPoint }
export interface Governorate { id: string; name: string; countryId: string; active: boolean }
export interface City { id: string; name: string; governorateId?: string; countryId: string; active: boolean; geo: GeoPoint }
export interface TransportMethodItem { id: TransportMethod; name: string; description: string; allowsPassengers: boolean; requiresVehicle: boolean; active: boolean }
export interface VehicleType { id: string; name: string; maxSeats: number; active: boolean }
export interface ShipmentCategory {
  id: string;
  name: string;
  /** Platform-level restriction (DEC-13 pending — proposal only). */
  restricted: boolean;
  restrictionNote?: string;
  appliesTo: ServiceType[];
  active: boolean;
}
export interface DiscoveryBanner {
  id: string;
  audience: 'customer' | 'captain';
  service: ServiceType | 'public_transport';
  label: string;
  title: string;
  body: string;
  cta: string;
  image: string;
  order: number;
  active: boolean;
}

/* ---------------- Accounts ---------------- */
export type AccountStatus = 'active' | 'suspended';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  cityId: string;
  status: AccountStatus;
  joinedAt: ISODate;
  lastActiveAt: ISODate;
  addressesCount: number;
  suspendedReason?: string;
}

export type VerificationStatus = 'new_pending' | 'under_review' | 'needs_completion' | 'verified';
export type DocumentType = 'national_id' | 'passport';

export interface VerificationEvent {
  id: string;
  at: ISODate;
  status: VerificationStatus;
  actor: string;
  note?: string;
}

export interface CaptainVerification {
  status: VerificationStatus;
  documentType: DocumentType;
  /** Synthetic, masked document number — never a real document. */
  documentRef: string;
  submittedAt: ISODate;
  reviewedAt?: ISODate;
  reviewerId?: string;
  notes: string[];
  history: VerificationEvent[];
  missingItems?: string[];
}

export interface Vehicle {
  typeId: string;
  model: string;
  year: number;
  color: string;
  plate: string;
  seats: number;
  cargoCapacityKg: number;
}

export interface Captain {
  id: string;
  name: string;
  phone: string;
  email?: string;
  cityId: string;
  status: AccountStatus;
  joinedAt: ISODate;
  lastActiveAt: ISODate;
  services: ServiceType[];
  transportMethods: TransportMethod[];
  publicTransportKinds?: PublicTransportKind[];
  /** Present only when passenger rides is selected (BR-009). */
  vehicle?: Vehicle;
  verification: CaptainVerification;
  suspendedReason?: string;
}

/* ---------------- Trips ---------------- */
export type TripType = 'domestic' | 'international';
export type TripStatus = 'upcoming' | 'ongoing' | 'completed' | 'cancelled';

export interface TripShippingConfig {
  maxWeightKg: number;
  maxPieces: number;
  maxPieceDimensionsCm?: string;
  acceptedCategoryIds: string[];
  rejectedCategoryIds: string[];
  initialPrice: number;
}
export interface TripPassengerConfig {
  seats: number;
  initialPricePerSeat: number;
}

export interface TimelineEvent {
  id: string;
  at: ISODate;
  label: string;
  actor: string;
  tone?: 'default' | 'success' | 'warning' | 'error' | 'info';
  note?: string;
}

export interface Trip {
  id: string;
  captainId: string;
  type: TripType;
  transport: TransportMethod;
  publicTransportKind?: PublicTransportKind;
  origin: Place;
  destination: Place;
  departAt: ISODate;
  arriveAt?: ISODate;
  status: TripStatus;
  shipping?: TripShippingConfig;
  /** Never present on public-transport or international trips (BR-006/007). */
  passengers?: TripPassengerConfig;
  notes?: string;
  createdAt: ISODate;
  disrupted?: boolean;
  timeline: TimelineEvent[];
}

/* ---------------- Requests & negotiation ---------------- */
export type RequestStage =
  | 'new'
  | 'negotiating'
  | 'price_agreed'
  | 'awaiting_final_confirmation'
  | 'confirmed'
  | 'rejected'
  | 'cancelled_by_customer'
  | 'confirmation_failed'
  | 'insufficient_capacity';

export type OfferKind = 'initial' | 'counter' | 'new_offer';
export type OfferStatus = 'current' | 'accepted' | 'rejected' | 'superseded';

export interface PriceOffer {
  id: string;
  by: 'captain' | 'customer';
  kind: OfferKind;
  amount: number;
  at: ISODate;
  status: OfferStatus;
}

export interface ShipmentRequestDetails {
  categoryId: string;
  weightKg: number;
  pieces: number;
  description: string;
}

export interface BookingRequest {
  id: string; // KM-xxxxx for shipments, RD-xxxx for rides
  service: ServiceType;
  tripId: string;
  customerId: string;
  captainId: string;
  stage: RequestStage;
  awaiting?: 'captain' | 'customer';
  offers: PriceOffer[];
  agreedPrice?: number;
  createdAt: ISODate;
  updatedAt: ISODate;
  confirmedAt?: ISODate;
  shipment?: ShipmentRequestDetails;
  seatsRequested?: number;
  closedReason?: string;
}

/* ---------------- Shipments ---------------- */
export type ShipmentStatus =
  | 'confirmed'
  | 'awaiting_pickup'
  | 'ready_for_pickup'
  | 'picked_up'
  | 'in_transit'
  | 'arrived'
  | 'awaiting_delivery_confirmation'
  | 'verifying'
  | 'delivered'
  | 'pickup_failed'
  | 'delivery_failed'
  | 'cancelled';

export type TrackingState = 'not_started' | 'updating' | 'last_known' | 'paused' | 'unavailable' | 'ended';
export type SharingState = 'not_enabled' | 'active' | 'paused' | 'stopped' | 'permission_denied' | 'declined';

export interface ReportedPoint extends GeoPoint {
  at: ISODate;
  accuracyM: number;
}

export interface ShipmentTracking {
  state: TrackingState;
  sharing: SharingState;
  plannedRoute: GeoPoint[];
  reportedPoints: ReportedPoint[];
  lastReportedAt?: ISODate;
  endedAt?: ISODate;
}

export type VerificationAttemptResult = 'success' | 'wrong_code' | 'expired' | 'service_unavailable';
export interface DeliveryAttempt {
  id: string;
  at: ISODate;
  result: VerificationAttemptResult;
}

export interface Receiver {
  name: string;
  phone: string;
  address: string;
  notes?: string;
}

export interface Shipment {
  id: string; // same reference as the request (KM-…)
  service: Exclude<ServiceType, 'passenger_rides'>;
  tripId: string;
  customerId: string;
  captainId: string;
  categoryId: string;
  weightKg: number;
  pieces: number;
  description: string;
  agreedPrice: number;
  receiver: Receiver;
  status: ShipmentStatus;
  pickupArea: string;
  timeline: TimelineEvent[];
  tracking: ShipmentTracking;
  /** Outcomes only — the secret delivery code is never stored or shown (NFR-SEC-04). */
  deliveryAttempts: DeliveryAttempt[];
  createdAt: ISODate;
  pickedUpAt?: ISODate;
  arrivedAt?: ISODate;
  deliveredAt?: ISODate;
  failureReason?: string;
}

/* ---------------- Rides ---------------- */
export type RideStatus = 'confirmed' | 'upcoming' | 'ongoing' | 'completed' | 'cancelled' | 'failed';
export interface RideBooking {
  id: string; // RD-…
  tripId: string;
  customerId: string;
  captainId: string;
  passengers: number;
  agreedPrice: number;
  status: RideStatus;
  pickupArea: string;
  timeline: TimelineEvent[];
  cancellation?: { by: 'customer' | 'captain' | 'system'; reason: string; at: ISODate };
  createdAt: ISODate;
  startedAt?: ISODate;
  completedAt?: ISODate;
}

/* ---------------- Packages (customer privileges) ---------------- */
export interface PackageTemplate {
  id: string;
  name: string;
  description: string;
  /** null = unlimited usage */
  usageLimit: number | null;
  validityDays: number;
  services: ServiceType[];
  active: boolean;
  createdAt: ISODate;
}
export type CustomerPackageStatus = 'active' | 'near_expiry' | 'exhausted' | 'expired' | 'deactivated';
export interface CustomerPackage {
  id: string;
  customerId: string;
  templateId: string;
  usageLimit: number | null;
  used: number;
  activatedAt: ISODate;
  expiresAt: ISODate;
  activatedBy: string;
  deactivatedAt?: ISODate;
  note?: string;
}

/* ---------------- Captain subscriptions ---------------- */
export interface SubscriptionPlan {
  id: string;
  name: string;
  durationDays: number;
  /** Illustrative only — pricing pending DEC-02. */
  illustrativePrice: number;
  description: string;
  active: boolean;
}
export type SubscriptionStatus = 'not_activated' | 'active' | 'expiring' | 'expired' | 'suspended';
export interface SubscriptionEvent {
  id: string;
  at: ISODate;
  action: 'activated' | 'renewed' | 'expired' | 'suspended' | 'resumed';
  by: string;
  planId: string;
  amount?: number;
}
export interface CaptainSubscription {
  id: string;
  captainId: string;
  planId?: string;
  startAt?: ISODate;
  endAt?: ISODate;
  suspended?: boolean;
  history: SubscriptionEvent[];
}

/* ---------------- Reports & incidents ---------------- */
export type ReportCategory =
  | 'pickup_failure'
  | 'delivery_failure'
  | 'trip_disruption'
  | 'item_mismatch'
  | 'behavior'
  | 'delivery_verification'
  | 'safety'
  | 'other';
export type ReportStatus = 'open' | 'in_review' | 'awaiting_info' | 'resolved' | 'closed';
export type Priority = 'low' | 'medium' | 'high' | 'critical';
export type EntityKind = 'shipment' | 'ride' | 'trip' | 'customer' | 'captain' | 'rating' | 'request';
export interface EntityLink { kind: EntityKind; id: string }

export interface ReportNote { id: string; at: ISODate; by: string; text: string }
export interface Report {
  id: string;
  category: ReportCategory;
  title: string;
  description: string;
  reporter: { role: 'customer' | 'captain' | 'system'; id?: string };
  links: EntityLink[];
  status: ReportStatus;
  priority: Priority;
  assigneeId?: string;
  notes: ReportNote[];
  history: TimelineEvent[];
  createdAt: ISODate;
  updatedAt: ISODate;
  resolution?: string;
}

export type DeliveryIssueType = 'failed_attempts' | 'expired_code' | 'service_unavailable';
export type DeliveryIssueStatus = 'open' | 'under_review' | 'escalated' | 'resolved';
export interface DeliveryIssue {
  id: string;
  shipmentId: string;
  type: DeliveryIssueType;
  status: DeliveryIssueStatus;
  attempts: number;
  linkedReportId?: string;
  reviewNotes: ReportNote[];
  reissueRequested?: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/* ---------------- Ratings ---------------- */
export interface Rating {
  id: string;
  bookingId: string;
  service: ServiceType;
  customerId: string;
  captainId: string;
  score: 1 | 2 | 3 | 4 | 5;
  comment?: string;
  createdAt: ISODate;
  flag?: { reason: string; by: 'captain' | 'system'; status: 'pending' | 'kept' | 'hidden'; at: ISODate };
}

/* ---------------- Notifications ---------------- */
export type Audience = 'all_customers' | 'all_captains' | 'customers_with_package' | 'unverified_captains' | 'specific';
export interface NotificationTemplate {
  id: string;
  name: string;
  title: string;
  body: string;
  audience: Audience;
  category: 'operational' | 'account' | 'verification' | 'subscription' | 'package' | 'announcement';
  updatedAt: ISODate;
}
export interface NotificationCampaign {
  id: string;
  title: string;
  body: string;
  audience: Audience;
  recipientIds?: string[];
  recipientsCount: number;
  status: 'sent' | 'scheduled' | 'draft';
  channel: 'in_app';
  sentAt?: ISODate;
  scheduledFor?: ISODate;
  createdBy: string;
  createdAt: ISODate;
  readRate?: number;
}
export interface AdminNotification {
  id: string;
  title: string;
  body: string;
  at: ISODate;
  read: boolean;
  tone: 'info' | 'success' | 'warning' | 'error';
  link?: string;
}

/* ---------------- Support conversations ---------------- */
export interface ChatMessage { id: string; from: 'customer' | 'captain' | 'system'; text: string; at: ISODate }
export interface Conversation {
  id: string;
  bookingId: string;
  service: ServiceType;
  customerId: string;
  captainId: string;
  /** Admin can read message content ONLY when linked to a report (proposed policy). */
  linkedReportId?: string;
  readOnly: boolean;
  lastMessageAt: ISODate;
  messages: ChatMessage[];
}

/* ---------------- Administration ---------------- */
export type Permission =
  | 'overview.view'
  | 'customers.view' | 'customers.manage'
  | 'captains.view' | 'captains.manage'
  | 'verification.view' | 'verification.review'
  | 'trips.view'
  | 'shipments.view' | 'shipments.receiver'
  | 'rides.view'
  | 'negotiations.view'
  | 'packages.view' | 'packages.manage'
  | 'subscriptions.view' | 'subscriptions.manage'
  | 'tracking.view'
  | 'delivery.view' | 'delivery.review'
  | 'reports.view' | 'reports.manage'
  | 'ratings.view' | 'ratings.moderate'
  | 'notifications.view' | 'notifications.send'
  | 'support.view' | 'support.conversations'
  | 'masterdata.view' | 'masterdata.manage'
  | 'analytics.view' | 'analytics.export'
  | 'admins.view' | 'admins.manage'
  | 'settings.view' | 'settings.manage'
  | 'audit.view';

export interface Role { id: string; name: string; description: string; permissions: Permission[]; system: boolean }
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  roleId: string;
  status: 'active' | 'disabled';
  lastLoginAt?: ISODate;
  createdAt: ISODate;
  twoFactor: boolean;
}
export interface AuditEntry {
  id: string;
  at: ISODate;
  actorId: string;
  action: string;
  entity: EntityLink | { kind: string; id: string };
  summary: string;
}

export interface PlatformSettings {
  general: { platformName: string; supportEmail: string; supportPhone: string; timezone: string; maintenanceMode: boolean };
  localization: { defaultLanguage: 'ar'; currency: 'EGP'; dateFormat: 'dd/MM/yyyy' | 'yyyy-MM-dd'; numerals: 'latn' | 'arab' };
  notifications: { adminDigest: boolean; criticalReportsAlert: boolean; verificationQueueAlert: boolean; quietHours: boolean };
  verification: { requireSelfie: boolean; reviewSlaHours: number; allowPassport: boolean };
  subscriptions: { expiryReminderDays: number; graceDays: number };
  packages: { nearExpiryDays: number; nearExhaustionPercent: number };
  cancellation: { allowAdminNotes: boolean };
  tracking: { showAccuracy: boolean };
  security: { sessionTimeoutMinutes: number; enforce2fa: boolean; ipAllowlist: string };
  integrations: { maps: 'none'; sms: 'none'; push: 'none'; payments: 'none'; identity: 'none' };
}

export interface AdminActivity {
  id: string;
  at: ISODate;
  kind: 'booking' | 'verification' | 'shipment' | 'report' | 'package' | 'subscription' | 'trip' | 'negotiation';
  text: string;
  link?: string;
}
