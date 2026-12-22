/**
 * Deterministic, interconnected demo dataset. All personal data is fictional; documents are synthetic.
 * Relationships: captain → trips → requests (offers) → shipments / rides → tracking, attempts, ratings,
 * reports, conversations. Packages and subscriptions reference customers / captains.
 */
import type {
  AdminNotification, AdminUser, AuditEntry, BookingRequest, Captain, CaptainSubscription, ChatMessage, Conversation,
  Customer, CustomerPackage, DeliveryAttempt, DeliveryIssue, GeoPoint, NotificationCampaign, NotificationTemplate,
  OfferStatus, PackageTemplate, Permission, Place, PriceOffer, Rating, Report, ReportCategory, RideBooking, RideStatus,
  Role, ServiceType, Shipment, ShipmentStatus, SharingState, SubscriptionPlan, TimelineEvent, TrackingState,
  TransportMethod, Trip, TripStatus, VerificationEvent, VerificationStatus,
} from '@/types/domain';
import { createRng, DAY, HOUR, MIN } from './random';
import {
  carColors, carModels, chatLines, cities, countries, discoveryBanners, domesticHubs, femaleNames, governorates,
  intlDestinations, lastNames, latin, maleNames, pickupAreas, plateLetters, ratingComments, shipmentCategories,
  shipmentDescriptions, transportMethods, vehicleTypes,
} from './reference';
import { DB_VERSION, type Database } from './schema';

export const ALL_PERMISSIONS: Permission[] = [
  'overview.view', 'customers.view', 'customers.manage', 'captains.view', 'captains.manage', 'verification.view',
  'verification.review', 'trips.view', 'shipments.view', 'shipments.receiver', 'rides.view', 'negotiations.view',
  'packages.view', 'packages.manage', 'subscriptions.view', 'subscriptions.manage', 'tracking.view', 'delivery.view',
  'delivery.review', 'reports.view', 'reports.manage', 'ratings.view', 'ratings.moderate', 'notifications.view',
  'notifications.send', 'support.view', 'support.conversations', 'masterdata.view', 'masterdata.manage',
  'analytics.view', 'analytics.export', 'admins.view', 'admins.manage', 'settings.view', 'settings.manage', 'audit.view',
];

export const DEMO_ADMIN_EMAIL = 'admin@khodnymaak.com';

