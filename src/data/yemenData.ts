import type { Contact, DistrictEntry, GeoLocationNode } from '../types/contact';

export const DEFAULT_COUNTRY = 'اليمن';

const MAX_SELECTABLE_LEVEL_1 = 22;

export const COUNTRIES: readonly string[] = ['اليمن'] as const;

export const YEMEN_GOVERNORATES: readonly string[] = [
  'أمانة العاصمة',
  'صنعاء',
  'عدن',
  'تعز',
  'الحديدة',
  'إب',
  'حضرموت',
  'أبين',
  'البيضاء',
  'لحج',
  'مأرب',
  'شبوة',
  'الجوف',
  'المهرة',
  'المحويت',
  'صعدة',
  'حجة',
  'الضالع',
  'عمران',
  'ذمار',
  'ريمة',
  'سقطرى',
] as const;

export const PRIMARY_GOVERNORATES: readonly string[] = [...YEMEN_GOVERNORATES] as const;

export const PALESTINE_GOVERNORATES: readonly string[] = [
  'القدس',
  'رام الله',
  'الخليل',
] as const;

export const DJIBOUTI_GOVERNORATES: readonly string[] = [
  'مدينة جيبوتي',
] as const;

const EXCLUDED_NON_YEMEN_GOV_TOKENS = new Set([
  'القدس',
  'مدينه القدس',
  'القدس الشريف',
  'فلسطين',
  'فلسطين المحتله',
  'دوله فلسطين',
  'رام الله',
  'رام الله والبيره',
  'البيره',
  'الخليل',
  'مدينه الخليل',
  'جيبوتي',
  'جمهوريه جيبوتي',
  'جيبوتي العاصمه',
  'مدينه جيبوتي',
]);

export const YEMEN_DISTRICTS: Record<string, string[]> = {
  'أمانة العاصمة': [
    'صنعاء القديمة',
    'السبعين',
    'التحرير',
    'الصافية',
    'الوحدة',
    'معين',
    'الثورة',
    'شعوب',
    'آزال',
    'بني الحارث',
  ],
  'صنعاء': [
    'همدان',
    'بني مطر',
    'سنحان وبني بهلول',
    'الحيمة الداخلية',
    'الحيمة الخارجية',
    'مناخة',
    'خولان',
    'أرحب',
    'نهم',
    'بلاد الروس',
    'بني حشيش',
    'بني ضبيان',
    'جحانة',
    'صعفان',
    'الطيال',
    'الحصن',
  ],
  'عدن': [
    'صيرة',
    'المعلا',
    'التواهي',
    'خور مكسر',
    'الشيخ عثمان',
    'المنصورة',
    'دار سعد',
    'البريقة',
  ],
  'تعز': [
    'القاهرة',
    'المظفر',
    'صالة',
    'التعزية',
    'شرعب السلام',
    'شرعب الرونة',
    'جبل حبشي',
    'مشرعة وحدنان',
    'صبر الموادم',
    'المسراخ',
    'المعافر',
    'المواسط',
    'الشمايتين',
    'حيفان',
    'ماوية',
    'مقبنة',
    'المخا',
    'ذوباب',
    'الوازعية',
    'موزع',
    'خدير',
    'الصلو',
    'سامع',
  ],
  'الحديدة': [
    'الحوك',
    'المينا',
    'الحالي',
    'باجل',
    'بيت الفقيه',
    'زبيد',
    'الخوخة',
    'حيس',
    'الجراحي',
    'المنصورية',
    'السخنة',
    'المراوعة',
    'الضحي',
    'الزيدية',
    'القناوص',
    'اللحية',
    'كمران',
    'الصليف',
    'المنيرة',
    'التحيتا',
    'الدريهمي',
    'جبل راس',
    'برع',
    'الحجيلة',
    'الزهرة',
    'المغلاف',
  ],
  'إب': [
    'المشنة',
    'الظهار',
    'ريف إب',
    'جبلة',
    'بعدان',
    'الشعر',
    'السدة',
    'النادرة',
    'يريم',
    'الرضمة',
    'السبرة',
    'ذي السفال',
    'السياني',
    'مذيخرة',
    'العدين',
    'فرع العدين',
    'حزم العدين',
    'القفر',
    'المخادر',
    'حبيش',
  ],
  'حضرموت': [
    'المكلا',
    'أرياف المكلا',
    'الشحر',
    'غيل باوزير',
    'غيل بن يمين',
    'الديس الشرقية',
    'الريدة وقصيعر',
    'بروم ميفع',
    'حجر',
    'يبعث',
    'الضليعة',
    'سيئون',
    'تريم',
    'شبام',
    'القطن',
    'حورة ووادي العين',
    'حريضة',
    'دوعن',
    'العبر',
    'رخية',
    'ساه',
    'ثمود',
    'رماه',
    'حجر الصيعر',
    'قف العوامر',
    'السوم',
    'زمخ ومنوخ',
    'عمد',
  ],
  'أبين': [
    'زنجبار',
    'خنفر',
    'لودر',
    'مودية',
    'الوضيع',
    'المحفد',
    'أحور',
    'سرار',
    'رصد',
    'سباح',
    'جيشان',
  ],
  'البيضاء': [
    'البيضاء',
    'مدينة البيضاء',
    'رداع',
    'مكيراس',
    'السوادية',
    'الصومعة',
    'الطفة',
    'ذي ناعم',
    'الزاهر',
    'مسورة',
    'العرش',
    'صباح',
    'القريشية',
    'ولد ربيع',
    'الشرية',
    'الملاجم',
    'نعمان',
    'ناطع',
    'ردمان',
    'الرياشية',
  ],
  'لحج': [
    'الحوطة',
    'تبن',
    'ردفان',
    'حبيل جبر',
    'حالمين',
    'المفلحي',
    'يافع',
    'يهر',
    'الحد',
    'المسيمير',
    'القبيطة',
    'طور الباحة',
    'المضاربة والعارة',
    'المقاطرة',
    'الملاح',
  ],
  'مأرب': [
    'مأرب',
    'مأرب الوادي',
    'صرواح',
    'مجزر',
    'مدغل الجدعان',
    'رغوان',
    'حريب',
    'حريب القراميش',
    'الجوبة',
    'رحبة',
    'ماهلية',
    'جبل مراد',
    'العبدية',
    'بدبدة',
  ],
  'شبوة': [
    'عتق',
    'بيحان',
    'عسيلان',
    'عين',
    'مرخة السفلى',
    'مرخة العليا',
    'نصاب',
    'حطيب',
    'الصعيد',
    'جردان',
    'عرماء',
    'دهر',
    'الطلح',
    'الروضة',
    'ميفعة',
    'حبان',
    'رضوم',
  ],
  'الجوف': [
    'الحزم',
    'المطمة',
    'الغيل',
    'المصلوب',
    'الزاهر',
    'الحميدات',
    'برط العنان',
    'رجوزة',
    'خراب المراشي',
    'خب والشعف',
    'المتون',
    'الخلق',
  ],
  'المهرة': [
    'الغيضة',
    'حوف',
    'حصوين',
    'قشن',
    'سيحوت',
    'المسيلة',
    'شحن',
    'حات',
    'منعر',
  ],
  'المحويت': [
    'المحويت',
    'مدينة المحويت',
    'شبام كوكبان',
    'الطويلة',
    'الرجم',
    'الخبت',
    'حفاش',
    'ملحان',
    'بني سعد',
  ],
  'صعدة': [
    'صعدة',
    'سحار',
    'مجز',
    'باقم',
    'قطابر',
    'منبه',
    'رازح',
    'غمر',
    'شداء',
    'الظاهر',
    'حيدان',
    'ساقين',
    'الصفراء',
    'كتاف والبقع',
    'الحشوة',
  ],
  'حجة': [
    'حجة',
    'مدينة حجة',
    'مبين',
    'الشغادرة',
    'نجرة',
    'بني العوام',
    'كحلان عفار',
    'كحلان الشرف',
    'قفل شمر',
    'أفلح اليمن',
    'أفلح الشام',
    'المحابشة',
    'المفتاح',
    'الشاهل',
    'كعيدنة',
    'خيران المحرق',
    'أسلم',
    'عبس',
    'حرض',
    'ميدي',
    'حيران',
    'بكيل المير',
    'مستباء',
    'كشر',
    'وشحة',
    'قارة',
    'الجميمة',
    'بني قيس',
    'الطور',
    'وضرة',
    'المغربة',
  ],
  'الضالع': [
    'الضالع',
    'قعطبة',
    'الحصين',
    'جحاف',
    'الأزارق',
    'الشعيب',
    'دمت',
    'جبن',
    'الحشاء',
  ],
  'عمران': [
    'عمران',
    'ريدة',
    'خمر',
    'حوث',
    'ثلاء',
    'عيال سريح',
    'جبل عيال يزيد',
    'خارف',
    'ذيبين',
    'بني صريم',
    'شهارة',
    'القفلة',
    'السودة',
    'ظليمة حبور',
    'العشة',
    'المدان',
    'صوير',
    'مسور',
    'حرف سفيان',
    'السود',
  ],
  'ذمار': [
    'ذمار',
    'الحداء',
    'جهران',
    'عنس',
    'مغرب عنس',
    'عتمة',
    'وصاب العالي',
    'وصاب السافل',
    'ضوران آنس',
    'المنار',
    'جبل الشرق',
    'ميفعة عنس',
  ],
  'ريمة': [
    'الجبين',
    'كسمة',
    'السلفية',
    'الجعفرية',
    'بلاد الطعام',
    'مزهر',
  ],
  'سقطرى': [
    'حديبو',
    'قلنسية وعبد الكوري',
  ],
};

