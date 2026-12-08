import { QuranSyncService } from '../services/quranSyncService';

export type HighlightColor = 'amber' | 'emerald' | 'sky' | 'rose';

export const HIGHLIGHT_COLOR_OPTIONS: Array<{
  id: HighlightColor;
  label: string;
  dotClass: string;
  textClass: string;
  badgeClass: string;
}> = [
  {
    id: 'amber',
    label: 'تأمل',
    dotClass: 'bg-amber-400',
    textClass: 'bg-amber-100/90 dark:bg-amber-950/65 border-b-2 border-amber-500 rounded px-1',
    badgeClass: 'bg-amber-500 text-white'
  },
  {
    id: 'emerald',
    label: 'حفظ',
    dotClass: 'bg-emerald-500',
    textClass: 'bg-emerald-100/90 dark:bg-emerald-950/65 border-b-2 border-emerald-500 rounded px-1',
    badgeClass: 'bg-emerald-600 text-white'
  },
  {
    id: 'sky',
    label: 'تفسير',
    dotClass: 'bg-sky-500',
    textClass: 'bg-sky-100/90 dark:bg-sky-950/65 border-b-2 border-sky-500 rounded px-1',
    badgeClass: 'bg-sky-600 text-white'
  },
  {
    id: 'rose',
    label: 'دعاء',
    dotClass: 'bg-rose-500',
    textClass: 'bg-rose-100/90 dark:bg-rose-950/65 border-b-2 border-rose-500 rounded px-1',
    badgeClass: 'bg-rose-600 text-white'
  }
];

export interface AyahNoteEntry {
  text: string;
  updatedAt: string;
}

const HIGHLIGHTS_KEY = 'quran_highlights';
const LEGACY_MARKED_KEY = 'quran_marked_verses';
const NOTES_KEY = 'quran_notes';
const WIRD_PLAN_KEY = 'quran_khatma_daily_plan';
const KHATMAS_LIST_KEY = 'quran_khatmas_list';
const DAILY_HISTORY_KEY = 'quran_daily_history';

function triggerBackgroundCloudSync() {
  QuranSyncService.isUserLoggedIn()
    .then((logged) => {
      if (logged) QuranSyncService.pushToCloud();
    })
    .catch(() => {});
}

/**
 * Loads colored highlights map (`${surah}_${ayah}` -> HighlightColor),
 * seamlessly migrating legacy boolean `quran_marked_verses` entries to 'amber'.
 */
export function loadHighlightsMap(): Record<string, HighlightColor> {
  const result: Record<string, HighlightColor> = {};
  let migrated = false;

  try {
    const raw = JSON.parse(localStorage.getItem(HIGHLIGHTS_KEY) || '{}');
    if (raw && typeof raw === 'object') {
      Object.entries(raw).forEach(([k, v]) => {
        if (v === 'amber' || v === 'emerald' || v === 'sky' || v === 'rose') {
          result[k] = v;
        } else if (v === true) {
          result[k] = 'amber';
          migrated = true;
        }
      });
    }
  } catch {}

  try {
    const legacyRaw = localStorage.getItem(LEGACY_MARKED_KEY);
    if (legacyRaw) {
      const parsedLegacy = JSON.parse(legacyRaw);
      if (parsedLegacy && typeof parsedLegacy === 'object') {
        Object.entries(parsedLegacy).forEach(([k, v]) => {
          if (v && !result[k]) {
            result[k] = 'amber';
            migrated = true;
          }
        });
      }
    }
  } catch {}

  if (migrated) {
    try {
      localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(result));
    } catch {}
  }

  return result;
}

export function saveVerseHighlight(
  surahNum: number,
  ayahNum: number,
  color: HighlightColor | null
): Record<string, HighlightColor> {
  const map = loadHighlightsMap();
  const key = `${surahNum}_${ayahNum}`;
  if (!color) {
    delete map[key];
  } else {
    map[key] = color;
  }
  try {
    localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(map));
    // Keep legacy key pruned cleanly when removed so no stale flag revives
    const legacy = JSON.parse(localStorage.getItem(LEGACY_MARKED_KEY) || '{}');
    if (legacy && typeof legacy === 'object') {
      if (color) legacy[key] = true;
      else delete legacy[key];
      localStorage.setItem(LEGACY_MARKED_KEY, JSON.stringify(legacy));
    }
  } catch {}

  window.dispatchEvent(new CustomEvent('quran_highlights_updated'));
  triggerBackgroundCloudSync();
  return map;
}

