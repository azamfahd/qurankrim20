// Cumulative surah verse counts for 100% accurate global <-> surah/ayah coordinate mapping
export const SURAH_VERSE_COUNTS: number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109,
  123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
  112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
  34, 30, 73, 54, 45, 83, 182, 88, 75, 85,
  54, 53, 89, 59, 37, 35, 38, 29, 18, 45,
  60, 49, 62, 55, 78, 96, 29, 22, 24, 13,
  14, 11, 11, 18, 12, 12, 30, 52, 52, 44,
  28, 28, 20, 56, 40, 31, 50, 40, 46, 42,
  29, 19, 36, 25, 22, 17, 19, 26, 30, 20,
  15, 21, 11, 8, 8, 19, 5, 8, 8, 11,
  11, 8, 3, 9, 5, 4, 7, 3, 6, 3,
  5, 4, 5, 6
];

/**
 * Convert global Ayah number (1-6236) to surah number and ayah number in surah
 */
export function getAyahLocationFromGlobal(globalAyah: number): { surah: number; ayahInSurah: number } {
  if (!globalAyah || globalAyah < 1) return { surah: 1, ayahInSurah: 1 };
  let count = 0;
  for (let s = 0; s < SURAH_VERSE_COUNTS.length; s++) {
    const surahVerses = SURAH_VERSE_COUNTS[s];
    if (count + surahVerses >= globalAyah) {
      return { surah: s + 1, ayahInSurah: globalAyah - count };
    }
    count += surahVerses;
  }
  return { surah: 114, ayahInSurah: 6 };
}

/**
 * Convert surah number and ayah in surah to global Ayah number (1-6236)
 */
export function getGlobalAyahFromLocation(surah: number, ayahInSurah: number): number {
  if (!surah || surah < 1) return 1;
  let global = 0;
  for (let s = 0; s < Math.min(surah - 1, SURAH_VERSE_COUNTS.length); s++) {
    global += SURAH_VERSE_COUNTS[s];
  }
  return global + (ayahInSurah || 1);
}

export interface QuranReciter {
  id: string;
  name: string;
  sub: string;
  desc?: string;
  partialSurahs?: number[];
}