export const PALESTINE_DISTRICTS: Record<string, string[]> = {
  'القدس': [
    'البلدة القديمة ووسط القدس',
    'أحياء القدس الشرقية',
    'ضواحي القدس الشمالية',
    'ضواحي القدس الشرقية والجنوبية',
    'قرى شمال غرب القدس',
  ],
  'رام الله': [
    'مدينة رام الله',
    'مدينة البيرة',
    'غرب رام الله وبيتونيا',
    'شمال رام الله وبني زيد',
    'شرق رام الله',
    'جنوب ووسط رام الله',
  ],
  'الخليل': [
    'مديرية شمال الخليل',
    'مديرية وسط الخليل',
    'مديرية جنوب الخليل',
  ],
};

export const DJIBOUTI_DISTRICTS: Record<string, string[]> = {
  'مدينة جيبوتي': [
    'دائرة البلاتوه والمرفأ',
    'دائرة بولاوس',
    'دائرة بلبلا',
  ],
};

export const COUNTRY_BUILT_IN_VILLAGES: Record<string, Record<string, Record<string, string[]>>> = {
  'جيبوتي': {
    'مدينة جيبوتي': {
      'دائرة البلاتوه والمرفأ': [
        'حي البلاتوه',
        'حي المرفأ',
        'الحي الإداري',
        'حي هيرانبو',
        'حي بلاص منليك',
        'حي سيربانتان',
        'الحي التجاري',
      ],
      'دائرة بولاوس': [
        'الحي الأول',
        'الحي الثاني',
        'الحي الثالث',
        'الحي الرابع',
        'الحي الخامس',
        'الحي السادس',
        'الحي السابع',
        'الحي السابع مكرر',
        'حي السالمون',
        'حي أمبولي',
        'حي أرهيبا',
        'حي عين جيبوتي',
        'حي الاستاد',
        'حي القابود',
        'حي حراموس',
        'حي ماكابا',
        'حي موسى أبيض',
      ],
      'دائرة بلبلا': [
        'بلبلا القديمة',
        'حي الشيخ عثمان',
        'حي الشيخ موسى',
        'حي الدوماني',
        'حي هيا بليه',
        'حي وادي بلبلا',
        'حي بي كيه 12',
        'حي بي كيه 13',
        'حي نسيم بلبلا',
        'حي لايودا',
        'حي بارواه',
        'حي هودن',
        'حي دوراليه',
        'حي موندان',
      ],
    },
  },
  'فلسطين': {
    'القدس': {
      'البلدة القديمة ووسط القدس': [
        'البلدة القديمة',
        'حارة النصارى',
        'الحارة الإسلامية',
        'حارة الأرمن',
        'حارة الشرف',
        'حارة المغاربة',
        'حارة السعدية',
        'حارة الواد',
        'باب العامود',
        'باب الساهرة',
        'باب الخليل',
        'المصرارة',
        'وادي الجوز',
      ],
      'أحياء القدس الشرقية': [
        'الشيخ جراح',
        'سلوان',
        'الطور',
        'رأس العامود',
        'جبل المكبر',
        'العيساوية',
        'شعفاط',
        'مخيم شعفاط',
        'بيت حنينا',
        'صور باهر',
        'أم طوبا',
        'الثوري',
        'الصوانة',
        'بيت صفافا',
        'شرفات',
        'الشيخ عنبر',
      ],
      'ضواحي القدس الشمالية': [
        'كفر عقب',
        'الرام',
        'قلنديا',
        'مخيم قلنديا',
        'بير نبالا',
        'الجيب',
        'الجديرة',
        'رافات',
        'حزما',
        'جبع',
        'مخماس',
      ],
      'ضواحي القدس الشرقية والجنوبية': [
        'عناتا',
        'الزعيّم',
        'العيزرية',
        'أبو ديس',
        'السواحرة الشرقية',
        'الشيخ سعد',
        'عرب الجهالين',
      ],
      'قرى شمال غرب القدس': [
        'بدو',
        'بيت عنان',
        'بيت إكسا',
        'بيت سوريك',
        'قطنة',
        'القبيبة',
        'بيت دقو',
        'بيت إجزا',
        'النبي صموئيل',
        'بيت ثول',
        'خربة أم اللحم',
      ],
    },
    'رام الله': {
      'مدينة رام الله': [
        'وسط رام الله',
        'حي الطيرة',
        'حي الماصيون',
        'حي الإرسال',
        'حي أم الشرايط',
        'حي عين مصباح',
        'حي بطن الهوى',
        'حي ركب',
        'مخيم قدورة',
      ],
      'مدينة البيرة': [
        'وسط البيرة',
        'حي البالوع',
        'حي الشرفة',
        'حي الجنان',
        'سطح مرحبا',
        'حي أم الشرايط',
        'مخيم الأمعري',
        'مخيم الجلزون',
      ],
      'غرب رام الله وبيتونيا': [
        'بيتونيا',
        'بيت لقيا',
        'بيت عور التحتا',
        'بيت عور الفوقا',
        'صفا',
        'بلعين',
        'نعلين',
        'شقبا',
        'دير قديس',
        'خربثا المصباح',
        'خربثا بني حارث',
        'بدرس',
        'قبيا',
        'رنتيس',
        'اللبن الغربي',
        'بيت سيرا',
        'كفر نعمة',
        'دير إبزيع',
        'عين عريك',
        'دير عمار',
        'رأس كركر',
        'الجانية',
        'عين قينيا',
        'بيتللو',
        'جمالا',
        'شبتين',
        'المدية',
      ],
      'شمال رام الله وبني زيد': [
        'بيرزيت',
        'روابي',
        'عابود',
        'عطارة',
        'كوبر',
        'جفنا',
        'أم صفا',
        'النبي صالح',
        'دير نظام',
        'بيت ريما',
        'دير غسانة',
        'عرورة',
        'مزارع النوباني',
        'قراوة بني زيد',
        'كفر عين',
        'عبوين',
        'عجول',
        'برهام',
        'جيبيا',
      ],
      'شرق رام الله': [
        'سلواد',
        'الطيبة',
        'عين يبرود',
        'يبرود',
        'المزرعة الشرقية',
        'دير جرير',
        'كفر مالك',
        'ترمسعيا',
        'سنجل',
        'جلجلية',
        'المغير',
        'خربة أبو فلاح',
        'رمون',
        'دير دبوان',
        'دورا القرع',
        'برقة',
      ],
      'جنوب ووسط رام الله': [
        'بيتين',
        'سردا',
        'أبو قش',
        'أبو شخيدم',
        'المزرعة القبلية',
        'كفر عقب',
        'عين سينيا',
      ],
    },
    'الخليل': {
      'مديرية شمال الخليل': [
        'حلحول',
        'سعير',
        'الشيوخ',
        'بيت أمر',
        'العروب',
        'مخيم العروب',
        'صوريف',
        'خاراس',
        'نوبا',
        'بيت أولا',
        'ترقوميا',
        'إذنا',
        'تفوح',
        'بيت كاحل',
        'حتا',
        'العديسة',
      ],
      'مديرية وسط الخليل': [
        'مدينة الخليل',
        'البلدة القديمة بالخليل',
        'حارة الشيخ',
        'باب الزاوية',
        'عين سارة',
        'رأس الجورة',
        'جبل أبو رمان',
        'واد الهرية',
        'الحرايق',
        'بني نعيم',
        'دورا',
        'الكوم',
        'المورق',
        'بيت عوا',
        'دير سامت',
        'خرسا',
        'البرج',
        'الفوار',
        'مخيم الفوار',
        'الريحية',
        'قلقس',
        'خربة سيميا',
      ],
      'مديرية جنوب الخليل': [
        'يطا',
        'الظاهرية',
        'السموع',
        'بيت مرسم',
        'الرماضين',
        'كرمة',
        'مسافر يطا',
        'التواني',
        'سوسيا',
        'عرب الكعابنة',
        'الدير',
        'أم الخير',
        'خلة المية',
        'الرفاعية',
        'عناب الكبيرة',
      ],
    },
  },
};

