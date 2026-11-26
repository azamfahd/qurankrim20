const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, 'public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

const versionFile = path.join(publicDir, 'version.json');
let existingData = {};
try {
  if (fs.existsSync(versionFile)) {
    existingData = JSON.parse(fs.readFileSync(versionFile, 'utf-8'));
  }
} catch {}

let pkg = { version: '1.1.1' };
try {
  pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf-8'));
} catch {}

const runNumber = parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
const releaseVersion = process.env.RELEASE_VERSION || pkg.version || '1.1.1';
const [major, minor, patch] = releaseVersion.split('.').map(n => parseInt(n || '0', 10));
const versionCode = (major * 10000) + (minor * 100) + (patch * 10) + runNumber;

const apkPath = path.join(publicDir, 'app-release.apk');
let sizeFormatted = existingData.sizeFormatted || '';
if (fs.existsSync(apkPath)) {
  const sizeBytes = fs.statSync(apkPath).size;
  sizeFormatted = `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB • تحميل وتثبيت مباشر`;
}

const versionData = {
  ...existingData,
  version: releaseVersion,
  sizeFormatted,
  versionCode: versionCode,
  updateUrl: process.env.VITE_APK_DOWNLOAD_URL || "https://github.com/azamfahd/qurankrim20/releases/download/latest/app-release.apk",
  downloadUrl: process.env.VITE_APK_DOWNLOAD_URL || "https://github.com/azamfahd/qurankrim20/releases/download/latest/app-release.apk",
  primaryUrl: "https://qurankrim20.netlify.app/app-release.apk",
  mirrorUrl: "https://qurankrim20.netlify.app/app-release.apk",
  releaseNotes: "إصلاح آلية اكتشاف تحديث Android. لمستخدمي النسخ السابقة: اختاروا تنزيل APK الكامل من GitHub وأكّدوا التثبيت في Android؛ تنزيل الملف وحده لا يثبت التحديث.",
  features: [
    "يقارن التطبيق رقم البناء المثبت فعليًا برقم بناء الإصدار المنشور.",
    "لمستخدمي النسخ السابقة: استخدموا تنزيل APK الكامل وأكّدوا التثبيت عبر Android؛ لا تختاروا التحديث الهوائي القديم على Android."
  ],
  timestamp: Date.now(),
  apkUpdated: new Date().toISOString()
};

fs.writeFileSync(versionFile, JSON.stringify(versionData, null, 2));
console.log(`Generated public/version.json (v${versionData.version} - Code ${versionCode})`);