export const QURAN_RECITERS: QuranReciter[] = [
  { id: 'ar.alafasy', name: 'مشاري راشد العفاسي', sub: 'العفاسي', desc: 'تلاوة خاشعة ومحبوبة تريح القلب' },
  { id: 'ar.minshawi', name: 'محمد صديق المنشاوي (مرتل)', sub: 'مرتل', desc: 'المصحف المرتل الخاشع الباكي' },
  { id: 'ar.minshawimujawwad', name: 'محمد صديق المنشاوي (مجود)', sub: 'مجود', desc: 'المصحف المجود الخالد' },
  { id: 'ar.abdulbasitmurattal', name: 'عبد الباسط عبد الصمد (مرتل)', sub: 'مرتل', desc: 'المصحف المرتل الخاشع والوقور' },
  { id: 'ar.abdulbasitmujawwad', name: 'عبد الباسط عبد الصمد (مجود)', sub: 'مجود', desc: 'صوت مكة الخالد والأداء الفريد' },
  { id: 'ar.husary', name: 'محمود خليل الحصري (مرتل)', sub: 'مرتل', desc: 'المصحف المعلم المتقن بدقة التجويد' },
  { id: 'ar.husarymujawwad', name: 'محمود خليل الحصري (مجود)', sub: 'مجود', desc: 'التلاوة المجودة الرائعة' },
  { id: 'ar.mahermuaiqly', name: 'ماهر المعيقلي', sub: 'الحرم المكي', desc: 'إمام المسجد الحرام وتلاوة شجية' },
  { id: 'ar.yasseraddussary', name: 'ياسر الدوسري', sub: 'الحرم المكي', desc: 'تلاوة مهيبة من رحاب الحرم المكي' },
  { id: 'ar.abdurrahmaansudais', name: 'عبد الرحمن السديس', sub: 'الحرم المكي', desc: 'إمام وخطيب المسجد الحرام' },
  { id: 'ar.faresabbad', name: 'فارس عباد', sub: 'مرتل', desc: 'تلاوة عذبة وشجية مرتلة' },
  { id: 'ar.saoodshuraym', name: 'سعود الشريم', sub: 'الحرم المكي', desc: 'تلاوة الحرم المكي الخاشعة' },
  { id: 'ar.ahmedajamy', name: 'أحمد بن علي العجمي', sub: 'مرتل', desc: 'تلاوة عذبة ومؤثرة' },
  { id: 'ar.hanirifai', name: 'هاني الرفاعي', sub: 'مرتل', desc: 'تلاوة باكية خاشعة' },
  { id: 'ar.hudhaify', name: 'علي عبد الرحمن الحذيفي', sub: 'الحرم المدني', desc: 'إمام المسجد النبوي الشريف' },
  { id: 'ar.shaatree', name: 'أبو بكر الشاطري', sub: 'مرتل', desc: 'تلاوة هادئة ووقورة' },
  { id: 'ar.abdullahbasfar', name: 'عبد الله بصفر', sub: 'مرتل', desc: 'تلاوة مرتلة متقنة' },
  { id: 'ar.saadghamidi', name: 'سعد الغامدي', sub: 'مرتل', desc: 'تلاوة صافية وهادئة' },
  { id: 'ar.ayyoub', name: 'محمد أيوب', sub: 'الحرم النبوي', desc: 'تلاوة حجازية ندية وخاشعة' },
  { id: 'ar.mustafaismail', name: 'مصطفى إسماعيل', sub: 'مجود', desc: 'عبقري التلاوة والأنغام القرآنية' },
  { id: 'ar.husarymuallim', name: 'محمود خليل الحصري (المعلم)', sub: 'المعلم', desc: 'تلاوة تعليمية متأنية' },
  { id: 'ar.mohammedsaadibrahim', name: 'محمد سعد إبراهيم', sub: 'مرتل', desc: 'تلاوة مرتلة خاشعة — المصحف الكامل' },
  { id: 'ar.islamsobhi', name: 'إسلام صبحي', sub: 'تلاوات خاشعة (109 سور)', desc: 'صوت ندي وتلاوات مؤثرة — 109 سور متوفرة', partialSurahs: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38, 41, 42, 43, 44, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114] },
  { id: 'ar.muhammadsaadatallah', name: 'محمد سعد عطا الله', sub: 'تلاوات مختارة (7 سور)', desc: 'تلاوات هادئة وخاشعة (محمد مسعد عطالله) — السور المتوفرة: يوسف، مريم، طه، القصص، الرحمن، الملك، القيامة', partialSurahs: [12, 19, 20, 28, 55, 67, 75] }
];