export const COUNTRY_GOVERNORATES: Record<string, readonly string[]> = {
  'اليمن': YEMEN_GOVERNORATES,
  'فلسطين': PALESTINE_GOVERNORATES,
  'جيبوتي': DJIBOUTI_GOVERNORATES,
};

export const COUNTRY_DISTRICTS: Record<string, Record<string, string[]>> = {
  'اليمن': YEMEN_DISTRICTS,
  'فلسطين': PALESTINE_DISTRICTS,
  'جيبوتي': DJIBOUTI_DISTRICTS,
};

export function toAsciiDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeArabicText(input: string): string {
  return toAsciiDigits(input)
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeArabicGeoKey(input: string): string {
  return normalizeArabicText(input)
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و');
}

export function normalizePhoneNumber(raw: string): string {
  const ascii = toAsciiDigits(String(raw ?? '')).trim();
  if (!ascii) return '';
  const hasPlus = ascii.startsWith('+');
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Used ONLY to flag potential prefix/leading-zero similarity for manual user review;
 * NEVER used to alter, strip, or auto-merge stored phone numbers.
 */
export function getPhoneLooseKey(raw: string): string {
  let digits = toAsciiDigits(String(raw ?? '')).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('967') && digits.length >= 11) digits = digits.slice(3);
  if ((digits.startsWith('970') || digits.startsWith('972')) && digits.length >= 11) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('253') && digits.length >= 10) digits = digits.slice(3);
  if (digits.startsWith('0') && digits.length >= 9) {
    digits = digits.slice(1);
  }
  return digits;
}

export function normalizeCountryName(raw: string): string {
  const cleaned = normalizeArabicText(raw)
    .replace(/^دوله\s+/, '')
    .replace(/^جمهوريه\s+/, '')
    .trim();
  if (!cleaned) return '';
  if (
    cleaned === 'اليمن' ||
    cleaned === 'الجمهوريه اليمنيه' ||
    cleaned === 'جمهوريه اليمن' ||
    cleaned === 'yemen' ||
    cleaned === 'republic of yemen'
  ) {
    return DEFAULT_COUNTRY;
  }
  if (
    cleaned === 'فلسطين' ||
    cleaned === 'فلسطين المحتله' ||
    cleaned === 'palestine' ||
    cleaned === 'state of palestine'
  ) {
    return 'فلسطين';
  }
  if (
    cleaned === 'جيبوتي' ||
    cleaned === 'djibouti' ||
    cleaned === 'republic of djibouti'
  ) {
    return 'جيبوتي';
  }
  return raw.trim();
}

export function isKnownCountryToken(raw: string): string {
  const cleaned = normalizeArabicText(raw)
    .replace(/^دوله\s+/, '')
    .replace(/^جمهوريه\s+/, '')
    .trim();
  if (!cleaned) return '';
  if (
    cleaned === 'اليمن' ||
    cleaned === 'الجمهوريه اليمنيه' ||
    cleaned === 'جمهوريه اليمن' ||
    cleaned === 'yemen' ||
    cleaned === 'republic of yemen'
  ) {
    return DEFAULT_COUNTRY;
  }
  return '';
}

export function getDisplayCountryName(_country?: string, _governorate?: string): string {
  return '';
}

const NOISE_TOKENS_SET = new Set([
  'لا يوجد',
  'لايوجد',
  'العنوان',
  'عنوان',
  'غير محدد',
  'غير محدده',
  'غير معروف',
  'بدون',
  'بدون عنوان',
  'لا شي',
  'لاشي',
  'نفسه',
  'نفسها',
  'لا',
  'يوجد',
  'null',
  'none',
  'na',
  'n/a',
  '-',
  '--',
  '---',
  '.',
  '/',
]);