export function createSeed(nowMs = Date.now()): Database {
  const rng = createRng(20261213);
  const NOW = Math.floor(nowMs / MIN) * MIN;
  const iso = (ms: number) => new Date(Math.min(ms, NOW + 60 * DAY)).toISOString();
  let seq = 0;
  const uid = (p: string) => `${p}-${(++seq).toString(36)}`;
  const cityById = new Map(cities.map((c) => [c.id, c]));
  const place = (cityId: string): Place => {
    const c = cityById.get(cityId)!;
    const country = countries.find((x) => x.id === c.countryId)!;
    return { countryId: c.countryId, governorateId: c.governorateId, cityId, label: c.countryId === 'EG' ? c.name : `${c.name}، ${country.name}` };
  };
  const phone = () => `+20 1${rng.pick(['0', '1', '2', '5'])} ${rng.int(1000, 9999)} ${rng.int(1000, 9999)}`;
  const personName = (female = rng.chance(0.35)) => `${rng.pick(female ? femaleNames : maleNames)} ${rng.pick(lastNames)}`;
  const emailFor = (name: string, n: number) => {
    const first = latin[name.split(' ')[0]] ?? 'user';
    return `${first}.${n}@mail.example`;
  };
  const audit: AuditEntry[] = [];
  const addAudit = (at: number, actorId: string, action: string, entity: { kind: string; id: string }, summary: string) =>
    audit.push({ id: uid('AU'), at: iso(at), actorId, action, entity, summary });

  /* ---------- Admin roles & users ---------- */
  const P = (...p: Permission[]) => p;
  const roles: Role[] = [
    { id: 'super_admin', name: 'مدير عام (Super Admin)', description: 'صلاحيات كاملة على كل الوحدات والإعدادات والمدراء.', permissions: [...ALL_PERMISSIONS], system: true },
    {
      id: 'ops_manager', name: 'مدير العمليات', description: 'يتابع الرحلات والشحنات والتوصيلات والبلاغات والدعم.', system: true,
      permissions: P('overview.view', 'customers.view', 'customers.manage', 'captains.view', 'captains.manage', 'verification.view', 'trips.view', 'shipments.view', 'shipments.receiver', 'rides.view', 'negotiations.view', 'tracking.view', 'delivery.view', 'delivery.review', 'reports.view', 'reports.manage', 'ratings.view', 'ratings.moderate', 'support.view', 'support.conversations', 'notifications.view', 'notifications.send', 'analytics.view', 'analytics.export', 'masterdata.view', 'packages.view', 'subscriptions.view', 'audit.view'),
    },
    {
      id: 'verification_specialist', name: 'أخصائي التحقق', description: 'يراجع وثائق هوية الكباتن ويعتمدها أو يطلب استكمالها.', system: true,
      permissions: P('overview.view', 'captains.view', 'verification.view', 'verification.review', 'trips.view', 'reports.view'),
    },
    {
      id: 'customer_support', name: 'دعم العملاء', description: 'يتعامل مع البلاغات والمحادثات المرتبطة بها ومشكلات التسليم.', system: true,
      permissions: P('overview.view', 'customers.view', 'captains.view', 'trips.view', 'shipments.view', 'rides.view', 'negotiations.view', 'tracking.view', 'delivery.view', 'delivery.review', 'reports.view', 'reports.manage', 'ratings.view', 'support.view', 'support.conversations', 'notifications.view', 'packages.view'),
    },
    {
      id: 'subscription_manager', name: 'مدير الاشتراكات والباقات', description: 'يدير اشتراكات الكباتن وتفعيل باقات العملاء.', system: true,
      permissions: P('overview.view', 'customers.view', 'captains.view', 'subscriptions.view', 'subscriptions.manage', 'packages.view', 'packages.manage', 'analytics.view', 'notifications.view'),
    },
    {
      id: 'reports_viewer', name: 'مشاهد التقارير', description: 'وصول للقراءة فقط للمؤشرات والتحليلات مع التصدير.', system: true,
      permissions: P('overview.view', 'analytics.view', 'analytics.export', 'customers.view', 'captains.view', 'trips.view', 'shipments.view', 'rides.view', 'reports.view', 'ratings.view', 'subscriptions.view', 'packages.view'),
    },
  ];
  const admins: AdminUser[] = [
    ['AD-01', 'أحمد المصري', DEMO_ADMIN_EMAIL, 'super_admin', 'active'],
    ['AD-02', 'دينا رشاد', 'dina.rashad@khodnymaak.example', 'ops_manager', 'active'],
    ['AD-03', 'مازن الشريف', 'mazen.sherif@khodnymaak.example', 'verification_specialist', 'active'],
    ['AD-04', 'نور عادل', 'nour.adel@khodnymaak.example', 'verification_specialist', 'active'],
    ['AD-05', 'هالة منصور', 'hala.mansour@khodnymaak.example', 'customer_support', 'active'],
    ['AD-06', 'كريم زكي', 'karim.zaki@khodnymaak.example', 'customer_support', 'active'],
    ['AD-07', 'ياسمين فتحي', 'yasmin.fathy@khodnymaak.example', 'subscription_manager', 'active'],
    ['AD-08', 'عمرو جمال', 'amr.gamal@khodnymaak.example', 'reports_viewer', 'active'],
    ['AD-09', 'سامح ناصر', 'sameh.nasser@khodnymaak.example', 'ops_manager', 'disabled'],
  ].map(([id, name, email, roleId, status], i) => ({
    id, name, email, roleId, status: status as AdminUser['status'], phone: phone(),
    createdAt: iso(NOW - (400 - i * 30) * DAY), lastLoginAt: status === 'active' ? iso(NOW - rng.int(5, 3000) * MIN) : iso(NOW - 40 * DAY),
    twoFactor: i < 4,
  }));
  const verifiers = ['AD-03', 'AD-04', 'AD-01'];
  const supportAgents = ['AD-05', 'AD-06', 'AD-02'];

  /* ---------- Customers ---------- */
  const customers: Customer[] = [];
  const addCustomer = (name: string, joinedDaysAgo: number, cityId: string, extra: Partial<Customer> = {}) => {
    const n = customers.length + 1;
    const c: Customer = {
      id: `CU-${5000 + n}`, name, phone: phone(), email: rng.chance(0.8) ? emailFor(name, n) : undefined, cityId,
      status: 'active', joinedAt: iso(NOW - joinedDaysAgo * DAY), lastActiveAt: iso(NOW - rng.int(10, 60 * 24 * 12) * MIN),
      addressesCount: rng.int(1, 3), ...extra,
    };
    customers.push(c);
    return c;
  };
  const khaled = addCustomer('خالد كمال', 300, 'cairo');
  addCustomer('سارة محمود', 280, 'giza');
  addCustomer('عمر خالد', 260, 'alex');
  addCustomer('هبة السيد', 240, 'cairo');
  addCustomer('كريم ناصر', 230, 'mansoura');
  for (let i = 0; i < 80; i++) {
    const x = Math.pow(rng.next(), 0.75);
    addCustomer(personName(), Math.round(360 * (1 - x)) + 1, rng.pick(['cairo', 'cairo', 'giza', 'alex', ...domesticHubs]));
  }
  [12, 37, 58].forEach((i) => {
    customers[i].status = 'suspended';
    customers[i].suspendedReason = 'بلاغات متكررة بعدم الحضور للاستلام';
  });

  /* ---------- Captains ---------- */
  const captains: Captain[] = [];
  const makeVehicle = () => {
    const m = rng.pick(carModels);
    const seatsMax = vehicleTypes.find((v) => v.id === m.type)!.maxSeats;
    return { typeId: m.type, model: m.model, year: rng.int(2014, 2024), color: rng.pick(carColors), plate: `${rng.pick(plateLetters)} ${rng.int(1000, 9999)}`, seats: Math.min(seatsMax, rng.int(2, 4)), cargoCapacityKg: rng.pick([10, 15, 20, 25, 30]) };
  };
  const addCaptain = (o: {
    name: string; cityId: string; joinedDaysAgo: number; services: ServiceType[]; transport: TransportMethod[];
    status: VerificationStatus; vehicle?: Captain['vehicle']; kinds?: Captain['publicTransportKinds'];
  }) => {
    const n = captains.length + 1;
    const joined = NOW - o.joinedDaysAgo * DAY;
    const submitted = joined + rng.int(1, 30) * HOUR;
    const history: VerificationEvent[] = [{ id: uid('VE'), at: iso(submitted), status: 'under_review', actor: 'الكابتن', note: 'تم رفع الوثيقة للمراجعة' }];
    const reviewer = rng.pick(verifiers);
    let reviewedAt: number | undefined;
    const notes: string[] = [];
    let missing: string[] | undefined;
    if (o.status === 'new_pending') history[0] = { id: uid('VE'), at: iso(submitted), status: 'new_pending', actor: 'النظام', note: 'حساب جديد — لم تبدأ المراجعة' };
    if (o.status === 'needs_completion' || (o.status === 'verified' && rng.chance(0.25))) {
      const at = submitted + rng.int(3, 40) * HOUR;
      missing = ['صورة الوجه الخلفي للبطاقة غير واضحة'];
      history.push({ id: uid('VE'), at: iso(Math.min(at, NOW - HOUR)), status: 'needs_completion', actor: admins.find((a) => a.id === reviewer)!.name, note: missing[0] });
      notes.push(missing[0]);
      if (o.status === 'verified') {
        history.push({ id: uid('VE'), at: iso(at + 20 * HOUR), status: 'under_review', actor: 'الكابتن', note: 'تم رفع صورة جديدة' });
        missing = undefined;
      }
    }
    if (o.status === 'verified') {
      reviewedAt = Math.min(NOW - 2 * HOUR, submitted + rng.int(30, 120) * HOUR);
      history.push({ id: uid('VE'), at: iso(reviewedAt), status: 'verified', actor: admins.find((a) => a.id === reviewer)!.name, note: 'تم مطابقة البيانات مع الوثيقة' });
      addAudit(reviewedAt, reviewer, 'verification.approve', { kind: 'captain', id: `CP-${1000 + n}` }, `اعتماد هوية الكابتن ${o.name}`);
    }
    if (o.status === 'under_review' && rng.chance(0.4)) history.push({ id: uid('VE'), at: iso(Math.min(NOW - 30 * MIN, submitted + 2 * HOUR)), status: 'under_review', actor: 'النظام', note: 'في قائمة انتظار المراجعة' });
    const docType = rng.chance(0.82) ? 'national_id' : 'passport';
    const cap: Captain = {
      id: `CP-${1000 + n}`, name: o.name, phone: phone(), email: rng.chance(0.6) ? emailFor(o.name, 100 + n) : undefined, cityId: o.cityId,
      status: 'active', joinedAt: iso(joined), lastActiveAt: iso(NOW - rng.int(5, 60 * 24 * 6) * MIN),
      services: o.services, transportMethods: o.transport, publicTransportKinds: o.kinds,
      vehicle: o.services.includes('passenger_rides') ? (o.vehicle ?? makeVehicle()) : undefined,
      verification: {
        status: o.status, documentType: docType,
        documentRef: docType === 'national_id' ? `2${rng.int(80, 99)}••••••••${rng.int(10, 99)}` : `A${rng.int(10, 99)}•••••${rng.int(10, 99)}`,
        submittedAt: iso(submitted), reviewedAt: reviewedAt ? iso(reviewedAt) : undefined, reviewerId: reviewedAt ? reviewer : undefined,
        notes, history, missingItems: o.status === 'needs_completion' ? missing : undefined,
      },
    };
    captains.push(cap);
    return cap;
  };
  const shams = addCaptain({ name: 'محمود شمس', cityId: 'cairo', joinedDaysAgo: 330, services: ['passenger_rides', 'local_shipping', 'international_shipping'], transport: ['private_vehicle', 'flight'], status: 'verified', vehicle: { typeId: 'sedan', model: 'تويوتا كورولا', year: 2021, color: 'أبيض', plate: 'ق ط ر 4528', seats: 3, cargoCapacityKg: 15 } });
  const eslam = addCaptain({ name: 'إسلام فؤاد', cityId: 'cairo', joinedDaysAgo: 250, services: ['local_shipping'], transport: ['public_transport'], kinds: ['train', 'bus'], status: 'verified' });
  const kyoussef = addCaptain({ name: 'خالد يوسف', cityId: 'giza', joinedDaysAgo: 210, services: ['international_shipping', 'local_shipping'], transport: ['flight', 'public_transport'], kinds: ['train'], status: 'verified' });
  addCaptain({ name: 'محمود عبد الله', cityId: 'alex', joinedDaysAgo: 1, services: ['passenger_rides', 'local_shipping'], transport: ['private_vehicle'], status: 'under_review' });
  addCaptain({ name: 'أحمد حسين', cityId: 'giza', joinedDaysAgo: 0.4, services: ['local_shipping'], transport: ['public_transport'], kinds: ['microbus'], status: 'new_pending' });
  const statusPlan: VerificationStatus[] = [
    ...Array<VerificationStatus>(30).fill('verified'), ...Array<VerificationStatus>(6).fill('under_review'),
    ...Array<VerificationStatus>(4).fill('needs_completion'), ...Array<VerificationStatus>(3).fill('new_pending'),
  ];
  rng.shuffle(statusPlan).forEach((status) => {
    const wantsRides = rng.chance(0.5);
    const wantsLocal = rng.chance(0.8) || !wantsRides;
    const wantsIntl = rng.chance(0.22);
    const services: ServiceType[] = [];
    if (wantsLocal) services.push('local_shipping');
    if (wantsIntl) services.push('international_shipping');
    if (wantsRides) services.push('passenger_rides');
    const transport: TransportMethod[] = [];
    if (wantsRides) transport.push('private_vehicle');
    if (wantsLocal && (!wantsRides || rng.chance(0.2))) transport.push(wantsRides ? 'public_transport' : rng.pick(['public_transport', 'private_vehicle'] as const));
    if (wantsIntl) transport.push('flight');
    const recent = status !== 'verified';
    addCaptain({
      name: personName(rng.chance(0.15)), cityId: rng.pick(['cairo', 'giza', 'alex', ...domesticHubs]),
      joinedDaysAgo: recent ? rng.int(0, 9) + rng.next() : rng.int(20, 340), services, transport, status,
      kinds: transport.includes('public_transport') ? rng.sample(['train', 'bus', 'microbus'] as const, rng.int(1, 2)) : undefined,
    });
  });
  captains[20].status = 'suspended';
  captains[20].suspendedReason = 'تحقيق في بلاغ سلامة مفتوح';

  /* ---------- Plans & subscriptions (illustrative prices — DEC-02) ---------- */
  const plans: SubscriptionPlan[] = [
    { id: 'PL-M', name: 'اشتراك شهري', durationDays: 30, illustrativePrice: 299, description: 'نشر رحلات واستقبال طلبات لمدة شهر.', active: true },
    { id: 'PL-Q', name: 'اشتراك ربع سنوي', durationDays: 90, illustrativePrice: 799, description: 'ثلاثة أشهر بسعر توضيحي مخفّض.', active: true },
    { id: 'PL-Y', name: 'اشتراك سنوي', durationDays: 365, illustrativePrice: 2899, description: 'سنة كاملة للكباتن المنتظمين.', active: true },
  ];
  const subscriptions: CaptainSubscription[] = captains.map((cap, i) => {
    const sub: CaptainSubscription = { id: `SB-${3000 + i + 1}`, captainId: cap.id, history: [] };
    if (cap.verification.status !== 'verified') return sub;
    const plan = cap.id === shams.id ? plans[1] : rng.weighted([[plans[0], 6], [plans[1], 3], [plans[2], 1]] as const);
    let start = new Date(cap.verification.reviewedAt!).getTime() + rng.int(2, 72) * HOUR;
    const mode = cap.id === shams.id || cap.id === eslam.id || cap.id === kyoussef.id ? 'renewing' : rng.weighted([['renewing', 76], ['lapsed', 12], ['expiring', 9], ['suspended', 3]] as const);
    let action: 'activated' | 'renewed' = 'activated';
    let end = start;
    const by = rng.pick(['AD-07', 'AD-01']);
    while (start < NOW) {
      end = start + plan.durationDays * DAY;
      sub.history.push({ id: uid('SE'), at: iso(start), action, by, planId: plan.id, amount: plan.illustrativePrice });
      addAudit(start, by, `subscription.${action}`, { kind: 'captain', id: cap.id }, `${action === 'activated' ? 'تفعيل' : 'تجديد'} ${plan.name} للكابتن ${cap.name}`);
      action = 'renewed';
      if (mode === 'lapsed' && end < NOW && rng.chance(0.5)) break;
      if (end > NOW) break;
      start = end;
    }
    if (mode === 'expiring') end = NOW + rng.int(1, 6) * DAY;
    if (mode === 'lapsed' && end > NOW) end = NOW - rng.int(2, 20) * DAY;
    sub.planId = plan.id;
    sub.startAt = sub.history[sub.history.length - 1].at;
    sub.endAt = iso(end);
    if (end < NOW) sub.history.push({ id: uid('SE'), at: iso(end), action: 'expired', by: 'النظام', planId: plan.id });
    if (mode === 'suspended') {
      sub.suspended = true;
      sub.history.push({ id: uid('SE'), at: iso(NOW - rng.int(1, 10) * DAY), action: 'suspended', by: 'AD-07', planId: plan.id });
    }
    return sub;
  });

  /* ---------- Trips ---------- */
  const trips: Trip[] = [];
  const requests: BookingRequest[] = [];
  const shipments: Shipment[] = [];
  const rides: RideBooking[] = [];
  const acceptedLocal = ['parcel', 'papers', 'bag', 'clothes', 'food', 'electronics', 'gifts'];
  const acceptedIntl = ['parcel', 'papers', 'clothes', 'electronics', 'gifts'];
  let tripSeq = 2100;
  const tripDuration = (t: Pick<Trip, 'type' | 'transport'>) => (t.type === 'international' ? 6 * HOUR : t.transport === 'public_transport' ? 3 * HOUR : 4 * HOUR);
  const tripTimeline = (t: Trip): Trip['timeline'] => {
    const dep = new Date(t.departAt).getTime();
    const ev: TimelineEvent[] = [{ id: uid('TE'), at: t.createdAt, label: 'تم نشر الرحلة', actor: 'الكابتن', tone: 'info' }];
    if (t.status === 'cancelled') ev.push({ id: uid('TE'), at: iso(Math.min(NOW, dep - 6 * HOUR)), label: 'تم إلغاء الرحلة', actor: 'الكابتن', tone: 'error' });
    if (t.status === 'ongoing' || t.status === 'completed') ev.push({ id: uid('TE'), at: iso(dep), label: 'بدأت الرحلة', actor: 'الكابتن', tone: 'info' });
    if (t.status === 'completed') ev.push({ id: uid('TE'), at: iso(dep + tripDuration(t) + rng.int(1, 6) * HOUR), label: 'أنهى الكابتن الرحلة', actor: 'الكابتن', tone: 'success' });
    return ev;
  };
  const addTrip = (o: Partial<Trip> & { captain: Captain; originId: string; destId: string; departMs: number; transport: TransportMethod; type: Trip['type']; id?: string; status?: TripStatus }) => {
    const dep = o.departMs;
    let status: TripStatus = o.status ?? (dep > NOW ? 'upcoming' : NOW - dep < (o.type === 'international' ? 40 : 20) * HOUR ? 'ongoing' : 'completed');
    if (!o.status && status !== 'ongoing' && rng.chance(0.06)) status = 'cancelled';
    const wantsRides = o.transport === 'private_vehicle' && o.captain.services.includes('passenger_rides') && o.type === 'domestic';
    const wantsShip = o.type === 'international' ? o.captain.services.includes('international_shipping') : o.captain.services.includes('local_shipping');
    const t: Trip = {
      id: o.id ?? `TR-${++tripSeq}`, captainId: o.captain.id, type: o.type, transport: o.transport,
      publicTransportKind: o.transport === 'public_transport' ? (o.publicTransportKind ?? rng.pick(o.captain.publicTransportKinds ?? ['train'])) : undefined,
      origin: place(o.originId), destination: place(o.destId), departAt: iso(dep), status,
      shipping: o.shipping ?? (wantsShip || !wantsRides ? {
        maxWeightKg: o.transport === 'public_transport' ? rng.pick([3, 5, 8]) : o.type === 'international' ? rng.pick([5, 8, 10, 15, 23]) : rng.pick([10, 15, 20, 25]),
        maxPieces: o.transport === 'public_transport' ? rng.int(1, 3) : rng.int(2, 5),
        acceptedCategoryIds: rng.sample(o.type === 'international' ? acceptedIntl : acceptedLocal, rng.int(3, 5)),
        rejectedCategoryIds: o.type === 'international' ? ['liquids', 'medicine', 'batteries'] : ['liquids', ...(rng.chance(0.5) ? ['fragile'] : [])],
        initialPrice: o.type === 'international' ? rng.pick([250, 300, 350, 400, 500, 650]) : rng.pick([40, 50, 60, 75, 90, 120]),
        maxPieceDimensionsCm: rng.chance(0.4) ? '40 × 30 × 20' : undefined,
      } : undefined),
      passengers: o.passengers ?? (wantsRides ? { seats: Math.max(1, (o.captain.vehicle?.seats ?? 3) - (rng.chance(0.3) ? 1 : 0)), initialPricePerSeat: rng.pick([50, 60, 70, 85, 100, 120]) } : undefined),
      createdAt: iso(Math.min(NOW - 30 * MIN, dep - rng.int(1, 6) * DAY)), timeline: [], notes: o.notes,
    };
    t.timeline = tripTimeline(t);
    trips.push(t);
    return t;
  };

  // SRS mock trips (Appendix A)
  const TR2041 = addTrip({ id: 'TR-2041', captain: shams, originId: 'cairo', destId: 'alex', departMs: NOW - 3 * HOUR, transport: 'private_vehicle', type: 'domestic', status: 'ongoing', shipping: { maxWeightKg: 15, maxPieces: 4, acceptedCategoryIds: ['parcel', 'papers', 'bag', 'clothes', 'food', 'electronics'], rejectedCategoryIds: ['liquids', 'fragile'], initialPrice: 60 }, passengers: { seats: 3, initialPricePerSeat: 30 } });
  const TR2057 = addTrip({ id: 'TR-2057', captain: shams, originId: 'cairo', destId: 'riyadh', departMs: NOW + 4 * DAY + 2 * HOUR, transport: 'flight', type: 'international', status: 'upcoming', shipping: { maxWeightKg: 10, maxPieces: 4, acceptedCategoryIds: ['parcel', 'papers', 'clothes', 'gifts'], rejectedCategoryIds: ['liquids', 'medicine', 'batteries'], initialPrice: 300 } });
  const TR2063 = addTrip({ id: 'TR-2063', captain: eslam, originId: 'cairo', destId: 'mansoura', departMs: NOW - 2 * HOUR - 20 * MIN, transport: 'public_transport', publicTransportKind: 'train', type: 'domestic', status: 'ongoing', shipping: { maxWeightKg: 5, maxPieces: 2, acceptedCategoryIds: ['papers', 'parcel', 'clothes'], rejectedCategoryIds: ['liquids', 'fragile', 'food'], initialPrice: 60 } });
  const TR2071 = addTrip({ id: 'TR-2071', captain: kyoussef, originId: 'cairo', destId: 'riyadh', departMs: NOW - 2 * HOUR, transport: 'flight', type: 'international', status: 'ongoing', shipping: { maxWeightKg: 15, maxPieces: 4, acceptedCategoryIds: ['parcel', 'clothes', 'gifts', 'papers'], rejectedCategoryIds: ['liquids', 'medicine', 'batteries'], initialPrice: 350 } });
  const TR2078 = addTrip({ id: 'TR-2078', captain: shams, originId: 'cairo', destId: 'alex', departMs: NOW + 6 * DAY + 5 * HOUR, transport: 'private_vehicle', type: 'domestic', status: 'upcoming', passengers: { seats: 3, initialPricePerSeat: 30 }, shipping: { maxWeightKg: 15, maxPieces: 4, acceptedCategoryIds: ['parcel', 'papers', 'clothes'], rejectedCategoryIds: ['liquids'], initialPrice: 60 } });

  const eligibleCaptains = captains.filter((c) => c.verification.status === 'verified');
  eligibleCaptains.forEach((cap) => {
    const count = cap.id === shams.id ? 5 : rng.int(1, 4);
    for (let k = 0; k < count; k++) {
      const x = Math.pow(rng.next(), 0.55);
      const reviewed = new Date(cap.verification.reviewedAt!).getTime();
      const dep = Math.max(reviewed + 2 * DAY, NOW - 150 * DAY + x * 164 * DAY) + rng.int(6, 20) * HOUR;
      if (dep > NOW + 14 * DAY) continue;
      const options: { type: Trip['type']; transport: TransportMethod }[] = [];
      if (cap.transportMethods.includes('private_vehicle')) options.push({ type: 'domestic', transport: 'private_vehicle' });
      if (cap.transportMethods.includes('public_transport')) options.push({ type: 'domestic', transport: 'public_transport' });
      if (cap.transportMethods.includes('flight')) options.push({ type: 'international', transport: 'flight' });
      const opt = rng.pick(options);
      const origin = opt.type === 'international' ? rng.pick(['cairo', 'cairo', 'alex']) : rng.weighted([[cap.cityId, 4], ['cairo', 3], [rng.pick(domesticHubs), 2]] as const);
      let dest = opt.type === 'international' ? rng.pick(intlDestinations) : rng.pick(domesticHubs);
      if (dest === origin) dest = origin === 'cairo' ? 'alex' : 'cairo';
      addTrip({ captain: cap, originId: origin, destId: dest, departMs: dep, ...opt });
    }
  });
  // A few guaranteed ongoing trips for an active operations picture
  rng.sample(eligibleCaptains.filter((c) => c.status === 'active'), 6).forEach((cap) => {
    const transport: TransportMethod = cap.transportMethods.includes('private_vehicle') ? 'private_vehicle' : cap.transportMethods.includes('public_transport') ? 'public_transport' : 'flight';
    const type = transport === 'flight' ? 'international' : 'domestic';
    const origin = type === 'international' ? 'cairo' : rng.pick(['cairo', 'alex', 'giza', 'mansoura']);
    let dest = type === 'international' ? rng.pick(intlDestinations) : rng.pick(domesticHubs);
    if (dest === origin) dest = 'tanta';
    addTrip({ captain: cap, originId: origin, destId: dest, departMs: NOW - rng.int(40, 400) * MIN, transport, type, status: 'ongoing' });
  });
  const disruptedTrip = trips.find((t) => t.status === 'ongoing' && t.id !== 'TR-2041' && t.type === 'domestic');
  if (disruptedTrip) {
    disruptedTrip.disrupted = true;
    disruptedTrip.timeline.push({ id: uid('TE'), at: iso(NOW - 50 * MIN), label: 'أبلغ الكابتن عن تعطّل الرحلة (عطل في العربية)', actor: 'الكابتن', tone: 'warning', note: 'لا يتم إلغاء الحجوزات تلقائيًا (BR-025)' });
  }

  /* ---------- Requests, offers, shipments, rides ---------- */
  let kmLocal = 10300;
  let kmIntl = 20500;
  let rdSeq = 3200;
  const customersBefore = (ms: number) => customers.filter((c) => new Date(c.joinedAt).getTime() < ms && c.status === 'active');
  const routeBetween = (a: GeoPoint, b: GeoPoint, n = 12): GeoPoint[] => {
    const mx = (a.lat + b.lat) / 2, my = (a.lng + b.lng) / 2;
    const dx = b.lat - a.lat, dy = b.lng - a.lng;
    const bend = 0.12 * (rng.chance(0.5) ? 1 : -1);
    const cx = mx - dy * bend, cy = my + dx * bend;
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      return { lat: +((1 - t) ** 2 * a.lat + 2 * (1 - t) * t * cx + t * t * b.lat).toFixed(5), lng: +((1 - t) ** 2 * a.lng + 2 * (1 - t) * t * cy + t * t * b.lng).toFixed(5) };
    });
  };

  type Path = 'accept' | 'counter' | 'counter_new';
  const buildOffers = (start: number, initial: number, path: Path, finalStatus: OfferStatus | 'open'): PriceOffer[] => {
    const offers: PriceOffer[] = [];
    let t = start;
    const step = () => (t += rng.int(15, 160) * MIN);
    const push = (by: PriceOffer['by'], kind: PriceOffer['kind'], amount: number, status: OfferStatus) => offers.push({ id: uid('OF'), by, kind, amount, at: iso(Math.min(t, NOW - 5 * MIN)), status });
    const counter = Math.round(initial * rng.pick([0.8, 0.83, 0.9, 0.93]));
    const mid = Math.round((initial + counter) / 2);
    const fin = finalStatus === 'open' ? 'current' : finalStatus;
    if (path === 'accept') push('captain', 'initial', initial, fin);
    if (path === 'counter') { push('captain', 'initial', initial, 'superseded'); step(); push('customer', 'counter', counter, fin); }
    if (path === 'counter_new') { push('captain', 'initial', initial, 'superseded'); step(); push('customer', 'counter', counter, 'rejected'); step(); push('captain', 'new_offer', mid, fin); }
    return offers;
  };

  const shipmentTimeline = (path: ShipmentStatus[], startMs: number, endMs: number): TimelineEvent[] => {
    const span = Math.max(endMs - startMs, path.length * 5 * MIN);
    const actor = (s: ShipmentStatus) => (['confirmed', 'awaiting_pickup'].includes(s) ? 'النظام' : s === 'verifying' || s === 'delivered' ? 'الكابتن + المستلم' : 'الكابتن');
    const tone = (s: ShipmentStatus): TimelineEvent['tone'] => (s === 'delivered' ? 'success' : ['pickup_failed', 'delivery_failed', 'cancelled'].includes(s) ? 'error' : s === 'awaiting_delivery_confirmation' ? 'warning' : 'info');
    return path.map((s, i) => ({ id: uid('SE'), at: iso(startMs + (span * (i === 0 ? 0 : Math.pow(i / (path.length - 1), 1.6)))), label: s, actor: actor(s), tone: tone(s) }));
  };

  const materializeShipment = (r: BookingRequest, trip: Trip, forced?: { status: ShipmentStatus; tracking?: TrackingState; attempts?: DeliveryAttempt['result'][]; lastReportMinAgo?: number; receiverName?: string }) => {
    const dep = new Date(trip.departAt).getTime();
    const conf = new Date(r.confirmedAt!).getTime();
    let status: ShipmentStatus;
    if (forced) status = forced.status;
    else if (trip.status === 'completed') status = rng.weighted([['delivered', 88], ['delivery_failed', 4], ['pickup_failed', 4], ['cancelled', 4]] as const);
    else if (trip.status === 'cancelled') status = 'cancelled';
    else if (trip.status === 'ongoing') status = rng.weighted([['picked_up', 10], ['in_transit', 40], ['arrived', 12], ['awaiting_delivery_confirmation', 12], ['verifying', 5], ['delivered', 14], ['ready_for_pickup', 4], ['pickup_failed', 2], ['delivery_failed', 1]] as const);
    else status = dep - NOW < 6 * HOUR ? 'ready_for_pickup' : rng.weighted([['confirmed', 3], ['awaiting_pickup', 7]] as const);
    if (trip.type === 'international' && trip.status === 'ongoing' && !forced && ['arrived', 'awaiting_delivery_confirmation', 'verifying', 'delivered'].includes(status)) status = 'in_transit';
    const mainIdx = ['delivered', 'delivery_failed'].includes(status) ? 8 : ['pickup_failed', 'cancelled'].includes(status) ? -1 : (['confirmed', 'awaiting_pickup', 'ready_for_pickup', 'picked_up', 'in_transit', 'arrived', 'awaiting_delivery_confirmation', 'verifying', 'delivered'] as ShipmentStatus[]).indexOf(status);
    const main: ShipmentStatus[] = ['confirmed', 'awaiting_pickup', 'ready_for_pickup', 'picked_up', 'in_transit', 'arrived', 'awaiting_delivery_confirmation', 'verifying', 'delivered'];
    let path: ShipmentStatus[];
    if (status === 'pickup_failed') path = ['confirmed', 'awaiting_pickup', 'ready_for_pickup', 'pickup_failed'];
    else if (status === 'cancelled') path = ['confirmed', 'awaiting_pickup', 'cancelled'];
    else if (status === 'delivery_failed') path = [...main.slice(0, 8), 'delivery_failed'];
    else path = main.slice(0, mainIdx + 1);
    const dur = tripDuration(trip);
    const endMs = trip.status === 'completed' ? dep + dur + rng.int(20, 120) * MIN
      : trip.status === 'ongoing' ? Math.min(NOW - (forced?.lastReportMinAgo ?? rng.int(3, 40)) * MIN, Math.max(dep + (path.length / 9) * (NOW - dep), conf + 30 * MIN))
        : conf + 20 * MIN;
    const tl = shipmentTimeline(path, conf, Math.max(endMs, conf + 15 * MIN));
    if (status === 'pickup_failed') tl[tl.length - 1].note = rng.pick(['العميل لم يحضر في موعد الاستلام', 'الشحنة لا تطابق الوصف المتفق عليه']);
    if (status === 'delivery_failed') tl[tl.length - 1].note = 'تعذّر التحقق من كود التسليم مع المستلم';
    const at = (s: ShipmentStatus) => tl.find((e) => e.label === s)?.at;
    const origin = cityById.get(trip.origin.cityId)!.geo;
    const dest = cityById.get(trip.destination.cityId)!.geo;
    const planned = trip.type === 'international' ? [origin, dest] : routeBetween(origin, dest);
    // Tracking
    let tracking: TrackingState = 'not_started';
    let sharing: SharingState = 'not_enabled';
    const inExec = ['picked_up', 'in_transit', 'arrived', 'awaiting_delivery_confirmation', 'verifying'].includes(status);
    let reported: Shipment['tracking']['reportedPoints'] = [];
    let lastAt: number | undefined;
    if (inExec) {
      const pickedMs = new Date(at('picked_up')!).getTime();
      if (trip.type === 'international' && status === 'in_transit') {
        tracking = 'unavailable'; sharing = 'active';
        lastAt = Math.min(NOW - 30 * MIN, dep - 35 * MIN);
        reported = [0, 1, 2].map((i) => ({ lat: origin.lat + 0.02 * i, lng: origin.lng + 0.05 * i, at: iso(pickedMs + i * 25 * MIN), accuracyM: 25 }));
      } else {
        tracking = forced?.tracking ?? rng.weighted([['updating', 46], ['last_known', 24], ['paused', 16], ['not_started', 14]] as const);
        sharing = tracking === 'paused' ? 'paused' : tracking === 'not_started' ? rng.pick(['declined', 'permission_denied'] as const) : 'active';
        if (tracking !== 'not_started') {
          const progress = status === 'picked_up' ? 0.05 : status === 'in_transit' ? 0.35 + rng.next() * 0.5 : 1;
          const route = routeBetween(origin, dest, 24);
          const upto = Math.max(1, Math.round(progress * 24));
          const ago = tracking === 'updating' ? (forced?.lastReportMinAgo ?? rng.int(1, 6)) : tracking === 'last_known' ? rng.int(25, 95) : rng.int(15, 70);
          lastAt = NOW - ago * MIN;
          const span = Math.max(lastAt - pickedMs, upto * MIN);
          reported = route.slice(0, upto + 1).filter((_, i) => i % 2 === 0 || i === upto).map((p, i, arr) => ({
            lat: +(p.lat + (rng.next() - 0.5) * 0.02).toFixed(5), lng: +(p.lng + (rng.next() - 0.5) * 0.02).toFixed(5),
            at: iso(pickedMs + (span * i) / Math.max(1, arr.length - 1)), accuracyM: rng.int(8, 60),
          }));
        }
      }
    } else if (status === 'delivered' || status === 'delivery_failed' || status === 'cancelled' || status === 'pickup_failed') {
      tracking = status === 'delivered' ? 'ended' : status === 'delivery_failed' ? 'ended' : 'not_started';
      sharing = status === 'delivered' || status === 'delivery_failed' ? 'stopped' : 'not_enabled';
    }
    // Delivery attempts (outcomes only — never the code)
    let results: DeliveryAttempt['result'][] = forced?.attempts ?? [];
    if (!forced?.attempts) {
      if (status === 'delivered') results = rng.weighted([[['success'], 74], [['wrong_code', 'success'], 20], [['wrong_code', 'wrong_code', 'success'], 4], [['service_unavailable', 'success'], 2]] as const) as DeliveryAttempt['result'][];
      if (status === 'delivery_failed') results = rng.pick([['wrong_code', 'wrong_code', 'wrong_code'], ['expired'], ['service_unavailable', 'service_unavailable'], ['wrong_code', 'expired']] as DeliveryAttempt['result'][][]);
      if (status === 'awaiting_delivery_confirmation') results = rng.chance(0.45) ? ['wrong_code'] : [];
      if (status === 'verifying') results = rng.chance(0.4) ? ['service_unavailable'] : [];
    }
    const arrivedMs = at('arrived') ? new Date(at('arrived')!).getTime() : NOW - 20 * MIN;
    const attempts: DeliveryAttempt[] = results.map((res, i) => ({ id: uid('DA'), at: iso(Math.min(NOW - MIN, arrivedMs + (i + 1) * 9 * MIN)), result: res }));
    const deliveredAt = at('delivered');
    const female = rng.chance(0.45);
    const destCity = cityById.get(trip.destination.cityId)!;
    const sh: Shipment = {
      id: r.id, service: r.service as Shipment['service'], tripId: trip.id, customerId: r.customerId, captainId: r.captainId,
      categoryId: r.shipment!.categoryId, weightKg: r.shipment!.weightKg, pieces: r.shipment!.pieces, description: r.shipment!.description,
      agreedPrice: r.agreedPrice!, status, pickupArea: rng.pick(pickupAreas),
      receiver: {
        name: forced?.receiverName ?? personName(female),
        phone: trip.type === 'international' ? `+966 5${rng.int(0, 9)} ${rng.int(100, 999)} ${rng.int(1000, 9999)}` : phone(),
        address: `${destCity.name}، ${rng.pick(['شارع الجمهورية', 'شارع النصر', 'حي السفارات', 'شارع الملك فهد', 'ميدان المحطة', 'شارع التحرير'])} ${rng.int(2, 120)}`,
        notes: rng.chance(0.4) ? rng.pick(['متاح بعد العصر', 'الاتصال قبل الوصول بنص ساعة', 'التسليم عند البواب']) : undefined,
      },
      timeline: tl,
      tracking: { state: tracking, sharing, plannedRoute: planned, reportedPoints: tracking === 'ended' ? [] : reported, lastReportedAt: lastAt ? iso(lastAt) : undefined, endedAt: tracking === 'ended' ? (deliveredAt ?? tl[tl.length - 1].at) : undefined },
      deliveryAttempts: attempts, createdAt: r.confirmedAt!, pickedUpAt: at('picked_up'), arrivedAt: at('arrived'), deliveredAt,
      failureReason: tl[tl.length - 1].note,
    };
    shipments.push(sh);
    return sh;
  };

  const materializeRide = (r: BookingRequest, trip: Trip, forced?: RideStatus) => {
    const dep = new Date(trip.departAt).getTime();
    const conf = new Date(r.confirmedAt!).getTime();
    let status: RideStatus = forced ?? (trip.status === 'completed' ? rng.weighted([['completed', 90], ['cancelled', 6], ['failed', 4]] as const)
      : trip.status === 'ongoing' ? 'ongoing' : trip.status === 'cancelled' ? 'cancelled' : dep - NOW < 2 * DAY ? 'upcoming' : 'confirmed');
    if (trip.status === 'upcoming' && !forced && rng.chance(0.08)) status = 'cancelled';
    const tl: TimelineEvent[] = [{ id: uid('RE'), at: iso(conf), label: 'confirmed', actor: 'النظام', tone: 'info' }];
    if (status !== 'confirmed' && status !== 'cancelled') tl.push({ id: uid('RE'), at: iso(Math.min(NOW - 10 * MIN, dep - DAY)), label: 'upcoming', actor: 'النظام', tone: 'info' });
    if (['ongoing', 'completed', 'failed'].includes(status)) tl.push({ id: uid('RE'), at: iso(Math.min(dep + 5 * MIN, NOW - 5 * MIN)), label: 'ongoing', actor: 'الكابتن', tone: 'info', note: 'بدأ الكابتن التوصيلة بتأكيد صريح' });
    if (status === 'completed') tl.push({ id: uid('RE'), at: iso(dep + tripDuration(trip)), label: 'completed', actor: 'الكابتن', tone: 'success' });
    if (status === 'failed') tl.push({ id: uid('RE'), at: iso(dep + 2 * HOUR), label: 'failed', actor: 'الكابتن', tone: 'error', note: 'عطل مفاجئ في العربية' });
    let cancellation: RideBooking['cancellation'];
    if (status === 'cancelled') {
      const cAt = Math.min(NOW - 30 * MIN, Math.max(conf + HOUR, dep - rng.int(3, 30) * HOUR));
      cancellation = { by: trip.status === 'cancelled' ? 'captain' : 'customer', reason: trip.status === 'cancelled' ? 'ألغى الكابتن الرحلة' : rng.pick(['تغيّر موعد سفري', 'لقيت مواصلة تانية', 'ظرف طارئ']), at: iso(cAt) };
      tl.push({ id: uid('RE'), at: cancellation.at, label: 'cancelled', actor: cancellation.by === 'customer' ? 'العميل' : 'الكابتن', tone: 'error', note: cancellation.reason });
    }
    const ride: RideBooking = {
      id: r.id, tripId: trip.id, customerId: r.customerId, captainId: r.captainId, passengers: r.seatsRequested!, agreedPrice: r.agreedPrice!,
      status, pickupArea: rng.pick(pickupAreas), timeline: tl, cancellation, createdAt: r.confirmedAt!,
      startedAt: tl.find((e) => e.label === 'ongoing')?.at, completedAt: tl.find((e) => e.label === 'completed')?.at,
    };
    rides.push(ride);
    return ride;
  };

  const makeRequest = (trip: Trip, o: {
    id?: string; service: ServiceType; customer: Customer; createdMs: number; stage: BookingRequest['stage']; path?: Path;
    seats?: number; ship?: BookingRequest['shipment']; initial?: number; forcedOffers?: [PriceOffer['by'], PriceOffer['kind'], number, OfferStatus][];
  }) => {
    const initial = o.initial ?? (o.service === 'passenger_rides' ? trip.passengers!.initialPricePerSeat * (o.seats ?? 1) : trip.shipping!.initialPrice);
    const path = o.path ?? rng.weighted([['accept', 50], ['counter', 28], ['counter_new', 22]] as const);
    const closed = ['rejected', 'cancelled_by_customer', 'confirmation_failed'].includes(o.stage);
    const agreedStages = ['price_agreed', 'awaiting_final_confirmation', 'confirmed', 'confirmation_failed'];
    const finalStatus: OfferStatus | 'open' = agreedStages.includes(o.stage) ? 'accepted' : o.stage === 'rejected' ? 'rejected' : 'open';
    let offers: PriceOffer[];
    if (o.forcedOffers) {
      let t = o.createdMs;
      offers = o.forcedOffers.map(([by, kind, amount, status]) => ({ id: uid('OF'), by, kind, amount, status, at: iso(Math.min(NOW - 5 * MIN, (t += rng.int(20, 90) * MIN))) }));
    } else offers = buildOffers(o.createdMs, initial, o.stage === 'new' || o.stage === 'insufficient_capacity' ? 'accept' : path, finalStatus);
    if (o.stage === 'cancelled_by_customer') offers[offers.length - 1].status = 'superseded';
    const last = offers[offers.length - 1];
    const lastMs = new Date(last.at).getTime();
    const confirmedMs = o.stage === 'confirmed' ? Math.min(NOW - 10 * MIN, lastMs + rng.int(20, 300) * MIN) : undefined;
    const isRide = o.service === 'passenger_rides';
    const prefix = isRide ? 'RD' : 'KM';
    const id = o.id ?? (isRide ? `${prefix}-${++rdSeq}` : o.service === 'international_shipping' ? `KM-${++kmIntl}` : `KM-${++kmLocal}`);
    const req: BookingRequest = {
      id, service: o.service, tripId: trip.id, customerId: o.customer.id, captainId: trip.captainId, stage: o.stage,
      awaiting: o.stage === 'new' ? 'captain' : o.stage === 'negotiating' ? (last.by === 'customer' ? 'captain' : 'customer') : o.stage === 'awaiting_final_confirmation' ? 'customer' : undefined,
      offers, agreedPrice: agreedStages.includes(o.stage) ? last.amount : undefined,
      createdAt: iso(o.createdMs), updatedAt: iso(confirmedMs ?? lastMs), confirmedAt: confirmedMs ? iso(confirmedMs) : undefined,
      seatsRequested: isRide ? (o.seats ?? 1) : undefined, shipment: isRide ? undefined : o.ship,
      closedReason: o.stage === 'rejected' ? 'رفض الكابتن الطلب' : o.stage === 'cancelled_by_customer' ? 'ألغى العميل الطلب أثناء الانتظار' : o.stage === 'insufficient_capacity' ? 'المقاعد أو السعة المتبقية أقل من المطلوب' : o.stage === 'confirmation_failed' ? 'تعذّر إتمام التأكيد النهائي' : closed ? undefined : undefined,
    };
    requests.push(req);
    return req;
  };

  // --- SRS fixed requests ---
  const ahmedSamir = 'أحمد سمير';
  const km10245 = makeRequest(TR2041, { id: 'KM-10245', service: 'local_shipping', customer: khaled, createdMs: NOW - 2 * DAY, stage: 'confirmed', ship: { categoryId: 'parcel', weightKg: 8, pieces: 2, description: 'طرد · كرتونتين مقفولين' }, forcedOffers: [['captain', 'initial', 60, 'superseded'], ['customer', 'counter', 56, 'accepted']] });
  materializeShipment(km10245, TR2041, { status: 'delivered', attempts: ['wrong_code', 'success'], receiverName: ahmedSamir });
  const km10252 = makeRequest(TR2041, { id: 'KM-10252', service: 'local_shipping', customer: customers[1], createdMs: NOW - 30 * HOUR, stage: 'confirmed', ship: { categoryId: 'papers', weightKg: 1, pieces: 1, description: 'ظرف أوراق رسمية' }, forcedOffers: [['captain', 'initial', 60, 'accepted']] });
  materializeShipment(km10252, TR2041, { status: 'in_transit', tracking: 'updating', lastReportMinAgo: 2 });
  const rd3104 = makeRequest(TR2041, { id: 'RD-3104', service: 'passenger_rides', customer: khaled, createdMs: NOW - 40 * HOUR, stage: 'confirmed', seats: 2, forcedOffers: [['captain', 'initial', 60, 'superseded'], ['customer', 'counter', 50, 'rejected'], ['captain', 'new_offer', 55, 'accepted']] });
  materializeRide(rd3104, TR2041, 'ongoing');
  makeRequest(TR2041, { id: 'RD-3115', service: 'passenger_rides', customer: customers[3], createdMs: NOW - 26 * HOUR, stage: 'insufficient_capacity', seats: 3, forcedOffers: [['captain', 'initial', 90, 'current']] });
  const km10260 = makeRequest(TR2063, { id: 'KM-10260', service: 'local_shipping', customer: khaled, createdMs: NOW - 20 * HOUR, stage: 'confirmed', ship: { categoryId: 'papers', weightKg: 1, pieces: 1, description: 'أوراق جامعة في ظرف' }, forcedOffers: [['captain', 'initial', 60, 'accepted']] });
  materializeShipment(km10260, TR2063, { status: 'awaiting_delivery_confirmation', tracking: 'last_known', attempts: ['wrong_code'], receiverName: 'منى سمير' });
  makeRequest(TR2057, { id: 'KM-20455', service: 'international_shipping', customer: khaled, createdMs: NOW - 9 * HOUR, stage: 'awaiting_final_confirmation', ship: { categoryId: 'clothes', weightKg: 4, pieces: 2, description: 'ملابس في شنطة' }, forcedOffers: [['captain', 'initial', 300, 'accepted']] });
  makeRequest(TR2057, { service: 'international_shipping', customer: customers[4], createdMs: NOW - 5 * HOUR, stage: 'negotiating', ship: { categoryId: 'gifts', weightKg: 2, pieces: 1, description: 'هدية ملفوفة' }, forcedOffers: [['captain', 'initial', 300, 'superseded'], ['customer', 'counter', 260, 'current']] });
  const km20318 = makeRequest(TR2071, { id: 'KM-20318', service: 'international_shipping', customer: customers[2], createdMs: NOW - 3 * DAY, stage: 'confirmed', ship: { categoryId: 'parcel', weightKg: 6, pieces: 2, description: 'كرتونة متوسطة مقفولة' }, forcedOffers: [['captain', 'initial', 350, 'superseded'], ['customer', 'counter', 300, 'accepted']] });
  materializeShipment(km20318, TR2071, { status: 'in_transit' });
  const rd3109 = makeRequest(TR2078, { id: 'RD-3109', service: 'passenger_rides', customer: customers[2], createdMs: NOW - 10 * HOUR, stage: 'confirmed', seats: 2, forcedOffers: [['captain', 'initial', 60, 'accepted']] });
  materializeRide(rd3109, TR2078, 'confirmed');
  makeRequest(TR2078, { service: 'local_shipping', customer: customers[5], createdMs: NOW - 3 * HOUR, stage: 'new', ship: { categoryId: 'parcel', weightKg: 3, pieces: 1, description: 'طرد ملفوف كويس' } });

  // --- Generated requests ---
  trips.forEach((trip) => {
    if (['TR-2041', 'TR-2057', 'TR-2063', 'TR-2071', 'TR-2078'].includes(trip.id)) return;
    const services: ServiceType[] = [];
    if (trip.shipping) services.push(trip.type === 'international' ? 'international_shipping' : 'local_shipping');
    if (trip.passengers) services.push('passenger_rides');
    if (!services.length) return;
    const dep = new Date(trip.departAt).getTime();
    const n = trip.status === 'upcoming' ? rng.int(1, 5) : trip.status === 'ongoing' ? rng.int(3, 5) : rng.int(1, 4);
    let seatsLeft = trip.passengers?.seats ?? 0;
    let kgLeft = trip.shipping?.maxWeightKg ?? 0;
    for (let i = 0; i < n; i++) {
      const service = rng.pick(services);
      const createdMs = Math.min(NOW - rng.int(20, 600) * MIN, dep - rng.int(4, 120) * HOUR);
      const pool = customersBefore(createdMs);
      if (!pool.length) continue;
      const customer = rng.pick(pool);
      let stage: BookingRequest['stage'] =
        trip.status === 'upcoming'
          ? rng.weighted([['confirmed', 40], ['awaiting_final_confirmation', 11], ['price_agreed', 7], ['negotiating', 15], ['new', 12], ['rejected', 5], ['cancelled_by_customer', 7], ['confirmation_failed', 3]] as const)
          : trip.status === 'cancelled' ? rng.weighted([['rejected', 1], ['cancelled_by_customer', 1]] as const)
            : rng.weighted([['confirmed', 84], ['rejected', 6], ['cancelled_by_customer', 8], ['confirmation_failed', 2]] as const);
      if (service === 'passenger_rides') {
        const seats = rng.weighted([[1, 6], [2, 3], [3, 1]] as const);
        if (stage === 'confirmed' && seats > seatsLeft) stage = trip.status === 'upcoming' ? 'insufficient_capacity' : 'rejected';
        const r = makeRequest(trip, { service, customer, createdMs, stage, seats });
        if (r.stage === 'confirmed') { seatsLeft -= seats; materializeRide(r, trip); }
      } else {
        const cat = rng.pick(trip.shipping!.acceptedCategoryIds);
        const weight = +Math.max(0.5, Math.min(trip.shipping!.maxWeightKg * 0.7, rng.next() * trip.shipping!.maxWeightKg * 0.6)).toFixed(1);
        if (stage === 'confirmed' && weight > kgLeft) stage = trip.status === 'upcoming' ? 'insufficient_capacity' : 'rejected';
        const ship = { categoryId: cat, weightKg: weight, pieces: Math.min(trip.shipping!.maxPieces, rng.int(1, 2)), description: rng.pick(shipmentDescriptions[cat] ?? ['طرد']) };
        const r = makeRequest(trip, { service, customer, createdMs, stage, ship });
        if (r.stage === 'confirmed') { kgLeft -= weight; materializeShipment(r, trip); }
      }
    }
  });

  /* ---------- Packages ---------- */
  const packageTemplates: PackageTemplate[] = [
    { id: 'PK-MONTHLY', name: 'الباقة الشهرية', description: 'امتياز للعملاء المتكررين: 10 استخدامات خلال شهر.', usageLimit: 10, validityDays: 30, services: ['local_shipping', 'international_shipping', 'passenger_rides'], active: true, createdAt: iso(NOW - 300 * DAY) },
    { id: 'PK-FREQ', name: 'باقة العملاء المميزين', description: '25 استخدامًا خلال شهرين لأصحاب الطلبات المتكررة.', usageLimit: 25, validityDays: 60, services: ['local_shipping', 'international_shipping', 'passenger_rides'], active: true, createdAt: iso(NOW - 260 * DAY) },
    { id: 'PK-BIZ', name: 'باقة الأعمال', description: 'استخدام غير محدود طوال مدة الصلاحية للحسابات التجارية.', usageLimit: null, validityDays: 90, services: ['local_shipping', 'international_shipping'], active: true, createdAt: iso(NOW - 200 * DAY) },
    { id: 'PK-TRIAL', name: 'باقة تعريفية', description: '3 استخدامات لمدة أسبوعين للعملاء الجدد.', usageLimit: 3, validityDays: 14, services: ['local_shipping', 'passenger_rides'], active: true, createdAt: iso(NOW - 150 * DAY) },
    { id: 'PK-EID', name: 'باقة موسم العيد', description: 'باقة موسمية متوقفة حاليًا.', usageLimit: 8, validityDays: 21, services: ['local_shipping', 'passenger_rides'], active: false, createdAt: iso(NOW - 120 * DAY) },
  ];
  const customerPackages: CustomerPackage[] = [];
  const usageFor = (cid: string, from: number, to: number) =>
    requests.filter((r) => r.customerId === cid && r.stage !== 'cancelled_by_customer' && new Date(r.createdAt).getTime() >= from && new Date(r.createdAt).getTime() <= to).length;
  const activators = ['AD-07', 'AD-01'];
  const addPackage = (cust: Customer, tpl: PackageTemplate, activatedMs: number, o: { used?: number; deactivate?: boolean } = {}) => {
    const by = rng.pick(activators);
    const exp = activatedMs + tpl.validityDays * DAY;
    const used = o.used ?? Math.min(tpl.usageLimit ?? 999, usageFor(cust.id, activatedMs, Math.min(exp, NOW)) + rng.int(0, 2));
    const p: CustomerPackage = { id: `PA-${7000 + customerPackages.length + 1}`, customerId: cust.id, templateId: tpl.id, usageLimit: tpl.usageLimit, used, activatedAt: iso(activatedMs), expiresAt: iso(exp), activatedBy: by, note: rng.chance(0.3) ? 'عميل متكرر — حسب طلب فريق العمليات' : undefined };
    if (o.deactivate) p.deactivatedAt = iso(Math.min(NOW - DAY, activatedMs + 5 * DAY));
    customerPackages.push(p);
    addAudit(activatedMs, by, 'package.activate', { kind: 'customer', id: cust.id }, `تفعيل ${tpl.name} للعميل ${cust.name}`);
    return p;
  };
  addPackage(khaled, packageTemplates[0], NOW - 12 * DAY, { used: 7 });
  rng.sample(customers.slice(1).filter((c) => c.status === 'active'), 30).forEach((cust, i) => {
    const tpl = rng.weighted([[packageTemplates[0], 5], [packageTemplates[1], 3], [packageTemplates[2], 1], [packageTemplates[3], 3]] as const);
    const age = rng.int(1, Math.min(140, Math.floor((NOW - new Date(cust.joinedAt).getTime()) / DAY) + 1));
    addPackage(cust, tpl, NOW - age * DAY, { deactivate: i % 13 === 5 });
  });

  /* ---------- Delivery issues & reports ---------- */
  const reports: Report[] = [];
  const deliveryIssues: DeliveryIssue[] = [];
  let rpSeq = 400;
  const addReport = (o: Omit<Report, 'id' | 'notes' | 'history' | 'updatedAt' | 'assigneeId'> & { assignee?: boolean }) => {
    const created = new Date(o.createdAt).getTime();
    const id = `RP-${++rpSeq}`;
    const assigneeId = o.assignee === false || o.status === 'open' ? undefined : rng.pick(supportAgents);
    const history: TimelineEvent[] = [{ id: uid('RH'), at: o.createdAt, label: 'تم استلام البلاغ', actor: o.reporter.role === 'customer' ? 'العميل' : o.reporter.role === 'captain' ? 'الكابتن' : 'النظام', tone: 'info' }];
    const notes: Report['notes'] = [];
    let t = created;
    if (assigneeId) {
      t += rng.int(10, 180) * MIN;
      const name = admins.find((a) => a.id === assigneeId)!.name;
      history.push({ id: uid('RH'), at: iso(Math.min(t, NOW - MIN)), label: `تم الإسناد إلى ${name}`, actor: name, tone: 'info' });
      addAudit(t, assigneeId, 'report.assign', { kind: 'report', id }, `استلام البلاغ ${id}`);
    }
    if (['in_review', 'awaiting_info', 'resolved', 'closed'].includes(o.status) && assigneeId) {
      t += rng.int(20, 300) * MIN;
      notes.push({ id: uid('RN'), at: iso(Math.min(t, NOW - MIN)), by: assigneeId, text: rng.pick(['تم التواصل مع الطرفين وجارٍ مراجعة التفاصيل.', 'تمت مراجعة سجل الشحنة والمحادثة المرتبطة بالبلاغ.', 'طلبنا من الكابتن توضيحًا لما حدث.']) });
      history.push({ id: uid('RH'), at: iso(Math.min(t, NOW - MIN)), label: 'بدأت المراجعة', actor: admins.find((a) => a.id === assigneeId)!.name, tone: 'info' });
    }
    if (o.status === 'awaiting_info') history.push({ id: uid('RH'), at: iso(Math.min(t + HOUR, NOW - MIN)), label: 'بانتظار معلومات من العميل', actor: 'فريق الدعم', tone: 'warning' });
    if (o.status === 'resolved' || o.status === 'closed') {
      t += rng.int(2, 30) * HOUR;
      history.push({ id: uid('RH'), at: iso(Math.min(t, NOW - MIN)), label: 'تم حل البلاغ', actor: admins.find((a) => a.id === assigneeId)?.name ?? 'فريق الدعم', tone: 'success' });
      if (o.status === 'closed') history.push({ id: uid('RH'), at: iso(Math.min(t + 6 * HOUR, NOW - MIN)), label: 'تم إغلاق البلاغ', actor: 'النظام', tone: 'default' });
    }
    const r: Report = { ...o, id, assigneeId, notes, history, updatedAt: history[history.length - 1].at };
    reports.push(r);
    return r;
  };
  const statusFor = (ageMs: number) => (ageMs < 6 * HOUR ? rng.weighted([['open', 6], ['in_review', 3]] as const) : ageMs < 3 * DAY ? rng.weighted([['open', 2], ['in_review', 4], ['awaiting_info', 2], ['resolved', 2]] as const) : rng.weighted([['resolved', 5], ['closed', 4], ['in_review', 1]] as const));

  shipments.forEach((s) => {
    const failed = s.deliveryAttempts.filter((a) => a.result !== 'success');
    if (!failed.length) return;
    const hasExpired = failed.some((a) => a.result === 'expired');
    const hasUnavailable = failed.some((a) => a.result === 'service_unavailable');
    if (failed.length < 2 && !hasExpired && !hasUnavailable && s.id !== 'KM-10260') return;
    const createdMs = new Date(failed[failed.length - 1].at).getTime();
    const type = hasExpired ? 'expired_code' : hasUnavailable ? 'service_unavailable' : 'failed_attempts';
    const status = s.status === 'delivered' ? 'resolved' : s.status === 'delivery_failed' ? rng.pick(['escalated', 'under_review'] as const) : 'open';
    const issue: DeliveryIssue = { id: `DV-${800 + deliveryIssues.length + 1}`, shipmentId: s.id, type, status, attempts: failed.length, reviewNotes: [], createdAt: iso(createdMs), updatedAt: iso(createdMs) };
    if (s.status === 'delivery_failed' || (failed.length >= 2 && rng.chance(0.5))) {
      const rp = addReport({ category: 'delivery_verification', title: `تعذّر التحقق من كود التسليم للشحنة ${s.id}`, description: 'الكابتن أدخل الكود أكثر من مرة دون نجاح، والمستلم يؤكد أنه استخدم الكود المرسل له.', reporter: { role: 'captain', id: s.captainId }, links: [{ kind: 'shipment', id: s.id }, { kind: 'trip', id: s.tripId }], status: s.status === 'delivered' ? 'resolved' : 'in_review', priority: 'high', createdAt: iso(createdMs + 5 * MIN), resolution: s.status === 'delivered' ? 'نجح التحقق في محاولة لاحقة على الشحنة نفسها.' : undefined });
      issue.linkedReportId = rp.id;
    }
    if (status !== 'open') {
      issue.reviewNotes.push({ id: uid('RN'), at: iso(Math.min(NOW - MIN, createdMs + 40 * MIN)), by: rng.pick(supportAgents), text: status === 'resolved' ? 'تمت المتابعة، ونجح التحقق لاحقًا على الشحنة نفسها.' : 'تمت مراجعة سجل المحاولات؛ لا يوجد تجاوز يدوي للتسليم.' });
      issue.updatedAt = issue.reviewNotes[0].at;
    }
    deliveryIssues.push(issue);
  });
  shipments.filter((s) => s.status === 'pickup_failed').forEach((s) => {
    const at = new Date(s.timeline[s.timeline.length - 1].at).getTime() + 15 * MIN;
    addReport({ category: 'pickup_failure', title: `تعذّر استلام الشحنة ${s.id}`, description: s.failureReason ?? 'تعذّر الاستلام في الموعد المتفق عليه.', reporter: { role: 'captain', id: s.captainId }, links: [{ kind: 'shipment', id: s.id }, { kind: 'customer', id: s.customerId }], status: statusFor(NOW - at), priority: 'medium', createdAt: iso(Math.min(at, NOW - 10 * MIN)) });
  });
  shipments.filter((s) => s.status === 'delivery_failed' && !reports.some((r) => r.links.some((l) => l.id === s.id))).forEach((s) => {
    const at = new Date(s.timeline[s.timeline.length - 1].at).getTime() + 20 * MIN;
    addReport({ category: 'delivery_failure', title: `تعذّر تسليم الشحنة ${s.id}`, description: 'المستلم لم يكن متاحًا في العنوان، وتعذّر التسليم.', reporter: { role: 'captain', id: s.captainId }, links: [{ kind: 'shipment', id: s.id }], status: statusFor(NOW - at), priority: 'high', createdAt: iso(Math.min(at, NOW - 10 * MIN)) });
  });
  if (disruptedTrip) {
    addReport({ category: 'trip_disruption', title: `تعطّل الرحلة ${disruptedTrip.id}`, description: 'أبلغ الكابتن بعطل في العربية على الطريق. الحجوزات المرتبطة تبقى بحالتها لحين المتابعة (BR-025).', reporter: { role: 'captain', id: disruptedTrip.captainId }, links: [{ kind: 'trip', id: disruptedTrip.id }], status: 'open', priority: 'critical', createdAt: iso(NOW - 48 * MIN), assignee: false });
  }
  const randomTargets = rng.sample([...shipments.filter((s) => s.status === 'delivered'), ...rides.filter((r) => r.status === 'completed')], 22);
  const randomCats: [ReportCategory, number][] = [['item_mismatch', 3], ['behavior', 4], ['other', 2], ['safety', 1], ['trip_disruption', 1]];
  const titles: Record<ReportCategory, string> = {
    item_mismatch: 'الشحنة لا تطابق الوصف المتفق عليه', behavior: 'شكوى من أسلوب التعامل', other: 'استفسار عن حجز', safety: 'ملاحظة سلامة أثناء التوصيلة',
    trip_disruption: 'تأخير كبير في موعد الرحلة', pickup_failure: '', delivery_failure: '', delivery_verification: '',
  };
  randomTargets.forEach((target) => {
    const isRide = target.id.startsWith('RD');
    const cat = rng.weighted(randomCats.filter(([c]) => !(isRide && c === 'item_mismatch')));
    const created = new Date(target.createdAt).getTime() + rng.int(1, 4) * DAY;
    if (created > NOW) return;
    addReport({
      category: cat, title: titles[cat], description: rng.pick(['العميل يذكر أن الكابتن تأخر عن الموعد بدون إبلاغ.', 'الكابتن يذكر أن العميل غيّر مكان الاستلام في آخر لحظة.', 'طلب مراجعة ما حدث أثناء التنفيذ.', 'العميل يطلب توضيح سبب التأخير.']),
      reporter: { role: rng.pick(['customer', 'customer', 'captain'] as const), id: target.customerId }, links: [{ kind: isRide ? 'ride' : 'shipment', id: target.id }, { kind: 'trip', id: target.tripId }],
      status: statusFor(NOW - created), priority: cat === 'safety' ? 'critical' : rng.pick(['low', 'medium', 'medium', 'high'] as const), createdAt: iso(created),
      resolution: undefined,
    });
  });
  reports.forEach((r) => { if ((r.status === 'resolved' || r.status === 'closed') && !r.resolution) r.resolution = rng.pick(['تم التواصل مع الطرفين وتوضيح سبب المشكلة.', 'تم تنبيه الكابتن والالتزام بالمواعيد.', 'تم توضيح سياسة الاستلام للعميل.']); });

  /* ---------- Ratings ---------- */
  const ratings: Rating[] = [];
  const rate = (b: { id: string; customerId: string; captainId: string; at?: string }, service: ServiceType) => {
    if (!b.at) return;
    const score = rng.weighted([[5, 55], [4, 27], [3, 10], [2, 5], [1, 3]] as const) as Rating['score'];
    const comments = score >= 4 ? ratingComments.high : score === 3 ? ratingComments.mid : ratingComments.low;
    ratings.push({ id: `RT-${9000 + ratings.length + 1}`, bookingId: b.id, service, customerId: b.customerId, captainId: b.captainId, score, comment: rng.chance(0.7) ? rng.pick(comments) : undefined, createdAt: iso(Math.min(NOW - 5 * MIN, new Date(b.at).getTime() + rng.int(10, 600) * MIN)) });
  };
  shipments.filter((s) => s.status === 'delivered' && rng.chance(0.72)).forEach((s) => rate({ ...s, at: s.deliveredAt }, s.service));
  rides.filter((r) => r.status === 'completed' && rng.chance(0.7)).forEach((r) => rate({ ...r, at: r.completedAt }, 'passenger_rides'));
  ratings.filter((r) => r.score <= 2).slice(0, 7).forEach((r, i) => {
    r.flag = { reason: rng.pick(['التقييم لا يعكس ما حدث فعلًا', 'تعليق مسيء', 'العميل لم يحضر أصلًا']), by: 'captain', status: i < 4 ? 'pending' : i === 4 ? 'kept' : 'hidden', at: iso(Math.min(NOW - MIN, new Date(r.createdAt).getTime() + 3 * HOUR)) };
  });

  /* ---------- Conversations ---------- */
  const conversations: Conversation[] = [];
  const bookings = [
    ...shipments.map((s) => ({ id: s.id, service: s.service as ServiceType, customerId: s.customerId, captainId: s.captainId, done: ['delivered', 'delivery_failed', 'pickup_failed', 'cancelled'].includes(s.status), at: s.createdAt, pickup: s.pickupArea })),
    ...rides.map((r) => ({ id: r.id, service: 'passenger_rides' as ServiceType, customerId: r.customerId, captainId: r.captainId, done: ['completed', 'cancelled', 'failed'].includes(r.status), at: r.createdAt, pickup: r.pickupArea })),
  ].filter((b) => NOW - new Date(b.at).getTime() < 75 * DAY);
  bookings.forEach((b) => {
    const report = reports.find((r) => r.links.some((l) => l.id === b.id));
    if (!report && !rng.chance(0.4)) return;
    const lines = b.service === 'passenger_rides' ? chatLines.ride : chatLines.shipping;
    const count = b.done ? lines.length : rng.int(2, lines.length - 1);
    const start = new Date(b.at).getTime();
    const time = new Date(start + 20 * HOUR).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
    const msgs: ChatMessage[] = lines.slice(0, count).map(([from, text], i) => ({ id: uid('MS'), from, text: text.replace('{pickup}', b.pickup).replace('{time}', time), at: iso(Math.min(NOW - (count - i) * 3 * MIN, start + (i + 1) * rng.int(8, 90) * MIN)) }));
    if (b.done) msgs.push({ id: uid('MS'), from: 'system', text: 'اكتمل الطلب — المحادثة للقراءة فقط.', at: iso(Math.min(NOW - MIN, new Date(msgs[msgs.length - 1].at).getTime() + 4 * HOUR)) });
    conversations.push({ id: `CV-${6000 + conversations.length + 1}`, bookingId: b.id, service: b.service, customerId: b.customerId, captainId: b.captainId, linkedReportId: report?.id, readOnly: b.done, lastMessageAt: msgs[msgs.length - 1].at, messages: msgs });
  });

  /* ---------- Notifications ---------- */
  const templates: NotificationTemplate[] = [
    { id: 'NT-01', name: 'تذكير بتجديد الاشتراك', title: 'اشتراكك قرب يخلص', body: 'جدد اشتراكك علشان تفضل تنشر رحلاتك وتستقبل طلبات.', audience: 'all_captains', category: 'subscription', updatedAt: iso(NOW - 20 * DAY) },
    { id: 'NT-02', name: 'استكمال وثائق التحقق', title: 'محتاجين نكمل بياناتك', body: 'من فضلك ارفع صورة أوضح لوثيقة الهوية علشان نكمل المراجعة.', audience: 'unverified_captains', category: 'verification', updatedAt: iso(NOW - 12 * DAY) },
    { id: 'NT-03', name: 'تفعيل باقة', title: 'تم تفعيل باقتك', body: 'إدارة خدني معاك فعّلت لك باقة جديدة. الباقة لا تشمل تكلفة الشحن أو التوصيلة.', audience: 'customers_with_package', category: 'package', updatedAt: iso(NOW - 30 * DAY) },
    { id: 'NT-04', name: 'إعلان خدمة جديدة', title: 'دلوقتي تقدر تشحن مع مسافرين بالقطر', body: 'جرّب تبعت شحنتك الصغيرة مع مسافر بالمواصلات العامة.', audience: 'all_customers', category: 'announcement', updatedAt: iso(NOW - 45 * DAY) },
    { id: 'NT-05', name: 'تنبيه تشغيلي', title: 'تأخير متوقع على طريق الساحل', body: 'نرجو مراجعة مواعيد الاستلام مع الطرف الآخر عبر المحادثة.', audience: 'all_captains', category: 'operational', updatedAt: iso(NOW - 8 * DAY) },
    { id: 'NT-06', name: 'تأكيد توثيق الحساب', title: 'حسابك اتوثّق', body: 'تقدر تنشر رحلاتك أول ما اشتراكك يتفعّل.', audience: 'specific', category: 'account', updatedAt: iso(NOW - 60 * DAY) },
  ];
  const campaigns: NotificationCampaign[] = Array.from({ length: 12 }, (_, i) => {
    const tpl = templates[i % templates.length];
    const at = NOW - (i * 6 + rng.int(1, 4)) * DAY - rng.int(1, 20) * HOUR;
    const count = tpl.audience === 'all_customers' ? customers.length : tpl.audience === 'all_captains' ? captains.length : tpl.audience === 'unverified_captains' ? captains.filter((c) => c.verification.status !== 'verified').length : tpl.audience === 'customers_with_package' ? customerPackages.length : rng.int(1, 4);
    return { id: `NC-${400 + i}`, title: tpl.title, body: tpl.body, audience: tpl.audience, recipientsCount: count, status: i === 0 ? 'scheduled' : 'sent', channel: 'in_app', sentAt: i === 0 ? undefined : iso(at), scheduledFor: i === 0 ? iso(NOW + 2 * DAY) : undefined, createdBy: rng.pick(['AD-01', 'AD-02', 'AD-07']), createdAt: iso(at - HOUR), readRate: i === 0 ? undefined : rng.int(38, 91) };
  });
  const adminNotifications: AdminNotification[] = [];
  const pendingCaps = captains.filter((c) => ['under_review', 'new_pending'].includes(c.verification.status)).sort((a, b) => b.verification.submittedAt.localeCompare(a.verification.submittedAt));
  pendingCaps.slice(0, 3).forEach((c) => adminNotifications.push({ id: uid('AN'), title: 'طلب تحقق جديد', body: `الكابتن ${c.name} رفع ${c.verification.documentType === 'passport' ? 'جواز سفر' : 'بطاقة رقم قومي'} للمراجعة.`, at: c.verification.submittedAt, read: false, tone: 'info', link: `/verification?captain=${c.id}` }));
  reports.filter((r) => r.priority === 'critical' || r.status === 'open').slice(-4).forEach((r) => adminNotifications.push({ id: uid('AN'), title: r.priority === 'critical' ? 'بلاغ حرج' : 'بلاغ جديد', body: r.title, at: r.createdAt, read: r.status !== 'open', tone: r.priority === 'critical' ? 'error' : 'warning', link: `/reports/${r.id}` }));
  deliveryIssues.filter((d) => d.status === 'open').slice(0, 2).forEach((d) => adminNotifications.push({ id: uid('AN'), title: 'مشكلة تأكيد تسليم', body: `محاولات تحقق غير ناجحة على الشحنة ${d.shipmentId}.`, at: d.createdAt, read: false, tone: 'warning', link: `/delivery-issues?issue=${d.id}` }));
  subscriptions.filter((s) => s.endAt && new Date(s.endAt).getTime() > NOW && new Date(s.endAt).getTime() - NOW < 7 * DAY).slice(0, 2).forEach((s) => adminNotifications.push({ id: uid('AN'), title: 'اشتراك ينتهي قريبًا', body: `اشتراك الكابتن ${captains.find((c) => c.id === s.captainId)!.name} ينتهي خلال أيام.`, at: iso(NOW - rng.int(2, 20) * HOUR), read: true, tone: 'info', link: `/subscriptions?captain=${s.captainId}` }));
  adminNotifications.sort((a, b) => b.at.localeCompare(a.at));

  // Request audit trail (NFR-AUD-01): offers & confirmations are recorded as system events
  requests.filter((r) => r.confirmedAt).slice(-40).forEach((r) => addAudit(new Date(r.confirmedAt!).getTime(), 'SYSTEM', 'booking.confirmed', { kind: 'request', id: r.id }, `تأكيد نهائي للحجز ${r.id} بسعر ${r.agreedPrice} ج.م`));
  audit.sort((a, b) => b.at.localeCompare(a.at));

  return {
    version: DB_VERSION, seededAt: iso(NOW),
    countries, governorates, cities, transportMethods, vehicleTypes, categories: shipmentCategories, banners: discoveryBanners,
    customers, captains, trips, requests, shipments, rides, packageTemplates, customerPackages, plans, subscriptions,
    reports, deliveryIssues, ratings, templates, campaigns, adminNotifications, conversations, roles, admins, audit,
    settings: {
      general: { platformName: 'خدني معاك', supportEmail: 'support@khodnymaak.example', supportPhone: '+20 2 1234 5678', timezone: 'Africa/Cairo', maintenanceMode: false },
      localization: { defaultLanguage: 'ar', currency: 'EGP', dateFormat: 'dd/MM/yyyy', numerals: 'latn' },
      notifications: { adminDigest: true, criticalReportsAlert: true, verificationQueueAlert: true, quietHours: false },
      verification: { requireSelfie: false, reviewSlaHours: 48, allowPassport: true },
      subscriptions: { expiryReminderDays: 7, graceDays: 0 },
      packages: { nearExpiryDays: 5, nearExhaustionPercent: 80 },
      cancellation: { allowAdminNotes: true },
      tracking: { showAccuracy: true },
      security: { sessionTimeoutMinutes: 60, enforce2fa: false, ipAllowlist: '' },
      integrations: { maps: 'none', sms: 'none', push: 'none', payments: 'none', identity: 'none' },
    },
  };
}
