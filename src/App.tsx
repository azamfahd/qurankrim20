import React, { useState, useRef, useEffect, useCallback, Suspense } from "react";
import { Capacitor } from "@capacitor/core";
import Header from "./components/Header";
import { EmotionForm } from "./components/EmotionForm";
import { Toast, ToastType } from "./components/Toast";
import { DailyVerse } from "./components/DailyVerse";
import { PrayerTimesWidget } from "./components/PrayerTimesWidget";
import {
  calculateAccuratePrayerTimes,
  AdhanAudioEngine,
  AdhanOfflineManager,
  MUEZZINS_LIST,
} from "./services/adhanService";
import { LocationService } from "./services/locationService";
import { SupabaseService } from "./services/supabaseService";
import { SyncService } from "./services/syncService";
import { LocalDatabaseService } from "./db/localDb";
import {
  ChatMessage,
  AppState,
  UserSettings,
  UserLocation,
  ChatSession,
  Bookmark,
  Verse,
} from "./types";
import {
  AlertCircle,
  Plus,
  Menu,
  ArrowRight,
  ArrowLeft,
  WifiOff,
  BookOpen,
  Key,
  X,
  Compass,
  Calculator,
  Bookmark as BookmarkIcon,
  RefreshCw,
  Calendar,
  Leaf,
  Sparkles,
  User,
  Scroll,
  HeartHandshake,
  BookHeart,
  Bell,
  Volume2,
  Play,
  Pause,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { QuranProvider, useQuranContext } from "./quran-platform/store/QuranContext";
import { SURAHS_STATIC_LIST } from "./quran-platform/data/surahsData";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { lazyWithRetry } from "./utils/lazyWithRetry";
import { sortSessionsNewestFirst } from "./utils/sessionUtils";
import { DhikrReminderService, DEFAULT_DHIKR_SETTINGS } from "./services/dhikrReminderService";
import { AppStatePreservation } from "./services/appStatePreservation";
import { appEventBus } from "./services/appEventBus";

// Lazy loaded secondary shell overlays & native-only banners
const Sidebar = lazyWithRetry(
  () => import("./components/Sidebar").then((m) => ({ default: m.Sidebar })),
  "Sidebar"
);
const GlobalDownloadOverlay = lazyWithRetry(
  () =>
    import("./components/GlobalDownloadOverlay").then((m) => ({
      default: m.GlobalDownloadOverlay,
    })),
  "GlobalDownloadOverlay"
);
const LocationPromptBanner = lazyWithRetry(
  () =>
    import("./components/LocationPromptBanner").then((m) => ({
      default: m.LocationPromptBanner,
    })),
  "LocationPromptBanner"
);
const InstallPrompt = lazyWithRetry(
  () =>
    import("./components/InstallPrompt").then((m) => ({
      default: m.InstallPrompt,
    })),
  "InstallPrompt"
);
const UpdateNotifier = lazyWithRetry(
  () =>
    import("./components/UpdateNotifier").then((m) => ({
      default: m.UpdateNotifier,
    })),
  "UpdateNotifier"
);
const DhikrFloatingBanner = lazyWithRetry(
  () =>
    import("./components/DhikrFloatingBanner").then((m) => ({
      default: m.DhikrFloatingBanner,
    })),
  "DhikrFloatingBanner"
);
const BroadcastBanner = lazyWithRetry(
  () =>
    import("./components/BroadcastBanner").then((m) => ({
      default: m.BroadcastBanner,
    })),
  "BroadcastBanner"
);
const PermissionsBanner = lazyWithRetry(
  () =>
    import("./components/PermissionsBanner").then((m) => ({
      default: m.PermissionsBanner,
    })),
  "PermissionsBanner"
);
const StartupPermissionOnboarding = lazyWithRetry(
  () =>
    import("./components/StartupPermissionOnboarding").then((m) => ({
      default: m.StartupPermissionOnboarding,
    })),
  "StartupPermissionOnboarding"
);

// Lazy loaded heavy components & modals so initial home screen bundle stays lightweight
const ResultCard = lazyWithRetry(
  () => import("./components/ResultCard").then((m) => ({ default: m.ResultCard })),
  "ResultCard"
);
const AdhanNotificationBanner = lazyWithRetry(
  () =>
    import("./components/AdhanNotificationBanner").then((m) => ({
      default: m.AdhanNotificationBanner,
    })),
  "AdhanNotificationBanner"
);
const SettingsModal = lazyWithRetry(
  () => import("./components/SettingsModal"),
  "SettingsModal"
);
const DhikrSettingsModal = lazyWithRetry(
  () => import("./components/DhikrSettingsModal"),
  "DhikrSettingsModal"
);
const HistoryModal = lazyWithRetry(
  () => import("./components/HistoryModal"),
  "HistoryModal"
);
const TasbihModal = lazyWithRetry(
  () => import("./components/TasbihModal"),
  "TasbihModal"
);
const BookmarksModal = lazyWithRetry(
  () => import("./components/BookmarksModal"),
  "BookmarksModal"
);
const AdhkarModal = lazyWithRetry(
  () => import("./components/AdhkarModal"),
  "AdhkarModal"
);
const NamesOfAllahModal = lazyWithRetry(
  () => import("./components/NamesOfAllahModal"),
  "NamesOfAllahModal"
);
const AboutModal = lazyWithRetry(
  () => import("./components/AboutModal"),
  "AboutModal"
);
const FeedbackModal = lazyWithRetry(
  () => import("./components/FeedbackModal"),
  "FeedbackModal"
);
const AdhanSettingsModal = lazyWithRetry(
  () => import("./components/AdhanSettingsModal"),
  "AdhanSettingsModal"
);
const ManualLocationModal = lazyWithRetry(
  () => import("./components/ManualLocationModal"),
  "ManualLocationModal"
);
const HijriCalendarModal = lazyWithRetry(
  () => import("./components/HijriCalendarModal"),
  "HijriCalendarModal"
);
const QiblaModal = lazyWithRetry(
  () => import("./components/QiblaModal"),
  "QiblaModal"
);
const ZakatCalculatorModal = lazyWithRetry(
  () => import("./components/ZakatCalculatorModal"),
  "ZakatCalculatorModal"
);
const ProphetsModal = lazyWithRetry(
  () => import("./components/ProphetsModal"),
  "ProphetsModal"
);
const QuranPlatformModal = lazyWithRetry(
  () => import("./quran-platform/QuranPlatformModal"),
  "QuranPlatformModal"
);
const QuranAudioPlayer = lazyWithRetry(
  () => import("./quran-platform/components/QuranAudioPlayer"),
  "QuranAudioPlayer"
);
const AgriculturalCalendarModal = lazyWithRetry(
  () => import("./components/AgriculturalCalendarModal")
);
const MiraclesModal = lazyWithRetry(() => import("./components/MiraclesModal"));
const InstallModal = lazyWithRetry(
  () => import("./components/InstallModal"),
  "InstallModal"
);
const BatteryOptimizationGuideModal = lazyWithRetry(
  () => import("./components/BatteryOptimizationGuideModal"),
  "BatteryOptimizationGuideModal"
);
const OwnerAdminModal = lazyWithRetry(
  () => import("./components/OwnerAdminModal"),
  "OwnerAdminModal"
);

const ModalSuspenseFallback = () => null;

const PersistentQuranAudioBridge: React.FC<{
  isQuranPlatformOpen: boolean;
  onOpenMushaf: () => void;
}> = ({ isQuranPlatformOpen, onOpenMushaf }) => {
  const {
    isAudioPlaying,
    isAudioSessionActive,
    setIsAudioPlaying,
    stopAudioPlayback,
    currentSurah,
    playingAyahNumber,
  } = useQuranContext();

  const shouldMountEngine = isQuranPlatformOpen || isAudioSessionActive || isAudioPlaying;
  const surahTitle = React.useMemo(() => {
    const found = SURAHS_STATIC_LIST.find((s) => s.number === currentSurah);
    return found ? found.name.replace(/^سورة\s+/u, "") : `${currentSurah}`;
  }, [currentSurah]);

  if (!shouldMountEngine) return null;

  return (
    <>
      <Suspense fallback={null}>
        <QuranAudioPlayer />
      </Suspense>

      {!isQuranPlatformOpen && isAudioSessionActive && (
        <div
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[85] w-[calc(100%-1.5rem)] max-w-[440px] pointer-events-auto"
          style={{ marginBottom: "var(--safe-area-bottom, 0px)" }}
          dir="rtl"
        >
          <div className="bg-emerald-950/95 backdrop-blur-md text-amber-50 border border-amber-400/35 rounded-2xl shadow-2xl px-3 py-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenMushaf}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-right cursor-pointer"
              title="العودة إلى المصحف الشريف"
            >
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center shrink-0">
                <Volume2
                  size={17}
                  className={`text-amber-300 ${isAudioPlaying ? "animate-pulse" : ""}`}
                />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-amber-100 truncate">
                  سورة {surahTitle}
                </div>
                <div className="text-[11px] text-emerald-200/80 truncate">
                  {playingAyahNumber ? `الآية ${playingAyahNumber}` : "تلاوة متصلة في الخلفية"}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsAudioPlaying(!isAudioPlaying)}
                className="w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center cursor-pointer transition-colors"
                aria-label={isAudioPlaying ? "إيقاف مؤقت للتلاوة" : "متابعة التلاوة"}
                title={isAudioPlaying ? "إيقاف مؤقت" : "تشغيل"}
              >
                {isAudioPlaying ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                type="button"
                onClick={stopAudioPlayback}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-red-500/30 text-amber-100 flex items-center justify-center cursor-pointer transition-colors"
                aria-label="إيقاف التلاوة"
                title="إيقاف التلاوة"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const LOADING_MESSAGES = [
  "نغوص في أعماق آيات الذكر الحكيم...",
  "نستحضر السكينة من فيض الوحي لقلبك...",
  "نتدبر في لطائف الآيات ومقاصدها...",
  "نلتمس لك من نور القرآن هداية وشفاء...",
  "جاري صياغة رسالة النور لروحك...",
];

const DEFAULT_SETTINGS: UserSettings = {
  username: "",
  email: "",
  isLoggedIn: false,
  model: "gemini-3.5-flash", // الافتراضي للزائر: نموذج فائق السرعة والاستقرار
  creativityLevel: 0.5,
  apiKey: "",
  bookmarks: [],
  reciter: "ar.faresabbad",
  analysisStyle: "smart_adaptive",
  adhanSettings: {
    enabled: false,
    muezzin: "mishary",
    fajrEnabled: true,
    dhuhrEnabled: true,
    asrEnabled: true,
    maghribEnabled: true,
    ishaEnabled: true,
    volume: 85,
    calculationMethod: "MuslimWorldLeague",
    autoPlayLiveAdhan: true,
  },
  dhikrReminderSettings: DEFAULT_DHIKR_SETTINGS,
};

// Helper to generate standard v4 UUID for database compatibility
const generateUUID = (): string => {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

// Generate a unique user ID for anonymous users (valid UUID)
const generateUserId = (): string => {
  let userId = localStorage.getItem("anis_user_id");
  if (!userId || userId.startsWith("guest_")) {
    userId = generateUUID();
    localStorage.setItem("anis_user_id", userId);
    localStorage.setItem("anis_is_guest", "true");
  }
  return userId;
};

const generateId = () =>
  `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

const App: React.FC = () => {
  const userIdRef = useRef<string>(generateUserId());
  const [supabaseUser, setSupabaseUser] = useState<any>(null);

  // تحميل الرسائل النشطة من الذاكرة (الحفظ التلقائي)
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem("anis_active_chat");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [currentSessionId, setCurrentSessionId] = useState<string | null>(
    () => {
      return localStorage.getItem("anis_active_session_id");
    }
  );

  const [state, setState] = useState<AppState>(() => {
    return messages && messages.length > 0 ? AppState.SUCCESS : AppState.IDLE;
  });

  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isOfflineBannerDismissed, setIsOfflineBannerDismissed] =
    useState(false);

  // Restore active view state for instant resume upon app re-opening / multitasking
  const initialPreservedState = useRef(
    AppStatePreservation.getSavedState()
  ).current;

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [sidebarMounted, setSidebarMounted] = useState(false);
  const [mountDeferredShell, setMountDeferredShell] = useState(false);
  const [isOwnerModalOpen, setIsOwnerModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(
    () => initialPreservedState?.activeView === "settings"
  );
  const [isAdhanSettingsOpen, setIsAdhanSettingsOpen] = useState(
    () => initialPreservedState?.activeView === "adhan_settings"
  );
  const [isHistoryOpen, setIsHistoryOpen] = useState(
    () => initialPreservedState?.activeView === "history"
  );
  const [isTasbihOpen, setIsTasbihOpen] = useState(
    () => initialPreservedState?.activeView === "tasbih"
  );
  const [isDhikrReminderOpen, setIsDhikrReminderOpen] = useState(
    () => initialPreservedState?.activeView === "dhikr_settings"
  );
  const [isQuranPlatformOpen, setIsQuranPlatformOpen] = useState(
    () => initialPreservedState?.activeView === "quran"
  );
  const [quranInitialState, setQuranInitialState] = useState<{
    surah?: number;
    ayah?: number;
    view?: any;
  }>(() => {
    if (
      initialPreservedState?.activeView === "quran" &&
      initialPreservedState.details
    ) {
      return {
        surah: initialPreservedState.details.quranSurah,
        ayah: initialPreservedState.details.quranAyah,
        view: initialPreservedState.details.quranView,
      };
    }
    return {};
  });

  const openQuran = useCallback((surah?: number, ayah?: number, view: any = "index") => {
    setQuranInitialState({ surah, ayah, view });
    setIsQuranPlatformOpen(true);
  }, []);
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(
    () => initialPreservedState?.activeView === "bookmarks"
  );
  const [isAdhkarOpen, setIsAdhkarOpen] = useState(
    () => initialPreservedState?.activeView === "adhkar"
  );
  const [isNamesOfAllahOpen, setIsNamesOfAllahOpen] = useState(
    () => initialPreservedState?.activeView === "names_of_allah"
  );
  const [isQiblaOpen, setIsQiblaOpen] = useState(
    () => initialPreservedState?.activeView === "qibla"
  );
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [showLocationBanner, setShowLocationBanner] = useState(false);
  const [locationBannerData, setLocationBannerData] = useState<{
    location?: UserLocation;
    isHighAccuracy?: boolean;
  }>({});
  const [isZakatOpen, setIsZakatOpen] = useState(
    () => initialPreservedState?.activeView === "zakat"
  );
  const [isHijriOpen, setIsHijriOpen] = useState(
    () => initialPreservedState?.activeView === "hijri"
  );
  const [isAgriCalendarOpen, setIsAgriCalendarOpen] = useState(
    () => initialPreservedState?.activeView === "agri_calendar"
  );
  const [isMiraclesOpen, setIsMiraclesOpen] = useState(
    () => initialPreservedState?.activeView === "miracles"
  );
  const [isProphetsOpen, setIsProphetsOpen] = useState(
    () => initialPreservedState?.activeView === "prophets"
  );
  const [isAboutOpen, setIsAboutOpen] = useState(
    () => initialPreservedState?.activeView === "about"
  );
  const [isPermissionsGuideOpen, setIsPermissionsGuideOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(
    () => initialPreservedState?.activeView === "feedback"
  );
  const [hijriOffset, setHijriOffset] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("anis_hijri_offset");
      return saved ? parseInt(saved, 10) : 0;
    } catch {
      return 0;
    }
  });

  const [loadingText, setLoadingText] = useState(LOADING_MESSAGES[0]);

  const [settings, setSettings] = useState<UserSettings>(() => {
    try {
      const saved = localStorage.getItem("anis_settings");
      let base = DEFAULT_SETTINGS;
      if (saved) {
        base = { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
      }
      const savedAdhan = localStorage.getItem("anis_adhan_settings");
      if (savedAdhan) {
        base.adhanSettings = {
          ...(base.adhanSettings || DEFAULT_SETTINGS.adhanSettings),
          ...JSON.parse(savedAdhan),
        };
      }
      const savedDhikr = localStorage.getItem("anis_dhikr_reminder_settings");
      if (savedDhikr) {
        base.dhikrReminderSettings = {
          ...(base.dhikrReminderSettings || DEFAULT_SETTINGS.dhikrReminderSettings),
          ...JSON.parse(savedDhikr),
        };
      }
      const savedSettingsReciter = localStorage.getItem("anis_settings_reciter");
      if (!base.reciter) {
        base.reciter = savedSettingsReciter || DEFAULT_SETTINGS.reciter;
      }
      return base;
    } catch (e) {
      return DEFAULT_SETTINGS;
    }
  });

  // Listen strictly for main App Settings reciter changes (completely independent from Mushaf's quran_reciter)
  useEffect(() => {
    const handleSettingsReciterChange = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      const incoming = customEvent?.detail;
      if (incoming && incoming !== settings.reciter) {
        setSettings((prev) => ({ ...prev, reciter: incoming }));
      }
    };
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "anis_settings_reciter" && e.newValue && e.newValue !== settings.reciter) {
        setSettings((prev) => ({ ...prev, reciter: e.newValue! }));
      } else if (e.key === "anis_settings" && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed?.reciter && parsed.reciter !== settings.reciter) {
            setSettings((prev) => ({ ...prev, reciter: parsed.reciter }));
          }
        } catch {}
      }
    };
    window.addEventListener("anis_settings_reciter_changed", handleSettingsReciterChange);
    window.addEventListener("storage", handleStorageChange);
    return () => {
      window.removeEventListener("anis_settings_reciter_changed", handleSettingsReciterChange);
      window.removeEventListener("storage", handleStorageChange);
    };
  }, [settings.reciter]);

  // Live Adhan monitoring state
  const [liveAdhanPrayer, setLiveAdhanPrayer] = useState<string | null>(null);
  const [isLiveAdhanBannerOpen, setIsLiveAdhanBannerOpen] = useState(false);
  const triggeredPrayersRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const now = new Date();
      const dateKey = `${now.getFullYear()}-${
        now.getMonth() + 1
      }-${now.getDate()}`;
      const saved = sessionStorage.getItem("anis_triggered_prayers_" + dateKey);
      if (saved) {
        const list = JSON.parse(saved);
        if (Array.isArray(list)) {
          list.forEach((k: string) => triggeredPrayersRef.current.add(k));
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    const unsub = AdhanAudioEngine.subscribe((state) => {
      if (state.activePrayerName) {
        setLiveAdhanPrayer(state.activePrayerName);
        setIsLiveAdhanBannerOpen(true);
      } else if (!state.isPlaying) {
        // Only close if it stopped playing
        setIsLiveAdhanBannerOpen(false);
      }
    });
    return () => unsub();
  }, []);

  // Live Accurate Adhan & Dhikr Initialization (non-blocking, deferred past first paint)
  useEffect(() => {
    AdhanAudioEngine.setupInteractionAudioUnlock();
    let idleId: number | null = null;
    let shellTimer: ReturnType<typeof setTimeout> | null = null;

    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      idleId = (window as any).requestIdleCallback(
        () => setMountDeferredShell(true),
        { timeout: 350 }
      );
    } else {
      shellTimer = setTimeout(() => setMountDeferredShell(true), 250);
    }

    const dhikrTimer = setTimeout(() => {
      DhikrReminderService.init(settingsRef.current.dhikrReminderSettings);
    }, 1500);
    const seedTimer = setTimeout(() => {
      if (settingsRef.current.adhanSettings?.enabled || Capacitor.isNativePlatform()) {
        AdhanOfflineManager.seedLocalAssets(settingsRef.current.adhanSettings);
      }
    }, 4500);
    return () => {
      if (idleId !== null && "cancelIdleCallback" in window) {
        (window as any).cancelIdleCallback(idleId);
      }
      if (shellTimer !== null) clearTimeout(shellTimer);
      clearTimeout(dhikrTimer);
      clearTimeout(seedTimer);
    };
  }, []);

  useEffect(() => {
    // Service worker message handler (e.g. Stop Adhan, APK Update Notification)
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (!event.data) return;
      if (event.data.type === "STOP_ADHAN") {
        AdhanAudioEngine.stop();
        setIsLiveAdhanBannerOpen(false);
      } else if (event.data.type === "APK_UPDATE_AVAILABLE") {
        window.dispatchEvent(new CustomEvent("check-for-app-updates"));
      } else if (event.data.type === "PWA_UPDATE_AVAILABLE") {
        if (!Capacitor.isNativePlatform()) {
          const remoteVer = String(event.data?.versionInfo?.version || event.data?.versionInfo?.timestamp || "latest");
          try {
            const alreadyReloaded = sessionStorage.getItem("anis_pwa_reloaded_ver");
            if (alreadyReloaded !== remoteVer) {
              sessionStorage.setItem("anis_pwa_reloaded_ver", remoteVer);
              window.location.reload();
            }
          } catch {}
        }
      }
    };

    if (
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      navigator.serviceWorker &&
      typeof navigator.serviceWorker.addEventListener === "function"
    ) {
      try {
        navigator.serviceWorker.addEventListener(
          "message",
          handleServiceWorkerMessage
        );
      } catch (e) {}
    }

    let cachedSchedule: any = null;
    let cachedScheduleDateKey = "";

    const checkAdhan = () => {
      const adhanConfig = settings.adhanSettings;
      if (!adhanConfig || !adhanConfig.enabled) return;

      const now = new Date();
      const dateKey = `${now.getFullYear()}-${
        now.getMonth() + 1
      }-${now.getDate()}`;

      if (!cachedSchedule || cachedScheduleDateKey !== dateKey) {
        cachedSchedule = calculateAccuratePrayerTimes(
          settings.location,
          now,
          adhanConfig.calculationMethod
        );
        cachedScheduleDateKey = dateKey;
      }

      const schedule = cachedSchedule;
      if (!schedule || !schedule.prayersList) return;

      const muezzinId = adhanConfig.muezzin || "mishary";
      const muezzinObj = MUEZZINS_LIST.find((m) => m.id === muezzinId);
      const muezzinName = muezzinObj?.name || "الشيخ مشاري راشد العفاسي";

      schedule.prayersList.forEach((prayer: any) => {
        const isPrayerEnabled = adhanConfig[
          prayer.key as keyof typeof adhanConfig
        ] as boolean;
        if (!isPrayerEnabled) return;

        // Positive value means 'now' is after prayer time (in minutes)
        const rawDiffMinutes = (now.getTime() - prayer.time.getTime()) / 60000;
        const triggerKey = `${dateKey}_${prayer.name}`;

        // Exact Entry Window: 0 to 2.5 minutes after prayer time arrives
        if (
          rawDiffMinutes >= 0 &&
          rawDiffMinutes <= 2.5 &&
          !triggeredPrayersRef.current.has(triggerKey)
        ) {
          triggeredPrayersRef.current.add(triggerKey);
          try {
            sessionStorage.setItem(
              "anis_triggered_prayers_" + dateKey,
              JSON.stringify(Array.from(triggeredPrayersRef.current))
            );
          } catch {}

          setLiveAdhanPrayer(prayer.name);
          setIsLiveAdhanBannerOpen(true);

          if (adhanConfig.autoPlayLiveAdhan !== false) {
            AdhanAudioEngine.unlockAudioContext();
            AdhanAudioEngine.play(
              muezzinId,
              adhanConfig.volume ?? 85,
              () => {
                setIsLiveAdhanBannerOpen(false);
              },
              undefined,
              prayer.name
            );
          }

          // High-priority Android TWA / PWA / Web notification with Action buttons
          AdhanAudioEngine.dispatchPrayerNotification(prayer.name, muezzinName);
        }
        // Secondary Window (2.5 to 15 mins): opened slightly late - show banner and notification without blasting sound
        else if (
          rawDiffMinutes > 2.5 &&
          rawDiffMinutes <= 15 &&
          !triggeredPrayersRef.current.has(triggerKey)
        ) {
          triggeredPrayersRef.current.add(triggerKey);
          try {
            sessionStorage.setItem(
              "anis_triggered_prayers_" + dateKey,
              JSON.stringify(Array.from(triggeredPrayersRef.current))
            );
          } catch {}

          setLiveAdhanPrayer(prayer.name);
          setIsLiveAdhanBannerOpen(true);

          AdhanAudioEngine.dispatchPrayerNotification(prayer.name, muezzinName);
        }
        // If prayer is already well past (more than 15 mins), mark it quietly without any alert
        else if (
          rawDiffMinutes > 15 &&
          !triggeredPrayersRef.current.has(triggerKey)
        ) {
          triggeredPrayersRef.current.add(triggerKey);
        }
      });
    };

    checkAdhan();
    const interval = setInterval(checkAdhan, 10000);

    // Re-check instantly when app comes back to foreground or window receives focus
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        AdhanAudioEngine.unlockAudioContext();
        checkAdhan();
      }
    };
    const handleFocus = () => {
      AdhanAudioEngine.unlockAudioContext();
      checkAdhan();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handleFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handleFocus);
      if (
        typeof navigator !== "undefined" &&
        "serviceWorker" in navigator &&
        navigator.serviceWorker &&
        typeof navigator.serviceWorker.removeEventListener === "function"
      ) {
        try {
          navigator.serviceWorker.removeEventListener(
            "message",
            handleServiceWorkerMessage
          );
        } catch (e) {}
      }
    };
  }, [settings.adhanSettings, settings.location]);

  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSynced, setLastSynced] = useState<number | null>(null);

  const [toast, setToast] = useState<{
    message: string;
    type: ToastType;
    isVisible: boolean;
  }>({
    message: "",
    type: "info",
    isVisible: false,
  });

  const [showPromoBanner, setShowPromoBanner] = useState(false);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    setToast({ message, type, isVisible: true });
  }, []);

  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = localStorage.getItem("anis_history");
      return saved ? sortSessionsNewestFirst(JSON.parse(saved)) : [];
    } catch (e) {
      console.error("Failed to load history", e);
      return [];
    }
  });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Initialize Dexie IndexedDB Local Storage, SQLite Native bridge, and auto-sync after first paint
  useEffect(() => {
    const startLocalDbAndSync = () => {
      LocalDatabaseService.init()
        .then(async () => {
          const localSessions = await LocalDatabaseService.getAllSessions();
          if (localSessions && localSessions.length > 0) {
            setSessions(sortSessionsNewestFirst(localSessions));
          }
        })
        .catch((err) => {
          console.warn("Local database initialization notice:", err);
        });

      SyncService.initAutoSync(
        () => settingsRef.current.uid,
        () => settingsRef.current
      );
    };

    if (typeof (window as any).requestIdleCallback === "function") {
      const idleId = (window as any).requestIdleCallback(startLocalDbAndSync, {
        timeout: 600,
      });
      return () => (window as any).cancelIdleCallback?.(idleId);
    }
    const timerId = window.setTimeout(startLocalDbAndSync, 400);
    return () => window.clearTimeout(timerId);
  }, []);

  // Continuously persist the current active view and detailed sub-state
  useEffect(() => {
    let activeView: any = "home";
    if (isQuranPlatformOpen) activeView = "quran";
    else if (isTasbihOpen) activeView = "tasbih";
    else if (isAdhkarOpen) activeView = "adhkar";
    else if (isProphetsOpen) activeView = "prophets";
    else if (isMiraclesOpen) activeView = "miracles";
    else if (isNamesOfAllahOpen) activeView = "names_of_allah";
    else if (isQiblaOpen) activeView = "qibla";
    else if (isZakatOpen) activeView = "zakat";
    else if (isHijriOpen) activeView = "hijri";
    else if (isAgriCalendarOpen) activeView = "agri_calendar";
    else if (isSettingsOpen) activeView = "settings";
    else if (isAdhanSettingsOpen) activeView = "adhan_settings";
    else if (isDhikrReminderOpen) activeView = "dhikr_settings";
    else if (isHistoryOpen) activeView = "history";
    else if (isBookmarksOpen) activeView = "bookmarks";
    else if (isAboutOpen) activeView = "about";
    else if (isFeedbackOpen) activeView = "feedback";

    AppStatePreservation.saveState(activeView, {
      quranSurah: quranInitialState.surah,
      quranAyah: quranInitialState.ayah,
      quranView: quranInitialState.view,
    });
  }, [
    isQuranPlatformOpen,
    isTasbihOpen,
    isAdhkarOpen,
    isProphetsOpen,
    isMiraclesOpen,
    isNamesOfAllahOpen,
    isQiblaOpen,
    isZakatOpen,
    isHijriOpen,
    isAgriCalendarOpen,
    isSettingsOpen,
    isAdhanSettingsOpen,
    isDhikrReminderOpen,
    isHistoryOpen,
    isBookmarksOpen,
    isAboutOpen,
    isFeedbackOpen,
    quranInitialState,
  ]);

  const activeChatRef = useRef({ messages, currentSessionId });
  activeChatRef.current = { messages, currentSessionId };

  const handleHardwareBackRef = useRef<() => boolean>(() => false);
  handleHardwareBackRef.current = () => {
    // 1. Check inside ProphetsModal detail
    const prophetSelected = localStorage.getItem("anis_prophet_selected_id");
    if (isProphetsOpen && prophetSelected) {
      appEventBus.emit("NAVIGATE_BACK_MODAL_DETAIL", { modal: "prophets" });
      return true;
    }

    // 2. Check inside MiraclesModal detail
    const miracleSelected = localStorage.getItem(
      "anis_miracle_selected_category_id"
    );
    if (isMiraclesOpen && miracleSelected) {
      appEventBus.emit("NAVIGATE_BACK_MODAL_DETAIL", { modal: "miracles" });
      return true;
    }

    // 3. Close open modal or sidebar step by step
    if (isLocationModalOpen) { setIsLocationModalOpen(false); return true; }
    if (isInstallModalOpen) { setIsInstallModalOpen(false); return true; }
    if (isFeedbackOpen) { setIsFeedbackOpen(false); return true; }
    if (isAboutOpen) { setIsAboutOpen(false); return true; }
    if (isDhikrReminderOpen) { setIsDhikrReminderOpen(false); return true; }
    if (isAdhanSettingsOpen) { setIsAdhanSettingsOpen(false); return true; }
    if (isSettingsOpen) { setIsSettingsOpen(false); return true; }
    if (isHistoryOpen) { setIsHistoryOpen(false); return true; }
    if (isBookmarksOpen) { setIsBookmarksOpen(false); return true; }
    if (isAgriCalendarOpen) { setIsAgriCalendarOpen(false); return true; }
    if (isHijriOpen) { setIsHijriOpen(false); return true; }
    if (isZakatOpen) { setIsZakatOpen(false); return true; }
    if (isQiblaOpen) { setIsQiblaOpen(false); return true; }
    if (isNamesOfAllahOpen) { setIsNamesOfAllahOpen(false); return true; }
    if (isMiraclesOpen) { setIsMiraclesOpen(false); return true; }
    if (isProphetsOpen) { setIsProphetsOpen(false); return true; }
    if (isAdhkarOpen) { setIsAdhkarOpen(false); return true; }
    if (isTasbihOpen) { setIsTasbihOpen(false); return true; }
    if (isQuranPlatformOpen) {
      const quranBack = (window as any).__anisQuranBackHandler;
      if (typeof quranBack === "function" && quranBack()) {
        return true;
      }
      setIsQuranPlatformOpen(false);
      return true;
    }
    if (isSidebarOpen) { setIsSidebarOpen(false); return true; }

    return false;
  };

  // Register Capacitor App State listeners and Android Hardware Back Button logic ONCE
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      import("./services/nativeNotificationService")
        .then(({ NativeNotificationService }) => NativeNotificationService.initNativeListeners())
        .catch(() => {});
    }

    import("./quran-platform/services/QuranDataService")
      .then(({ QuranDataService }) => QuranDataService.warmUpBundledQuran())
      .catch(() => {});

    const handleShowToastEvent = (e: any) => {
      const detail = e?.detail;
      if (detail && detail.message) {
        showToast(detail.message, detail.type || 'error');
      }
    };
    window.addEventListener('show_toast', handleShowToastEvent);

    const cleanupListeners = AppStatePreservation.initListeners(
      () => {
        try {
          const { messages: curMsgs, currentSessionId: curSid } = activeChatRef.current;
          localStorage.setItem("anis_active_chat", JSON.stringify(curMsgs));
          if (curSid) {
            localStorage.setItem("anis_active_session_id", curSid);
          }
        } catch (e) {}
      },
      () => {
        AdhanAudioEngine.unlockAudioContext();
      }
    );

    const cleanupBack = AppStatePreservation.initHardwareBackButton(() => {
      return handleHardwareBackRef.current();
    });

    return () => {
      window.removeEventListener('show_toast', handleShowToastEvent);
      cleanupListeners();
      cleanupBack();
    };
  }, [showToast]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Esc to close all modals
      if (e.key === "Escape") {
        setIsSettingsOpen(false);
        setIsDhikrReminderOpen(false);
        setIsAdhanSettingsOpen(false);
        setIsHistoryOpen(false);
        setIsTasbihOpen(false);
        setIsBookmarksOpen(false);
        setIsAdhkarOpen(false);
        setIsNamesOfAllahOpen(false);
        setIsQiblaOpen(false);
        setIsLocationModalOpen(false);
        setShowLocationBanner(false);
        setIsZakatOpen(false);
        setIsAgriCalendarOpen(false);
        setIsMiraclesOpen(false);
        setIsProphetsOpen(false);
        setIsAboutOpen(false);
        setIsInstallModalOpen(false);
        setIsFeedbackOpen(false);
        setIsSidebarOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const chatSessionRef = useRef<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const prevMessagesLengthRef = useRef<number>(messages.length);

  const lastSavedSettingsRef = useRef<string>("");

  // Supabase Auth and Sync
  useEffect(() => {
    const initLoad = async (uid: string, isLogged: boolean, user?: any) => {
      const currentSettings = settingsRef.current;
      const currentStripped = JSON.stringify({
        ...currentSettings,
        lastUpdated: undefined,
      });
      const loadedSettings = await SyncService.loadSettings(uid, currentSettings);

      // Get saved local location fallback if present
      let savedLocObj = undefined;
      try {
        const savedLocStr = localStorage.getItem("anis_saved_location");
        if (savedLocStr) savedLocObj = JSON.parse(savedLocStr);
      } catch (e) {}

      let finalSettings = {
        ...currentSettings,
        isLoggedIn: isLogged,
        uid: isLogged ? uid : undefined,
        location: currentSettings.location || savedLocObj,
      };

      const applyIfChanged = (nextSettings: UserSettings, stripped: string) => {
        lastSavedSettingsRef.current = stripped;
        if (stripped !== currentStripped) {
          setSettings(nextSettings);
        }
      };

      if (loadedSettings) {
        const effectiveLocation =
          loadedSettings.location || finalSettings.location || savedLocObj;
        const effectiveApiKey =
          loadedSettings.apiKey && loadedSettings.apiKey.trim().length > 0
            ? loadedSettings.apiKey
            : finalSettings.apiKey || currentSettings.apiKey || "";

        finalSettings = {
          ...finalSettings,
          ...loadedSettings,
          isLoggedIn: isLogged,
          uid: isLogged ? uid : undefined,
          apiKey: effectiveApiKey,
          location: effectiveLocation,
        };
        if (isLogged && !finalSettings.model) {
          finalSettings.model = "gemini-3.6-flash";
        } else if (!isLogged && !finalSettings.model) {
          finalSettings.model = "gemini-3.5-flash";
        }
        const nextStripped = JSON.stringify({
          ...finalSettings,
          lastUpdated: undefined,
        });
        applyIfChanged(finalSettings, nextStripped);
      } else if (isLogged) {
        finalSettings = {
          ...finalSettings,
          username:
            user?.user_metadata?.full_name || currentSettings.username || "مستخدم",
          email: user?.email || "",
          photoURL: user?.user_metadata?.avatar_url || "",
          model: "gemini-3.6-flash",
          lastUpdated: new Date().toISOString(),
        };
        const nextStripped = JSON.stringify({
          ...finalSettings,
          lastUpdated: undefined,
        });
        lastSavedSettingsRef.current = nextStripped;
        await SyncService.saveSettings(uid, finalSettings);
        if (nextStripped !== currentStripped) {
          setSettings(finalSettings);
        }
      } else {
        finalSettings = {
          ...finalSettings,
          username: currentSettings.username || "زائر مؤقت",
          email: currentSettings.email || "guest@anis.local",
          model: currentSettings.model || "gemini-3.5-flash",
          lastUpdated: new Date().toISOString(),
        };
        const nextStripped = JSON.stringify({
          ...finalSettings,
          lastUpdated: undefined,
        });
        lastSavedSettingsRef.current = nextStripped;
        if (sessionStorage.getItem("anis_guest_synced") !== uid) {
          sessionStorage.setItem("anis_guest_synced", uid);
          await SyncService.saveSettings(uid, finalSettings);
        }
        if (nextStripped !== currentStripped) {
          setSettings(finalSettings);
        }
      }

      const loadedSessions = await SyncService.loadSessions(uid, finalSettings);
      if (loadedSessions !== null) {
        setSessions(sortSessionsNewestFirst(loadedSessions));
      }
    };

    const {
      data: { subscription },
    } = SupabaseService.onAuthStateChange(async (user) => {
      setSupabaseUser(user);

      if (user) {
        const prevUserId = userIdRef.current;
        const isGuest =
          prevUserId &&
          (prevUserId.startsWith("guest_") ||
            localStorage.getItem("anis_is_guest") === "true");
        if (isGuest && prevUserId !== user.id) {
          // Perform migration from guest to real user using the most up-to-date localStorage values
          try {
            let localSessions: ChatSession[] = [];
            try {
              const savedSessions = localStorage.getItem("anis_history");
              if (savedSessions) localSessions = JSON.parse(savedSessions);
            } catch (e) {
              console.error("Error loading guest sessions for migration:", e);
            }

            let localSettings: UserSettings = settingsRef.current;
            try {
              const savedSettings = localStorage.getItem("anis_settings");
              if (savedSettings) localSettings = JSON.parse(savedSettings);
            } catch (e) {
              console.error("Error loading guest settings for migration:", e);
            }

            await SupabaseService.migrateLocalGuestData(
              user.id,
              localSessions,
              localSettings
            );
            localStorage.removeItem("anis_is_guest");
          } catch (e) {
            console.error("Error during guest migration:", e);
          }
        }
        userIdRef.current = user.id;
        initLoad(user.id, true, user);
      } else {
        const guestId = generateUserId();
        userIdRef.current = guestId;
        initLoad(guestId, false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Automatic Intelligent Location Detection deferred past initial frame
  useEffect(() => {
    let isMounted = true;

    const locTimer = window.setTimeout(() => {
      if (!isMounted) return;
      LocationService.detectLocationWithDetails(false)
        .then((details) => {
          if (!isMounted || !details.location) return;

          const detectedLocation = details.location;
          setSettings((prev) => {
            if (
              prev.location?.latitude === detectedLocation.latitude &&
              prev.location?.longitude === detectedLocation.longitude &&
              prev.location?.name === detectedLocation.name
            ) {
              return prev;
            }
            return {
              ...prev,
              location: detectedLocation,
            };
          });

          const hasDismissedLocationBanner =
            localStorage.getItem("anis_location_banner_dismissed") === "true";
          if (details.isFirstLaunch && !hasDismissedLocationBanner) {
            setLocationBannerData({
              location: detectedLocation,
              isHighAccuracy: details.source === "gps",
            });
            setShowLocationBanner(true);
            localStorage.setItem("anis_location_banner_dismissed", "true");

            setTimeout(() => {
              if (isMounted) {
                setShowLocationBanner(false);
              }
            }, 5000);
          }
        })
        .catch((err) => {
          console.warn("Auto location detection caught error:", err);
        });
    }, 900);

    // Listen for any location updates triggered in background
    const unsubscribeLocation = LocationService.onLocationUpdated((newLoc) => {
      if (!isMounted || !newLoc) return;
      setSettings((prev) => ({
        ...prev,
        location: newLoc,
      }));
    });

    return () => {
      isMounted = false;
      window.clearTimeout(locTimer);
      unsubscribeLocation();
    };
  }, []);

  // Track visits/interactions for guest promo banner
  useEffect(() => {
    // Only track if the user is not logged in
    if (!settings.isLoggedIn && !supabaseUser) {
      try {
        const countStr = localStorage.getItem("anis_visit_count") || "0";
        // Check if we've already incremented in this session
        const currentSessionVisits = sessionStorage.getItem(
          "anis_session_visited"
        );
        let currentCount = parseInt(countStr, 10);

        if (!currentSessionVisits) {
          currentCount += 1;
          localStorage.setItem("anis_visit_count", currentCount.toString());
          sessionStorage.setItem("anis_session_visited", "true");
        }

        const isDismissed =
          localStorage.getItem("anis_promo_banner_dismissed") === "true";
        if (currentCount >= 3 && !isDismissed) {
          setShowPromoBanner(true);
        }
      } catch (e) {
        console.error("Error tracking guest visits:", e);
      }
    } else {
      setShowPromoBanner(false);
    }
  }, [settings.isLoggedIn, supabaseUser]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setIsOfflineBannerDismissed(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setIsOfflineBannerDismissed(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    let interval: any;
    if (state === AppState.LOADING) {
      let i = 0;
      interval = setInterval(() => {
        i = (i + 1) % LOADING_MESSAGES.length;
        setLoadingText(LOADING_MESSAGES[i]);
      }, 2500);
    }
    return () => clearInterval(interval);
  }, [state]);

  const isFirstSessionsWriteRef = useRef(true);
  const isFirstSettingsWriteRef = useRef(true);
  const isFirstMessagesWriteRef = useRef(true);

  // Save history to localStorage (skip initial mount write)
  useEffect(() => {
    if (isFirstSessionsWriteRef.current) {
      isFirstSessionsWriteRef.current = false;
      return;
    }
    try {
      localStorage.setItem("anis_history", JSON.stringify(sessions));
    } catch (e) {}
  }, [sessions]);

  // Save settings to localStorage and Backend (skip redundant initial mount write)
  useEffect(() => {
    if (isFirstSettingsWriteRef.current) {
      isFirstSettingsWriteRef.current = false;
      return;
    }
    chatSessionRef.current = null;
    try {
      localStorage.setItem("anis_settings", JSON.stringify(settings));
      if (settings.reciter) {
        localStorage.setItem("anis_settings_reciter", settings.reciter);
        window.dispatchEvent(
          new CustomEvent("anis_settings_reciter_changed", { detail: settings.reciter })
        );
      }
      if (settings.adhanSettings) {
        localStorage.setItem(
          "anis_adhan_settings",
          JSON.stringify(settings.adhanSettings)
        );
      }
      if (settings.location) {
        localStorage.setItem(
          "anis_saved_location",
          JSON.stringify(settings.location)
        );
      }
    } catch (e) {}

    // Also save to Backend
    if (isOnline && userIdRef.current) {
      const currentSettingsStr = JSON.stringify({
        ...settings,
        lastUpdated: undefined,
      });

      // Only save if settings actually changed from what we last saved or received
      if (currentSettingsStr !== lastSavedSettingsRef.current) {
        setIsSyncing(true);
        SyncService.saveSettings(userIdRef.current, settings)
          .then(() => {
            lastSavedSettingsRef.current = currentSettingsStr;
            setLastSynced(Date.now());
            setTimeout(() => setIsSyncing(false), 1000);
          })
          .catch((err) => {
            console.error("Error saving settings to Backend:", err);
            setIsSyncing(false);
          });
      }
    }
  }, [settings, isOnline]);

  // Track PWA Installation and User Registration (deferred past initial render)
  useEffect(() => {
    const trackUser = async () => {
      if (!userIdRef.current) return;

      const isPWA =
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as any).standalone ||
        document.referrer.includes("android-app://");

      const userMetadata = {
        uid: userIdRef.current,
        lastActive: new Date().toISOString(),
        userAgent: navigator.userAgent,
        language: navigator.language,
        isInstalled: isPWA,
        platform: (navigator as any).platform || "unknown",
      };

      try {
        await SyncService.registerUser(
          userIdRef.current,
          userMetadata,
          settingsRef.current
        );
      } catch (e) {
        console.error("Error registering user:", e);
      }
    };

    let timerId: any = null;
    if (isOnline) {
      timerId = setTimeout(trackUser, 2500);
    }

    const handleAppInstalled = () => {
      if (userIdRef.current) {
        SyncService.updateUserInstallStatus(userIdRef.current, true).catch(
          console.error
        );
        showToast(
          "شكراً لتثبيت التطبيق! يمكنك الآن الوصول إليه من شاشتك الرئيسية.",
          "success"
        );
      }
    };

    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [isOnline, showToast]);

  useEffect(() => {
    if (isFirstMessagesWriteRef.current) {
      isFirstMessagesWriteRef.current = false;
      prevMessagesLengthRef.current = messages.length;
      return;
    }
    try {
      localStorage.setItem("anis_active_chat", JSON.stringify(messages));
      if (currentSessionId) {
        localStorage.setItem("anis_active_session_id", currentSessionId);
      } else {
        localStorage.removeItem("anis_active_session_id");
      }
    } catch (e) {}

    if (messages.length > prevMessagesLengthRef.current) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg?.type === "ai") {
        setTimeout(() => {
          const lastAiEl = document.getElementById(`msg-${lastMsg.id}`);
          if (lastAiEl) {
            const yOffset = -80;
            const y =
              lastAiEl.getBoundingClientRect().top +
              window.pageYOffset +
              yOffset;
            window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
          } else {
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }, 150);
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }
    prevMessagesLengthRef.current = messages.length;
  }, [messages, currentSessionId]);

  const saveCurrentSessionToHistory = (msgs: ChatMessage[]) => {
    if (msgs.length === 0) return;
    const firstUserMsg = msgs.find((m) => m.type === "user");
    if (!firstUserMsg) return;

    let sessionToSave: ChatSession;
    const now = Date.now();
    const sessionPreview = firstUserMsg.content.substring(0, 100) || "حوار وتأمل قرآني";
    const sessionTitle = firstUserMsg.content.length > 50 
      ? firstUserMsg.content.substring(0, 50) + "..." 
      : firstUserMsg.content;

    if (currentSessionId) {
      const existingSession = sessions.find((s) => s.id === currentSessionId);
      if (existingSession) {
        sessionToSave = { 
          ...existingSession, 
          messages: msgs,
          title: existingSession.title || sessionTitle,
          preview: existingSession.preview || sessionPreview,
          updatedAt: now
        };
        setSessions((prev) =>
          sortSessionsNewestFirst([
            sessionToSave,
            ...prev.filter((s) => s.id !== currentSessionId),
          ])
        );
      } else {
        // Fallback if session not found in state
        const newId = currentSessionId;
        sessionToSave = {
          id: newId,
          title: sessionTitle,
          date: now,
          createdAt: now,
          updatedAt: now,
          preview: sessionPreview,
          messages: msgs,
        };
        setSessions((prev) =>
          sortSessionsNewestFirst([
            sessionToSave,
            ...prev.filter((s) => s.id !== newId),
          ])
        );
      }
    } else {
      const newId = generateId();
      setCurrentSessionId(newId);

      sessionToSave = {
        id: newId,
        title: sessionTitle,
        date: now,
        createdAt: now,
        updatedAt: now,
        preview: sessionPreview,
        messages: msgs,
      };

      setSessions((prev) => sortSessionsNewestFirst([sessionToSave, ...prev]));
    }

    // Save to Local Database & Cloud Supabase
    if (userIdRef.current && sessionToSave!) {
      setIsSyncing(true);
      SyncService.saveSession(userIdRef.current, sessionToSave, settingsRef.current)
        .then(() => {
          setLastSynced(Date.now());
          setTimeout(() => setIsSyncing(false), 800);
        })
        .catch((err) => {
          console.error("Error saving session to SyncService:", err);
          setIsSyncing(false);
        });
    }
  };

  const startNewChat = useCallback(() => {
    setMessages([]);
    setState(AppState.IDLE);
    setCurrentSessionId(null);
    chatSessionRef.current = null;
    localStorage.removeItem("anis_active_chat");
    localStorage.removeItem("anis_active_session_id");
  }, []);

  const handleToggleBookmark = (verse: Verse) => {
    if (!verse.surahNumber || !verse.ayahNumber) {
      showToast(
        "عذراً، لا يمكن حفظ هذه الآية لعدم توفر بيانات السورة والآية.",
        "error"
      );
      return;
    }

    setSettings((prev) => {
      const isBookmarked = (prev.bookmarks || []).some(
        (b) =>
          b.verse.surahNumber === verse.surahNumber &&
          b.verse.ayahNumber === verse.ayahNumber
      );

      if (isBookmarked) {
        const bookmarkToRemove = (prev.bookmarks || []).find(
          (b) =>
            b.verse.surahNumber === verse.surahNumber &&
            b.verse.ayahNumber === verse.ayahNumber
        );

        const newBookmarks = (prev.bookmarks || []).filter(
          (b) =>
            !(
              b.verse.surahNumber === verse.surahNumber &&
              b.verse.ayahNumber === verse.ayahNumber
            )
        );

        const newSettings = { ...prev, bookmarks: newBookmarks };

        if (userIdRef.current && bookmarkToRemove) {
          SyncService.deleteBookmark(
            userIdRef.current,
            bookmarkToRemove.id,
            newSettings
          ).catch(console.error);
        }

        showToast("تمت إزالة الآية من المحفوظات", "info");
        return newSettings;
      } else {
        const newBookmark: Bookmark = {
          id: `${verse.surahNumber}-${verse.ayahNumber}-${generateId()}`,
          verse,
          dateAdded: Date.now(),
        };

        const newBookmarks = [newBookmark, ...(prev.bookmarks || [])];
        const newSettings = { ...prev, bookmarks: newBookmarks };

        if (userIdRef.current) {
          SyncService.saveBookmark(
            userIdRef.current,
            newBookmark,
            newSettings
          ).catch(console.error);
        }

        showToast("تم حفظ الآية في المحفوظات", "success");
        return newSettings;
      }
    });
  };

  const handleEmotionSubmit = async (text: string) => {
    if (!isOnline) {
      setError(
        "لا يوجد اتصال بالإنترنت. يرجى تفعيل أو الاتصال بالإنترنت لاستخدام البحث والاستفسار."
      );
      setState(AppState.ERROR);
      return;
    }
    setState(AppState.LOADING);
    setLoadingText(LOADING_MESSAGES[0]);
    setError(null);

    // Always instantiate session lazily so Gemini SDK stays off initial bundle
    try {
      const { QuranChatSession } = await import("./services/geminiService");
      chatSessionRef.current = new QuranChatSession(settings);
    } catch (e: any) {
      setError(e.message || "حدث خطأ في الإعدادات.");
      setState(AppState.ERROR);
      return;
    }

    const userMsg: ChatMessage = {
      id: generateId(),
      type: "user",
      content: text,
    };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);

    const displayName =
      settings.username ||
      (settings.email ? settings.email.split("@")[0] : undefined);

    try {
      const onProgressUpdate = (stage: string) => {
        const onlineMessagesMap: Record<string, string> = {
          thinking: "نستلهم الحكمة من فيض الوحي لقلبك...",
          mapping: "نغوص في أعماق آيات الذكر الحكيم...",
          verifying: "نتثبّت من مرجعيات الآيات وسياقها...",
          formatting: "نجلو لك المعاني في أبهى صورها...",
        };
        setLoadingText(onlineMessagesMap[stage] || LOADING_MESSAGES[0]);
      };

      const data = await chatSessionRef.current.sendMessage(
        text,
        displayName,
        messages,
        onProgressUpdate
      );
      const aiMsg: ChatMessage = { id: generateId(), type: "ai", data: data };
      const finalMessages = [...newMessages, aiMsg];
      setMessages(finalMessages);
      setState(AppState.SUCCESS);
      saveCurrentSessionToHistory(finalMessages);
    } catch (err: any) {
      console.error("FULL ERROR DETAILS:", err);

      let errorMessage =
        "عذراً، تعذر الاتصال بمحرك الذكاء الاصطناعي السحابي. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً للحصول على الإجابة الاحترافية الدقيقة.";
      if (err?.message) {
        const msg = err.message.toLowerCase();
        if (msg.includes("quota") || msg.includes("429")) {
          errorMessage =
            "يبدو أن هناك ضغطاً كبيراً على الخادم حالياً. يرجى المحاولة بعد قليل، أو إضافة مفتاح API الخاص بك في الإعدادات لتجربة أسرع.";
        } else if (
          msg.includes("api key not valid") ||
          msg.includes("invalid api key") ||
          msg.includes("403") ||
          msg.includes("api_key")
        ) {
          errorMessage =
            "مفتاح API الذي قمت بإدخاله غير صالح. يرجى التأكد من صحته في الإعدادات، أو مسحه لاستخدام الوضع التلقائي.";
        } else if (
          msg.includes("fetch") ||
          msg.includes("network") ||
          msg.includes("failed to fetch")
        ) {
          errorMessage =
            "يبدو أن هناك مشكلة في استقرار الاتصال بالإنترنت. يرجى التحقق من اتصالك والمحاولة مرة أخرى.";
        } else if (
          msg.includes("استجابة فارغة") ||
          msg.includes("لم يتم العثور على استجابة")
        ) {
          errorMessage =
            "لم نتمكن من صياغة إجابة مناسبة في الوقت الحالي. يرجى إعادة صياغة سؤالك والمحاولة مرة أخرى.";
        } else if (msg.includes("timeout") || msg.includes("فشل الاتصال")) {
          errorMessage =
            "استغرق الخادم وقتاً طويلاً للاستجابة. يرجى المحاولة مرة أخرى لاحقاً.";
        } else if (msg.includes("json") || err.name === "SyntaxError") {
          errorMessage =
            "حدث خطأ في تنسيق البيانات الواردة من الذكاء الاصطناعي. يرجى المحاولة مرة أخرى.";
        } else {
          errorMessage = err.message.startsWith("تعذر")
            ? err.message
            : `عذراً، تعذر الاتصال بالذكاء الاصطناعي: ${err.message}`;
        }
      }
      setError(errorMessage);
      setState(AppState.ERROR);
    }
  };

  const loadSession = (session: ChatSession) => {
    setMessages(session.messages);
    setCurrentSessionId(session.id);
    setState(AppState.SUCCESS);
    setIsHistoryOpen(false);
  };

  const isChatStarted = messages.length > 0;

  const openSidebar = useCallback(() => {
    setSidebarMounted(true);
    setIsSidebarOpen(true);
  }, []);
  const closeSidebar = useCallback(() => setIsSidebarOpen(false), []);
  const openSettingsModal = useCallback(() => setIsSettingsOpen(true), []);
  const openHistoryModal = useCallback(() => setIsHistoryOpen(true), []);
  const openTasbihModal = useCallback(() => setIsTasbihOpen(true), []);
  const openDhikrReminderModal = useCallback(() => setIsDhikrReminderOpen(true), []);
  const openBookmarksModal = useCallback(() => setIsBookmarksOpen(true), []);
  const openAdhkarModal = useCallback(() => setIsAdhkarOpen(true), []);
  const openNamesOfAllahModal = useCallback(() => setIsNamesOfAllahOpen(true), []);
  const openQiblaModal = useCallback(() => setIsQiblaOpen(true), []);
  const openLocationModal = useCallback(() => setIsLocationModalOpen(true), []);
  const openZakatModal = useCallback(() => setIsZakatOpen(true), []);
  const openHijriModal = useCallback(() => setIsHijriOpen(true), []);
  const openAgriCalendarModal = useCallback(() => setIsAgriCalendarOpen(true), []);
  const openMiraclesModal = useCallback(() => setIsMiraclesOpen(true), []);
  const openProphetsModal = useCallback(() => setIsProphetsOpen(true), []);
  const openAboutModal = useCallback(() => setIsAboutOpen(true), []);
  const openFeedbackModal = useCallback(() => setIsFeedbackOpen(true), []);
  const openInstallModal = useCallback(() => {
    if (Capacitor.isNativePlatform()) return;
    setIsInstallModalOpen(true);
  }, []);
  const openOwnerAdminModal = useCallback(() => setIsOwnerModalOpen(true), []);
  const openAdhanSettingsModal = useCallback(() => setIsAdhanSettingsOpen(true), []);
  const openQuranIndex = useCallback(() => {
    const hasSavedPage = Boolean(localStorage.getItem("quran_last_page"));
    openQuran(undefined, undefined, hasSavedPage ? "reader" : "index");
  }, [openQuran]);

  return (
    <div className="app-wrapper royal-gradient w-full max-w-[480px] mx-auto shadow-2xl relative selection:bg-[var(--color-gold)] selection:text-white">
      <AnimatePresence>
        {!isOnline && !isOfflineBannerDismissed && (
          <motion.div
            key="app-offline-banner"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-amber-600/90 text-white border-b border-amber-400/30 text-xs sm:text-sm font-medium backdrop-blur-md relative overflow-hidden shadow-md"
          >
            <div className="flex items-center justify-center gap-2.5 py-2 px-8">
              <span className="w-2 h-2 rounded-full bg-amber-300 animate-ping"></span>
              <WifiOff size={15} className="text-amber-200" />
              <span>
                أنت تعمل حالياً دون اتصال بالإنترنت • القرآن الكريم والتفاسير
                وكافة الأذكار متاحة بالكامل
              </span>
              <button
                onClick={() => setIsOfflineBannerDismissed(true)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-white/20 rounded-full transition-colors"
                title="إغلاق التنبيه"
              >
                <X size={14} />
              </button>
            </div>
          </motion.div>
        )}

        {/* Global Broadcast Announcement from App Owner (deferred past first paint) */}
        {mountDeferredShell && (
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <BroadcastBanner />
            </Suspense>
          </ErrorBoundary>
        )}

        {showPromoBanner && !settings.isLoggedIn && (
          <motion.div
            key="app-promo-banner"
            initial={{ opacity: 0, y: -50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -50 }}
            className="fixed top-4 left-4 right-4 z-50 flex justify-center pointer-events-none"
          >
            <div
              className="bg-white/95 backdrop-blur-xl border border-[var(--color-gold)]/40 p-5 rounded-[2rem] shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-4 max-w-3xl w-full pointer-events-auto text-right"
              dir="rtl"
            >
              <div className="flex gap-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--color-gold)] to-[var(--color-gold-dark)] flex items-center justify-center text-white shrink-0 shadow-lg shadow-[var(--color-gold)]/20 animate-bounce">
                  <Sparkles size={22} />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    حفظ سحابي لمحادثاتك ومحفوظاتك 🌸
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed font-semibold">
                    أهلاً بك مجدداً في أنيس القلوب! هذه زيارتك الثالثة للبرنامج.
                    لتجنب فقدان جميع محادثاتك القيمة واستشاراتك ومحفوظاتك من
                    الآيات، ننصحك بربط حسابك بـ Google بضغطة زر واحدة لمزامنتها
                    سحابياً والوصول إليها بأمان من أي جهاز.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 justify-end md:justify-start">
                <button
                  onClick={async () => {
                    try {
                      await SupabaseService.signInWithGoogle();
                    } catch (err: any) {
                      console.error(err);
                      showToast("حدث خطأ في الاتصال بـ Google", "error");
                    }
                  }}
                  className="px-4 py-2.5 bg-gradient-to-r from-[var(--color-gold)] to-[var(--color-gold-dark)] hover:from-[var(--color-gold-dark)] hover:to-[var(--color-gold)] text-slate-950 text-xs font-black rounded-xl shadow-md transition-all flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span>المتابعة بـ Google</span>
                </button>
                <button
                  onClick={() => {
                    localStorage.setItem("anis_promo_banner_dismissed", "true");
                    setShowPromoBanner(false);
                    showToast(
                      "تم إخفاء التنبيه. يمكنك دائماً تسجيل الدخول من قائمة الإعدادات.",
                      "info"
                    );
                  }}
                  className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold rounded-xl transition-colors"
                >
                  لاحقاً
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        style={{
          flexGrow: 1,
          display: "flex",
          flexDirection: "column",
          position: "relative",
          zIndex: 10,
        }}
      >
        {isChatStarted ? (
          <motion.div
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="sticky top-0 z-40 bg-white/10 backdrop-blur-xl border-b border-white/10 px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between shadow-lg header-safe-area"
            style={{
              paddingTop: "max(0.5rem, var(--safe-area-top, 0px))",
            }}
          >
            <div className="flex items-center gap-2.5 sm:gap-4">
              <button
                onClick={startNewChat}
                className="p-2 sm:p-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl sm:rounded-2xl transition-all shadow-sm border border-white/10 flex items-center justify-center shrink-0"
                title="الرئيسية"
              >
                <ArrowRight size={20} className="sm:w-[22px] sm:h-[22px]" />
              </button>
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <BookOpen
                    size={16}
                    className="text-[var(--color-gold)] animate-pulse"
                  />
                  <h1 className="text-xl font-black royal-text-gradient leading-tight tracking-tight">
                    أنيس القلوب
                  </h1>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--color-gold-light)] font-semibold mt-0.5 opacity-80">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-gold)] animate-pulse"></span>
                  <span>محادثة نشطة</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <AnimatePresence>
                {isSyncing && (
                  <motion.div
                    key="app-syncing-indicator"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="flex items-center gap-1.5 px-2 py-1 bg-white/10 rounded-full border border-white/10"
                    title="جاري المزامنة..."
                  >
                    <RefreshCw
                      size={12}
                      className="text-[var(--color-gold)] animate-spin"
                    />
                    <span className="text-[9px] text-white/70 font-bold">
                      مزامنة
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                onClick={openSettingsModal}
                className="group flex items-center gap-3 pl-2 pr-1 py-1 bg-white/10 hover:bg-white/20 border border-white/10 rounded-full transition-all shadow-sm hover:shadow-md"
              >
                <span className="text-sm font-bold text-white group-hover:text-[var(--color-gold-light)] transition-colors hidden sm:block pr-2">
                  {settings.username || "ضيف"}
                </span>
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[var(--color-gold)] to-[var(--color-gold-dark)] border border-white/20 flex items-center justify-center text-white shadow-lg group-hover:scale-105 transition-transform">
                  <User size={18} />
                </div>
              </button>

              <button
                onClick={openSidebar}
                className="p-2.5 bg-white/10 hover:bg-white/20 text-white rounded-2xl transition-all shadow-sm border border-white/10 flex items-center justify-center"
                aria-label="القائمة"
              >
                <Menu size={22} />
              </button>
            </div>
          </motion.div>
        ) : (
          <Header
            onOpenSidebar={openSidebar}
            onOpenSettings={openSettingsModal}
            username={settings.username}
            isSyncing={isSyncing}
            lastSynced={lastSynced}
            onOpenQuran={openQuranIndex}
            onOpenAdhkar={openAdhkarModal}
            onOpenPrayerTimes={openAdhanSettingsModal}
            onOpenProphets={openProphetsModal}
            onOpenInstallModal={openInstallModal}
          />
        )}

        <main
          className={
            isChatStarted
              ? "w-full max-w-7xl mx-auto px-2 sm:px-4 flex flex-col"
              : "container flex flex-col"
          }
          style={{
            flexGrow: 1,
            paddingBottom: isChatStarted ? "140px" : "1.5rem",
            paddingTop: isChatStarted ? "0" : "0.5rem",
          }}
        >
          <div className="flex flex-col gap-5 flex-1">
            {messages.map((msg, index) => (
              <div
                key={msg.id || `msg-${index}`}
                id={`msg-${msg.id || index}`}
                className={`message-row ${msg.type} ${
                  index === messages.length - 1 && msg.type === "ai"
                    ? "flex-1 flex-col"
                    : ""
                }`}
              >
                {msg.type === "user" ? (
                  <div className="flex justify-end w-full animate-fade-in px-4 sm:px-0 mt-3">
                    <div className="chat-bubble">{msg.content}</div>
                  </div>
                ) : (
                  msg.data && (
                    <div className="w-full h-full flex flex-col flex-1">
                      <ResultCard
                        data={msg.data}
                        isOnline={isOnline}
                        bookmarks={settings.bookmarks || []}
                        onToggleBookmark={handleToggleBookmark}
                        reciter={settings.reciter}
                        onShowToast={showToast}
                        onOpenQuran={openQuran}
                      />
                    </div>
                  )
                )}
              </div>
            ))}

            {state === AppState.LOADING && (
              <div className="flex justify-center py-6">
                <div className="bg-white/90 backdrop-blur-md px-6 py-3.5 rounded-2xl shadow-sm flex items-center gap-4 border border-[var(--color-primary)]/10">
                  <div className="relative flex items-center justify-center w-6 h-6">
                    <div className="absolute inset-0 border-2 border-[var(--color-primary)]/20 rounded-full"></div>
                    <div className="absolute inset-0 border-2 border-[var(--color-primary)] border-t-transparent rounded-full animate-spin"></div>
                  </div>
                  <span className="text-sm font-bold text-[var(--color-primary-dark)] animate-pulse">
                    {loadingText}
                  </span>
                </div>
              </div>
            )}

            {state === AppState.ERROR && (
              <div className="flex justify-center mt-3 mb-3">
                <div className="bg-red-50/80 backdrop-blur-sm text-red-700 px-5 py-3.5 rounded-2xl flex items-start gap-3 border border-red-200/50 shadow-sm max-w-2xl w-full mx-4">
                  <AlertCircle
                    size={22}
                    className="shrink-0 mt-0.5 text-red-500"
                  />
                  <div className="flex flex-col gap-1">
                    <h4 className="font-bold text-sm">عذراً، حدث خطأ</h4>
                    <p className="text-sm opacity-90 leading-relaxed">
                      {error}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {state === AppState.SUCCESS && (
              <div className="flex justify-center mt-3 mb-3">
                <button
                  onClick={startNewChat}
                  className="btn-primary rounded-full px-6"
                >
                  <Plus size={18} />
                  <span>موضوع جديد</span>
                </button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {!isChatStarted && state !== AppState.LOADING && (
            <div className="mt-2 sm:mt-3 w-full animate-slide-up">
              {/* Responsive Dual Dashboard: Split layout on Desktop (PC), Natural vertical stack on Mobile */}
              <div className="grid grid-cols-1 lg:grid-cols-12 lg:gap-6 items-start gap-4">
                {/* Right Column (RTL Core Interaction: Quran Gateway + Emotion Form + Prompt Suggestions) */}
                <div className="order-2 lg:order-1 lg:col-span-7 xl:col-span-7 flex flex-col">
                  <div className="mb-3 sm:mb-4 text-center relative">
                    {/* 3D Decorative Element */}
                    <div className="absolute -top-14 left-1/2 -translate-x-1/2 w-36 h-36 opacity-30 pointer-events-none z-0 animate-float-3d perspective-1000">
                      <div
                        className="w-full h-full rounded-full bg-gradient-to-tr from-[var(--color-primary)] to-[var(--color-primary-light)] blur-2xl"
                        style={{ transform: "rotateX(12deg) rotateY(12deg)" }}
                      ></div>
                    </div>

                    <div className="relative z-10 flex flex-col items-center">
                      {/* Noble Quran Direct Access 3D Jewel Button */}
                      <div className="flex justify-center mb-3.5 w-full max-w-sm lg:max-w-md px-1">
                        <button
                          onClick={openQuranIndex}
                          className="group relative overflow-hidden inline-flex items-center justify-between gap-2 sm:gap-3.5 px-3.5 sm:px-6 py-2.5 sm:py-3 rounded-2xl text-white font-bold transition-all duration-300 transform hover:-translate-y-1 active:translate-y-0.5 cursor-pointer select-none w-full"
                          style={{
                            background:
                              "linear-gradient(135deg, #022c22 0%, #065f46 45%, #023829 80%, #996515 100%)",
                            boxShadow:
                              "0 10px 24px -6px rgba(0, 0, 0, 0.55), 0 0 25px rgba(212, 175, 55, 0.25), inset 0 1px 2px rgba(255, 255, 255, 0.35), inset 0 -3px 0 rgba(0, 0, 0, 0.45)",
                            border: "1px solid rgba(212, 175, 55, 0.65)",
                          }}
                          title="فتح فهرس المصحف الشريف لاختيار وتلاوة القرآن الكريم"
                        >
                          <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/20 via-white/5 to-transparent pointer-events-none rounded-t-2xl"></div>
                          <div className="absolute inset-0 w-1/2 h-full bg-gradient-to-r from-transparent via-white/25 to-transparent -skew-x-12 -translate-x-full group-hover:translate-x-[300%] transition-transform duration-1000 ease-out pointer-events-none"></div>

                          <div className="flex items-center gap-3.5 relative z-10">
                            <div
                              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center font-bold shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3"
                              style={{
                                background:
                                  "linear-gradient(135deg, #f1e5ac 0%, #d4af37 50%, #996515 100%)",
                                boxShadow:
                                  "0 4px 12px rgba(0,0,0,0.4), inset 0 1.5px 2px rgba(255,255,255,0.8), inset 0 -2px 0 rgba(0,0,0,0.3)",
                                border: "1px solid rgba(255, 245, 200, 0.8)",
                              }}
                            >
                              <BookOpen
                                size={20}
                                className="text-[#022c22] drop-shadow-sm"
                              />
                            </div>

                            <div className="text-right">
                              <div className="flex items-center gap-2">
                                <span className="text-base sm:text-lg font-black tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-amber-100 via-yellow-200 to-amber-300 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                                  المصحف الشريف
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/90 border border-amber-400/50 text-amber-200">
                                  قراءة
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/90 border border-emerald-400/50 text-emerald-200">
                                  تلاوة
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/90 border border-teal-400/50 text-teal-200">
                                  تفسير
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="relative z-10 mr-1 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-300 group-hover:bg-amber-400 group-hover:text-slate-950 group-hover:-translate-x-1 transition-all duration-300 shadow-inner shrink-0">
                            <ArrowLeft size={16} />
                          </div>
                        </button>
                      </div>

                      <div className="text-center max-w-xl mx-auto px-2">
                        <h2 className="text-base sm:text-xl lg:text-2xl font-black text-amber-200 tracking-wide leading-tight drop-shadow-md">
                          ما هو سؤالك أو ما تشعر به؟ اكتب وسيجيبك أنيس القلوب
                        </h2>
                      </div>
                    </div>
                  </div>

                  {/* Primary Core Entry Control - Form */}
                  <div className="mb-2 max-w-3xl mx-auto w-full">
                    <EmotionForm
                      onSubmit={handleEmotionSubmit}
                      isLoading={false}
                      isOnline={isOnline}
                      variant="centered"
                    />

                    {/* 3 Attractive & Professional Suggested Inquiries - Horizontal Carousel */}
                    <div className="mt-3.5 space-y-2 text-right" dir="rtl">
                      <div className="flex items-center justify-between px-1">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                          <Sparkles size={13} className="text-amber-400 animate-pulse" />
                          <span>استفسارات وأسئلة شائعة مقترحة:</span>
                        </div>
                        <span className="text-[10px] text-amber-200/70 font-medium">اسحب للتصفح ←</span>
                      </div>

                      <div 
                        className="flex items-center gap-2.5 overflow-x-auto pb-2 pt-0.5 px-0.5 scroll-smooth snap-x snap-mandatory"
                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                      >
                        {[
                          {
                            query: "كيف أتغلب على القلق وتشتت البال وأصل للسكينة وراحة القلب بالقرآن؟",
                            category: "🌸 سكينة وطمأنينة • راحة البال",
                            icon: <HeartHandshake size={15} className="text-emerald-300 shrink-0" />,
                            bgClass: "bg-gradient-to-r from-emerald-950/90 via-teal-950/80 to-emerald-900/90 border-emerald-500/40 text-emerald-100 hover:border-emerald-400",
                          },
                          {
                            query: "ما حكم التردد في اتخاذ القرارات المصيرية وكيف يرشدنا القرآن للاستخارة واليقين؟",
                            category: "⚖️ بصيرة وتوجيه • حسم القرار",
                            icon: <Compass size={15} className="text-amber-300 shrink-0" />,
                            bgClass: "bg-gradient-to-r from-amber-950/90 via-yellow-950/80 to-amber-900/90 border-amber-500/40 text-amber-100 hover:border-amber-400",
                          },
                          {
                            query: "ما هي أحب الأعمال الصالحة إلى الله وكيف يبارك الله في الرزق والوقت؟",
                            category: "💎 استفسار ديني • بركة الرزق والعمل",
                            icon: <BookHeart size={15} className="text-teal-300 shrink-0" />,
                            bgClass: "bg-gradient-to-r from-indigo-950/90 via-slate-900/85 to-teal-950/90 border-cyan-500/40 text-cyan-100 hover:border-cyan-400",
                          },
                        ].map((item, idx) => (
                          <button
                            key={`suggested-q-${idx}`}
                            type="button"
                            onClick={() => handleEmotionSubmit(item.query)}
                            className={`snap-start shrink-0 min-w-[210px] sm:min-w-[240px] max-w-[260px] text-right p-2.5 rounded-xl border transition-all duration-200 cursor-pointer shadow-2xs hover:shadow-sm hover:-translate-y-0.5 active:scale-98 flex items-center justify-between gap-2 group backdrop-blur-md ${item.bgClass}`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <div className="p-1.5 rounded-lg bg-white/10 text-amber-300 border border-white/10 shrink-0 group-hover:scale-105 transition-transform">
                                {item.icon}
                              </div>
                              <div className="min-w-0 text-right flex-1">
                                <div className="flex items-center gap-1 mb-0.5">
                                  <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-white/10 font-bold border border-white/15 whitespace-nowrap">
                                    {item.category}
                                  </span>
                                </div>
                                <p className="text-xs font-bold text-white/95 truncate leading-tight">
                                  {item.query}
                                </p>
                              </div>
                            </div>

                            <div className="p-1 rounded-full bg-white/10 text-white/80 group-hover:bg-amber-400 group-hover:text-slate-950 transition-all shrink-0">
                              <ArrowLeft size={11} />
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Left Column (RTL Companion Side: Prayer Times Widget & Daily Verse on Desktop) */}
                <div className="order-1 lg:order-2 lg:col-span-5 xl:col-span-5 flex flex-col gap-3.5 mb-2 lg:mb-0">
                  {/* Prayer Times Widget */}
                  <div className="w-full">
                    <PrayerTimesWidget
                      settings={settings}
                      onUpdateSettings={setSettings}
                      onOpenAdhanSettings={openAdhanSettingsModal}
                      onOpenLocationSettings={openLocationModal}
                    />
                  </div>

                  {/* Daily Verse integrated in companion side on desktop */}
                  <div className="w-full hidden lg:block">
                    <DailyVerse onOpenQuran={openQuran} />
                  </div>
                </div>
              </div>

              {/* Professional Daily Verse Panel for mobile screens */}
              <div className="lg:hidden max-w-xl mx-auto my-3.5">
                <DailyVerse onOpenQuran={openQuran} />
              </div>

              <div className="mt-5 mb-5 sm:mt-7 sm:mb-6">
                <div className="flex items-center gap-3 mb-3.5 px-1">
                  <div className="h-px flex-1 bg-gradient-to-l from-[var(--color-border)] to-transparent"></div>
                  <h3 className="text-xs sm:text-sm font-bold text-[var(--color-gold)] uppercase drop-shadow-xs">
                    الوصول السريع
                  </h3>
                  <div className="h-px flex-1 bg-gradient-to-r from-[var(--color-border)] to-transparent"></div>
                </div>

                <div className="quick-actions-grid">
                  <div
                    className="action-card group cursor-pointer relative overflow-hidden transition-all duration-300 transform hover:-translate-y-1 active:translate-y-0.5"
                    onClick={openQuranIndex}
                    style={{
                      gridColumn: "1 / -1",
                      background:
                        "linear-gradient(135deg, #022c22 0%, #065f46 50%, #996515 100%)",
                      color: "white",
                      boxShadow:
                        "0 8px 20px -4px rgba(0,0,0,0.45), inset 0 1px 1.5px rgba(255,255,255,0.35)",
                      border: "1px solid rgba(212, 175, 55, 0.55)",
                      borderRadius: "1rem",
                      padding: "0.85rem 1.15rem",
                    }}
                  >
                    <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent pointer-events-none"></div>
                    <div className="flex items-center justify-between w-full relative z-10">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center font-bold shadow-md shrink-0 transition-transform group-hover:scale-110"
                          style={{
                            background:
                              "linear-gradient(135deg, #f1e5ac, #d4af37)",
                            color: "#022c22",
                            border: "1px solid rgba(255,255,255,0.6)",
                          }}
                        >
                          <BookOpen size={20} />
                        </div>
                        <div className="flex flex-col text-right">
                          <span className="text-sm sm:text-base md:text-lg font-black text-amber-100 tracking-wide leading-tight drop-shadow-xs">
                            المصحف الشريف الذكي
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] sm:text-xs px-2 py-0.2 rounded-full bg-emerald-950/85 text-amber-200 border border-amber-400/50 font-bold">
                              قراءة
                            </span>
                            <span className="text-[11px] sm:text-xs px-2 py-0.2 rounded-full bg-emerald-950/85 text-emerald-200 border border-emerald-400/50 font-bold">
                              تلاوة
                            </span>
                            <span className="text-[11px] sm:text-xs px-2 py-0.2 rounded-full bg-emerald-950/85 text-teal-200 border border-teal-400/50 font-bold">
                              تفسير
                            </span>
                          </div>
                        </div>
                      </div>
                      <ArrowLeft
                        size={16}
                        className="text-amber-300 group-hover:-translate-x-1 transition-transform"
                      />
                    </div>
                  </div>
                  <div
                    className="action-card dhikr-alert group"
                    onClick={() => setIsDhikrReminderOpen(true)}
                  >
                    <div className="action-card-icon bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950">
                      <Bell size={22} className="animate-pulse" />
                    </div>
                    <span className="action-card-title font-black text-amber-300">
                      تنبيه الأذكار
                    </span>
                  </div>
                  <div
                    className="action-card prophets group"
                    onClick={() => setIsProphetsOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Scroll size={22} />
                    </div>
                    <span className="action-card-title">قصص الأنبياء</span>
                  </div>
                  <div
                    className="action-card miracles group"
                    onClick={() => setIsMiraclesOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Sparkles size={22} />
                    </div>
                    <span className="action-card-title">الإعجاز العلمي</span>
                  </div>
                  <div
                    className="action-card adhkar group"
                    onClick={() => setIsAdhkarOpen(true)}
                  >
                    <div className="action-card-icon">
                      <BookOpen size={22} />
                    </div>
                    <span className="action-card-title">الأذكار</span>
                  </div>
                  <div
                    className="action-card hijri group"
                    onClick={() => setIsHijriOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Calendar size={22} />
                    </div>
                    <span className="action-card-title">التقويم الهجري</span>
                  </div>
                  <div
                    className="action-card agri group"
                    onClick={() => setIsAgriCalendarOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Leaf size={22} />
                    </div>
                    <span className="action-card-title">التقويم الزراعي</span>
                  </div>
                  <div
                    className="action-card tasbih group"
                    onClick={() => setIsTasbihOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Plus size={22} />
                    </div>
                    <span className="action-card-title">المسبحة</span>
                  </div>
                  <div
                    className="action-card qibla group"
                    onClick={() => setIsQiblaOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Compass size={22} />
                    </div>
                    <span className="action-card-title">القبلة</span>
                  </div>
                  <div
                    className="action-card zakat group"
                    onClick={() => setIsZakatOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Calculator size={22} />
                    </div>
                    <span className="action-card-title">الزكاة</span>
                  </div>
                  <div
                    className="action-card names group"
                    onClick={() => setIsNamesOfAllahOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Key size={22} />
                    </div>
                    <span className="action-card-title">أسماء الله</span>
                  </div>
                  <div
                    className="action-card bookmarks group"
                    onClick={() => setIsBookmarksOpen(true)}
                  >
                    <div className="action-card-icon">
                      <BookmarkIcon size={22} />
                    </div>
                    <span className="action-card-title">المحفوظات</span>
                  </div>
                  <div
                    className="action-card about group"
                    onClick={() => setIsAboutOpen(true)}
                  >
                    <div className="action-card-icon">
                      <Sparkles size={22} />
                    </div>
                    <span className="action-card-title">لمحة عن البرنامج</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>

        {isChatStarted && (
          <div className="fixed bottom-0 left-0 right-0 z-40">
            <div
              style={{
                height: "40px",
                background:
                  "linear-gradient(to bottom, transparent, var(--color-bg))",
                pointerEvents: "none",
              }}
            ></div>
            <div
              style={{
                background: "var(--color-bg)",
                paddingLeft:
                  "max(0.75rem, calc(0.75rem + var(--safe-area-left)))",
                paddingRight:
                  "max(0.75rem, calc(0.75rem + var(--safe-area-right)))",
                paddingBottom: "calc(0.75rem + var(--safe-area-bottom))",
              }}
            >
              <div className="max-w-3xl mx-auto w-full">
                <EmotionForm
                  onSubmit={handleEmotionSubmit}
                  isLoading={state === AppState.LOADING}
                  isOnline={isOnline}
                  variant="bottom"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {sidebarMounted && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <Sidebar
              isOpen={isSidebarOpen}
              onClose={closeSidebar}
              onOpenSettings={openSettingsModal}
              onOpenHistory={openHistoryModal}
              onNewChat={startNewChat}
              onOpenTasbih={openTasbihModal}
              onOpenDhikrReminder={openDhikrReminderModal}
              onOpenQuranPlatform={openQuranIndex}
              onOpenBookmarks={openBookmarksModal}
              onOpenAdhkar={openAdhkarModal}
              onOpenNamesOfAllah={openNamesOfAllahModal}
              onOpenQibla={openQiblaModal}
              onOpenLocation={openLocationModal}
              onOpenZakat={openZakatModal}
              onOpenHijri={openHijriModal}
              onOpenAgriCalendar={openAgriCalendarModal}
              onOpenMiracles={openMiraclesModal}
              onOpenProphets={openProphetsModal}
              onOpenAbout={openAboutModal}
              onOpenFeedback={openFeedbackModal}
              onOpenInstall={openInstallModal}
              onOpenOwnerAdmin={openOwnerAdminModal}
              currentUserEmail={settings.email || supabaseUser?.email}
              userInfo={settings}
              onShowToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      <ErrorBoundary fallback={null}>
        <Suspense fallback={<ModalSuspenseFallback />}>
          {isTasbihOpen && (
            <TasbihModal
              isOpen={isTasbihOpen}
              onClose={() => setIsTasbihOpen(false)}
            />
          )}

          {isHijriOpen && (
            <HijriCalendarModal
              isOpen={isHijriOpen}
              onClose={() => setIsHijriOpen(false)}
              hijriOffset={hijriOffset}
              setHijriOffset={setHijriOffset}
            />
          )}

          {isQiblaOpen && (
            <QiblaModal
              isOpen={isQiblaOpen}
              onClose={() => setIsQiblaOpen(false)}
              settings={settings}
              onUpdateSettings={setSettings}
            />
          )}

          {isZakatOpen && (
            <ZakatCalculatorModal
              isOpen={isZakatOpen}
              onClose={() => setIsZakatOpen(false)}
            />
          )}

          {isAgriCalendarOpen && (
            <AgriculturalCalendarModal
              isOpen={isAgriCalendarOpen}
              onClose={() => setIsAgriCalendarOpen(false)}
              location={settings.location}
            />
          )}

          {isMiraclesOpen && (
            <MiraclesModal
              isOpen={isMiraclesOpen}
              onClose={() => setIsMiraclesOpen(false)}
              isOnline={isOnline}
              reciter={settings.reciter}
              onShowToast={showToast}
            />
          )}

          {isProphetsOpen && (
            <ProphetsModal
              isOpen={isProphetsOpen}
              onClose={() => setIsProphetsOpen(false)}
              onShowToast={showToast}
            />
          )}

          {isAdhkarOpen && (
            <AdhkarModal
              isOpen={isAdhkarOpen}
              onClose={() => setIsAdhkarOpen(false)}
            />
          )}

          {isNamesOfAllahOpen && (
            <NamesOfAllahModal
              isOpen={isNamesOfAllahOpen}
              onClose={() => setIsNamesOfAllahOpen(false)}
            />
          )}

          {isBookmarksOpen && (
            <BookmarksModal
              isOpen={isBookmarksOpen}
              onClose={() => setIsBookmarksOpen(false)}
              bookmarks={settings.bookmarks || []}
              onRemoveBookmark={(id) => {
                setSettings((prev) => {
                  const newBookmarks = (prev.bookmarks || []).filter(
                    (b) => b.id !== id
                  );
                  const newSettings = { ...prev, bookmarks: newBookmarks };

                  showToast("تمت إزالة الآية من المحفوظات", "info");

                  // Explicitly sync deletion to backend
                  if (userIdRef.current) {
                    SyncService.deleteBookmark(
                      userIdRef.current,
                      id,
                      newSettings
                    ).catch(console.error);
                  }

                  return newSettings;
                });
              }}
              isOnline={isOnline}
              reciter={settings.reciter}
              onShowToast={showToast}
              onOpenQuran={openQuran}
            />
          )}

          {isSettingsOpen && (
            <SettingsModal
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
              settings={settings}
              onSave={setSettings}
              onShowToast={showToast}
              onOpenLocationModal={() => setIsLocationModalOpen(true)}
              onOpenAdhanSettings={() => setIsAdhanSettingsOpen(true)}
              onOpenOwnerAdmin={() => setIsOwnerModalOpen(true)}
              isSyncing={isSyncing}
              lastSynced={lastSynced}
            />
          )}

          {isOwnerModalOpen && (
            <OwnerAdminModal
              isOpen={isOwnerModalOpen}
              onClose={() => setIsOwnerModalOpen(false)}
              currentUserEmail={settings.email || supabaseUser?.email}
              onShowToast={showToast}
            />
          )}

          {isLocationModalOpen && (
            <ManualLocationModal
              isOpen={isLocationModalOpen}
              onClose={() => setIsLocationModalOpen(false)}
              currentLocation={settings.location}
              onSelectLocation={(newLocation, calculationMethod) => {
                setSettings((prev) => ({
                  ...prev,
                  location: newLocation,
                  adhanSettings: calculationMethod
                    ? {
                        ...(prev.adhanSettings || {
                          enabled: true,
                          muezzin: "mishary",
                          fajrEnabled: true,
                          dhuhrEnabled: true,
                          asrEnabled: true,
                          maghribEnabled: true,
                          ishaEnabled: true,
                          volume: 0.8,
                        }),
                        calculationMethod,
                      }
                    : prev.adhanSettings,
                }));
                showToast(
                  `تم تعيين الموقع بنجاح: ${newLocation.name}`,
                  "success"
                );
              }}
            />
          )}

          {Capacitor.isNativePlatform() && mountDeferredShell && (
            <PermissionsBanner
              onOpenSettings={() => setIsPermissionsGuideOpen(true)}
            />
          )}

          {isPermissionsGuideOpen && (
            <BatteryOptimizationGuideModal
              isOpen={isPermissionsGuideOpen}
              onClose={() => setIsPermissionsGuideOpen(false)}
              onShowToast={showToast}
            />
          )}

          {showLocationBanner && (
            <LocationPromptBanner
              isVisible={showLocationBanner}
              onClose={() => setShowLocationBanner(false)}
              location={locationBannerData.location || settings.location}
              isHighAccuracy={locationBannerData.isHighAccuracy}
              onOpenLocationSettings={() => setIsLocationModalOpen(true)}
            />
          )}

          {isAdhanSettingsOpen && (
            <AdhanSettingsModal
              isOpen={isAdhanSettingsOpen}
              onClose={() => setIsAdhanSettingsOpen(false)}
              settings={settings}
              onSave={setSettings}
            />
          )}

          {isLiveAdhanBannerOpen && (
            <AdhanNotificationBanner
              isOpen={isLiveAdhanBannerOpen}
              prayerName={liveAdhanPrayer}
              muezzinName={
                MUEZZINS_LIST.find(
                  (m) => m.id === (settings.adhanSettings?.muezzin || "mishary")
                )?.name
              }
              muezzinId={settings.adhanSettings?.muezzin || "mishary"}
              volume={settings.adhanSettings?.volume ?? 85}
              onClose={() => setIsLiveAdhanBannerOpen(false)}
            />
          )}

          {isHistoryOpen && (
            <HistoryModal
              isOpen={isHistoryOpen}
              onClose={() => setIsHistoryOpen(false)}
              sessions={sessions}
              onSelectSession={loadSession}
              onDeleteSession={(id, e) => {
                e.stopPropagation();
                setSessions((prev) => prev.filter((s) => s.id !== id));

                // Also delete from Backend
                if (isOnline && userIdRef.current) {
                  SyncService.deleteSession(
                    userIdRef.current,
                    id,
                    settings
                  ).catch((err) => {
                    console.error("Error deleting session from Backend:", err);
                  });
                }
              }}
              onClearAll={() => {
                const sessionsToClear = [...sessions];
                setSessions([]);
                localStorage.removeItem("anis_history");

                // Also clear from Backend
                if (isOnline && userIdRef.current) {
                  SyncService.clearAllSessions(
                    userIdRef.current,
                    sessionsToClear,
                    settings
                  ).catch((err) => {
                    console.error("Error clearing sessions from Backend:", err);
                  });
                }
              }}
            />
          )}

          <QuranProvider>
            {isQuranPlatformOpen && (
              <QuranPlatformModal
                isOpen={isQuranPlatformOpen}
                onClose={() => setIsQuranPlatformOpen(false)}
                initialSurah={quranInitialState.surah}
                initialAyah={quranInitialState.ayah}
                initialView={quranInitialState.view}
              />
            )}

            <PersistentQuranAudioBridge
              isQuranPlatformOpen={isQuranPlatformOpen}
              onOpenMushaf={() => openQuran(undefined, undefined, "reader")}
            />
          </QuranProvider>

          {isAboutOpen && (
            <AboutModal
              isOpen={isAboutOpen}
              onClose={() => setIsAboutOpen(false)}
              onOpenFeedback={() => setIsFeedbackOpen(true)}
            />
          )}

          {isFeedbackOpen && (
            <FeedbackModal
              isOpen={isFeedbackOpen}
              onClose={() => setIsFeedbackOpen(false)}
              onShowToast={showToast}
              userInfo={settings}
            />
          )}

          {mountDeferredShell && !Capacitor.isNativePlatform() && <InstallPrompt />}

          {!Capacitor.isNativePlatform() && isInstallModalOpen && (
            <InstallModal
              isOpen={isInstallModalOpen}
              onClose={() => setIsInstallModalOpen(false)}
              onShowToast={showToast}
            />
          )}

          {mountDeferredShell && <UpdateNotifier onShowToast={showToast} />}

          <Toast
            message={toast.message}
            type={toast.type}
            isVisible={toast.isVisible}
            onClose={() => setToast((prev) => ({ ...prev, isVisible: false }))}
          />

          {mountDeferredShell && <GlobalDownloadOverlay />}
          {Capacitor.isNativePlatform() && mountDeferredShell && <StartupPermissionOnboarding />}

          {isDhikrReminderOpen && (
            <DhikrSettingsModal
              isOpen={isDhikrReminderOpen}
              onClose={() => setIsDhikrReminderOpen(false)}
              onShowToast={showToast}
            />
          )}

          {mountDeferredShell && (
            <DhikrFloatingBanner
              onOpenSettings={() => setIsDhikrReminderOpen(true)}
            />
          )}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
};

export default App;