export function normalizeReciterId(reciterId?: string): string {
  if (!reciterId) return 'ar.faresabbad';
  const r = reciterId.trim();
  if (r === 'ar.yasseraldosari' || r === 'yasseraldosari' || r === 'yasser') return 'ar.yasseraddussary';
  if (r === 'ar.as-sudais' || r === 'sudais' || r === 'ar.sudais') return 'ar.abdurrahmaansudais';
  if (r === 'ar.fares' || r === 'fares') return 'ar.faresabbad';
  if (r === 'ar.abdulsamad' || r === 'abdulbasit' || r === 'ar.abdulbasit') return 'ar.abdulbasitmurattal';
  if (r === 'ar.maheralmuaiqly' || r === 'maher' || r === 'ar.maher') return 'ar.mahermuaiqly';
  if (r === 'ar.shuraym' || r === 'shuraym') return 'ar.saoodshuraym';
  if (r === 'ar.alghamdi' || r === 'alghamdi' || r === 'ghamidi' || r === 'ar.ghamdi') return 'ar.saadghamidi';
  if (r === 'ar.muhammadayyoub' || r === 'ayyoub') return 'ar.ayyoub';
  if (r === 'mishary' || r === 'alafasy' || r === 'ar.mishary') return 'ar.alafasy';
  if (r === 'ajamy' || r === 'ar.ajamy') return 'ar.ahmedajamy';
  if (r === 'rifai' || r === 'ar.rifai') return 'ar.hanirifai';
  if (r === 'basfar' || r === 'ar.basfar') return 'ar.abdullahbasfar';
  if (r === 'shaatree' || r === 'ar.shatri') return 'ar.shaatree';
  if (r === 'hudhaify' || r === 'ar.hudhaifi') return 'ar.hudhaify';
  if (r === 'ar.mohammedsaad' || r === 'mohammedsaad' || r === 'mohammedsaadibrahim' || r === 'ar.muhammadsaad' || r === 'سعد إبراهيم' || r === 'محمد سعد إبراهيم') return 'ar.mohammedsaadibrahim';
  if (r === 'islamsobhi' || r === 'ar.islamsobhi' || r === 'islam' || r === 'sobhi' || r === 'إسلام صبحي') return 'ar.islamsobhi';
  if (
    r === 'muhammadsaadatallah' ||
    r === 'ar.muhammadsaadatallah' ||
    r === 'mohammadmosadatallah' ||
    r === 'ar.mohammadmosadatallah' ||
    r === 'saadatallah' ||
    r === 'atallah' ||
    r === 'محمد سعد عطا الله' ||
    r === 'محمد سعد عطالله' ||
    r === 'محمد مسعد عطالله' ||
    r === 'محمد مسعد عطا الله' ||
    r === 'عطا الله'
  ) return 'ar.muhammadsaadatallah';
  return r;
}

export function getReciterAvailableSurahs(reciterId?: string): number[] | null {
  const norm = normalizeReciterId(reciterId);
  const found = QURAN_RECITERS.find(r => normalizeReciterId(r.id) === norm);
  return found?.partialSurahs || null;
}

export function isSurahAvailableForReciter(reciterId?: string, surahNum?: number): boolean {
  if (!surahNum) return true;
  const list = getReciterAvailableSurahs(reciterId);
  if (!list) return true;
  return list.includes(surahNum);
}

export function getReciterName(reciterId?: string): string {
  const norm = normalizeReciterId(reciterId);
  const found = QURAN_RECITERS.find(r => normalizeReciterId(r.id) === norm);
  return found?.name || 'فارس عباد';
}

