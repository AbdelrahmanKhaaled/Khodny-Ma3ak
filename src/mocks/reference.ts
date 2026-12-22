import type {
  City, Country, DiscoveryBanner, Governorate, ShipmentCategory, TransportMethodItem, VehicleType,
} from '@/types/domain';

export const countries: Country[] = [
  { id: 'EG', name: 'مصر', code: 'EG', dialCode: '+20', active: true, geo: { lat: 30.04, lng: 31.24 } },
  { id: 'SA', name: 'السعودية', code: 'SA', dialCode: '+966', active: true, geo: { lat: 24.71, lng: 46.68 } },
  { id: 'AE', name: 'الإمارات', code: 'AE', dialCode: '+971', active: true, geo: { lat: 25.2, lng: 55.27 } },
  { id: 'KW', name: 'الكويت', code: 'KW', dialCode: '+965', active: true, geo: { lat: 29.38, lng: 47.98 } },
  { id: 'QA', name: 'قطر', code: 'QA', dialCode: '+974', active: true, geo: { lat: 25.29, lng: 51.53 } },
  { id: 'JO', name: 'الأردن', code: 'JO', dialCode: '+962', active: false, geo: { lat: 31.95, lng: 35.93 } },
];

const gov = (id: string, name: string): Governorate => ({ id, name, countryId: 'EG', active: true });
export const governorates: Governorate[] = [
  gov('cai', 'القاهرة'), gov('giz', 'الجيزة'), gov('alx', 'الإسكندرية'), gov('dak', 'الدقهلية'), gov('ghr', 'الغربية'),
  gov('shr', 'الشرقية'), gov('qal', 'القليوبية'), gov('mnf', 'المنوفية'), gov('bhr', 'البحيرة'), gov('ism', 'الإسماعيلية'),
  gov('suz', 'السويس'), gov('pts', 'بورسعيد'), gov('dmt', 'دمياط'), gov('fym', 'الفيوم'), gov('bns', 'بني سويف'),
  gov('mny', 'المنيا'), gov('ast', 'أسيوط'), gov('shg', 'سوهاج'), gov('qna', 'قنا'), gov('lxr', 'الأقصر'),
  gov('asn', 'أسوان'), gov('red', 'البحر الأحمر'), gov('ssn', 'جنوب سيناء'), gov('mtr', 'مطروح'),
];

const c = (id: string, name: string, governorateId: string, lat: number, lng: number, countryId = 'EG'): City => ({
  id, name, governorateId, countryId, active: true, geo: { lat, lng },
});
export const cities: City[] = [
  c('cairo', 'القاهرة', 'cai', 30.0444, 31.2357),
  c('nasr', 'مدينة نصر', 'cai', 30.056, 31.33),
  c('maadi', 'المعادي', 'cai', 29.96, 31.25),
  c('tagamoa', 'التجمع الخامس', 'cai', 30.008, 31.43),
  c('giza', 'الجيزة', 'giz', 30.0131, 31.2089),
  c('october', '6 أكتوبر', 'giz', 29.97, 30.95),
  c('zayed', 'الشيخ زايد', 'giz', 30.04, 30.98),
  c('alex', 'الإسكندرية', 'alx', 31.2001, 29.9187),
  c('borg', 'برج العرب', 'alx', 30.92, 29.55),
  c('mansoura', 'المنصورة', 'dak', 31.0409, 31.3785),
  c('tanta', 'طنطا', 'ghr', 30.7865, 31.0004),
  c('mahalla', 'المحلة الكبرى', 'ghr', 30.97, 31.17),
  c('zagazig', 'الزقازيق', 'shr', 30.5877, 31.502),
  c('banha', 'بنها', 'qal', 30.4659, 31.1848),
  c('shebin', 'شبين الكوم', 'mnf', 30.552, 31.009),
  c('damanhour', 'دمنهور', 'bhr', 31.034, 30.468),
  c('ismailia', 'الإسماعيلية', 'ism', 30.5965, 32.2715),
  c('suez', 'السويس', 'suz', 29.9668, 32.5498),
  c('portsaid', 'بورسعيد', 'pts', 31.2653, 32.3019),
  c('damietta', 'دمياط', 'dmt', 31.4165, 31.8133),
  c('fayoum', 'الفيوم', 'fym', 29.3084, 30.8428),
  c('benisuef', 'بني سويف', 'bns', 29.0661, 31.0994),
  c('minya', 'المنيا', 'mny', 28.0871, 30.7618),
  c('asyut', 'أسيوط', 'ast', 27.1783, 31.1859),
  c('sohag', 'سوهاج', 'shg', 26.5591, 31.6957),
  c('qena', 'قنا', 'qna', 26.1551, 32.716),
  c('luxor', 'الأقصر', 'lxr', 25.6872, 32.6396),
  c('aswan', 'أسوان', 'asn', 24.0889, 32.8998),
  c('hurghada', 'الغردقة', 'red', 27.2579, 33.8116),
  c('sharm', 'شرم الشيخ', 'ssn', 27.9158, 34.33),
  c('matrouh', 'مرسى مطروح', 'mtr', 31.3543, 27.2373),
  // International destinations (no governorate)
  { id: 'riyadh', name: 'الرياض', countryId: 'SA', active: true, geo: { lat: 24.7136, lng: 46.6753 } },
  { id: 'jeddah', name: 'جدة', countryId: 'SA', active: true, geo: { lat: 21.4858, lng: 39.1925 } },
  { id: 'dubai', name: 'دبي', countryId: 'AE', active: true, geo: { lat: 25.2048, lng: 55.2708 } },
  { id: 'abudhabi', name: 'أبوظبي', countryId: 'AE', active: true, geo: { lat: 24.4539, lng: 54.3773 } },
  { id: 'kuwait', name: 'مدينة الكويت', countryId: 'KW', active: true, geo: { lat: 29.3759, lng: 47.9774 } },
  { id: 'doha', name: 'الدوحة', countryId: 'QA', active: true, geo: { lat: 25.2854, lng: 51.531 } },
  { id: 'amman', name: 'عمّان', countryId: 'JO', active: false, geo: { lat: 31.9454, lng: 35.9284 } },
];

