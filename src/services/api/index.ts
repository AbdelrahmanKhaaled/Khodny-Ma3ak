/**
 * HTTP adapters implementing the same contracts as the mock layer. Endpoints are a PROPOSED REST shape
 * (documented in docs/FRONTEND_ARCHITECTURE.md) to be agreed with the backend team.
 */
import type { Services } from '@/services/contracts';
import { http, toQuery } from './http';

const enc = encodeURIComponent;

export const apiServices: Services = {
  auth: {
    login: (email, password, remember) => http.post('/auth/login', { email, password, remember }),
    me: () => http.get('/auth/me'),
    requestPasswordReset: (email) => http.post('/auth/password-reset', { email }),
  },
  dashboard: { overview: (range) => http.get(`/dashboard/overview?range=${range}`) },
  customers: {
    list: (p) => http.get(`/customers${toQuery(p)}`),
    get: (id) => http.get(`/customers/${enc(id)}`),
    setStatus: (id, status, reason) => http.patch(`/customers/${enc(id)}/status`, { status, reason }),
  },
  captains: {
    list: (p) => http.get(`/captains${toQuery(p)}`),
    get: (id) => http.get(`/captains/${enc(id)}`),
    setStatus: (id, status, reason) => http.patch(`/captains/${enc(id)}/status`, { status, reason }),
  },
  verification: {
    queue: (p) => http.get(`/verification${toQuery(p)}`),
    decide: (id, decision, note, missingItems) => http.post(`/verification/${enc(id)}/decisions`, { decision, note, missingItems }),
    addNote: (id, note) => http.post(`/verification/${enc(id)}/notes`, { note }),
  },
  trips: { list: (p) => http.get(`/trips${toQuery(p)}`), get: (id) => http.get(`/trips/${enc(id)}`) },
  shipments: {
    list: (p) => http.get(`/shipments${toQuery(p)}`),
    get: (id) => http.get(`/shipments/${enc(id)}`),
    logReceiverAccess: (id) => http.post(`/shipments/${enc(id)}/receiver-access`),
  },
  rides: { list: (p) => http.get(`/rides${toQuery(p)}`), get: (id) => http.get(`/rides/${enc(id)}`) },
  negotiations: {
    list: (p) => http.get(`/requests${toQuery(p)}`),
    get: (id) => http.get(`/requests/${enc(id)}`),
    stageCounts: () => http.get('/requests/stage-counts'),
  },
  packages: {
    templates: () => http.get('/package-templates'),
    saveTemplate: (t) => http.put(`/package-templates/${enc(t.id)}`, t),
    activations: (p) => http.get(`/package-activations${toQuery(p)}`),
    activate: (input) => http.post('/package-activations', input),
    deactivate: (id, reason) => http.post(`/package-activations/${enc(id)}/deactivate`, { reason }),
    extend: (id, extraDays) => http.post(`/package-activations/${enc(id)}/extend`, { extraDays }),
  },
  subscriptions: {
    list: (p) => http.get(`/subscriptions${toQuery(p)}`),
    plans: () => http.get('/subscription-plans'),
    savePlan: (p) => http.put(`/subscription-plans/${enc(p.id)}`, p),
    activate: (captainId, planId) => http.post(`/subscriptions/${enc(captainId)}/activate`, { planId }),
    renew: (captainId) => http.post(`/subscriptions/${enc(captainId)}/renew`),
    setSuspended: (captainId, suspended) => http.patch(`/subscriptions/${enc(captainId)}`, { suspended }),
    revenue: (range) => http.get(`/subscriptions/revenue?range=${range}`),
  },
  tracking: { list: (p) => http.get(`/tracking/shipments${toQuery(p)}`) },
  deliveryIssues: {
    list: (p) => http.get(`/delivery-issues${toQuery(p)}`),
    setStatus: (id, status, note) => http.patch(`/delivery-issues/${enc(id)}`, { status, note }),
    addNote: (id, note) => http.post(`/delivery-issues/${enc(id)}/notes`, { note }),
    requestReissue: (id, note) => http.post(`/delivery-issues/${enc(id)}/reissue-requests`, { note }),
    linkReport: (id) => http.post(`/delivery-issues/${enc(id)}/report`),
  },
  reports: {
    list: (p) => http.get(`/reports${toQuery(p)}`),
    get: (id) => http.get(`/reports/${enc(id)}`),
    assign: (id, adminId) => http.post(`/reports/${enc(id)}/assignee`, { adminId }),
    addNote: (id, text) => http.post(`/reports/${enc(id)}/notes`, { text }),
    setStatus: (id, status, resolution) => http.patch(`/reports/${enc(id)}/status`, { status, resolution }),
    setPriority: (id, priority) => http.patch(`/reports/${enc(id)}/priority`, { priority }),
    create: (input) => http.post('/reports', input),
  },
  ratings: {
    list: (p) => http.get(`/ratings${toQuery(p)}`),
    moderate: (id, decision) => http.post(`/ratings/${enc(id)}/moderation`, { decision }),
    summary: () => http.get('/ratings/summary'),
  },
  notifications: {
    campaigns: (p) => http.get(`/notification-campaigns${toQuery(p)}`),
    templates: () => http.get('/notification-templates'),
    saveTemplate: (t) => http.put(`/notification-templates/${enc(t.id)}`, t),
    deleteTemplate: (id) => http.del(`/notification-templates/${enc(id)}`),
    send: (input) => http.post('/notification-campaigns', input),
    audienceSize: (audience, ids) => http.post('/notification-campaigns/audience-size', { audience, ids }),
    inbox: () => http.get('/me/notifications'),
    markRead: (id) => http.post(`/me/notifications/${enc(id)}/read`),
    markAllRead: () => http.post('/me/notifications/read-all'),
  },
  support: {
    list: (p) => http.get(`/conversations${toQuery(p)}`),
    get: (id) => http.get(`/conversations/${enc(id)}`),
  },
  masterData: {
    all: () => http.get('/master-data'),
    upsert: (collection, item) => http.put(`/master-data/${collection}/${enc(item.id)}`, item),
    toggle: (collection, id) => http.post(`/master-data/${collection}/${enc(id)}/toggle`),
    remove: (collection, id) => http.del(`/master-data/${collection}/${enc(id)}`),
  },
  analytics: { section: (section, range) => http.get(`/analytics/${section}?range=${range}`) },
  admins: {
    list: (p) => http.get(`/admins${toQuery(p)}`),
    save: (a) => http.put(`/admins/${enc(a.id)}`, a),
    setStatus: (id, status) => http.patch(`/admins/${enc(id)}`, { status }),
    roles: () => http.get('/roles'),
    saveRole: (r) => http.put(`/roles/${enc(r.id)}`, r),
    setPermission: (roleId, permission, enabled) => http.patch(`/roles/${enc(roleId)}/permissions`, { permission, enabled }),
    audit: (p) => http.get(`/audit-log${toQuery(p)}`),
  },
  settings: { get: () => http.get('/settings'), update: (section, value) => http.put(`/settings/${section}`, value) },
  search: { search: (q) => http.get(`/search?q=${enc(q)}`) },
  demo: { reset: () => Promise.resolve() },
};
