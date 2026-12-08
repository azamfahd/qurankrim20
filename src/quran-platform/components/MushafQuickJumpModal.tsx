import React, { useState, useMemo } from 'react';
import { X, BookOpen, Hash, Layers, Compass, Search, ArrowLeft } from 'lucide-react';
import { useQuranContext } from '../store/QuranContext';
import { SURAHS_STATIC_LIST, SURAH_START_PAGES, JUZ_START_PAGES, HIZB_START_PAGES } from '../data/surahsData';
import { getCleanSurahName, toArabicNumerals } from './AyahMarker';
import { ArabicNormalizer } from '../search/utils/ArabicNormalizer';

interface MushafQuickJumpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type JumpTab = 'page' | 'surah' | 'juz' | 'hizb';

export const MushafQuickJumpModal: React.FC<MushafQuickJumpModalProps> = ({ isOpen, onClose }) => {
  const { currentPage, currentSurah, openReaderAt, openReaderAtPage } = useQuranContext();
  const [activeTab, setActiveTab] = useState<JumpTab>('page');
  const [pageInput, setPageInput] = useState<string>(String(currentPage || 1));
  const [surahQuery, setSurahQuery] = useState<string>('');

  const filteredSurahs = useMemo(() => {
    const q = surahQuery.trim();
    if (!q) return SURAHS_STATIC_LIST;
    const normQ = ArabicNormalizer.smartNormalize(q);
    return SURAHS_STATIC_LIST.filter(
      (s) =>
        ArabicNormalizer.smartNormalize(s.name).includes(normQ) ||
        s.englishName.toLowerCase().includes(q.toLowerCase()) ||
        s.number.toString() === q
    );
  }, [surahQuery]);

  const hizbsList = useMemo(() => {
    return Array.from({ length: 60 }, (_, idx) => {
      const hizbNum = idx + 1;
      const juzNum = Math.ceil(hizbNum / 2);
      const isSecondHalf = hizbNum % 2 === 0;
      const approxPage = HIZB_START_PAGES[hizbNum - 1] || 1;
      return { hizbNum, juzNum, approxPage, isSecondHalf };
    });
  }, []);

  if (!isOpen) return null;

  const handleGoToInputPage = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.max(1, Math.min(604, parseInt(pageInput, 10) || 1));
    openReaderAtPage(num);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 text-right"
      dir="rtl"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-gray-100 dark:border-gray-800 bg-emerald-950 text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center font-bold">
              ۞
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base">الانتقال السريع في المصحف</h3>
              <p className="text-[11px] text-emerald-200/80">
                الصفحة الحالية {toArabicNumerals(currentPage)} من ٦٠٤
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            title="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        {/* 4 Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1.5 bg-gray-100 dark:bg-gray-800/80 border-b border-gray-200/70 dark:border-gray-800 shrink-0 text-xs font-bold">
          {[
            { id: 'page' as JumpTab, label: 'صفحة', icon: <Hash size={13} /> },
            { id: 'surah' as JumpTab, label: 'سورة', icon: <BookOpen size={13} /> },
            { id: 'juz' as JumpTab, label: 'جزء', icon: <Layers size={13} /> },
            { id: 'hizb' as JumpTab, label: 'حزب', icon: <Compass size={13} /> }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-white/70 dark:hover:bg-gray-700/60'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-4 overflow-y-auto flex-1 custom-scrollbar">
          {activeTab === 'page' && (
            <div className="space-y-4">
              <form onSubmit={handleGoToInputPage} className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={604}
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  placeholder="أدخل رقم الصفحة (1 - 604)"
                  className="flex-1 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3.5 py-2.5 text-sm font-bold text-center outline-none focus:border-emerald-500 text-gray-900 dark:text-white tabular-nums"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>انتقال</span>
                  <ArrowLeft size={14} />
                </button>
              </form>

              <div>
                <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-2">
                  الوصول السريع لبدايات الأجزاء والصفحات الرئيسية:
                </p>
                <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5">
                  {JUZ_START_PAGES.map((p, idx) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        openReaderAtPage(p);
                        onClose();
                      }}
                      className={`py-2 px-1 rounded-xl border text-center transition-colors cursor-pointer ${
                        currentPage === p
                          ? 'bg-emerald-600 text-white border-emerald-600 font-bold'
                          : 'bg-gray-50 dark:bg-gray-800/70 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-emerald-400'
                      }`}
                    >
                      <div className="text-xs font-black tabular-nums">{toArabicNumerals(p)}</div>
                      <div className="text-[9px] opacity-75">ج{toArabicNumerals(idx + 1)}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'surah' && (
            <div className="space-y-3">
              <div className="relative">
                <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={surahQuery}
                  onChange={(e) => setSurahQuery(e.target.value)}
                  placeholder="ابحث باسم السورة أو رقمها..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs outline-none focus:border-emerald-500 text-gray-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {filteredSurahs.map((s) => {
                  const startPage = SURAH_START_PAGES[s.number - 1] || 1;
                  const isCurrent = s.number === currentSurah;
                  return (
                    <button
                      key={s.number}
                      type="button"
                      onClick={() => {
                        openReaderAt(s.number, 1, startPage);
                        onClose();
                      }}
                      className={`p-2.5 rounded-xl border text-right flex items-center justify-between transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-emerald-600/15 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                          : 'bg-gray-50/70 dark:bg-gray-800/50 border-gray-200/70 dark:border-gray-700/70 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-emerald-800 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                          {s.number}
                        </span>
                        <div className="min-w-0">
                          <div className="font-quran font-bold text-base leading-none truncate">
                            سورة {getCleanSurahName(s.name)}
                          </div>
                          <div className="text-[10px] text-gray-400 mt-1">
                            {s.numberOfAyahs} آية • ص {toArabicNumerals(startPage)}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'juz' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {JUZ_START_PAGES.map((startPage, idx) => {
                const juzNum = idx + 1;
                return (
                  <button
                    key={juzNum}
                    type="button"
                    onClick={() => {
                      openReaderAtPage(startPage);
                      onClose();
                    }}
                    className="p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/60 hover:border-emerald-500 text-right flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-black text-gray-900 dark:text-white">
                        الجزء {toArabicNumerals(juzNum)}
                      </div>
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold mt-0.5">
                        صفحة {toArabicNumerals(startPage)}
                      </div>
                    </div>
                    <span className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center">
                      {juzNum}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'hizb' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {hizbsList.map((item) => (
                <button
                  key={item.hizbNum}
                  type="button"
                  onClick={() => {
                    openReaderAtPage(item.approxPage);
                    onClose();
                  }}
                  className="p-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/60 hover:border-amber-500 text-right flex items-center justify-between transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-black text-gray-900 dark:text-white">
                      الحزب {toArabicNumerals(item.hizbNum)}
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                      الجزء {toArabicNumerals(item.juzNum)} • ص {toArabicNumerals(item.approxPage)}
                    </div>
                  </div>
                  <span className="text-amber-600 dark:text-amber-400 text-base font-bold">۞</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