export function loadNotesMap(): Record<string, AyahNoteEntry> {
  const result: Record<string, AyahNoteEntry> = {};
  try {
    const raw = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
    if (raw && typeof raw === 'object') {
      Object.entries(raw).forEach(([k, v]) => {
        if (typeof v === 'string' && v.trim()) {
          result[k] = { text: v.trim(), updatedAt: new Date().toISOString() };
        } else if (v && typeof v === 'object' && typeof (v as any).text === 'string' && (v as any).text.trim()) {
          result[k] = {
            text: (v as any).text.trim(),
            updatedAt: (v as any).updatedAt || new Date().toISOString()
          };
        }
      });
    }
  } catch {}
  return result;
}

export function saveVerseNote(
  surahNum: number,
  ayahNum: number,
  noteText: string
): Record<string, AyahNoteEntry> {
  const map = loadNotesMap();
  const key = `${surahNum}_${ayahNum}`;
  const trimmed = noteText.trim();
  if (!trimmed) {
    delete map[key];
  } else {
    map[key] = { text: trimmed, updatedAt: new Date().toISOString() };
  }
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(map));
  } catch {}

  window.dispatchEvent(new CustomEvent('quran_notes_updated'));
  triggerBackgroundCloudSync();
  return map;
}

export interface KhatmaDailyPlan {
  targetDays: number;
  pagesPerDay: number;
  startDate: string;
  startPageToday: number;
  completedPagesToday: number[];
  lastResetDate: string;
}

export interface WirdComputedStatus {
  plan: KhatmaDailyPlan;
  wirdStartPage: number;
  wirdEndPage: number;
  readCountToday: number;
  isTodayCompleted: boolean;
  nextUnreadWirdPage: number;
  estimatedDaysLeft: number;
  activeKhatmaPage: number;
}

function getTodayIsoKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getActiveKhatmaCurrentPage(): number {
  try {
    const list = JSON.parse(localStorage.getItem(KHATMAS_LIST_KEY) || '[]');
    if (Array.isArray(list)) {
      const active = list.find((k: any) => !k.isCompleted) || list[0];
      if (active && typeof active.currentPage === 'number' && active.currentPage >= 1) {
        return Math.min(604, Math.max(1, active.currentPage));
      }
    }
  } catch {}
  return Math.min(604, Math.max(1, Number(localStorage.getItem('quran_last_page') || '1') || 1));
}