export const MP3QURAN_SERVERS: Record<string, string> = {
  'ar.alafasy': 'https://cdn.mp3quran.net/audio/mishary-alafasy/r1',
  'ar.abdulbasitmurattal': 'https://cdn.mp3quran.net/audio/abdulbasit-abdulsamad/r3',
  'ar.abdulsamad': 'https://cdn.mp3quran.net/audio/abdulbasit-abdulsamad/r3',
  'ar.abdulbasitmujawwad': 'https://cdn.mp3quran.net/audio/abdulbasit-abdulsamad/r1',
  'ar.minshawi': 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r1',
  'ar.minshawimujawwad': 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r2',
  'ar.husary': 'https://cdn.mp3quran.net/audio/mahmoud-husary/r1',
  'ar.husarymujawwad': 'https://cdn.mp3quran.net/audio/mahmoud-husary/r2',
  'ar.husarymuallim': 'https://download.quranicaudio.com/qdc/khalil_al_husary/muallim',
  'ar.mahermuaiqly': 'https://cdn.mp3quran.net/audio/maher-muaiqly/r3',
  'ar.maheralmuaiqly': 'https://cdn.mp3quran.net/audio/maher-muaiqly/r3',
  'ar.yasseraddussary': 'https://cdn.mp3quran.net/audio/yasser-dosari/r1',
  'ar.yasseraldosari': 'https://cdn.mp3quran.net/audio/yasser-dosari/r1',
  'ar.faresabbad': 'https://cdn.mp3quran.net/audio/fares-abbad/r1',
  'ar.fares': 'https://cdn.mp3quran.net/audio/fares-abbad/r1',
  'ar.abdurrahmaansudais': 'https://cdn.mp3quran.net/audio/abdulrahman-sudais/r1',
  'ar.as-sudais': 'https://cdn.mp3quran.net/audio/abdulrahman-sudais/r1',
  'ar.saoodshuraym': 'https://cdn.mp3quran.net/audio/saud-shuraim/r1',
  'ar.shuraym': 'https://cdn.mp3quran.net/audio/saud-shuraim/r1',
  'ar.ahmedajamy': 'https://cdn.mp3quran.net/audio/ahmad-ajmi/r1',
  'ar.hanirifai': 'https://cdn.mp3quran.net/audio/hani-rifai/r1',
  'ar.hudhaify': 'https://cdn.mp3quran.net/audio/ali-hudhaifi/r1',
  'ar.shaatree': 'https://cdn.mp3quran.net/audio/abubakr-shatri/r1',
  'ar.abdullahbasfar': 'https://cdn.mp3quran.net/audio/abdullah-basfar/r1',
  'ar.saadghamidi': 'https://cdn.mp3quran.net/audio/saad-ghamdi/r1',
  'ar.alghamdi': 'https://cdn.mp3quran.net/audio/saad-ghamdi/r1',
  'ar.ayyoub': 'https://cdn.mp3quran.net/audio/muhammad-ayyub/r1',
  'ar.muhammadayyoub': 'https://cdn.mp3quran.net/audio/muhammad-ayyub/r1',
  'ar.mustafaismail': 'https://cdn.mp3quran.net/audio/mustafa-ismail/r2',
  'ar.mohammedsaadibrahim': 'https://archive.org/download/mohammed-saad-ibrahim',
  'ar.islamsobhi': 'https://cdn.mp3quran.net/audio/islam-sobhi/r1',
  'ar.muhammadsaadatallah': 'https://archive.org/download/mohammad-mosad-atallah'
};

// Reciters whose files use unpadded integer filenames (e.g., 1.mp3 instead of 001.mp3)
const UNPADDED_SURAH_FILENAME_RECITERS = new Set<string>(['ar.husarymuallim']);

export const MP3QURAN_TIMING_READ_IDS: Record<string, number> = {
  'ar.alafasy': 123,
  'ar.minshawi': 112,
  'ar.abdulbasitmurattal': 53,
  'ar.abdulbasitmujawwad': 51,
  'ar.husary': 118,
  'ar.husarymujawwad': 119,
  'ar.mahermuaiqly': 133,
  'ar.yasseraddussary': 92,
  'ar.abdurrahmaansudais': 54,
  'ar.faresabbad': 81,
  'ar.saoodshuraym': 31,
  'ar.ahmedajamy': 5,
  'ar.hanirifai': 89,
  'ar.hudhaify': 74,
  'ar.shaatree': 4,
  'ar.abdullahbasfar': 60,
  'ar.saadghamidi': 30,
  'ar.ayyoub': 109,
  'ar.mustafaismail': 288
};

export const QURAN_COM_TIMING_IDS: Record<string, number> = {
  'ar.minshawimujawwad': 8,
  'ar.husarymuallim': 12,
  'ar.alafasy': 7,
  'ar.minshawi': 9,
  'ar.abdulbasitmurattal': 2,
  'ar.abdulbasitmujawwad': 1,
  'ar.husary': 6,
  'ar.abdurrahmaansudais': 3,
  'ar.saoodshuraym': 10,
  'ar.shaatree': 4,
  'ar.hanirifai': 5,
  'ar.yasseraddussary': 97
};

