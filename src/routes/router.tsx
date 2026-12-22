import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { AppShell } from '@/layouts/AppShell';
import { RequireAuth, RequirePerm } from './guards';
import type { Permission } from '@/types/domain';
import { RouteError } from '@/features/misc/RouteError';

const L = (f: () => Promise<{ default: ComponentType }>): LazyExoticComponent<ComponentType> => lazy(f);

const Login = L(() => import('@/features/auth/LoginPage'));
const pages = {
  overview: L(() => import('@/features/overview/OverviewPage')),
  analytics: L(() => import('@/features/analytics/AnalyticsPage')),
  customers: L(() => import('@/features/customers/CustomersPage')),
  customer: L(() => import('@/features/customers/CustomerDetailPage')),
  captains: L(() => import('@/features/captains/CaptainsPage')),
  captain: L(() => import('@/features/captains/CaptainDetailPage')),
  verification: L(() => import('@/features/verification/VerificationPage')),
  trips: L(() => import('@/features/trips/TripsPage')),
  trip: L(() => import('@/features/trips/TripDetailPage')),
  localShipments: L(() => import('@/features/shipments/LocalShipmentsPage')),
  intlShipments: L(() => import('@/features/shipments/InternationalShipmentsPage')),
  shipment: L(() => import('@/features/shipments/ShipmentDetailPage')),
  rides: L(() => import('@/features/rides/RidesPage')),
  ride: L(() => import('@/features/rides/RideDetailPage')),
  negotiations: L(() => import('@/features/negotiations/NegotiationsPage')),
  tracking: L(() => import('@/features/tracking/TrackingPage')),
  delivery: L(() => import('@/features/delivery/DeliveryIssuesPage')),
  packages: L(() => import('@/features/packages/PackagesPage')),
  subscriptions: L(() => import('@/features/subscriptions/SubscriptionsPage')),
  reports: L(() => import('@/features/reports/ReportsPage')),
  report: L(() => import('@/features/reports/ReportDetailPage')),
  ratings: L(() => import('@/features/ratings/RatingsPage')),
  support: L(() => import('@/features/support/SupportPage')),
  notifications: L(() => import('@/features/notifications/NotificationsPage')),
  masterData: L(() => import('@/features/masterdata/MasterDataPage')),
  admins: L(() => import('@/features/admins/AdminsPage')),
  settings: L(() => import('@/features/settings/SettingsPage')),
  profile: L(() => import('@/features/profile/ProfilePage')),
  notFound: L(() => import('@/features/misc/NotFoundPage')),
};

const guarded = (path: string, Page: LazyExoticComponent<ComponentType>, perm: Permission | Permission[]): RouteObject => ({
  path,
  element: (
    <RequirePerm perm={perm}>
      <Page />
    </RequirePerm>
  ),
});

export const routes: RouteObject[] = [
  { path: '/login', element: <Login />, errorElement: <RouteError /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    errorElement: <RouteError />,
    children: [
      { index: true, element: guarded('', pages.overview, 'overview.view').element },
      guarded('analytics', pages.analytics, 'analytics.view'),
      guarded('customers', pages.customers, 'customers.view'),
      guarded('customers/:id', pages.customer, 'customers.view'),
      guarded('captains', pages.captains, 'captains.view'),
      guarded('captains/:id', pages.captain, 'captains.view'),
      guarded('verification', pages.verification, 'verification.view'),
      guarded('trips', pages.trips, 'trips.view'),
      guarded('trips/:id', pages.trip, 'trips.view'),
      guarded('shipments/local', pages.localShipments, 'shipments.view'),
      guarded('shipments/international', pages.intlShipments, 'shipments.view'),
      guarded('shipments/:id', pages.shipment, 'shipments.view'),
      guarded('rides', pages.rides, 'rides.view'),
      guarded('rides/:id', pages.ride, 'rides.view'),
      guarded('negotiations', pages.negotiations, 'negotiations.view'),
      guarded('negotiations/:id', pages.negotiations, 'negotiations.view'),
      guarded('tracking', pages.tracking, 'tracking.view'),
      guarded('delivery-issues', pages.delivery, 'delivery.view'),
      guarded('packages', pages.packages, 'packages.view'),
      guarded('subscriptions', pages.subscriptions, 'subscriptions.view'),
      guarded('reports', pages.reports, 'reports.view'),
      guarded('reports/:id', pages.report, 'reports.view'),
      guarded('ratings', pages.ratings, 'ratings.view'),
      guarded('support', pages.support, 'support.view'),
      guarded('notifications', pages.notifications, 'notifications.view'),
      guarded('master-data', pages.masterData, 'masterdata.view'),
      guarded('admins', pages.admins, ['admins.view', 'audit.view']),
      guarded('settings', pages.settings, 'settings.view'),
      { path: 'profile', element: <pages.profile /> },
      { path: '*', element: <pages.notFound /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