export function getWirdStatus(): WirdComputedStatus {
  const todayKey = getTodayIsoKey();
  const activePage = getActiveKhatmaCurrentPage();

  let plan: KhatmaDailyPlan = {
    targetDays: 30,
    pagesPerDay: 20,
    startDate: todayKey,
    startPageToday: activePage,
    completedPagesToday: [],
    lastResetDate: todayKey
  };

  try {
    const raw = JSON.parse(localStorage.getItem(WIRD_PLAN_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      plan = {
        targetDays: Math.max(1, Math.min(365, Number(raw.targetDays) || 30)),
        pagesPerDay: Math.max(1, Math.min(604, Number(raw.pagesPerDay) || Math.ceil(604 / (Number(raw.targetDays) || 30)))),
        startDate: raw.startDate || todayKey,
        startPageToday: Math.max(1, Math.min(604, Number(raw.startPageToday) || activePage)),
        completedPagesToday: Array.isArray(raw.completedPagesToday) ? raw.completedPagesToday : [],
        lastResetDate: raw.lastResetDate || todayKey
      };
    }
  } catch {}

  if (plan.lastResetDate !== todayKey) {
    plan = {
      ...plan,
      lastResetDate: todayKey,
      startPageToday: activePage,
      completedPagesToday: []
    };
    try {
      localStorage.setItem(WIRD_PLAN_KEY, JSON.stringify(plan));
    } catch {}
  }

  const wirdStartPage = Math.max(1, Math.min(604, plan.startPageToday));
  const wirdEndPage = Math.min(604, wirdStartPage + plan.pagesPerDay - 1);
  const completedSet = new Set(plan.completedPagesToday);

  let nextUnreadWirdPage = wirdStartPage;
  for (let p = wirdStartPage; p <= wirdEndPage; p++) {
    if (!completedSet.has(p)) {
      nextUnreadWirdPage = p;
      break;
    }
    if (p === wirdEndPage) {
      nextUnreadWirdPage = wirdEndPage;
    }
  }

  const readCountToday = plan.completedPagesToday.length;
  const targetCountToday = wirdEndPage - wirdStartPage + 1;
  const isTodayCompleted = readCountToday >= targetCountToday;
  const remainingPagesTotal = Math.max(0, 604 - Math.max(activePage, wirdStartPage));
  const estimatedDaysLeft = Math.max(0, Math.ceil(remainingPagesTotal / Math.max(1, plan.pagesPerDay)));

  return {
    plan,
    wirdStartPage,
    wirdEndPage,
    readCountToday,
    isTodayCompleted,
    nextUnreadWirdPage,
    estimatedDaysLeft,
    activeKhatmaPage: activePage
  };
}

export function updateDailyPlanSettings(updates: { targetDays?: number; pagesPerDay?: number }): WirdComputedStatus {
  const current = getWirdStatus().plan;
  let targetDays = current.targetDays;
  let pagesPerDay = current.pagesPerDay;

  if (updates.targetDays !== undefined) {
    targetDays = Math.max(1, Math.min(365, Math.round(updates.targetDays)));
    pagesPerDay = Math.max(1, Math.ceil(604 / targetDays));
  } else if (updates.pagesPerDay !== undefined) {
    pagesPerDay = Math.max(1, Math.min(100, Math.round(updates.pagesPerDay)));
    targetDays = Math.max(1, Math.ceil(604 / pagesPerDay));
  }

  const nextPlan: KhatmaDailyPlan = {
    ...current,
    targetDays,
    pagesPerDay
  };

  try {
    localStorage.setItem(WIRD_PLAN_KEY, JSON.stringify(nextPlan));
  } catch {}

  window.dispatchEvent(new CustomEvent('quran_wird_updated'));
  triggerBackgroundCloudSync();
  return getWirdStatus();
}

export function togglePageReadInWird(pageNumber: number): { status: WirdComputedStatus; markedNow: boolean } {
  const current = getWirdStatus();
  const plan = { ...current.plan };
  const exists = plan.completedPagesToday.includes(pageNumber);

  if (exists) {
    plan.completedPagesToday = plan.completedPagesToday.filter((p) => p !== pageNumber);
  } else {
    plan.completedPagesToday = [...plan.completedPagesToday, pageNumber].sort((a, b) => a - b);

    // Advance active Khatma currentPage cleanly if appropriate
    try {
      const list = JSON.parse(localStorage.getItem(KHATMAS_LIST_KEY) || '[]');
      if (Array.isArray(list) && list.length > 0) {
        let modified = false;
        const nextList = list.map((k: any, idx: number) => {
          if (!k.isCompleted && (idx === 0 || !list.some((x: any, j: number) => j < idx && !x.isCompleted))) {
            const nextPage = Math.min(604, Math.max(k.currentPage || 1, pageNumber));
            const done = nextPage >= (k.totalPages || 604);
            modified = true;
            return {
              ...k,
              currentPage: nextPage,
              isCompleted: done,
              completedDate: done ? new Date().toLocaleDateString('ar-EG') : k.completedDate
            };
          }
          return k;
        });
        if (modified) {
          localStorage.setItem(KHATMAS_LIST_KEY, JSON.stringify(nextList));
        }
      }
    } catch {}

    // Record real daily reading activity in deterministic daily history
    try {
      const todayKey = getTodayIsoKey();
      const historyMap = JSON.parse(localStorage.getItem(DAILY_HISTORY_KEY) || '{}') || {};
      const entry = historyMap[todayKey] || { pages: 0, ayahs: 0 };
      historyMap[todayKey] = {
        pages: (entry.pages || 0) + 1,
        ayahs: (entry.ayahs || 0) + 15
      };
      localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify(historyMap));
    } catch {}
  }

  try {
    localStorage.setItem(WIRD_PLAN_KEY, JSON.stringify(plan));
  } catch {}

  window.dispatchEvent(new CustomEvent('quran_wird_updated'));
  triggerBackgroundCloudSync();
  return { status: getWirdStatus(), markedNow: !exists };
}

export function getDeterministicWeeklyHistory(totalMemorized: number): Array<{ name: string; ayahs: number; daily: number }> {
  const dayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  let historyMap: Record<string, { pages?: number; ayahs?: number }> = {};
  try {
    historyMap = JSON.parse(localStorage.getItem(DAILY_HISTORY_KEY) || '{}') || {};
  } catch {}

  const result: Array<{ name: string; ayahs: number; daily: number }> = [];
  const today = new Date();
  let running = Math.max(0, totalMemorized);

  const dayEntries: Array<{ name: string; daily: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dailyAyahs = Number(historyMap[key]?.ayahs || 0);
    dayEntries.push({
      name: dayNames[d.getDay()],
      daily: dailyAyahs
    });
  }

  const totalWeeklyDaily = dayEntries.reduce((acc, item) => acc + item.daily, 0);
  let cumulative = Math.max(0, running - totalWeeklyDaily);

  for (const item of dayEntries) {
    cumulative += item.daily;
    result.push({
      name: item.name,
      ayahs: Math.max(cumulative, item.daily),
      daily: item.daily
    });
  }

  return result;
}
