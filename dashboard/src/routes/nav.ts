import {
  LayoutDashboard, LineChart, Users, IdCard, ShieldCheck, Route as RouteIcon, Package, Globe2, Car, Handshake, MapPinned, KeyRound,
  Gift, BadgeCheck, Flag, Star, MessagesSquare, Bell, Database, UserCog, Settings, Boxes, type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@/types/domain';
import { t } from '@/i18n';

export interface NavLeaf { key: string; label: string; to: string; icon: LucideIcon; perm: Permission; badge?: 'verification' | 'reports' | 'delivery' }
export interface NavNode extends Omit<NavLeaf, 'to'> { to?: string; children?: NavLeaf[] }
export interface NavGroup { id: keyof typeof t.nav.groups; items: NavNode[] }

export const NAV: NavGroup[] = [
  {
    id: 'main',
    items: [
      { key: 'overview', label: t.nav.overview, to: '/', icon: LayoutDashboard, perm: 'overview.view' },
      { key: 'analytics', label: t.nav.analytics, to: '/analytics', icon: LineChart, perm: 'analytics.view' },
    ],
  },
  {
    id: 'users',
    items: [
      { key: 'customers', label: t.nav.customers, to: '/customers', icon: Users, perm: 'customers.view' },
      { key: 'captains', label: t.nav.captains, to: '/captains', icon: IdCard, perm: 'captains.view' },
      { key: 'verification', label: t.nav.verification, to: '/verification', icon: ShieldCheck, perm: 'verification.view', badge: 'verification' },
    ],
  },
  {
    id: 'operations',
    items: [
      { key: 'trips', label: t.nav.trips, to: '/trips', icon: RouteIcon, perm: 'trips.view' },
      {
        key: 'shipping', label: t.nav.shipping, icon: Boxes, perm: 'shipments.view',
        children: [
          { key: 'local', label: t.nav.localShipping, to: '/shipments/local', icon: Package, perm: 'shipments.view' },
          { key: 'intl', label: t.nav.internationalShipping, to: '/shipments/international', icon: Globe2, perm: 'shipments.view' },
        ],
      },
      { key: 'rides', label: t.nav.rides, to: '/rides', icon: Car, perm: 'rides.view' },
      { key: 'negotiations', label: t.nav.negotiations, to: '/negotiations', icon: Handshake, perm: 'negotiations.view' },
      { key: 'tracking', label: t.nav.tracking, to: '/tracking', icon: MapPinned, perm: 'tracking.view' },
      { key: 'delivery', label: t.nav.deliveryIssues, to: '/delivery-issues', icon: KeyRound, perm: 'delivery.view', badge: 'delivery' },
    ],
  },
  {
    id: 'monetization',
    items: [
      { key: 'packages', label: t.nav.packages, to: '/packages', icon: Gift, perm: 'packages.view' },
      { key: 'subscriptions', label: t.nav.subscriptions, to: '/subscriptions', icon: BadgeCheck, perm: 'subscriptions.view' },
    ],
  },
  {
    id: 'quality',
    items: [
      { key: 'reports', label: t.nav.reports, to: '/reports', icon: Flag, perm: 'reports.view', badge: 'reports' },
      { key: 'ratings', label: t.nav.ratings, to: '/ratings', icon: Star, perm: 'ratings.view' },
      { key: 'support', label: t.nav.support, to: '/support', icon: MessagesSquare, perm: 'support.view' },
      { key: 'notifications', label: t.nav.notifications, to: '/notifications', icon: Bell, perm: 'notifications.view' },
    ],
  },
  {
    id: 'platform',
    items: [
      { key: 'masterData', label: t.nav.masterData, to: '/master-data', icon: Database, perm: 'masterdata.view' },
      { key: 'admins', label: t.nav.admins, to: '/admins', icon: UserCog, perm: 'admins.view' },
      { key: 'settings', label: t.nav.settings, to: '/settings', icon: Settings, perm: 'settings.view' },
    ],
  },
];

/** Flat list of navigable pages (command palette, breadcrumbs). */
export const NAV_PAGES: NavLeaf[] = NAV.flatMap((g) => g.items.flatMap((i) => (i.children ? i.children : [i as NavLeaf])));