export const domesticHubs = ['cairo', 'alex', 'mansoura', 'tanta', 'zagazig', 'giza', 'ismailia', 'asyut', 'minya', 'portsaid', 'damietta', 'banha', 'suez', 'luxor', 'aswan', 'hurghada', 'october', 'nasr', 'sohag', 'fayoum', 'benisuef', 'damanhour', 'mahalla', 'shebin'];
export const intlDestinations = ['riyadh', 'jeddah', 'dubai', 'abudhabi', 'kuwait', 'doha'];

export const transportMethods: TransportMethodItem[] = [
  { id: 'private_vehicle', name: 'مركبة خاصة', description: 'الكابتن يسافر بسيارته المسجلة؛ تسمح بالشحن والركاب.', allowsPassengers: true, requiresVehicle: true, active: true },
  { id: 'public_transport', name: 'مواصلات عامة', description: 'قطار أو أتوبيس أو ميكروباص؛ شحنات صغيرة تُحمل باليد فقط، ولا ركاب.', allowsPassengers: false, requiresVehicle: false, active: true },
  { id: 'flight', name: 'طيران', description: 'رحلات دولية؛ شحن فقط دون سيارة.', allowsPassengers: false, requiresVehicle: false, active: true },
];

export const vehicleTypes: VehicleType[] = [
  { id: 'sedan', name: 'سيدان', maxSeats: 4, active: true },
  { id: 'hatchback', name: 'هاتشباك', maxSeats: 4, active: true },
  { id: 'suv', name: 'SUV', maxSeats: 6, active: true },
  { id: 'minivan', name: 'ميني فان', maxSeats: 7, active: true },
  { id: 'pickup', name: 'بيك أب', maxSeats: 2, active: false },
];

export const shipmentCategories: ShipmentCategory[] = [
  { id: 'parcel', name: 'طرد', restricted: false, appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'papers', name: 'أوراق ومستندات', restricted: false, appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'bag', name: 'شنطة سفر', restricted: false, appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'clothes', name: 'ملابس', restricted: false, appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'food', name: 'طعام مغلّف', restricted: false, appliesTo: ['local_shipping'], active: true },
  { id: 'electronics', name: 'أجهزة صغيرة', restricted: false, appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'gifts', name: 'هدايا', restricted: false, appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'liquids', name: 'سوائل', restricted: true, restrictionNote: 'مقترح كقيد منصة — بانتظار DEC-13', appliesTo: ['local_shipping', 'international_shipping'], active: true },
  { id: 'fragile', name: 'حاجات قابلة للكسر', restricted: false, appliesTo: ['local_shipping'], active: true },
  { id: 'medicine', name: 'أدوية', restricted: true, restrictionNote: 'تحتاج سياسة امتثال للشحن الدولي — DEC-13', appliesTo: ['international_shipping'], active: true },
  { id: 'batteries', name: 'بطاريات ليثيوم', restricted: true, restrictionNote: 'قيود الطيران — مقترح', appliesTo: ['international_shipping'], active: true },
];

