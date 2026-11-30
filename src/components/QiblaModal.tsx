import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  X, Compass, MapPin, AlertCircle, CheckCircle2, Navigation, 
  RotateCcw, ChevronDown, RefreshCw, Crosshair, Globe, 
  Smartphone, Info, Gauge, Sparkles
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { UserSettings } from '../types';
import { LocationService } from '../services/locationService';
import {
  calculateGreatCircleQibla,
  calculateGreatCircleDistanceKm,
  calculateMagneticDeclination as computeWmmMagneticDeclination,
  computeHeadingFromDeviceOrientation,
  getDirectionNameArabic,
  normalizeAngle360,
  shortestAngleDiff,
  CircularHeadingStabilizer
} from '../utils/qiblaMath';

interface QiblaModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings: (settings: UserSettings) => void;
}

// قائمة المدن البارزة مع الإحداثيات الدقيقة
const POPULAR_CITIES = [
  { name: 'صنعاء، اليمن', lat: 15.3694, lon: 44.1910 },
  { name: 'عدن، اليمن', lat: 12.7855, lon: 45.0187 },
  { name: 'تعز، اليمن', lat: 13.5795, lon: 44.0109 },
  { name: 'الحديدة، اليمن', lat: 14.7978, lon: 42.9545 },
  { name: 'إب، اليمن', lat: 13.9667, lon: 44.1833 },
  { name: 'المكلا، اليمن', lat: 14.5425, lon: 49.1242 },
  { name: 'مكة المكرمة، السعودية', lat: 21.4225, lon: 39.8262 },
  { name: 'الرياض، السعودية', lat: 24.7136, lon: 46.6753 },
  { name: 'المدينة المنورة، السعودية', lat: 24.5247, lon: 39.5692 },
  { name: 'جدة، السعودية', lat: 21.5433, lon: 39.1728 },
  { name: 'القاهرة، مصر', lat: 30.0444, lon: 31.2357 },
  { name: 'دبي، الإمارات', lat: 25.2048, lon: 55.2708 },
  { name: 'عمان، الأردن', lat: 31.9454, lon: 35.9284 },
  { name: 'الرباط، المغرب', lat: 34.0209, lon: -6.8416 },
  { name: 'الكويت، الكويت', lat: 29.3759, lon: 47.9774 },
  { name: 'الدوحة، قطر', lat: 25.2854, lon: 51.5310 },
  { name: 'مسقط، عمان', lat: 23.5880, lon: 58.3829 },
  { name: 'بغداد، العراق', lat: 33.3152, lon: 44.3661 },
  { name: 'دمشق، سوريا', lat: 33.5138, lon: 36.2765 },
  { name: 'الجزائر، الجزائر', lat: 36.7538, lon: 3.0588 },
  { name: 'تونس، تونس', lat: 36.8065, lon: 10.1815 },
  { name: 'إسطنبول، تركيا', lat: 41.0082, lon: 28.9784 },
];

// حساب القبلة الرياضي الدقيق لجميع مناطق العالم باستخدام خوارزمية الدائرة الكبرى (Great Circle Bearing)
const calculateExactQibla = (lat: number, lon: number): number => {
  return calculateGreatCircleQibla(lat, lon);
};

// حساب المسافة المباشرة إلى مكة المكرمة بالكيلومترات (Haversine / Great Circle Distance)
const calculateDistanceToMakkah = (lat: number, lon: number): number => {
  return calculateGreatCircleDistanceKm(lat, lon);
};

