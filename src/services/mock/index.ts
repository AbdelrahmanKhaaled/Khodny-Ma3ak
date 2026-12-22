import type { Services } from '@/services/contracts';
import { authMock } from './auth';
import { dashboardMock } from './dashboard';
import { captainsMock, customersMock, verificationMock } from './people';
import { deliveryIssuesMock, negotiationsMock, ridesMock, shipmentsMock, trackingMock, tripsMock } from './operations';
import { packagesMock, subscriptionsMock } from './monetization';
import { notificationsMock, ratingsMock, reportsMock, supportMock } from './quality';
import { adminsMock, analyticsMock, demoMock, masterDataMock, searchMock, settingsMock } from './platform';

export const mockServices: Services = {
  auth: authMock,
  dashboard: dashboardMock,
  customers: customersMock,
  captains: captainsMock,
  verification: verificationMock,
  trips: tripsMock,
  shipments: shipmentsMock,
  rides: ridesMock,
  negotiations: negotiationsMock,
  packages: packagesMock,
  subscriptions: subscriptionsMock,
  tracking: trackingMock,
  deliveryIssues: deliveryIssuesMock,
  reports: reportsMock,
  ratings: ratingsMock,
  notifications: notificationsMock,
  support: supportMock,
  masterData: masterDataMock,
  analytics: analyticsMock,
  admins: adminsMock,
  settings: settingsMock,
  search: searchMock,
  demo: demoMock,
};
export { setSimulateErrors, simulateErrorsEnabled } from './core';