export const discoveryBanners: DiscoveryBanner[] = [
  { id: 'BN-01', audience: 'customer', service: 'local_shipping', label: 'شحن محلي', title: 'ابعت شحنتك مع مسافر رايح نفس طريقها', body: 'مسافرين بعربياتهم أو بالمواصلات العامة بين المحافظات', cta: 'ابدأ شحنة', image: 'banner-local-shipping', order: 1, active: true },
  { id: 'BN-02', audience: 'customer', service: 'international_shipping', label: 'شحن دولي', title: 'شحنتك تسافر مع مسافر لبلد تانية', body: 'اختار مسافر رايح نفس البلد، ومتوافق مع نوع ووزن شحنتك', cta: 'ابعت شحنة دولية', image: 'banner-international', order: 2, active: true },
  { id: 'BN-03', audience: 'customer', service: 'passenger_rides', label: 'توصيلة', title: 'لاقي مقعد في عربية رايحة مشوارك', body: 'احجز مقعد مع كابتن مسافر بين المحافظات، واتفقوا على السعر', cta: 'دوّر على توصيلة', image: 'banner-ride', order: 3, active: true },
  { id: 'BN-04', audience: 'captain', service: 'public_transport', label: 'نقل شحنات', title: 'اكسب من رحلتك حتى من غير عربية', body: 'مسافر بالقطر أو الأتوبيس؟ اقبل طرود صغيرة متوافقة', cta: 'انشر رحلة داخلية', image: 'banner-public-transport', order: 1, active: true },
  { id: 'BN-05', audience: 'captain', service: 'passenger_rides', label: 'توصيل ركاب', title: 'عندك مقاعد فاضية في عربيتك؟', body: 'اعرض مقاعدك في رحلتك الداخلية لركاب محتاجين توصيلة', cta: 'اعرض مقاعدك', image: 'banner-ride', order: 2, active: true },
  { id: 'BN-06', audience: 'captain', service: 'international_shipping', label: 'شحن دولي', title: 'مسافر برّه مصر؟ خُد شحنات معاك', body: 'اقبل طلبات شحن دولي متوافقة مع وزنك المسموح', cta: 'انشر رحلة دولية', image: 'banner-captain-international', order: 3, active: true },
];

export const maleNames = ['محمود', 'أحمد', 'محمد', 'خالد', 'عمر', 'يوسف', 'إسلام', 'كريم', 'مصطفى', 'حسن', 'طارق', 'ياسر', 'شريف', 'هشام', 'عمرو', 'سامح', 'وليد', 'رامي', 'مازن', 'حازم', 'أيمن', 'تامر', 'علي', 'إبراهيم'];
export const femaleNames = ['سارة', 'منى', 'هبة', 'ريم', 'نور', 'مريم', 'ياسمين', 'دينا', 'رنا', 'آية', 'ندى', 'سلمى', 'هالة', 'شيماء', 'إيمان', 'فاطمة'];
export const lastNames = ['شمس', 'سمير', 'كمال', 'يوسف', 'فؤاد', 'عبد الله', 'حسين', 'إبراهيم', 'السيد', 'منصور', 'عادل', 'رشاد', 'الشريف', 'عبد الرحمن', 'سليمان', 'ناصر', 'فتحي', 'جمال', 'صلاح', 'رمضان', 'عزت', 'الجمال', 'حمدي', 'نبيل', 'المصري', 'زكي'];
export const latin: Record<string, string> = {
  محمود: 'mahmoud', أحمد: 'ahmed', محمد: 'mohamed', خالد: 'khaled', عمر: 'omar', يوسف: 'youssef', إسلام: 'eslam', كريم: 'karim',
  مصطفى: 'mostafa', حسن: 'hassan', طارق: 'tarek', ياسر: 'yasser', شريف: 'sherif', هشام: 'hesham', عمرو: 'amr', سامح: 'sameh',
  وليد: 'walid', رامي: 'rami', مازن: 'mazen', حازم: 'hazem', أيمن: 'ayman', تامر: 'tamer', علي: 'ali', إبراهيم: 'ibrahim',
  سارة: 'sara', منى: 'mona', هبة: 'heba', ريم: 'reem', نور: 'nour', مريم: 'mariam', ياسمين: 'yasmin', دينا: 'dina', رنا: 'rana',
  آية: 'aya', ندى: 'nada', سلمى: 'salma', هالة: 'hala', شيماء: 'shaimaa', إيمان: 'eman', فاطمة: 'fatma',
};