export const QiblaModal: React.FC<QiblaModalProps> = ({ 
  isOpen, 
  onClose, 
  settings, 
  onUpdateSettings 
}) => {
  // حالة النظام والمود الحلي (sensor = البوصلة التلقائية، location = تحديد الخيار الثاني عبر الموقع والمدينة)
  const [activeTab, setActiveTab] = useState<'sensor' | 'location'>('sensor');
  
  // حالة المستشعر الحساس: 'detecting' | 'available' | 'unsupported' | 'permission_required' | 'denied'
  const [sensorStatus, setSensorStatus] = useState<'detecting' | 'available' | 'unsupported' | 'permission_required' | 'denied'>('detecting');
  
  // بيانات البوصلة
  const [rawHeading, setRawHeading] = useState<number>(0);
  const [qiblaDirection, setQiblaDirection] = useState<number | null>(null);
  const [distanceToMakkah, setDistanceToMakkah] = useState<number | null>(null);
  const [isAligned, setIsAligned] = useState<boolean>(false);
  const [magneticDeclination, setMagneticDeclination] = useState<number>(0);

  // ميزان استواء السطح (Bubble Level using Pitch & Roll)
  const [tilt, setTilt] = useState<{ pitch: number; roll: number; isLevel: boolean }>({ pitch: 0, roll: 0, isLevel: true });
  
  // بيانات الموقع والمدينة
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [currentLocationName, setCurrentLocationName] = useState<string>('جاري تحديد الموقع...');
  const [isUsingGPS, setIsUsingGPS] = useState<boolean>(false);
  const [isRequestingGPS, setIsRequestingGPS] = useState<boolean>(false);
  const [showCitySelector, setShowCitySelector] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [showCalibrationGuide, setShowCalibrationGuide] = useState<boolean>(false);
  const [sensorAlertMessage, setSensorAlertMessage] = useState<string | null>(null);

  const lastVibrationRef = useRef<number>(0);
  const isAbsoluteAvailableRef = useRef<boolean>(false);
  const hasReceivedSensorDataRef = useRef<boolean>(false);
  const lastHeadingRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const tiltFrameRef = useRef<number | null>(null);
  const lastTiltRef = useRef<{ pitch: number; roll: number; isLevel: boolean }>({ pitch: 0, roll: 0, isLevel: true });

  // Refs to avoid infinite useEffect re-render loops when settings change
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const onUpdateSettingsRef = useRef(onUpdateSettings);
  useEffect(() => {
    onUpdateSettingsRef.current = onUpdateSettings;
  }, [onUpdateSettings]);

  const headingStabilizerRef = useRef<CircularHeadingStabilizer>(new CircularHeadingStabilizer());
  const magneticDeclinationRef = useRef<number>(0);

  // حساب الانحراف الجغرافي المغناطيسي الدقيق باستخدام نموذج المجال المغناطيسي العالمي (WMM2025)
  const calculateMagneticDeclination = useCallback((lat: number, lon: number): number => {
    const decl = computeWmmMagneticDeclination(lat, lon);
    magneticDeclinationRef.current = decl;
    setMagneticDeclination(decl);
    return decl;
  }, []);

  // 1. خوارزمية التطابق والتنبيه الاهتزازي عند محاذاة رأس الهاتف مع القبلة بدقة متناهية (±3°)
  useEffect(() => {
    if (qiblaDirection !== null && sensorStatus === 'available' && activeTab === 'sensor') {
      const signedDelta = shortestAngleDiff(rawHeading, qiblaDirection);
      const aligned = Math.abs(signedDelta) < 3.0;
      if (aligned !== isAligned) {
        if (aligned) {
          const now = Date.now();
          if (navigator.vibrate && now - lastVibrationRef.current > 1500) {
            navigator.vibrate([120, 60, 120]);
            lastVibrationRef.current = now;
          }
        }
        setIsAligned(aligned);
      }
    } else {
      if (isAligned) setIsAligned(false);
    }
  }, [rawHeading, qiblaDirection, isAligned, sensorStatus, activeTab]);

  // 3. تحديث الإحداثيات وحساب زاوية القبلة والميل المغناطيسي
  const updateLocationData = useCallback((lat: number, lon: number, name: string = 'موقعك الحالي', isGPS: boolean = false) => {
    if (isNaN(lat) || isNaN(lon)) return;
    
    const calculatedQibla = calculateExactQibla(lat, lon);
    const calculatedDist = calculateDistanceToMakkah(lat, lon);
    const calculatedDecl = calculateMagneticDeclination(lat, lon);
    
    setQiblaDirection(calculatedQibla);
    setDistanceToMakkah(calculatedDist);
    setMagneticDeclination(calculatedDecl);
    setCurrentCoords({ lat, lon });
    setCurrentLocationName(name);
    setIsUsingGPS(isGPS);

    // حفظ الموقع المسترجع في إعدادات المستخدم لاستعادته مستقبلاً بدون تكرار
    const currentSettings = settingsRef.current;
    if (currentSettings && (currentSettings.location?.latitude !== lat || currentSettings.location?.longitude !== lon)) {
      onUpdateSettingsRef.current({
        ...currentSettings,
        location: {
          latitude: lat,
          longitude: lon,
          name: name
        }
      });
    }
  }, [calculateMagneticDeclination]);

  // 4. جلب إحداثيات الموقع (GPS / IP / Saved)
  const fetchLocation = useCallback(async (useGPS: boolean = false) => {
    if (useGPS) {
      setIsRequestingGPS(true);
    }
    setLocationError(null);

    const currentSettings = settingsRef.current;

    // أ) الموقع المحفوظ أولاً
    if (!useGPS && currentSettings?.location?.latitude && currentSettings?.location?.longitude) {
      const { latitude, longitude, name } = currentSettings.location;
      updateLocationData(latitude, longitude, name || 'موقع محفوظ', false);
      return;
    }

    try {
      const loc = await LocationService.autoDetectLocation(useGPS);
      if (loc) {
        updateLocationData(loc.latitude, loc.longitude, loc.name || 'موقع محدد تلقائياً', useGPS);
      }
    } catch (e) {
      console.warn("Location detection error in Qibla modal:", e);
      setLocationError("تعذر تحديد الموقع بدقة، تم استخدام التحديد التلقائي التقريبي.");
    } finally {
      setIsRequestingGPS(false);
    }
  }, [updateLocationData]);

  // 5. معالج مستشعرات الاتجاه والحركة ثلاثي الأبعاد (DeviceOrientation + WMM2025 + Circular Filter)
  const handleOrientation = useCallback((event: DeviceOrientationEvent) => {
    // استخراج الزوايا لمعايرة ميزان الاستواء للسطح (Pitch & Roll)
    const beta = event.beta ?? 0;
    const gamma = event.gamma ?? 0;
    const isLevel = Math.abs(beta) < 18 && Math.abs(gamma) < 18;
    const prevTilt = lastTiltRef.current;
    const tiltDelta = Math.max(
      Math.abs(Math.round(beta) - Math.round(prevTilt.pitch)),
      Math.abs(Math.round(gamma) - Math.round(prevTilt.roll))
    );
    if (tiltDelta >= 2 || isLevel !== prevTilt.isLevel) {
      lastTiltRef.current = { pitch: beta, roll: gamma, isLevel };
      if (!tiltFrameRef.current) {
        tiltFrameRef.current = requestAnimationFrame(() => {
          tiltFrameRef.current = null;
          setTilt({ ...lastTiltRef.current });
        });
      }
    }

    const isAbsoluteEvent = event.type === 'deviceorientationabsolute' || event.absolute === true;
    const justUpgradedToAbsolute = isAbsoluteEvent && !isAbsoluteAvailableRef.current;
    if (isAbsoluteEvent) {
      isAbsoluteAvailableRef.current = true;
    } else if (isAbsoluteAvailableRef.current) {
      // تجاهل القراءات النسبية غير المطلقة فور توفر الحدث المطلق لمنع التضارب والانحراف
      return;
    }

    const isIOSCompass = (event as any).webkitCompassHeading !== undefined && (event as any).webkitCompassHeading !== null;
    const hasAlpha = event.alpha !== null && event.alpha !== undefined;

    if (!isIOSCompass && !hasAlpha) {
      return;
    }

    hasReceivedSensorDataRef.current = true;
    const screenAngle = (window.screen?.orientation?.angle) || (window.orientation as number) || 0;

    let headingValue: number | null = null;
    let needsMagneticDeclination = false;

    if (isIOSCompass) {
      headingValue = normalizeAngle360(((event as any).webkitCompassHeading as number) + screenAngle);
    } else if (hasAlpha) {
      // حساب اتجاه رأس الهاتف بدقة باستخدام مصفوفة الدوران ثلاثية الأبعاد (Z-X'-Y'') المقاومة للإمالة
      headingValue = computeHeadingFromDeviceOrientation(event.alpha!, event.beta, event.gamma, screenAngle);
      needsMagneticDeclination = true;
    }

    if (headingValue !== null && Number.isFinite(headingValue)) {
      const declOffset = needsMagneticDeclination ? magneticDeclinationRef.current : 0;
      const trueCompassHeading = normalizeAngle360(headingValue + declOffset);

      if (lastHeadingRef.current === null || justUpgradedToAbsolute) {
        headingStabilizerRef.current.reset();
        const initialHeading = headingStabilizerRef.current.update(trueCompassHeading, {
          isStillAndFlat: isLevel,
          motionEnergy: 0
        });
        lastHeadingRef.current = initialHeading;
        setRawHeading(initialHeading);
        setSensorStatus('available');
        return;
      }

      const deltaFromLast = Math.abs(shortestAngleDiff(lastHeadingRef.current, trueCompassHeading));
      const stabilizedHeading = headingStabilizerRef.current.update(trueCompassHeading, {
        isStillAndFlat: isLevel,
        motionEnergy: Math.min(1, deltaFromLast / 15)
      });

      if (Math.abs(shortestAngleDiff(lastHeadingRef.current, stabilizedHeading)) < 0.4) {
        return;
      }

      lastHeadingRef.current = stabilizedHeading;

      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }

      animFrameRef.current = requestAnimationFrame(() => {
        animFrameRef.current = null;
        setRawHeading(stabilizedHeading);
        setSensorStatus('available');
      });
    }
  }, []);



  // 6. تهيئة وإغلاق المودال
  useEffect(() => {
    let timer: any = null;

    if (isOpen) {
      fetchLocation(false);
      hasReceivedSensorDataRef.current = false;
      isAbsoluteAvailableRef.current = false;

      // السماح التلقائي الإجباري للبوصلة والمستشعرات بدون أي شاشات طلب إذن
      if (typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
        (DeviceOrientationEvent as any).requestPermission().catch(() => {});
      }
      setSensorStatus('detecting');
      window.addEventListener('deviceorientationabsolute', handleOrientation, true);
      window.addEventListener('deviceorientation', handleOrientation, true);

      // مؤقت ذكي لمدة 4 ثوانٍ لإعطاء فرصة كافية لجميع أنواع الهواتف والأجهزة لاستشعار الحركة والبوصلة
      timer = setTimeout(() => {
        if (!hasReceivedSensorDataRef.current) {
          setSensorStatus('unsupported');
          setActiveTab('location');
        }
      }, 4000);
    } else {
      // إعادة ضبط جميع الحالات عند إغلاق النوافذ
      lastHeadingRef.current = null;
      headingStabilizerRef.current.reset();
      needleRotationRef.current = 0;
      setRawHeading(0);
      setQiblaDirection(null);
      setIsAligned(false);
      setShowCitySelector(false);
      setLocationError(null);
      setSensorAlertMessage(null);
      setShowCalibrationGuide(false);
      setSensorStatus('detecting');
      setActiveTab('sensor');
    }

    return () => {
      if (timer) clearTimeout(timer);
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (tiltFrameRef.current) {
        cancelAnimationFrame(tiltFrameRef.current);
        tiltFrameRef.current = null;
      }
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [isOpen, fetchLocation, handleOrientation]);

  // حساب أقصر مسار للدوران لتجنب الدوران المفاجئ 360 درجة عند تجاوز النقطة صفر
  const getShortestRotation = (current: number, target: number): number => {
    let diff = (target - current) % 360;
    if (diff < -180) diff += 360;
    if (diff > 180) diff -= 360;
    return current + diff;
  };

  // طرح اتجاه البوصلة من زاوية القبلة الجغرافية المحسوبة بدائرة كبرى: (qiblaDirection - CompassHeading)
  // لضمان تطابق رأس الهاتف مع اتجاه الكعبة الفعلي، مع تحريك الشوكة فقط على قرص بوصلة ثابت
  const relativeQiblaBearing = qiblaDirection !== null
    ? normalizeAngle360(qiblaDirection - rawHeading)
    : 0;
  const signedQiblaDelta = qiblaDirection !== null
    ? shortestAngleDiff(rawHeading, qiblaDirection)
    : 0;

  const needleRotationRef = useRef<number>(0);

  const needleRotation = getShortestRotation(needleRotationRef.current, relativeQiblaBearing);

  useEffect(() => {
    needleRotationRef.current = needleRotation;
  }, [needleRotation]);

  const qiblaCardinal = qiblaDirection !== null ? getDirectionNameArabic(qiblaDirection) : '';
  const headingCardinal = getDirectionNameArabic(rawHeading);

  const cardinalDirections = [
    { label: 'الشمال', short: 'ش', deg: 0 },
    { label: 'الشرق', short: 'ق', deg: 90 },
    { label: 'الجنوب', short: 'ج', deg: 180 },
    { label: 'الغرب', short: 'غ', deg: 270 },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          key="qibla-modal-backdrop"
          initial={{ opacity: 0 }} 
          animate={{ opacity: 1 }} 
          exit={{ opacity: 0 }}
          className="modal-backdrop flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto" 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div 
            key="qibla-modal-container"
            initial={{ scale: 0.92, y: 20 }} 
            animate={{ scale: 1, y: 0 }} 
            exit={{ scale: 0.92, y: 20 }}
            className="bg-white w-full max-w-md rounded-[2.5rem] p-5 sm:p-6 shadow-2xl flex flex-col items-center border border-slate-100 relative overflow-hidden my-auto max-h-[94vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* هالة نجاح توجيه القبلة */}
            <div className={`absolute top-0 left-0 w-full h-2 rounded-t-[2.5rem] transition-all duration-500 pointer-events-none ${isAligned ? 'bg-emerald-500 shadow-[0_4px_20px_rgba(16,185,129,0.6)]' : 'bg-transparent'}`}></div>
            
            {/* Header / الترويسة */}
            <div className="w-full flex justify-between items-center mb-3 relative z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[var(--color-gold)] flex items-center justify-center border border-amber-200/60 shadow-sm">
                  <Compass size={22} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900 tracking-tight">اتجاه القبلة والبوصلة</h2>
                  {qiblaDirection !== null && (
                    <p className="text-xs text-slate-500 font-bold tabular-nums">
                      زاويتك: <span className="text-[var(--color-primary)] font-black">{Math.round(qiblaDirection)}°</span> ({qiblaCardinal})
                      {distanceToMakkah && <span className="text-[10px] text-slate-400 font-normal mr-1">({distanceToMakkah.toLocaleString('ar-SA')} كم للمكة)</span>}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label="إغلاق بوصلة القبلة"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-slate-100 text-slate-500 hover:bg-slate-200 rounded-2xl transition-all"
              >
                <X size={18} />
              </button>
            </div>

            {/* Mode Switcher Tabs (البوصلة المباشرة vs الخيار الثاني للموقع والمدينة) */}
            <div className="w-full bg-slate-100 p-1 rounded-2xl flex mb-4 border border-slate-200/60">
              <button
                onClick={() => {
                  if (sensorStatus === 'unsupported' || sensorStatus === 'denied') {
                    setSensorAlertMessage("هذا الجهاز لا يدعم مستشعر البوصلة المغناطيسية المباشرة. يمكنك استخدام الخيار الثاني تحديد القبلة عبر الموقع والمدينة.");
                    return;
                  }
                  setSensorAlertMessage(null);
                  setActiveTab('sensor');
                }}
                className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'sensor' 
                    ? 'bg-white text-slate-900 shadow-md border border-slate-200/80' 
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Smartphone size={15} className={activeTab === 'sensor' ? 'text-[var(--color-primary)]' : ''} />
                <span>البوصلة المباشرة</span>
              </button>

              <button
                onClick={() => {
                  setSensorAlertMessage(null);
                  setActiveTab('location');
                }}
                className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'location' 
                    ? 'bg-white text-slate-900 shadow-md border border-slate-200/80' 
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <MapPin size={15} className={activeTab === 'location' ? 'text-amber-500' : ''} />
                <span>الخيار الثاني (الموقع)</span>
              </button>
            </div>

            {sensorAlertMessage && (
              <div className="w-full mb-3 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-start justify-between gap-2 text-right">
                <div className="flex items-start gap-2">
                  <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{sensorAlertMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSensorAlertMessage(null)}
                  className="p-1 text-amber-700 hover:bg-amber-100 rounded-lg shrink-0"
                  aria-label="إغلاق التنبيه"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* MAIN CONTENT TAB 1: Live Hardware Sensor Compass (المستشعر المباشر) */}
            {activeTab === 'sensor' && (
              <div className="w-full flex flex-col items-center">
                {/* تنبيه خفيف وجميل عند دعم مستشعر البوصلة في الجهاز */}
                {sensorStatus === 'available' && (
                  <div className="w-full bg-emerald-50/90 border border-emerald-200/80 rounded-2xl p-2.5 mb-3 text-right flex items-center gap-2.5 shadow-sm">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <Smartphone size={18} />
                    </div>
                    <div className="flex-1">
                      <p className="font-black text-xs text-emerald-950">
                        مستشعر البوصلة المباشر نشط
                      </p>
                      <p className="text-[11px] text-emerald-800 leading-tight mt-0.5">
                        يتم تحديد الاتجاه تلقائياً عبر المستشعر الحساس عند تدوير الهاتف وعلى سطح مستوٍ.
                      </p>
                    </div>
                  </div>
                )}



                {/* حالة المستشعر غير متوفر أو مرفوض - تنبيه وشرح الخيار الثاني */}
                {(sensorStatus === 'unsupported' || sensorStatus === 'denied') && (
                  <div className="w-full bg-amber-50 border border-amber-200/90 rounded-2xl p-4 mb-4 text-right shadow-sm">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle size={20} className="text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="font-black text-xs text-amber-950 mb-1">
                          تنويه: هذا الجهاز لا يدعم مستشعر البوصلة المباشر
                        </h4>
                        <p className="text-xs text-amber-800 leading-relaxed">
                          يبدو أن هذا الجهاز أو المتصفح لا يحتوي على مستشعر بوصلة مغناطيسية حية. يرجى استخدام <strong>الخيار الثاني (تحديد القبلة عبر الموقع والمدينة)</strong> لحساب الاتجاه والزاوية بدقة عالية.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setActiveTab('location')}
                      className="mt-3 w-full py-2.5 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 shadow-md"
                    >
                      <MapPin size={15} />
                      <span>الانتقال للخيار الثاني (الموقع والمدينة)</span>
                    </button>
                  </div>
                )}

                {/* حالة البحث عن المستشعر */}
                {sensorStatus === 'detecting' && (
                  <div className="h-[280px] flex flex-col items-center justify-center gap-4">
                    <div className="relative">
                      <div className="w-20 h-20 border-4 border-slate-100 rounded-full"></div>
                      <div className="absolute inset-0 w-20 h-20 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
                      <Smartphone className="absolute inset-0 m-auto text-amber-600 animate-pulse" size={24} />
                    </div>
                    <p className="text-xs font-bold text-slate-700">جاري الاتصال بمستشعر الجهاز الحساس...</p>
                  </div>
                )}

                {/* حالة المستشعر يعمل بنجاح (Sensors Active) */}
                {sensorStatus === 'available' && (
                  <>
                    {/* ميزان استواء السطح (Surface Level Bubble Indicator) */}
                    <div className={`w-full p-2 rounded-xl mb-2 flex items-center justify-between text-[11px] font-bold border transition-colors ${
                      tilt.isLevel 
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}>
                      <div className="flex items-center gap-2">
                        <Gauge size={15} className={tilt.isLevel ? 'text-emerald-600' : 'text-amber-600'} />
                        <span>
                          {tilt.isLevel 
                            ? 'الهاتف على سطح مستوٍ تماماً (دقة عالية)' 
                            : 'ضع الهاتف أفقياً على سطح مستوٍ لدقة البوصلة'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] bg-white/80 px-2 py-0.5 rounded-md border border-slate-200">
                        <span>الإمالة: {Math.round(Math.max(Math.abs(tilt.pitch), Math.abs(tilt.roll)))}°</span>
                      </div>
                    </div>

                    {/* شريط اتجاه القبلة الجغرافي الصريح والواضح للموقع */}
                    <div className="w-full p-2.5 rounded-2xl mb-2 flex items-center justify-between text-xs font-bold bg-amber-500/10 border border-amber-500/30 text-slate-800 shadow-2xs">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black shrink-0 shadow-sm">
                          <Compass size={18} />
                        </div>
                        <div className="flex flex-col text-right">
                          <span className="text-[10px] text-slate-500 font-bold">القبلة من موقعك ({currentLocationName}):</span>
                          <span className="text-xs font-black text-amber-900">
                            اتجاه {qiblaCardinal} ({qiblaDirection !== null ? Math.round(qiblaDirection) : '--'}°)
                          </span>
                        </div>
                      </div>
                      {distanceToMakkah && (
                        <span className="text-[10px] font-extrabold text-amber-800 bg-white/90 px-2.5 py-1 rounded-xl border border-amber-200/80 shadow-2xs">
                          {distanceToMakkah.toLocaleString('ar-SA')} كم
                        </span>
                      )}
                    </div>

                    {/* شريط الدقة والجغرافيا المباشرة */}
                    <div className={`w-full p-2 rounded-xl mb-2 flex items-center justify-between text-[11px] font-bold border transition-all ${
                      isAligned
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-900 shadow-sm'
                        : 'bg-slate-50 border-slate-200/80 text-slate-700'
                    }`}>
                      <div className="flex items-center gap-2">
                        <Sparkles size={15} className={isAligned ? 'text-emerald-600 animate-pulse' : 'text-amber-600'} />
                        <span>
                          {isAligned
                            ? 'أنت باتجاه القبلة الصحيح تماماً 🎯'
                            : 'توجيه جغرافي حقيقي مباشر ومستقر'}
                        </span>
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-white border border-slate-200 shadow-2xs">
                        {isAligned ? 'متطابق' : 'نشط'}
                      </span>
                    </div>

                    {/* قرص البوصلة الاحترافي المصمم بزخرفة فلكية واتجاهات الشرق والغرب */}
                    <div
                      dir="ltr"
                      className="relative w-76 h-76 flex items-center justify-center my-3 select-none touch-none"
                    >
                      {/* هالة توهج ناعمة عند التطابق التام مع القبلة */}
                      <AnimatePresence>
                        {isAligned && (
                          <motion.div
                            key="qibla-aligned-glow"
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: [1, 1.07, 1], opacity: [0.35, 0.65, 0.35] }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                            className="absolute inset-1 rounded-full bg-gradient-to-tr from-emerald-500 via-teal-400 to-amber-300 blur-xl opacity-50 pointer-events-none"
                          />
                        )}
                      </AnimatePresence>

                      {/* الإطار الخارجي الملكي ذو الحلقات المذهّبة */}
                      <div
                        className={`absolute inset-1 rounded-full border-[5px] bg-gradient-to-b from-[#062b22] via-[#031b15] to-[#020f0c] shadow-[0_18px_40px_rgba(2,24,18,0.45)] transition-all duration-500 ${
                          isAligned
                            ? 'border-emerald-400 ring-8 ring-emerald-500/25 shadow-[0_0_40px_rgba(16,185,129,0.45)]'
                            : 'border-[#d4af37]/90 ring-4 ring-amber-500/10'
                        }`}
                      >
                        <div className="absolute inset-1.5 rounded-full border border-[#f3d98b]/30"></div>
                        <div className="absolute inset-3.5 rounded-full border border-[#d4af37]/15"></div>
                      </div>

                      {/* مؤشر رأس الهاتف الثابت في القمة (للمحاذاة مع الشوكة) */}
                      <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center pointer-events-none">
                        <div
                          className={`px-2.5 py-0.5 rounded-full text-[9px] font-black shadow-md border mb-0.5 whitespace-nowrap transition-colors duration-300 ${
                            isAligned
                              ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                              : 'bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 border-amber-100'
                          }`}
                        >
                          رأس الهاتف
                        </div>
                        <div
                          className={`w-0 h-0 border-l-[7px] border-r-[7px] border-t-[10px] border-l-transparent border-r-transparent transition-colors duration-300 ${
                            isAligned
                              ? 'border-t-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                              : 'border-t-amber-400'
                          }`}
                        />
                      </div>

                      {/* قرص الدرجات والاتجاهات الأربعة الثابت — الشوكة فقط تتحرك */}
                      <div className="absolute inset-2 flex items-center justify-center pointer-events-none">
                        {/* حلقة التدرج الدقيقة (72 شرطة كل 5 درجات) */}
                        <div className="absolute inset-2 pointer-events-none">
                          {[...Array(72)].map((_, i) => {
                            const isCardinal = i % 18 === 0;
                            const isMajor = i % 9 === 0;
                            const isMid = i % 3 === 0;
                            return (
                              <div
                                key={`compass-tick-${i}`}
                                className="absolute w-full h-full flex justify-center"
                                style={{ rotate: `${i * 5}deg` }}
                              >
                                <div
                                  className={
                                    isCardinal
                                      ? 'w-[2px] h-3.5 bg-amber-300 rounded-full'
                                      : isMajor
                                        ? 'w-[1.5px] h-3 bg-amber-400/75 rounded-full'
                                        : isMid
                                          ? 'w-[1px] h-2 bg-amber-300/45'
                                          : 'w-[1px] h-1.5 bg-amber-200/20'
                                  }
                                />
                              </div>
                            );
                          })}
                        </div>

                        {/* الوجه الداخلي مع النجمة الثمانية الإسلامية وخطوط المحاور */}
                        <div className="relative w-56 h-56 rounded-full bg-radial from-[#073428] via-[#042119] to-[#02120e] shadow-[inset_0_6px_18px_rgba(0,0,0,0.75)] border border-[#d4af37]/25 flex items-center justify-center overflow-hidden">
                          <svg
                            className="absolute inset-0 w-full h-full text-amber-400/20 pointer-events-none"
                            viewBox="0 0 200 200"
                          >
                            <circle cx="100" cy="100" r="88" fill="none" stroke="currentColor" strokeWidth="0.6" strokeDasharray="2 3" />
                            <circle cx="100" cy="100" r="64" fill="none" stroke="currentColor" strokeWidth="0.6" />
                            <circle cx="100" cy="100" r="36" fill="none" stroke="currentColor" strokeWidth="0.5" strokeDasharray="3 3" />
                            {/* خطوط المحاور: شمال-جنوب و شرق-غرب */}
                            <line x1="100" y1="16" x2="100" y2="184" stroke="currentColor" strokeWidth="0.7" />
                            <line x1="16" y1="100" x2="184" y2="100" stroke="currentColor" strokeWidth="0.7" />
                            {/* النجمة الإسلامية الثمانية (ربع الحزب) */}
                            <rect x="46" y="46" width="108" height="108" rx="4" fill="none" stroke="currentColor" strokeWidth="0.75" />
                            <rect x="46" y="46" width="108" height="108" rx="4" fill="none" stroke="currentColor" strokeWidth="0.75" transform="rotate(45 100 100)" />
                          </svg>

                          {/* الاتجاهات الجغرافية الأساسية داخل القرص (الشمال، الشرق، الجنوب، الغرب) */}
                          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 flex flex-col items-center">
                            <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-300/40 text-[11px] font-black text-amber-300 leading-none shadow-xs">
                              الشمال
                            </span>
                            <span className="text-[8px] font-bold text-amber-200/60 tabular-nums mt-0.5">0°</span>
                          </div>

                          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex flex-col items-center">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-950/80 border border-amber-400/35 text-[11px] font-black text-amber-200 leading-none shadow-xs">
                              الشرق
                            </span>
                            <span className="text-[8px] font-bold text-amber-200/60 tabular-nums mt-0.5">90°</span>
                          </div>

                          <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex flex-col items-center">
                            <span className="text-[8px] font-bold text-amber-200/50 tabular-nums mb-0.5">180°</span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-950/80 border border-amber-400/25 text-[11px] font-black text-slate-200 leading-none shadow-xs">
                              الجنوب
                            </span>
                          </div>

                          <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex flex-col items-center">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-950/80 border border-amber-400/35 text-[11px] font-black text-amber-200 leading-none shadow-xs">
                              الغرب
                            </span>
                            <span className="text-[8px] font-bold text-amber-200/60 tabular-nums mt-0.5">270°</span>
                          </div>

                          {/* الاتجاهات الفرعية الخفيفة لإكتمال شكل الوردة */}
                          <span className="absolute top-10 right-10 text-[8px] font-bold text-amber-300/40">ش.ق</span>
                          <span className="absolute bottom-10 right-10 text-[8px] font-bold text-amber-300/40">ج.ق</span>
                          <span className="absolute bottom-10 left-10 text-[8px] font-bold text-amber-300/40">ج.غ</span>
                          <span className="absolute top-10 left-10 text-[8px] font-bold text-amber-300/40">ش.غ</span>
                        </div>

                        {/* الشوكة الدوارة للقبلة فقط: (qiblaDirection - CompassHeading) */}
                        {qiblaDirection !== null && (
                          <motion.div
                            className="absolute inset-0 flex items-center justify-center pointer-events-none z-20"
                            animate={{ rotate: needleRotation }}
                            transition={{ type: 'tween', duration: 0.16, ease: 'easeOut' }}
                          >
                            <div className="relative w-full h-full flex flex-col items-center justify-between py-3">
                              {/* رأس الشوكة: أيقونة الكعبة المشرفة + سهم التوجيه المذهّب */}
                              <div className="flex flex-col items-center">
                                <motion.div
                                  animate={isAligned ? { scale: [1, 1.12, 1] } : {}}
                                  transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                                  className={`w-11 h-11 rounded-full shadow-2xl border-2 flex items-center justify-center transition-all duration-300 ${
                                    isAligned
                                      ? 'bg-gradient-to-br from-emerald-400 to-teal-600 border-emerald-100 shadow-emerald-500/60 ring-4 ring-emerald-400/40'
                                      : 'bg-gradient-to-br from-slate-900 via-amber-950 to-slate-950 border-amber-400 shadow-amber-500/35'
                                  }`}
                                >
                                  <svg width="24" height="24" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <circle cx="20" cy="20" r="18" fill="none" stroke={isAligned ? '#A7F3D0' : '#FBBF24'} strokeWidth="0.75" strokeDasharray="2,2" />
                                    <path d="M20 10 L10 14 L10 27 L20 23 Z" fill="#18181B" stroke="#FBBF24" strokeWidth="0.6" />
                                    <path d="M20 10 L30 14 L30 27 L20 23 Z" fill="#27272A" stroke="#FBBF24" strokeWidth="0.6" />
                                    <path d="M20 10 L30 14 L20 18 L10 14 Z" fill="#3F3F46" stroke="#FBBF24" strokeWidth="0.6" />
                                    <path d="M10 18.5 L20 14.5 L30 18.5" fill="none" stroke="#FBBF24" strokeWidth="1.5" />
                                    <path d="M13.5 19 L17 17.5 L17 23.5 L13.5 25 Z" fill="#FBBF24" stroke="#D97706" strokeWidth="0.5" />
                                  </svg>
                                </motion.div>
                                {/* جسم الإبرة المذهّب المدبب نحو المركز */}
                                <svg width="16" height="86" viewBox="0 0 16 86" className="-mt-1 drop-shadow-[0_4px_8px_rgba(0,0,0,0.65)]">
                                  <polygon
                                    points="8,0 14,86 8,78 2,86"
                                    fill={isAligned ? '#34D399' : '#FBBF24'}
                                  />
                                  <polygon
                                    points="8,0 14,86 8,78"
                                    fill={isAligned ? '#10B981' : '#D97706'}
                                  />
                                </svg>
                              </div>

                              {/* ذيل الموازنة الخلفي للشوكة */}
                              <div className="flex flex-col items-center pb-5">
                                <div className="w-1.5 h-16 rounded-full bg-gradient-to-b from-amber-500/60 via-slate-500/40 to-transparent" />
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </div>

                      {/* خط المحاذاة البصري الثابت نحو رأس الهاتف */}
                      <div
                        className={`absolute top-5 left-1/2 -translate-x-1/2 w-[2px] h-24 z-10 pointer-events-none transition-colors duration-300 ${
                          isAligned ? 'bg-gradient-to-b from-emerald-400/80 to-transparent' : 'bg-gradient-to-b from-amber-400/40 to-transparent'
                        }`}
                      />

                      {/* المحور المركزي المذهّب */}
                      <div
                        className={`relative w-7 h-7 rounded-full shadow-lg z-30 flex items-center justify-center border-2 transition-colors ${
                          isAligned
                            ? 'bg-gradient-to-br from-emerald-300 via-emerald-500 to-teal-700 border-emerald-100'
                            : 'bg-gradient-to-br from-amber-200 via-amber-400 to-amber-700 border-amber-100'
                        }`}
                      >
                        <div className="w-2.5 h-2.5 bg-slate-950 rounded-full border border-amber-300/60"></div>
                      </div>
                    </div>

                    {/* شريط قراءة زاوية رأس الهاتف وزاوية القبلة بشكل منفصل وواضح أسفل البوصلة */}
                    <div className="w-full grid grid-cols-2 gap-2 mb-2">
                      <div className="bg-slate-900 text-amber-300 rounded-2xl px-3 py-2 border border-amber-500/30 flex items-center justify-between shadow-xs">
                        <span className="text-[10px] font-bold text-slate-300">رأس الهاتف</span>
                        <span className="text-xs font-black tabular-nums">
                          {Math.round(rawHeading)}° ({headingCardinal})
                        </span>
                      </div>
                      <div className={`rounded-2xl px-3 py-2 border flex items-center justify-between shadow-xs ${
                        isAligned
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-400/50'
                          : 'bg-amber-50 text-amber-950 border-amber-300/80'
                      }`}>
                        <span className={`text-[10px] font-bold ${isAligned ? 'text-emerald-200' : 'text-amber-800'}`}>اتجاه القبلة</span>
                        <span className="text-xs font-black tabular-nums">
                          {qiblaDirection !== null ? `${Math.round(qiblaDirection)}°` : '--'} ({qiblaCardinal || '--'})
                        </span>
                      </div>
                    </div>

                    {/* شريط الجهات الأربع لمعرفة اتجاه رأس الهاتف الحالي وموقع القبلة */}
                    <div className="w-full grid grid-cols-4 gap-1.5 mt-0.5 mb-1">
                      {cardinalDirections.map((dir) => {
                        const isFacing = Math.abs(shortestAngleDiff(rawHeading, dir.deg)) <= 45;
                        const hasQibla = qiblaDirection !== null && Math.abs(shortestAngleDiff(qiblaDirection, dir.deg)) <= 45;
                        return (
                          <div
                            key={dir.short}
                            className={`rounded-xl px-2 py-1.5 text-center border transition-all ${
                              isFacing
                                ? 'bg-slate-900 text-amber-300 border-amber-400 shadow-sm'
                                : hasQibla
                                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                                  : 'bg-slate-50 text-slate-500 border-slate-200/80'
                            }`}
                          >
                            <div className="text-[11px] font-black leading-tight">{dir.label}</div>
                            <div className="text-[9px] font-bold opacity-85 tabular-nums">
                              {dir.deg}° {hasQibla ? '· القبلة' : isFacing ? '· أمامك' : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* بطاقة الحالة والنتيجة والتوجيه الدقيق */}
                    <div className="w-full mt-2">
                      <div className={`p-3.5 rounded-2xl border transition-all duration-500 shadow-sm ${
                        isAligned 
                          ? 'bg-gradient-to-r from-emerald-950 to-emerald-900 border-amber-500/60 text-white' 
                          : 'bg-slate-50 border-slate-200/80'
                      }`}>
                        <div className="flex items-center gap-3">
                          <div className={`p-2.5 rounded-xl flex items-center justify-center shrink-0 ${
                            isAligned ? 'bg-amber-400 text-emerald-950 shadow-md' : 'bg-slate-800 text-slate-100'
                          }`}>
                            {isAligned ? <CheckCircle2 size={20} className="stroke-[2.5]" /> : <Navigation size={20} className="rotate-45" />}
                          </div>
                          <div className="flex-1">
                            <h4 className={`font-black text-sm ${isAligned ? 'text-amber-400' : 'text-slate-900'}`}>
                              {isAligned
                                ? 'رأس الهاتف متجه نحو القبلة تماماً!'
                                : qiblaDirection !== null
                                  ? signedQiblaDelta > 0
                                    ? `أدر رأس الهاتف لليمين بمقدار ${Math.round(Math.abs(signedQiblaDelta))}°`
                                    : `أدر رأس الهاتف لليسار بمقدار ${Math.round(Math.abs(signedQiblaDelta))}°`
                                  : 'وجّه رأس الهاتف نحو إبرة الكعبة'}
                            </h4>
                            <p className={`text-xs leading-relaxed ${isAligned ? 'text-emerald-100 font-medium' : 'text-slate-500'}`}>
                              {isAligned 
                                ? 'أنت الآن باتجاه الكعبة المشرفة تماماً برأس الهاتف. تقبل الله طاعتكم.' 
                                : `اتجاهك الآن: ${headingCardinal} (${Math.round(rawHeading)}°) — والقبلة نحو ${qiblaCardinal} (${qiblaDirection !== null ? Math.round(qiblaDirection) : '--'}°).`}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* MAIN CONTENT TAB 2: Location & GPS Fallback Mode (الخيار الثاني عبر الموقع والمدينة) */}
            {activeTab === 'location' && (
              <div className="w-full flex flex-col items-center">
                {/* شريط معلومات موقع المدينة المعين حالياً */}
                <div className="w-full bg-slate-50 rounded-2xl p-2.5 border border-slate-200/70 mb-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 overflow-hidden">
                    <MapPin size={16} className={isUsingGPS ? 'text-emerald-600 shrink-0' : 'text-amber-500 shrink-0'} />
                    <div className="truncate">
                      <p className="font-bold text-slate-800 truncate leading-snug">{currentLocationName}</p>
                      {currentCoords && (
                        <p className="text-[10px] text-slate-400 font-medium">
                          خط العرض: {currentCoords.lat.toFixed(2)}° | الطول: {currentCoords.lon.toFixed(2)}°
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button 
                      onClick={() => setShowCitySelector(!showCitySelector)}
                      className="px-2 py-1 bg-white border border-slate-200 rounded-xl text-slate-700 font-bold text-[11px] hover:bg-slate-100 flex items-center gap-1 shadow-sm"
                    >
                      <Globe size={12} className="text-amber-600" />
                      <span>تغيير المدينة</span>
                      <ChevronDown size={12} />
                    </button>
                  </div>
                </div>

                {/* قائمة اختيار المدينة المباشرة */}
                <AnimatePresence>
                  {showCitySelector && (
                    <motion.div 
                      key="qibla-city-selector"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="w-full bg-slate-900 text-white rounded-2xl p-4 mb-3 shadow-xl border border-slate-800 overflow-hidden"
                    >
                      <div className="flex justify-between items-center mb-2.5">
                        <span className="font-bold text-xs text-amber-400 flex items-center gap-1.5">
                          <Globe size={14} /> اختر مدينتك للحساب الدقيق:
                        </span>
                        <button onClick={() => setShowCitySelector(false)} className="text-slate-400 hover:text-white p-1">
                          <X size={14} />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1 custom-scrollbar">
                        {POPULAR_CITIES.map((city, idx) => (
                          <button
                            key={`qibla-city-${city.name}-${idx}`}
                            onClick={() => {
                              updateLocationData(city.lat, city.lon, city.name, false);
                              setShowCitySelector(false);
                            }}
                            className="text-right text-xs p-2 rounded-xl bg-slate-800/90 hover:bg-amber-500 hover:text-slate-950 font-bold transition-colors truncate border border-slate-700/50"
                          >
                            {city.name}
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* تنبيه واضح أن هذا هو الخيار الثاني البديل */}
                <div className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 mb-4 text-right">
                  <div className="flex items-start gap-2.5">
                    <Info size={18} className="text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="font-black text-xs text-slate-900">
                        الخيار الثاني: تحديد اتجاه القبلة عبر الموقع والمدينة
                      </h4>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        يتم حساب الزاوية الجغرافية الدقيقة بالكيلومترات والدرجات بالنسبة للشمال الحقيقي لموقعك.
                      </p>
                    </div>
                  </div>
                </div>

                {/* بطاقة نتيجة زاوية القبلة والمسافة */}
                <div className="w-full bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-950 text-white rounded-3xl p-5 mb-4 shadow-xl border border-amber-500/30 relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-32 h-32 bg-amber-500/10 rounded-full blur-2xl pointer-events-none"></div>

                  <div className="flex justify-between items-center mb-4 pb-3 border-b border-white/10">
                    <div>
                      <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider block">زاوية القبلة بالنسبة للشمال الحقيقي</span>
                      <p className="text-2xl font-black text-white mt-0.5">
                        {qiblaDirection !== null ? Math.round(qiblaDirection) : 0}°
                        <span className="text-sm font-bold text-amber-300 mr-2">({qiblaCardinal})</span>
                      </p>
                    </div>
                    {distanceToMakkah && (
                      <div className="text-left bg-white/10 px-3 py-1.5 rounded-2xl border border-white/10">
                        <span className="text-[9px] text-slate-300 block font-medium">المسافة للكعبة</span>
                        <span className="text-xs font-black text-amber-400">{distanceToMakkah.toLocaleString('ar-SA')} كم</span>
                      </div>
                    )}
                  </div>

                  {/* رسم توضيحي احترافي لمؤشر القبلة مع الجهات الأربع (الشمال، الشرق، الجنوب، الغرب) */}
                  <div dir="ltr" className="relative w-56 h-56 mx-auto flex items-center justify-center my-2 select-none">
                    <div className="absolute inset-0 rounded-full border-2 border-[#d4af37]/50 bg-gradient-to-b from-[#062b22]/80 to-[#02120e]/90 shadow-inner flex items-center justify-center">
                      <svg className="absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] text-amber-400/20 pointer-events-none" viewBox="0 0 100 100">
                        <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeWidth="0.6" strokeDasharray="2 2" />
                        <line x1="50" y1="8" x2="50" y2="92" stroke="currentColor" strokeWidth="0.5" />
                        <line x1="8" y1="50" x2="92" y2="50" stroke="currentColor" strokeWidth="0.5" />
                        <rect x="24" y="24" width="52" height="52" fill="none" stroke="currentColor" strokeWidth="0.5" />
                        <rect x="24" y="24" width="52" height="52" fill="none" stroke="currentColor" strokeWidth="0.5" transform="rotate(45 50 50)" />
                      </svg>
                      <span className="absolute top-2 font-black text-amber-300 text-[11px] px-1.5 py-0.5 rounded bg-slate-950/70 border border-amber-400/30">الشمال</span>
                      <span className="absolute bottom-2 font-bold text-slate-200 text-[10px] px-1.5 py-0.5 rounded bg-slate-950/60">الجنوب</span>
                      <span className="absolute right-2 font-bold text-amber-200 text-[10px] px-1.5 py-0.5 rounded bg-slate-950/60">الشرق</span>
                      <span className="absolute left-2 font-bold text-amber-200 text-[10px] px-1.5 py-0.5 rounded bg-slate-950/60">الغرب</span>
                    </div>

                    {/* خط اتجاه الشمال الحقيقي */}
                    <div className="absolute top-8 w-[2px] h-14 bg-gradient-to-b from-rose-400 to-transparent rounded-full" />

                    {/* إبرة القبلة المحسوبة */}
                    {qiblaDirection !== null && (
                      <div 
                        className="absolute w-full h-full flex flex-col items-center justify-start pointer-events-none p-3"
                        style={{ transform: `rotate(${qiblaDirection}deg)` }}
                      >
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 flex items-center justify-center shadow-lg font-bold text-xs border border-amber-100">
                            🕋
                          </div>
                          <div className="w-1 h-16 bg-gradient-to-b from-amber-400 to-transparent rounded-full mt-0.5"></div>
                        </div>
                      </div>
                    )}

                    <div className="w-4 h-4 bg-gradient-to-br from-amber-300 to-amber-500 rounded-full shadow-md z-10 border-2 border-slate-950"></div>
                  </div>

                  <p className="text-center text-[11px] text-slate-300 font-medium mt-2 tabular-nums">
                    قم بتوجيه أعلى هاتفك نحو اتجاه <strong className="text-amber-400 font-bold">{qiblaCardinal} ({qiblaDirection !== null ? Math.round(qiblaDirection) : 0}°)</strong> بالنسبة لجهة الشمال في منطقتك.
                  </p>
                </div>

                {/* أزرار تحديث الموقع والـ GPS */}
                <div className="w-full space-y-2">
                  {locationError && (
                    <div className="p-3 bg-red-50 text-red-700 rounded-2xl border border-red-200 text-xs font-medium flex items-center gap-2">
                      <AlertCircle size={16} className="shrink-0 text-red-500" />
                      <span>{locationError}</span>
                    </div>
                  )}

                  <button
                    onClick={() => fetchLocation(true)}
                    disabled={isRequestingGPS}
                    className="w-full py-3 px-4 bg-[var(--color-primary)] text-white font-bold text-xs rounded-2xl shadow-md hover:bg-[var(--color-primary-dark)] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isRequestingGPS ? (
                      <>
                        <RefreshCw size={16} className="animate-spin" />
                        <span>جاري تحديد موقع الـ GPS...</span>
                      </>
                    ) : (
                      <>
                        <Crosshair size={16} />
                        <span>تحديد الموقع عبر الـ GPS المباشر</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => setShowCitySelector(true)}
                    className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl transition-all flex items-center justify-center gap-2"
                  >
                    <Globe size={16} className="text-amber-600" />
                    <span>اختر مدينتك من القائمة المباشرة</span>
                  </button>
                </div>
              </div>
            )}

            {/* معايرة البوصلة والمعلومات المساعدة */}
            <div className="w-full mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <button 
                onClick={() => setShowCalibrationGuide(!showCalibrationGuide)} 
                className="text-amber-600 font-bold hover:underline flex items-center gap-1"
              >
                <RotateCcw size={12} />
                <span>كيفية معايرة البوصلة؟</span>
              </button>
              <span>دقة الحساب: الدائرة الكبرى (Great Circle)</span>
            </div>

            {/* دليل المعايرة عند الضغط */}
            <AnimatePresence>
              {showCalibrationGuide && (
                <motion.div 
                  key="qibla-calibration-guide"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="w-full bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-3 mt-2 text-xs leading-relaxed"
                >
                  <p className="font-bold mb-1">طريقة معايرة المستشعر:</p>
                  <p>
                    لزيادة دقة البوصلة ومنع التشويش المغناطيسي، امسك هاتفك وحركه في الهواء ببطء على شكل رقم ثمانية باللغة الإنجليزية <strong>(8)</strong> لعدة مرات بعيداً عن الأجهزة الكهربائية والمعادن.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
