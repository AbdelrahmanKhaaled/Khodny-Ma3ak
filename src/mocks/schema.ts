import type {
  AdminNotification, AdminUser, AuditEntry, BookingRequest, Captain, CaptainSubscription, City, Conversation, Country,
  Customer, CustomerPackage, DeliveryIssue, DiscoveryBanner, Governorate, NotificationCampaign, NotificationTemplate,
  PackageTemplate, PlatformSettings, Rating, Report, RideBooking, Role, Shipment, ShipmentCategory, SubscriptionPlan,
  TransportMethodItem, Trip, VehicleType,
} from '@/types/domain';

export const DB_VERSION = 3;

export interface Database {
  version: number;
  seededAt: string;
  countries: Country[];
  governorates: Governorate[];
  cities: City[];
  transportMethods: TransportMethodItem[];
  vehicleTypes: VehicleType[];
  categories: ShipmentCategory[];
  banners: DiscoveryBanner[];
  customers: Customer[];
  captains: Captain[];
  trips: Trip[];
  requests: BookingRequest[];
  shipments: Shipment[];
  rides: RideBooking[];
  packageTemplates: PackageTemplate[];
  customerPackages: CustomerPackage[];
  plans: SubscriptionPlan[];
  subscriptions: CaptainSubscription[];
  reports: Report[];
  deliveryIssues: DeliveryIssue[];
  ratings: Rating[];
  templates: NotificationTemplate[];
  campaigns: NotificationCampaign[];
  adminNotifications: AdminNotification[];
  conversations: Conversation[];
  roles: Role[];
  admins: AdminUser[];
  audit: AuditEntry[];
  settings: PlatformSettings;
}