export function isNoiseAddressToken(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/^[\s\-–—_./\\|،,;:*#]+$/.test(trimmed)) return true;
  // Pure digits (like phone numbers or serial numbers mistakenly placed in address)
  const asciiDigitsOnly = toAsciiDigits(trimmed).replace(/[\s+\-()]/g, '');
  if (/^\d{5,}$/.test(asciiDigitsOnly)) return true;
  const norm = normalizeArabicText(trimmed);
  if (!norm) return true;
  if (NOISE_TOKENS_SET.has(norm)) return true;
  return false;
}

export function cleanAddressSegment(raw: string): string {
  const trimmed = raw.replace(/[\u200E\u200F\u202A-\u202E]/g, '').replace(/\s+/g, ' ').trim();
  if (isNoiseAddressToken(trimmed)) return '';
  return trimmed;
}

const YEMEN_GOV_ALIASES: Record<string, string> = {
  'امانه العاصمه': 'أمانة العاصمة',
  'امانه': 'أمانة العاصمة',
  'العاصمه': 'أمانة العاصمة',
  'امانه العاصمه صنعاء': 'أمانة العاصمة',
  'امانه العاصمه صنعا': 'أمانة العاصمة',
  'مدينه صنعاء': 'أمانة العاصمة',
  'مدينه صنعا': 'أمانة العاصمة',
  'صنعاء القديمه': 'أمانة العاصمة',
  'صنعاء': 'صنعاء',
  'صنعا': 'صنعاء',
  'محافظه صنعاء': 'صنعاء',
  'عدن': 'عدن',
  'تعز': 'تعز',
  'الحديده': 'الحديدة',
  'حديده': 'الحديدة',
  'اب': 'إب',
  'حضرموت': 'حضرموت',
  'حضرموت الوادي': 'حضرموت',
  'حضرموت الساحل': 'حضرموت',
  'ابين': 'أبين',
  'البيضاء': 'البيضاء',
  'البيضا': 'البيضاء',
  'بيضاء': 'البيضاء',
  'لحج': 'لحج',
  'مارب': 'مأرب',
  'مآرب': 'مأرب',
  'شبوه': 'شبوة',
  'الجوف': 'الجوف',
  'الجووف': 'الجوف',
  'جوف': 'الجوف',
  'الجوف اليمن': 'الجوف',
  'محافظه الجوف': 'الجوف',
  'المهره': 'المهرة',
  'مهره': 'المهرة',
  'المحويت': 'المحويت',
  'محويت': 'المحويت',
  'صعده': 'صعدة',
  'حجه': 'حجة',
  'الضالع': 'الضالع',
  'ضالع': 'الضالع',
  'عمران': 'عمران',
  'ذمار': 'ذمار',
  'ريمه': 'ريمة',
  'سقطري': 'سقطرى',
  'سقطرا': 'سقطرى',
  'ارخبيل سقطري': 'سقطرى',
};

const PALESTINE_GOV_ALIASES: Record<string, string> = {
  'القدس': 'القدس',
  'مدينه القدس': 'القدس',
  'القدس الشريف': 'القدس',
  'محافظه القدس': 'القدس',
  'رام الله': 'رام الله',
  'رام الله والبيره': 'رام الله',
  'محافظه رام الله': 'رام الله',
  'محافظه رام الله والبيره': 'رام الله',
  'البيره': 'رام الله',
  'الخليل': 'الخليل',
  'مدينه الخليل': 'الخليل',
  'محافظه الخليل': 'الخليل',
};

const DJIBOUTI_GOV_ALIASES: Record<string, string> = {
  'مدينه جيبوتي': 'مدينة جيبوتي',
  'جيبوتي': 'مدينة جيبوتي',
  'جيبوتي العاصمه': 'مدينة جيبوتي',
  'العاصمه': 'مدينة جيبوتي',
};

const PALESTINE_DISTRICT_ALIASES: Record<string, Record<string, string>> = {
  'الخليل': {
    'شمال الخليل': 'مديرية شمال الخليل',
    'مديريه شمال الخليل': 'مديرية شمال الخليل',
    'وسط الخليل': 'مديرية وسط الخليل',
    'مديريه وسط الخليل': 'مديرية وسط الخليل',
    'جنوب الخليل': 'مديرية جنوب الخليل',
    'مديريه جنوب الخليل': 'مديرية جنوب الخليل',
  },
  'رام الله': {
    'رام الله': 'مدينة رام الله',
    'مدينه رام الله': 'مدينة رام الله',
    'البيره': 'مدينة البيرة',
    'مدينه البيره': 'مدينة البيرة',
  },
};

const DJIBOUTI_DISTRICT_ALIASES: Record<string, Record<string, string>> = {
  'مدينة جيبوتي': {
    'البلاتوه والمرفا': 'دائرة البلاتوه والمرفأ',
    'دائره البلاتوه والمرفا': 'دائرة البلاتوه والمرفأ',
    'البلاتوه': 'دائرة البلاتوه والمرفأ',
    'المرفا': 'دائرة البلاتوه والمرفأ',
    'بولاوس': 'دائرة بولاوس',
    'دائره بولاوس': 'دائرة بولاوس',
    'بلبلا': 'دائرة بلبلا',
    'دائره بلبلا': 'دائرة بلبلا',
  },
};

export function inferCountryFromGovernorate(rawGov: string): 'اليمن' | 'فلسطين' | 'جيبوتي' | '' {
  const cleaned = normalizeArabicGeoKey(rawGov)
    .replace(/^(?:محافظه|منطقه|دوله|جمهوريه)\s+/, '')
    .trim();
  if (!cleaned) return '';
  if (PALESTINE_GOV_ALIASES[cleaned]) return 'فلسطين';
  if (DJIBOUTI_GOV_ALIASES[cleaned]) return 'جيبوتي';
  if (
    YEMEN_GOV_ALIASES[cleaned] ||
    YEMEN_GOVERNORATES.some((g) => normalizeArabicGeoKey(g) === cleaned)
  ) {
    return 'اليمن';
  }
  return '';
}

const OFFICIAL_DISTRICT_ALIASES: Record<string, Record<string, string>> = {
  'الجوف': {
    'برط المراشي': 'خراب المراشي',
    'المراشي': 'خراب المراشي',
  },
  'عمران': {
    'سفيان': 'حرف سفيان',
  },
  'الحديدة': {
    'الميناء': 'المينا',
    'جبل راس': 'جبل راس',
    'رأس عيسى': 'الصليف',
  },
  'صعدة': {
    'شدا': 'شداء',
  },
};

function isExcludedNonYemenGovernorate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (isKnownCountryToken(trimmed)) return true;
  const key = normalizeArabicGeoKey(trimmed)
    .replace(/^(?:محافظه|منطقه|دوله|جمهوريه)\s+/, '')
    .trim();
  return EXCLUDED_NON_YEMEN_GOV_TOKENS.has(key);
}

function simpleLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

const PROTECTED_VERBATIM_LOCATIONS = new Set(['الافيوش', 'افيوش']);

export function isProtectedVerbatimLocation(raw: string): boolean {
  const norm = normalizeArabicGeoKey(raw);
  return PROTECTED_VERBATIM_LOCATIONS.has(norm);
}

function findFuzzyUniqueMatch(cleanedNorm: string, candidates: readonly string[]): string {
  const targetKey = normalizeArabicGeoKey(cleanedNorm);
  if (!targetKey) return '';
  if (PROTECTED_VERBATIM_LOCATIONS.has(targetKey)) return '';

  const exactMatches = candidates.filter((c) => normalizeArabicGeoKey(c) === targetKey);
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) return '';

  const strippedTarget = targetKey.replace(/^ال/, '');
  if (strippedTarget.length >= 2) {
    const noPrefixMatches = candidates.filter((c) => {
      const nc = normalizeArabicGeoKey(c);
      return nc === targetKey || nc.replace(/^ال/, '') === strippedTarget;
    });
    if (noPrefixMatches.length === 1) return noPrefixMatches[0];
    if (noPrefixMatches.length > 1) return '';
  }

  if (targetKey.length >= 4) {
    const nearMatches = candidates.filter((c) => {
      const nc = normalizeArabicGeoKey(c);
      return simpleLevenshtein(targetKey, nc) <= 1;
    });
    if (nearMatches.length === 1) return nearMatches[0];
  }

  return '';
}

function matchKnownGovernorateForCountry(
  raw: string,
  country = DEFAULT_COUNTRY,
  extraGovernorates: readonly string[] = []
): string {
  if (isNoiseAddressToken(raw) || Boolean(isKnownCountryToken(raw))) return '';
  const cleaned = normalizeArabicGeoKey(raw)
    .replace(/^(?:محافظه|منطقه)\s+/, '')
    .trim();
  if (!cleaned) return '';

  const normCountry = normalizeCountryName(country) || DEFAULT_COUNTRY;
  const aliasMap =
    normCountry === 'فلسطين'
      ? PALESTINE_GOV_ALIASES
      : normCountry === 'جيبوتي'
      ? DJIBOUTI_GOV_ALIASES
      : YEMEN_GOV_ALIASES;
  if (aliasMap[cleaned]) return aliasMap[cleaned];

  const baseGovs = COUNTRY_GOVERNORATES[normCountry] || PRIMARY_GOVERNORATES;
  const pool = Array.from(
    new Set([
      ...baseGovs,
      ...extraGovernorates.filter((g) => g.trim() && !isKnownCountryToken(g)),
    ])
  );

  const exact = pool.find((g) => normalizeArabicGeoKey(g) === cleaned);
  if (exact) return exact;
  return findFuzzyUniqueMatch(cleaned, pool);
}

export function normalizeGovernorateName(
  raw: string,
  country?: string,
  extraGovernorates: readonly string[] = []
): string {
  if (isNoiseAddressToken(raw)) return '';
  const trimmed = raw
    .trim()
    .replace(/^(?:محافظة|محافظه|دولة|دوله|جمهورية|جمهوريه)\s+/, '')
    .trim();
  if (!trimmed || Boolean(isKnownCountryToken(trimmed))) return '';

  const normCountry = normalizeCountryName(country || '');
  if (normCountry) {
    const matched = matchKnownGovernorateForCountry(trimmed, normCountry, extraGovernorates);
    return matched || trimmed;
  }

  const yemenMatch = matchKnownGovernorateForCountry(trimmed, DEFAULT_COUNTRY, extraGovernorates);
  if (yemenMatch) return yemenMatch;

  const inferred = inferCountryFromGovernorate(trimmed);
  if (inferred === 'فلسطين' || inferred === 'جيبوتي') {
    const foreignMatch = matchKnownGovernorateForCountry(trimmed, inferred);
    if (foreignMatch) return foreignMatch;
  }

  return trimmed;
}