export const carModels = [
  { model: 'تويوتا كورولا', type: 'sedan' }, { model: 'هيونداي إلنترا', type: 'sedan' }, { model: 'كيا سيراتو', type: 'sedan' },
  { model: 'نيسان صني', type: 'sedan' }, { model: 'شيفروليه أوبترا', type: 'sedan' }, { model: 'هيونداي توسان', type: 'suv' },
  { model: 'كيا سبورتاج', type: 'suv' }, { model: 'سوزوكي سويفت', type: 'hatchback' }, { model: 'تويوتا إينوفا', type: 'minivan' },
  { model: 'رينو لوجان', type: 'sedan' }, { model: 'MG ZS', type: 'suv' },
];
export const carColors = ['أبيض', 'فضي', 'أسود', 'رمادي', 'أزرق', 'أحمر نبيتي'];
export const plateLetters = ['ق ط ر', 'س ي ع', 'م ن ل', 'ب ج د', 'ر و ه', 'ص ف ن', 'ع م ر', 'ط ل ب'];

export const shipmentDescriptions: Record<string, string[]> = {
  parcel: ['طرد · كرتونتين مقفولين', 'كرتونة متوسطة مقفولة', 'طرد ملفوف كويس'],
  papers: ['ظرف أوراق رسمية', 'ملف مستندات', 'أوراق جامعة في ظرف'],
  bag: ['شنطة سفر صغيرة', 'شنطة ظهر مقفولة'],
  clothes: ['ملابس في شنطة', 'هدوم عيد في كيس مقفول'],
  food: ['علبة حلويات مغلّفة', 'كحك وبسكويت مغلّف'],
  electronics: ['موبايل في علبته', 'سماعات وشاحن في علبة'],
  gifts: ['هدية ملفوفة', 'علبة هدايا صغيرة'],
  fragile: ['برطمانات مغلّفة كويس', 'فازة متغلّفة'],
};

export const pickupAreas = ['محطة مصر', 'ميدان التحرير', 'الدقي', 'محطة سيدي جابر', 'كوبري الجامعة', 'موقف عبود', 'المهندسين', 'مدينة نصر · عباس العقاد', 'المعادي · دجلة', 'سموحة', 'ميدان الساعة', 'شارع الجيش'];

export const ratingComments = {
  high: ['الكابتن محترم جدًا وسلّم في الميعاد', 'تعامل ممتاز والشحنة وصلت سليمة', 'توصيلة مريحة والعربية نضيفة', 'رد سريع ومتعاون جدًا', 'شكرًا على الأمانة والدقة', 'كل حاجة كانت واضحة من الأول'],
  mid: ['اتأخر شوية بس وصل', 'كويس بس التواصل كان بطيء', 'الخدمة مقبولة'],
  low: ['اتأخر كتير ومكانش بيرد', 'الشحنة وصلت بس العلبة متبهدلة', 'غيّر مكان الاستلام في آخر لحظة'],
};

export const chatLines = {
  shipping: [
    ['customer', 'أهلًا يا كابتن، الشحنة جاهزة. نتقابل فين بالظبط؟'],
    ['captain', 'أهلًا بيك، ممكن عند {pickup} الساعة {time}؟'],
    ['customer', 'تمام جدًا، هكون هناك قبلها بخمس دقايق.'],
    ['captain', 'استلمت الشحنة، وفعّلت مشاركة الموقع للشحنة دي.'],
    ['customer', 'شكرًا، المستلم موجود من بعد العصر.'],
    ['captain', 'وصلت للوجهة، مستني المستلم.'],
  ],
  ride: [
    ['customer', 'أهلًا يا كابتن، احنا اتنين ومعانا شنطة صغيرة.'],
    ['captain', 'أهلًا بيكم، مفيش مشكلة. نتقابل عند {pickup} الساعة {time}.'],
    ['customer', 'تمام، هنكون جاهزين.'],
    ['captain', 'أنا وصلت مكان التجمع.'],
  ],
} as const;