export const MP3QURAN_FALLBACK_SERVERS: Record<string, string> = {
  'ar.alafasy': 'https://server8.mp3quran.net/afs',
  'ar.abdulbasitmurattal': 'https://server7.mp3quran.net/basit',
  'ar.abdulsamad': 'https://server7.mp3quran.net/basit',
  'ar.minshawi': 'https://server10.mp3quran.net/minsh',
  'ar.husary': 'https://server13.mp3quran.net/husr',
  'ar.yasseraddussary': 'https://server11.mp3quran.net/yasser',
  'ar.yasseraldosari': 'https://server11.mp3quran.net/yasser',
  'ar.faresabbad': 'https://server6.mp3quran.net/frs_a',
  'ar.fares': 'https://server6.mp3quran.net/frs_a',
  'ar.abdurrahmaansudais': 'https://server11.mp3quran.net/sds',
  'ar.as-sudais': 'https://server11.mp3quran.net/sds',
  'ar.saoodshuraym': 'https://server7.mp3quran.net/shur',
  'ar.shuraym': 'https://server7.mp3quran.net/shur',
  'ar.ahmedajamy': 'https://server10.mp3quran.net/ajm',
  'ar.hanirifai': 'https://server8.mp3quran.net/hani',
  'ar.shaatree': 'https://server11.mp3quran.net/shatri',
  'ar.abdullahbasfar': 'https://server6.mp3quran.net/bsfr',
  'ar.saadghamidi': 'https://server7.mp3quran.net/s_gmd',
  'ar.alghamdi': 'https://server7.mp3quran.net/s_gmd',
  'ar.mohammedsaadibrahim': 'https://archive.org/download/yol22454757yo5745247472472014_yahoo_002',
  'ar.islamsobhi': 'https://server14.mp3quran.net/islam/Rewayat-Hafs-A-n-Assem'
};

/**
 * Get direct full surah audio URL for continuous single-file playback.
 * Returns empty string if the surah is unavailable for this reciter.
 */
export function getFullSurahAudioUrl(reciterId: string, surahNumber: number): string {
  const norm = normalizeReciterId(reciterId);
  const clampedSurah = Math.max(1, Math.min(114, surahNumber || 1));
  if (!isSurahAvailableForReciter(norm, clampedSurah)) {
    return '';
  }
  const server = MP3QURAN_SERVERS[norm];
  if (server) {
    const filePart = UNPADDED_SURAH_FILENAME_RECITERS.has(norm)
      ? String(clampedSurah)
      : String(clampedSurah).padStart(3, '0');
    return `${server}/${filePart}.mp3`;
  }
  return `https://cdn.mp3quran.net/audio/mishary-alafasy/r1/${String(clampedSurah).padStart(3, '0')}.mp3`;
}

/**
 * Get secondary mirror URL for full surah single-file playback (never crosses to another reciter).
 */
export function getFullSurahAudioFallbackUrl(reciterId: string, surahNumber: number): string {
  const norm = normalizeReciterId(reciterId);
  const clampedSurah = Math.max(1, Math.min(114, surahNumber || 1));
  if (!isSurahAvailableForReciter(norm, clampedSurah)) {
    return '';
  }
  if (norm === 'ar.abdulbasitmujawwad') {
    return `https://download.quranicaudio.com/qdc/abdul_baset/mujawwad/${clampedSurah}.mp3`;
  }
  const server = MP3QURAN_FALLBACK_SERVERS[norm];
  if (server && server !== MP3QURAN_SERVERS[norm]) {
    const sStr = String(clampedSurah).padStart(3, '0');
    return `${server}/${sStr}.mp3`;
  }
  return '';
}

/**
 * Verified EveryAyah per-ayah MP3 folders (CORS-enabled, HTTP 200 audio/mpeg)
 */
export const EVERYAYAH_RECITER_FOLDERS: Record<string, string> = {
  'ar.alafasy': 'Alafasy_128kbps',
  'ar.minshawi': 'Minshawy_Murattal_128kbps',
  'ar.minshawimujawwad': 'Minshawy_Mujawwad_192kbps',
  'ar.abdulbasitmurattal': 'Abdul_Basit_Murattal_192kbps',
  'ar.abdulbasitmujawwad': 'Abdul_Basit_Mujawwad_128kbps',
  'ar.husary': 'Husary_128kbps',
  'ar.husarymujawwad': 'Husary_128kbps_Mujawwad',
  'ar.husarymuallim': 'Husary_Muallim_128kbps',
  'ar.mahermuaiqly': 'MaherAlMuaiqly128kbps',
  'ar.yasseraddussary': 'Yasser_Ad-Dussary_128kbps',
  'ar.abdurrahmaansudais': 'Abdurrahmaan_As-Sudais_192kbps',
  'ar.faresabbad': 'Fares_Abbad_64kbps',
  'ar.saoodshuraym': 'Saood_ash-Shuraym_128kbps',
  'ar.ahmedajamy': 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net',
  'ar.hanirifai': 'Hani_Rifai_192kbps',
  'ar.hudhaify': 'Hudhaify_128kbps',
  'ar.shaatree': 'Abu_Bakr_Ash-Shaatree_128kbps',
  'ar.abdullahbasfar': 'Abdullah_Basfar_192kbps',
  'ar.saadghamidi': 'Ghamadi_40kbps',
  'ar.ayyoub': 'Muhammad_Ayyoub_128kbps',
  'ar.mustafaismail': 'Mustafa_Ismail_48kbps'
};