function findByNormalizedKey<T>(record: Record<string, T>, key: string): T | undefined {
  const normKey = normalizeArabicGeoKey(key);
  if (!normKey) return undefined;
  for (const [k, v] of Object.entries(record)) {
    if (normalizeArabicGeoKey(k) === normKey) return v;
  }
  return undefined;
}

export function normalizeDistrictName(
  raw: string,
  country = '',
  governorate = '',
  customEntries: DistrictEntry[] = [],
  geoNodes: GeoLocationNode[] = []
): string {
  if (isNoiseAddressToken(raw)) return '';
  const rawTrimmed = raw.trim().replace(/\s+/g, ' ');
  const stripped = rawTrimmed
    .replace(/^(?:مديرية|مديريه|دائرة|دائره|قسم|حي|منطقة|منطقه)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped || isNoiseAddressToken(stripped)) return '';

  const effectiveCountry =
    normalizeCountryName(country) ||
    inferCountryFromGovernorate(governorate) ||
    DEFAULT_COUNTRY;
  const canonicalGov = normalizeGovernorateName(governorate, effectiveCountry) || governorate;

  const countryAliasTable =
    effectiveCountry === 'فلسطين'
      ? PALESTINE_DISTRICT_ALIASES
      : effectiveCountry === 'جيبوتي'
      ? DJIBOUTI_DISTRICT_ALIASES
      : OFFICIAL_DISTRICT_ALIASES;

  const govAliasMap = findByNormalizedKey(countryAliasTable, canonicalGov);
  if (govAliasMap) {
    const aliasedRaw = findByNormalizedKey(govAliasMap, rawTrimmed);
    if (aliasedRaw) return aliasedRaw;
    const aliasedStripped = findByNormalizedKey(govAliasMap, stripped);
    if (aliasedStripped) return aliasedStripped;
  }

  const candidates = getDistrictsForLocation(
    effectiveCountry,
    canonicalGov,
    customEntries,
    [],
    geoNodes
  );
  const normRaw = normalizeArabicGeoKey(rawTrimmed);
  const exactRaw = candidates.find((d) => normalizeArabicGeoKey(d) === normRaw);
  if (exactRaw) return exactRaw;

  const normStripped = normalizeArabicGeoKey(stripped);
  const exactStripped = candidates.find((d) => normalizeArabicGeoKey(d) === normStripped);
  if (exactStripped) return exactStripped;

  const fuzzy = findFuzzyUniqueMatch(normStripped, candidates);
  return fuzzy || rawTrimmed;
}

export function findUniqueGovernorateByDistrict(
  rawDistrict: string,
  customEntries: DistrictEntry[] = [],
  geoNodes: GeoLocationNode[] = [],
  country = DEFAULT_COUNTRY
): { governorate: string; district: string } | null {
  if (isNoiseAddressToken(rawDistrict)) return null;
  const rawTrimmed = rawDistrict.trim().replace(/\s+/g, ' ');
  const cleanDist = rawTrimmed
    .replace(/^(?:مديرية|مديريه|دائرة|دائره|قسم|منطقة|منطقه)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normRaw = normalizeArabicGeoKey(rawTrimmed);
  const normTarget = normalizeArabicGeoKey(cleanDist);
  if (!normTarget || isProtectedVerbatimLocation(normTarget)) return null;
  // Never auto-infer governorate for known ambiguous sub-units or city-vs-location cases without gov
  if (
    normTarget === normalizeArabicGeoKey('القطيع') ||
    normTarget === normalizeArabicGeoKey('اللحية') ||
    normTarget === normalizeArabicGeoKey('الشاهل')
  ) {
    return null;
  }

  const normCountry = normalizeCountryName(country) || DEFAULT_COUNTRY;
  const govs = getGovernoratesForCountry(normCountry, customEntries, [], geoNodes);
  const exactHits: Array<{ governorate: string; district: string }> = [];
  const fuzzyHits: Array<{ governorate: string; district: string }> = [];

  for (const gov of govs) {
    const districts = getDistrictsForLocation(normCountry, gov, customEntries, [], geoNodes);
    const exact = districts.find(
      (d) => normalizeArabicGeoKey(d) === normRaw || normalizeArabicGeoKey(d) === normTarget
    );
    if (exact) {
      exactHits.push({ governorate: gov, district: exact });
      continue;
    }
    const fuzzy = findFuzzyUniqueMatch(normTarget, districts);
    if (fuzzy) {
      fuzzyHits.push({ governorate: gov, district: fuzzy });
    }
  }

  if (exactHits.length === 1) return exactHits[0];
  if (exactHits.length > 1) return null;
  if (fuzzyHits.length === 1) return fuzzyHits[0];
  return null;
}

export function getGovernoratesForCountry(
  country: string,
  customEntries: DistrictEntry[] = [],
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): string[] {
  const normCountry = normalizeCountryName(country);
  if (!normCountry) {
    return getSelectableGovernorates(customEntries, contacts, geoNodes);
  }

  if (normCountry === 'فلسطين' || normCountry === 'جيبوتي') {
    const deduped = new Map<string, string>();
    const baseList = COUNTRY_GOVERNORATES[normCountry] || [];
    const tryAddCountryGov = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || isNoiseAddressToken(trimmed) || Boolean(isKnownCountryToken(trimmed))) return;
      const matched = matchKnownGovernorateForCountry(trimmed, normCountry);
      const canonical = matched || trimmed;
      const key = normalizeArabicGeoKey(canonical);
      if (key && !deduped.has(key)) {
        deduped.set(key, canonical);
      }
    };

    for (const g of baseList) tryAddCountryGov(g);

    for (const d of customEntries) {
      if (!d.country || normalizeCountryName(d.country) !== normCountry) continue;
      if (d.entryType === 'governorate' || d.governorate.trim()) {
        tryAddCountryGov(d.entryType === 'governorate' ? d.name : d.governorate);
      }
    }

    for (const n of geoNodes) {
      if (!n.country || normalizeCountryName(n.country) !== normCountry) continue;
      if (n.level === 'governorate' || n.governorateName.trim()) {
        tryAddCountryGov(n.level === 'governorate' ? n.name : n.governorateName);
      }
    }

    for (const c of contacts) {
      if (normalizeCountryName(c.country || '') === normCountry && c.governorate.trim()) {
        tryAddCountryGov(c.governorate);
      }
    }

    return Array.from(deduped.values());
  }

  const deduped = new Map<string, string>();
  const tryAdd = (raw: string) => {
    const trimmed = raw.trim();
    if (
      !trimmed ||
      isNoiseAddressToken(trimmed) ||
      isExcludedNonYemenGovernorate(trimmed)
    ) {
      return;
    }
    const canonical = normalizeGovernorateName(trimmed, DEFAULT_COUNTRY) || trimmed;
    if (isExcludedNonYemenGovernorate(canonical)) return;
    const key = normalizeArabicGeoKey(canonical);
    if (key && !deduped.has(key)) {
      deduped.set(key, canonical);
    }
  };

  for (const g of YEMEN_GOVERNORATES) tryAdd(g);

  for (const d of customEntries) {
    if (d.country && normalizeCountryName(d.country) !== normCountry) continue;
    if (d.entryType === 'governorate' || d.governorate.trim()) {
      const candidate = d.entryType === 'governorate' ? d.name : d.governorate;
      tryAdd(candidate);
    }
  }

  for (const n of geoNodes) {
    if (n.country && normalizeCountryName(n.country) !== normCountry) continue;
    if (n.level === 'governorate' || n.governorateName.trim()) {
      const candidate = n.level === 'governorate' ? n.name : n.governorateName;
      tryAdd(candidate);
    }
  }

  for (const c of contacts) {
    const cCountry = normalizeCountryName(c.country || '');
    if (cCountry && cCountry === normCountry && c.governorate.trim()) {
      const matched = matchKnownGovernorateForCountry(c.governorate, DEFAULT_COUNTRY);
      if (matched) tryAdd(matched);
    }
  }

  return Array.from(deduped.values());
}

