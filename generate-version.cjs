const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function computeSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex').toLowerCase();
}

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

let pkg = { version: '1.1.42' };
try {
  pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf-8'));
} catch {}

const runNumber = parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
const releaseVersion = process.env.RELEASE_VERSION || pkg.version || '1.1.42';
const [major, minor, patch] = releaseVersion.split('.').map(n => parseInt(n || '0', 10));
const versionCode = (major * 10000) + (minor * 100) + (patch * 10) + runNumber;

// Preserve minimum compatible native shell versionCode across pure JS/UI OTA updates,
// while ensuring older APKs upgrade once to the v1+v2+v3 signed native shell (baseline 10596+).
const NATIVE_SHELL_BASELINE_CODE = 10596;
const envMinNative = parseInt(process.env.MIN_NATIVE_VERSION_CODE || '', 10);
const existingMinNative = Number(existingData.minNativeVersionCode);
const minNativeVersionCode = Number.isSafeInteger(envMinNative) && envMinNative > 0
  ? envMinNative
  : (Number.isSafeInteger(existingMinNative) && existingMinNative >= NATIVE_SHELL_BASELINE_CODE
      ? existingMinNative
      : versionCode);

const apkPath = path.join(publicDir, 'app-release.apk');
let sizeFormatted = existingData.sizeFormatted || '';
let apkSha256 = typeof existingData.apkSha256 === 'string' ? existingData.apkSha256 : undefined;
if (fs.existsSync(apkPath)) {
  const sizeBytes = fs.statSync(apkPath).size;
  sizeFormatted = `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB • تحميل وتثبيت مباشر`;
  apkSha256 = computeSha256(apkPath);
}

const otaZipPath = path.join(__dirname, 'ota-bundle.zip');
let otaSizeFormatted = existingData.otaSizeFormatted || 'حزمة OTA سريعة';
let otaSha256 = typeof existingData.otaSha256 === 'string' ? existingData.otaSha256 : undefined;
if (fs.existsSync(otaZipPath)) {
  const otaBytes = fs.statSync(otaZipPath).size;
  otaSizeFormatted = `${(otaBytes / (1024 * 1024)).toFixed(1)} MB • تحديث هوائي مباشر`;
  otaSha256 = computeSha256(otaZipPath);
}

const defaultApkUrl = "https://github.com/azamfahd/qurankrim20/releases/download/latest/app-release.apk";
const defaultOtaUrl = "https://qurankrim20.netlify.app/ota-bundle.zip";
const defaultOtaMirrorUrl = "https://github.com/azamfahd/qurankrim20/releases/download/latest/ota-bundle.zip";
const parsedTimestamp = Number(process.env.BUILD_TIMESTAMP);
const buildTimestamp = Number.isSafeInteger(parsedTimestamp) && parsedTimestamp > 0 ? parsedTimestamp : Date.now();

const versionData = {
  ...existingData,
  version: releaseVersion,
  sizeFormatted,
  otaSizeFormatted,
  ...(apkSha256 ? { apkSha256 } : {}),
  ...(otaSha256 ? { otaSha256 } : {}),
  versionCode,
  minNativeVersionCode,
  otaUrl: process.env.VITE_OTA_BUNDLE_URL || defaultOtaUrl,
  otaMirrorUrl: defaultOtaMirrorUrl,
  updateUrl: process.env.VITE_APK_DOWNLOAD_URL || defaultApkUrl,
  downloadUrl: process.env.VITE_APK_DOWNLOAD_URL || defaultApkUrl,
  primaryUrl: "https://qurankrim20.netlify.app/app-release.apk",
  mirrorUrl: "https://qurankrim20.netlify.app/app-release.apk",
  releaseNotes: "تحديث جديد يتضمن المزامنة الهوائية الفورية داخل التطبيق وتحسينات الأداء والبوصلة.",
  features: [
    "وصول التحديثات الجديدة تلقائياً داخل التطبيق عبر الحزمة الهوائية (OTA) بدون متصفح.",
    "لمستخدمي النسخ السابقة التي لم تدعم التحديث الهوائي بعد: حدّث APK مرة واحدة عبر GitHub لتفعيل التحديثات التلقائية."
  ],
  timestamp: buildTimestamp,
  apkUpdated: new Date(buildTimestamp).toISOString()
};

fs.writeFileSync(versionFile, JSON.stringify(versionData, null, 2));
console.log(`Generated public/version.json (v${versionData.version} - Code ${versionCode}, minNative ${minNativeVersionCode})`);