/**
 * Verified Islamic Network per-ayah CDN bitrates (used as secondary streaming fallback)
 */
export const ISLAMIC_NETWORK_PER_AYAH_BITRATES: Record<string, number> = {
  'ar.alafasy': 128,
  'ar.minshawi': 128,
  'ar.minshawimujawwad': 64,
  'ar.abdulbasitmurattal': 192,
  'ar.husary': 128,
  'ar.husarymujawwad': 128,
  'ar.mahermuaiqly': 128,
  'ar.abdurrahmaansudais': 192,
  'ar.saoodshuraym': 64,
  'ar.ahmedajamy': 128,
  'ar.hanirifai': 192,
  'ar.hudhaify': 128,
  'ar.shaatree': 128,
  'ar.abdullahbasfar': 192
};

export function isValidAyahCoordinate(surahNumber?: number, ayahNumber?: number): boolean {
  if (!surahNumber || !ayahNumber) return false;
  if (!Number.isInteger(surahNumber) || !Number.isInteger(ayahNumber)) return false;
  if (surahNumber < 1 || surahNumber > 114) return false;
  const maxAyah = SURAH_VERSE_COUNTS[surahNumber - 1] || 0;
  return ayahNumber >= 1 && ayahNumber <= maxAyah;
}

export function hasPerAyahAudioSupport(reciterId?: string): boolean {
  const norm = normalizeReciterId(reciterId);
  return Boolean(EVERYAYAH_RECITER_FOLDERS[norm]);
}

/**
 * Get direct fast single-ayah MP3 URL (~40KB-200KB) from EveryAyah when supported.
 */
export function getPerAyahAudioUrl(reciterId: string, surahNumber: number, ayahNumber: number): string {
  if (!isValidAyahCoordinate(surahNumber, ayahNumber)) return '';
  const norm = normalizeReciterId(reciterId);
  const folder = EVERYAYAH_RECITER_FOLDERS[norm];
  if (!folder) return '';
  const sStr = String(surahNumber).padStart(3, '0');
  const aStr = String(ayahNumber).padStart(3, '0');
  return `https://everyayah.com/data/${folder}/${sStr}${aStr}.mp3`;
}

/**
 * Secondary mirror URL for direct single-ayah MP3 playback (never crosses to another reciter).
 */
export function getPerAyahAudioFallbackUrl(reciterId: string, surahNumber: number, ayahNumber: number): string {
  if (!isValidAyahCoordinate(surahNumber, ayahNumber)) return '';
  const norm = normalizeReciterId(reciterId);
  if (norm === 'ar.mahermuaiqly') {
    const sStr = String(surahNumber).padStart(3, '0');
    const aStr = String(ayahNumber).padStart(3, '0');
    return `https://everyayah.com/data/Maher_AlMuaiqly_64kbps/${sStr}${aStr}.mp3`;
  }
  const bitrate = ISLAMIC_NETWORK_PER_AYAH_BITRATES[norm];
  if (!bitrate) return '';
  const globalAyah = getGlobalAyahFromLocation(surahNumber, ayahNumber);
  return `https://cdn.islamic.network/quran/audio/${bitrate}/${norm}/${globalAyah}.mp3`;
}