export function getDistrictsForLocation(
  country: string,
  governorate: string,
  customEntries: DistrictEntry[] = [],
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): string[] {
  const cleanGov = governorate.trim();
  if (!cleanGov || Boolean(isKnownCountryToken(cleanGov))) return [];
  const effectiveCountry =
    normalizeCountryName(country) ||
    inferCountryFromGovernorate(cleanGov) ||
    DEFAULT_COUNTRY;
  const canonicalGov = normalizeGovernorateName(cleanGov, effectiveCountry) || cleanGov;
  const normGov = normalizeArabicGeoKey(canonicalGov);

  const districtTable = COUNTRY_DISTRICTS[effectiveCountry] || YEMEN_DISTRICTS;
  const builtIn = findByNormalizedKey(districtTable, canonicalGov) || [];

  const custom = customEntries
    .filter((d) => {
      if (d.entryType === 'governorate') return false;
      if (d.country && normalizeCountryName(d.country) !== effectiveCountry) return false;
      const g = normalizeGovernorateName(d.governorate, effectiveCountry) || d.governorate;
      return normalizeArabicGeoKey(g) === normGov;
    })
    .map((d) => d.name.trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const fromGeo = geoNodes
    .filter((n) => {
      if (n.level !== 'district') return false;
      if (n.country && normalizeCountryName(n.country) !== effectiveCountry) return false;
      const g = normalizeGovernorateName(n.governorateName, effectiveCountry) || n.governorateName;
      return normalizeArabicGeoKey(g) === normGov;
    })
    .map((n) => n.name.trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const govMatchCache = new Map<string, boolean>();
  const seenContactDistricts = new Set<string>();
  const fromContacts: string[] = [];
  for (const c of contacts) {
    const rawDist = c.district.trim();
    if (!rawDist) continue;
    const cacheKey = `${c.country || ''}\0${c.governorate}`;
    let matches = govMatchCache.get(cacheKey);
    if (matches === undefined) {
      const cCountry = normalizeCountryName(c.country || '');
      if (cCountry && cCountry !== effectiveCountry) {
        matches = false;
      } else {
        const g = normalizeGovernorateName(c.governorate, effectiveCountry) || c.governorate;
        matches = normalizeArabicGeoKey(g) === normGov;
      }
      govMatchCache.set(cacheKey, matches);
    }
    if (!matches || seenContactDistricts.has(rawDist)) continue;
    seenContactDistricts.add(rawDist);
    if (!isNoiseAddressToken(rawDist)) {
      fromContacts.push(rawDist);
    }
  }

  const deduped = new Map<string, string>();
  const addItem = (d: string) => {
    const key = normalizeArabicGeoKey(d);
    if (key && !deduped.has(key)) {
      deduped.set(key, d);
    }
  };
  for (const d of builtIn) addItem(d);

  const extras = [...custom, ...fromGeo, ...fromContacts].sort((a, b) => a.localeCompare(b, 'ar'));
  for (const d of extras) addItem(d);

  if (effectiveCountry === DEFAULT_COUNTRY) {
    return Array.from(deduped.values()).sort((a, b) => a.localeCompare(b, 'ar'));
  }
  return Array.from(deduped.values());
}

export function getSubDistrictsForLocation(
  country: string,
  governorate: string,
  district: string,
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): string[] {
  const cleanGov = governorate.trim();
  const cleanDist = district.trim();
  const effectiveCountry =
    normalizeCountryName(country) ||
    inferCountryFromGovernorate(cleanGov) ||
    DEFAULT_COUNTRY;
  const normGov = normalizeArabicGeoKey(
    normalizeGovernorateName(cleanGov, effectiveCountry) || cleanGov
  );
  const normDist = normalizeArabicGeoKey(
    normalizeDistrictName(cleanDist, effectiveCountry, cleanGov) || cleanDist
  );

  if (!cleanGov || !cleanDist) return [];

  const fromGeo = geoNodes
    .filter((n) => {
      if (n.level !== 'sub_district') return false;
      if (n.country && normalizeCountryName(n.country) !== effectiveCountry) return false;
      const g = normalizeGovernorateName(n.governorateName, effectiveCountry) || n.governorateName;
      if (normalizeArabicGeoKey(g) !== normGov) return false;
      const d =
        normalizeDistrictName(n.districtName || '', effectiveCountry, cleanGov) ||
        n.districtName ||
        '';
      if (normalizeArabicGeoKey(d) !== normDist) return false;
      return true;
    })
    .map((n) => n.name.trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const fromContacts = contacts
    .filter((c) => {
      const cCountry = normalizeCountryName(c.country || '');
      if (cCountry && cCountry !== effectiveCountry) return false;
      const g = normalizeGovernorateName(c.governorate, effectiveCountry) || c.governorate;
      if (normalizeArabicGeoKey(g) !== normGov) return false;
      const d = normalizeDistrictName(c.district, effectiveCountry, cleanGov) || c.district;
      if (normalizeArabicGeoKey(d) !== normDist) return false;
      return true;
    })
    .map((c) => (c.subDistrict || '').trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const deduped = new Map<string, string>();
  for (const s of [...fromGeo, ...fromContacts]) {
    const key = normalizeArabicGeoKey(s);
    if (key && !deduped.has(key)) deduped.set(key, s);
  }
  return Array.from(deduped.values()).sort((a, b) => a.localeCompare(b, 'ar'));
}

export function getVillagesForLocation(
  country: string,
  governorate: string,
  district: string,
  subDistrict: string,
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): string[] {
  const cleanGov = governorate.trim();
  const cleanDist = district.trim();
  const cleanSub = subDistrict.trim();
  const effectiveCountry =
    normalizeCountryName(country) ||
    inferCountryFromGovernorate(cleanGov) ||
    DEFAULT_COUNTRY;
  const canonicalGov = normalizeGovernorateName(cleanGov, effectiveCountry) || cleanGov;
  const canonicalDist = cleanDist
    ? normalizeDistrictName(cleanDist, effectiveCountry, canonicalGov) || cleanDist
    : '';
  const normGov = normalizeArabicGeoKey(canonicalGov);
  const normDist = normalizeArabicGeoKey(canonicalDist);
  const normSub = normalizeArabicGeoKey(cleanSub);

  if (!cleanGov || (!cleanDist && !cleanSub)) return [];

  const countryBuiltInMap = COUNTRY_BUILT_IN_VILLAGES[effectiveCountry];
  const govBuiltInMap = countryBuiltInMap ? findByNormalizedKey(countryBuiltInMap, canonicalGov) : undefined;
  const builtInVillages =
    govBuiltInMap && canonicalDist
      ? findByNormalizedKey(govBuiltInMap, canonicalDist) || []
      : [];

  const fromGeo = geoNodes
    .filter((n) => {
      if (n.level !== 'village') return false;
      if (n.country && normalizeCountryName(n.country) !== effectiveCountry) return false;
      const ng = normalizeGovernorateName(n.governorateName, effectiveCountry) || n.governorateName;
      if (normalizeArabicGeoKey(ng) !== normGov) return false;
      if (cleanDist) {
        const nd =
          normalizeDistrictName(n.districtName || '', effectiveCountry, canonicalGov) ||
          n.districtName ||
          '';
        if (normalizeArabicGeoKey(nd) !== normDist) return false;
      }
      if (cleanSub && normalizeArabicGeoKey(n.subDistrictName || '') !== normSub) return false;
      return true;
    })
    .map((n) => n.name.trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const fromContacts = contacts
    .filter((c) => {
      const cCountry = normalizeCountryName(c.country || '');
      if (cCountry && cCountry !== effectiveCountry) return false;
      const cg = normalizeGovernorateName(c.governorate, effectiveCountry) || c.governorate;
      if (normalizeArabicGeoKey(cg) !== normGov) return false;
      if (cleanDist) {
        const cd =
          normalizeDistrictName(c.district, effectiveCountry, canonicalGov) || c.district;
        if (normalizeArabicGeoKey(cd) !== normDist) return false;
      }
      if (cleanSub && normalizeArabicGeoKey(c.subDistrict || '') !== normSub) return false;
      return true;
    })
    .map((c) => c.village.trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const deduped = new Map<string, string>();
  for (const v of [...builtInVillages, ...fromGeo, ...fromContacts]) {
    const key = normalizeArabicGeoKey(v);
    if (key && !deduped.has(key)) deduped.set(key, v);
  }
  return Array.from(deduped.values());
}

export function isDistrictValidForLocation(
  country: string,
  governorate: string,
  district: string,
  customEntries: DistrictEntry[] = [],
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): boolean {
  const cleanDist = district.trim();
  if (!cleanDist) return true;
  const validList = getDistrictsForLocation(country, governorate, customEntries, contacts, geoNodes);
  if (validList.length === 0) return true;
  const normDist = normalizeArabicText(cleanDist);
  return validList.some((d) => normalizeArabicText(d) === normDist);
}

export function isSubDistrictValidForLocation(
  country: string,
  governorate: string,
  district: string,
  subDistrict: string,
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): boolean {
  const cleanSub = subDistrict.trim();
  if (!cleanSub) return true;
  const validList = getSubDistrictsForLocation(country, governorate, district, contacts, geoNodes);
  const normSub = normalizeArabicText(cleanSub);
  return validList.some((s) => normalizeArabicText(s) === normSub);
}

export function isVillageValidForLocation(
  country: string,
  governorate: string,
  district: string,
  subDistrict: string,
  village: string,
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): boolean {
  const cleanVill = village.trim();
  if (!cleanVill) return true;
  const validList = getVillagesForLocation(country, governorate, district, subDistrict, contacts, geoNodes);
  const normVill = normalizeArabicText(cleanVill);
  return validList.some((v) => normalizeArabicText(v) === normVill);
}

export function getSelectableGovernorates(
  customEntries: DistrictEntry[] = [],
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): string[] {
  const deduped = new Map<string, string>();
  const tryAdd = (raw: string) => {
    const trimmed = raw.trim();
    if (
      !trimmed ||
      isNoiseAddressToken(trimmed) ||
      isExcludedNonYemenGovernorate(trimmed)
    ) {
      return;
    }
    const canonical = normalizeGovernorateName(trimmed) || trimmed;
    if (isExcludedNonYemenGovernorate(canonical)) return;
    const key = normalizeArabicGeoKey(canonical);
    if (!key || deduped.has(key)) return;
    if (deduped.size >= MAX_SELECTABLE_LEVEL_1) return;
    deduped.set(key, canonical);
  };

  for (const g of YEMEN_GOVERNORATES) tryAdd(g);

  for (const d of customEntries) {
    if (d.entryType === 'governorate' || d.governorate.trim()) {
      tryAdd(d.entryType === 'governorate' ? d.name : d.governorate);
    }
  }

  for (const n of geoNodes) {
    if (n.level === 'governorate' || n.governorateName.trim()) {
      tryAdd(n.level === 'governorate' ? n.name : n.governorateName);
    }
  }

  const seenContactGovs = new Set<string>();
  for (const c of contacts) {
    const rawGov = c.governorate.trim();
    if (!rawGov || seenContactGovs.has(rawGov)) continue;
    seenContactGovs.add(rawGov);
    const matched = matchKnownGovernorateForCountry(rawGov, DEFAULT_COUNTRY);
    if (matched) tryAdd(matched);
  }

  return Array.from(deduped.values()).sort((a, b) => a.localeCompare(b, 'ar'));
}

export function getStreetsForLocation(
  _country: string,
  governorate: string,
  district: string,
  subDistrict: string,
  village: string,
  contacts: Contact[] = [],
  geoNodes: GeoLocationNode[] = []
): string[] {
  const cleanGov = governorate.trim();
  const normGov = normalizeArabicText(cleanGov);
  const normDist = normalizeArabicText(district);
  const normSub = normalizeArabicText(subDistrict);
  const normVill = normalizeArabicText(village);

  if (!cleanGov) return [];

  const fromGeo = geoNodes
    .filter((n) => {
      if (n.level !== 'street') return false;
      if (normalizeArabicText(n.governorateName) !== normGov) return false;
      if (normDist && normalizeArabicText(n.districtName || '') !== normDist) return false;
      if (normSub && normalizeArabicText(n.subDistrictName || '') !== normSub) return false;
      if (normVill && normalizeArabicText(n.villageName || '') !== normVill) return false;
      return true;
    })
    .map((n) => n.name.trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  const fromContacts = contacts
    .filter((c) => {
      if (normalizeArabicText(c.governorate) !== normGov) return false;
      if (normDist && normalizeArabicText(c.district) !== normDist) return false;
      if (normSub && normalizeArabicText(c.subDistrict || '') !== normSub) return false;
      if (normVill && normalizeArabicText(c.village || '') !== normVill) return false;
      return true;
    })
    .map((c) => (c.street || '').trim())
    .filter((x) => x && !isNoiseAddressToken(x));

  return Array.from(new Set([...fromGeo, ...fromContacts]));
}

interface ParsedAddressResult {
  originalAddress: string;
  country: string;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  street: string;
  block: string;
  unconfirmedLocationText?: string;
  needsReview: boolean;
  reviewReason: string;
  unclearParts: string[];
}

export function splitFullAddress(
  rawAddress: string,
  explicitCountry = ''
): ParsedAddressResult {
  const raw = rawAddress.trim();
  const cleanExplicitCountry =
    explicitCountry && !isNoiseAddressToken(explicitCountry)
      ? normalizeCountryName(explicitCountry)
      : '';

  if (!raw || isNoiseAddressToken(raw)) {
    return {
      originalAddress: raw,
      country: cleanExplicitCountry,
      governorate: '',
      district: '',
      subDistrict: '',
      village: '',
      street: '',
      block: '',
      needsReview: false,
      reviewReason: '',
      unclearParts: [],
    };
  }

  let parts = raw
    .split(/\s*(?:-|–|—|\/|\||،|,)\s*/)
    .map((p) => cleanAddressSegment(p))
    .filter(Boolean);

  if (parts.length === 0) {
    return {
      originalAddress: raw,
      country: cleanExplicitCountry,
      governorate: '',
      district: '',
      subDistrict: '',
      village: '',
      street: '',
      block: '',
      needsReview: false,
      reviewReason: '',
      unclearParts: [],
    };
  }

  // Ignore leading/trailing Yemen country token if present; detect Palestine/Djibouti without stripping exception gov
  let detectedCountry = cleanExplicitCountry || '';
  const firstKnownCountry = isKnownCountryToken(parts[0]);
  const lastKnownCountry = parts.length > 1 ? isKnownCountryToken(parts[parts.length - 1]) : '';
  if (firstKnownCountry === DEFAULT_COUNTRY) {
    detectedCountry = detectedCountry || DEFAULT_COUNTRY;
    parts = parts.slice(1);
  } else if (lastKnownCountry === DEFAULT_COUNTRY) {
    detectedCountry = detectedCountry || DEFAULT_COUNTRY;
    parts = parts.slice(0, -1);
  } else if (firstKnownCountry === 'فلسطين' || firstKnownCountry === 'جيبوتي') {
    detectedCountry = detectedCountry || firstKnownCountry;
    if (parts.length > 1 && inferCountryFromGovernorate(parts[1]) === firstKnownCountry) {
      parts = parts.slice(1);
    }
  } else if (lastKnownCountry === 'فلسطين' || lastKnownCountry === 'جيبوتي') {
    detectedCountry = detectedCountry || lastKnownCountry;
    parts = parts.slice(0, -1);
  }
  if (!detectedCountry && parts.length > 0) {
    const inferredFromFirst = inferCountryFromGovernorate(parts[0]);
    if (inferredFromFirst) {
      detectedCountry = inferredFromFirst;
    }
  }
  if (!detectedCountry) {
    detectedCountry = DEFAULT_COUNTRY;
  }

  if (parts.length === 0) {
    return {
      originalAddress: raw,
      country: detectedCountry,
      governorate: '',
      district: '',
      subDistrict: '',
      village: '',
      street: '',
      block: '',
      needsReview: false,
      reviewReason: '',
      unclearParts: [],
    };
  }

  let matchedGov = '';
  let inferredDistrictFromFirstPart = '';
  let isCustomGov = false;
  let rest = parts.slice(1);

  const countryCandidate = matchKnownGovernorateForCountry(parts[0], detectedCountry);
  if (countryCandidate) {
    matchedGov = countryCandidate;
  } else if (!isKnownCountryToken(parts[0])) {
    // Check if parts[0] uniquely identifies a district in detectedCountry (only if unambiguous!)
    const inferred = findUniqueGovernorateByDistrict(parts[0], [], [], detectedCountry);
    if (inferred) {
      matchedGov = inferred.governorate;
      inferredDistrictFromFirstPart = inferred.district;
    }
  }

  // Preserve original governorate text when unknown instead of discarding it,
  // unless parts[0] is a protected unconfirmed location (e.g. «الافيوش») without an explicit governorate prefix
  let unconfirmedLocationText = '';
  let initialProtected = false;
  if (!matchedGov) {
    if (
      isProtectedVerbatimLocation(parts[0]) &&
      !/^(?:محافظة|محافظه)\s+/.test(parts[0])
    ) {
      initialProtected = true;
      unconfirmedLocationText = parts[0];
    } else if (isKnownCountryToken(parts[0])) {
      isCustomGov = true;
      matchedGov = '';
      unconfirmedLocationText = parts[0];
      rest = parts.slice(1);
    } else {
      matchedGov = parts[0].replace(/^(?:محافظة|محافظه)\s+/, '').trim();
      isCustomGov = true;
    }
  }

  // Parse remaining parts carefully: [district, subDistrict/street, village]
  let district = inferredDistrictFromFirstPart;
  let subDistrict = '';
  let village = '';
  const streetParts: string[] = [];
  const isAmanatGov = normalizeGovernorateName(matchedGov, detectedCountry) === 'أمانة العاصمة';
  const unclearParts: string[] = isCustomGov || initialProtected ? [parts[0]] : [];
  let needsReview = isCustomGov || initialProtected;
  let reviewReason = initialProtected
    ? `يلزم تأكيد تصنيف «${parts[0]}» (هل هو عزلة/منطقة أم قرية/حي أم مديرية؟) — تم الاحتفاظ بالنص الأصلي دون تصنيف تلقائي`
    : isCustomGov
    ? 'المحافظة غير مدرجة ضمن محافظات الدليل المعتمدة — تم الاحتفاظ بالنص الأصلي للمراجعة'
    : '';

  const remainingUnlabeled: string[] = [];

  for (let i = 0; i < rest.length; i++) {
    const seg = rest[i];
    const normSeg = normalizeArabicText(seg);
    if (/^(?:مديرية|مديريه|دائرة|دائره)\s+/.test(seg) || /^(?:مديريه|دائره)\s+/.test(normSeg)) {
      const val = normalizeDistrictName(seg, detectedCountry, matchedGov);
      if (val && !district) {
        district = val;
        continue;
      }
    }
    if (/^(?:عزلة|عزله|مخلاف|منطقة|منطقه)\s+/.test(seg) || /^(?:عزله|مخلاف|منطقه)\s+/.test(normSeg)) {
      const val = seg.replace(/^(?:عزلة|عزله|مخلاف)\s+/, '').trim();
      if (val && !subDistrict) {
        subDistrict = val;
        continue;
      }
    }
    if (/^(?:قرية|قريه|محلة|محله|حي|حارة|حاره|مدينة|مدينه|مخيم)\s+/.test(seg) || /^(?:قريه|محله|حي|حاره|مخيم)\s+/.test(normSeg)) {
      const val = seg.replace(/^(?:قرية|قريه|محلة|محله)\s+/, '').trim();
      if (val && !village) {
        village = val;
        continue;
      }
    }
    if (/^(?:مربع|المربع|بلوك|بلك)\s*/.test(seg)) {
      continue;
    }
    if (/^(?:شارع|جولة|جوله|طريق|جوار|أمام|امام|خلف)\s+/.test(seg) || /^(?:شارع|جوله|طريق)\s+/.test(normSeg)) {
      streetParts.push(seg);
      continue;
    }
    remainingUnlabeled.push(seg);
  }

  for (let idx = 0; idx < remainingUnlabeled.length; idx++) {
    const seg = remainingUnlabeled[idx];
    if (isProtectedVerbatimLocation(seg)) {
      // Never auto-classify or rename protected unconfirmed locations such as «الافيوش»
      unconfirmedLocationText = seg;
      unclearParts.push(seg);
      needsReview = true;
      reviewReason =
        reviewReason ||
        `يلزم تأكيد تصنيف «${seg}» (هل هو عزلة/منطقة أم قرية/حي أم مديرية؟) — تم الاحتفاظ بالنص الأصلي دون تصنيف تلقائي`;
      continue;
    }

    if (!district) {
      const knownDists = getDistrictsForLocation(detectedCountry, matchedGov);
      const cleanSeg = seg.replace(/^(?:مديرية|مديريه|دائرة|دائره)\s+/, '').trim();
      const normRaw = normalizeArabicText(seg);
      const normClean = normalizeArabicText(cleanSeg);
      const exactKnown =
        knownDists.find((d) => normalizeArabicText(d) === normRaw || normalizeArabicText(d) === normClean) ||
        findFuzzyUniqueMatch(normClean, knownDists);
      if (exactKnown) {
        district = exactKnown;
      } else {
        // Always preserve original district text instead of discarding it
        district = seg;
        if (knownDists.length > 0 && !isCustomGov) {
          unclearParts.push(seg);
          needsReview = true;
          reviewReason =
            reviewReason ||
            `المديرية «${seg}» غير مطابقة تماماً لقائمة ${matchedGov} — تم الاحتفاظ بالنص الأصلي للمراجعة`;
        }
      }
    } else if (!subDistrict && !village) {
      const knownSubs = getSubDistrictsForLocation(detectedCountry, matchedGov, district);
      const cleanSubCandidate = seg.replace(/^(?:عزلة|عزله|مخلاف|منطقة|منطقه)\s+/, '').trim();
      const matchedSub =
        knownSubs.find((s) => normalizeArabicText(s) === normalizeArabicText(cleanSubCandidate)) ||
        findFuzzyUniqueMatch(normalizeArabicText(cleanSubCandidate), knownSubs);
      if (matchedSub) {
        subDistrict = matchedSub;
        continue;
      }
      const knownVills = getVillagesForLocation(detectedCountry, matchedGov, district, '');
      const matchedVill =
        knownVills.find((v) => normalizeArabicText(v) === normalizeArabicText(seg)) ||
        findFuzzyUniqueMatch(normalizeArabicText(seg), knownVills);
      if (matchedVill) {
        village = matchedVill;
        continue;
      }
      const hasMoreAfter = idx < remainingUnlabeled.length - 1;
      if (hasMoreAfter && !isAmanatGov) {
        subDistrict = seg;
      } else if (hasMoreAfter && isAmanatGov) {
        streetParts.push(seg);
      } else {
        unconfirmedLocationText = unconfirmedLocationText || seg;
        unclearParts.push(seg);
        needsReview = true;
        reviewReason =
          reviewReason ||
          `يلزم تأكيد تصنيف «${seg}» (هل هو عزلة/منطقة أم قرية/حي؟) — تم الاحتفاظ بالنص الأصلي دون تخمين`;
      }
    } else if ((subDistrict || isAmanatGov) && !village) {
      village = seg;
    } else {
      streetParts.push(seg);
    }
  }

  return {
    originalAddress: raw,
    country: detectedCountry,
    governorate: matchedGov,
    district,
    subDistrict,
    village,
    street: streetParts.join(' - ').trim(),
    block: '',
    ...(unconfirmedLocationText ? { unconfirmedLocationText } : {}),
    needsReview,
    reviewReason,
    unclearParts,
  };
}

