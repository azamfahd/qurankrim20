const fs = require('fs');
const path = require('path');

function configureAndroid() {
  const manifestPath = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  
  if (!fs.existsSync(manifestPath)) {
    console.log('AndroidManifest.xml not found at:', manifestPath);
    return;
  }

  let manifestContent = fs.readFileSync(manifestPath, 'utf8');

  // Permissions to inject
  const permissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_BACKGROUND_LOCATION',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.SCHEDULE_EXACT_ALARM',
    'android.permission.USE_EXACT_ALARM',
    'android.permission.RECEIVE_BOOT_COMPLETED',
    'android.permission.WAKE_LOCK',
    'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
    'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
    'android.permission.VIBRATE',
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.REQUEST_INSTALL_PACKAGES'
  ];

  // 1. Ensure tools namespace exists on <manifest>
  if (!manifestContent.includes('xmlns:tools=')) {
    manifestContent = manifestContent.replace(
      '<manifest',
      '<manifest xmlns:tools="http://schemas.android.com/tools"'
    );
  }

  // 2. Add permissions cleanly before <application
  const existingPermissions = manifestContent.match(/<uses-permission[^>]+>/g) || [];
  const permissionsToAdd = permissions.filter(perm => !manifestContent.includes(`"${perm}"`));

  if (permissionsToAdd.length > 0) {
    const permissionTags = permissionsToAdd
      .map(p => `    <uses-permission android:name="${p}" />`)
      .join('\n');
    
    manifestContent = manifestContent.replace(
      '<application',
      `${permissionTags}\n\n    <application`
    );
  }

  // 3. Add application attributes safely
  if (!manifestContent.includes('android:usesCleartextTraffic')) {
    manifestContent = manifestContent.replace(
      '<application',
      '<application android:usesCleartextTraffic="true" android:hardwareAccelerated="true"'
    );
  }

  // 4. Ensure deep link & Android App Links intent-filters inside MainActivity
  if (!manifestContent.includes('android:scheme="com.anisalqulub.app"')) {
    // Remove old scheme if present
    manifestContent = manifestContent.replace(/<intent-filter[\s\S]*?android:scheme="com\.anis\.qulub"[\s\S]*?<\/intent-filter>/g, '');

    const authIntentFilter = `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.anisalqulub.app" android:host="auth" />
            </intent-filter>`;

    // Insert before closing tag of MainActivity </activity>
    manifestContent = manifestContent.replace('</activity>', `${authIntentFilter}\n        </activity>`);
  }

  if (!manifestContent.includes('android:host="qurankrim20.netlify.app"')) {
    const appLinksIntentFilter = `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="qurankrim20.netlify.app" />
            </intent-filter>`;

    manifestContent = manifestContent.replace('</activity>', `${appLinksIntentFilter}\n        </activity>`);
  }

  // 4b. Register QuranBackgroundService (mediaPlayback) & QuranDownloadService (dataSync)
  if (!manifestContent.includes('QuranBackgroundService')) {
    const serviceDeclaration = `
        <service
            android:name=".QuranBackgroundService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />`;
    manifestContent = manifestContent.replace('</application>', `${serviceDeclaration}\n    </application>`);
  }

  if (!manifestContent.includes('QuranDownloadService')) {
    const downloadServiceDeclaration = `
        <service
            android:name=".QuranDownloadService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="dataSync" />`;
    manifestContent = manifestContent.replace('</application>', `${downloadServiceDeclaration}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, manifestContent, 'utf8');
  console.log('✅ AndroidManifest.xml successfully configured with all required permissions and flags.');

  // 5. Remove Splash Screen drawable & update styles to prevent duplicate splash image
  try {
    const resDir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
    if (fs.existsSync(resDir)) {
      // Clean splash drawables
      const drawables = fs.readdirSync(resDir);
      for (const d of drawables) {
        if (d.startsWith('drawable')) {
          const dPath = path.join(resDir, d);
          const splashFiles = ['splash.png', 'splash.xml', 'splash.webp'];
          for (const sf of splashFiles) {
            const spPath = path.join(dPath, sf);
            if (fs.existsSync(spPath)) {
              fs.unlinkSync(spPath);
              console.log(`🗑️ Removed native splash file: ${spPath}`);
            }
          }
        }
      }

      // Update styles.xml to use transparent/clean background instead of @drawable/splash
      const stylesFiles = [
        path.join(resDir, 'values', 'styles.xml'),
        path.join(resDir, 'values-night', 'styles.xml')
      ];

      for (const sPath of stylesFiles) {
        if (fs.existsSync(sPath)) {
          let sContent = fs.readFileSync(sPath, 'utf8');
          sContent = sContent.replace(/<item name="android:background">@drawable\/splash<\/item>/g, '<item name="android:windowBackground">#022c22</item>');
          sContent = sContent.replace(/<item name="android:windowBackground">@drawable\/splash<\/item>/g, '<item name="android:windowBackground">#022c22</item>');

          // Ensure status bar color and system window fitting are applied
          if (!sContent.includes('android:statusBarColor')) {
            sContent = sContent.replace(
              '</style>',
              '        <item name="android:statusBarColor">#022c22</item>\n        <item name="android:windowLightStatusBar">false</item>\n        <item name="android:fitsSystemWindows">true</item>\n    </style>'
            );
          }
          fs.writeFileSync(sPath, sContent, 'utf8');
          console.log(`✅ Updated styles at: ${sPath}`);
        }
      }
    }
  } catch (splashErr) {
    console.warn('Splash cleanup notice:', splashErr);
  }

  // 6. Automatically copy all Adhan and Dhikr audio files to res/raw for native offline background playback
  try {
    const rawDir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res', 'raw');
    if (!fs.existsSync(rawDir)) {
      fs.mkdirSync(rawDir, { recursive: true });
    }

    const audioDirs = [
      path.join(__dirname, '..', 'public', 'audio', 'adhan'),
      path.join(__dirname, '..', 'public', 'audio', 'adhkar')
    ];

    let copiedCount = 0;
    for (const aDir of audioDirs) {
      if (fs.existsSync(aDir)) {
        const files = fs.readdirSync(aDir);
        for (const file of files) {
          if (file.endsWith('.mp3')) {
            const srcPath = path.join(aDir, file);
            const destPath = path.join(rawDir, file.toLowerCase());
            fs.copyFileSync(srcPath, destPath);
            copiedCount++;
          }
        }
      }
    }
    console.log(`✅ Successfully synced ${copiedCount} native sound files to android/app/src/main/res/raw/ for background audio!`);
  } catch (audioErr) {
    console.warn('Audio copy notice:', audioErr);
  }

  // 6b. Ensure FileProvider xml/file_paths.xml allows sharing downloaded APK updates with Android package installer
  try {
    const xmlDir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res', 'xml');
    if (!fs.existsSync(xmlDir)) {
      fs.mkdirSync(xmlDir, { recursive: true });
    }
    const filePathsXml = path.join(xmlDir, 'file_paths.xml');
    if (fs.existsSync(filePathsXml)) {
      let fpContent = fs.readFileSync(filePathsXml, 'utf8');
      let changed = false;
      if (!fpContent.includes('apk_updates_cache')) {
        fpContent = fpContent.replace('</paths>', '    <cache-path name="apk_updates_cache" path="updates/" />\n</paths>');
        changed = true;
      }
      if (!fpContent.includes('apk_updates_files')) {
        fpContent = fpContent.replace('</paths>', '    <files-path name="apk_updates_files" path="updates/" />\n</paths>');
        changed = true;
      }
      if (changed) {
        fs.writeFileSync(filePathsXml, fpContent, 'utf8');
        console.log('✅ Updated res/xml/file_paths.xml for In-App APK FileProvider installation.');
      }
    } else {
      const defaultFilePaths = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
    <cache-path name="apk_updates_cache" path="updates/" />
    <files-path name="apk_updates_files" path="updates/" />
</paths>
`;
      fs.writeFileSync(filePathsXml, defaultFilePaths, 'utf8');
      console.log('✅ Created res/xml/file_paths.xml for In-App APK FileProvider installation.');
    }
  } catch (fpErr) {
    console.warn('FileProvider XML configuration notice:', fpErr);
  }

  // 7. Configure MainActivity + QuranBackgroundService + ApkUpdateManager for background audio & in-app APK updater
  try {
    const possibleMainActivityPaths = [
      path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'com', 'anisalqulub', 'app', 'MainActivity.java'),
      path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'com', 'anis', 'qulub', 'MainActivity.java')
    ];

    for (const mainActPath of possibleMainActivityPaths) {
      if (fs.existsSync(mainActPath)) {
        const existingContent = fs.readFileSync(mainActPath, 'utf8');
        const pkgMatch = existingContent.match(/^\s*package\s+([^;]+);/m);
        const packageName = pkgMatch ? pkgMatch[1].trim() : 'com.anisalqulub.app';
        const javaDir = path.dirname(mainActPath);

        const serviceJava = `package ${packageName};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class QuranBackgroundService extends Service {
    public static final String CHANNEL_ID = "anis_quran_playback";
    public static final int NOTIFICATION_ID = 9001;
    public static final String ACTION_START = "com.anisalqulub.app.ACTION_START_AUDIO";
    public static final String ACTION_UPDATE = "com.anisalqulub.app.ACTION_UPDATE_AUDIO";
    public static final String ACTION_STOP = "com.anisalqulub.app.ACTION_STOP_AUDIO";
    public static volatile boolean isAudioActive = false;

    private PowerManager.WakeLock wakeLock;
    private String currentTitle = "تلاوة القرآن الكريم";
    private String currentArtist = "أنيس القلوب";

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            isAudioActive = false;
            releaseWakeLock();
            MainActivity.notifyStoppedFromNotification();
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            String t = intent.getStringExtra("title");
            String a = intent.getStringExtra("artist");
            if (t != null && !t.trim().isEmpty()) currentTitle = t;
            if (a != null && !a.trim().isEmpty()) currentArtist = a;
        }

        isAudioActive = true;
        acquireWakeLock();

        Notification notification = buildNotification(currentTitle, currentArtist);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        return START_NOT_STICKY;
    }

    private Notification buildNotification(String title, String artist) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentPendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        Intent stopIntent = new Intent(this, QuranBackgroundService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPendingIntent = PendingIntent.getService(this, 1, stopIntent, piFlags);

        int iconRes = getApplicationInfo().icon != 0 ? getApplicationInfo().icon : android.R.drawable.ic_media_play;

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        builder
            .setContentTitle(title)
            .setContentText(artist)
            .setSmallIcon(iconRes)
            .setContentIntent(contentPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_pause, "إيقاف", stopPendingIntent).build());

        return builder.build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "تشغيل القرآن في الخلفية",
                    NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("استمرار تلاوة القرآن الكريم عند الخروج من التطبيق أو إغلاق الشاشة");
                channel.setSound(null, null);
                channel.enableVibration(false);
                channel.setShowBadge(false);
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AnisAlQulub::QuranAudioWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(12 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= 24) {
            stopForeground(Service.STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        isAudioActive = false;
        releaseWakeLock();
        stopForegroundCompat();
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        isAudioActive = false;
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

        const apkUpdateManagerJava = `package ${packageName};

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

public class ApkUpdateManager {
    private final MainActivity activity;

    private volatile String status = "idle"; // idle | downloading | ready | permission_required | installing | error | cancelled
    private volatile String currentUrl = "";
    private volatile String expectedSha256 = "";
    private volatile long loadedBytes = 0L;
    private volatile long totalBytes = 0L;
    private volatile int percent = 0;
    private volatile String errorMessage = "";
    private volatile boolean cancelRequested = false;
    private volatile boolean autoInstallOnComplete = true;
    private volatile boolean pendingInstallAfterPermission = false;
    private volatile Thread downloadThread = null;

    public ApkUpdateManager(MainActivity activity) {
        this.activity = activity;
    }

    public boolean canRequestPackageInstalls() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                return activity.getPackageManager().canRequestPackageInstalls();
            } catch (Exception e) {
                return false;
            }
        }
        return true;
    }

    public void openInstallPermissionSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            pendingInstallAfterPermission = true;
            activity.runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } catch (Exception e) {
                    errorMessage = "يرجى تفعيل خيار السماح بتثبيت التطبيقات من إعدادات الجهاز.";
                    emitState();
                }
            });
        }
    }

    public void onActivityResumed() {
        if (pendingInstallAfterPermission && canRequestPackageInstalls()) {
            pendingInstallAfterPermission = false;
            File apkFile = getTargetApkFile();
            if (apkFile.exists() && isValidApkFile(apkFile)) {
                launchSystemInstaller(apkFile);
            }
        }
    }

    public synchronized void startDownload(final String url, final boolean autoInstall) {
        startDownload(url, autoInstall, "");
    }

    public synchronized void startDownload(final String url, final boolean autoInstall, final String sha256Hex) {
        if (url == null || url.trim().isEmpty()) {
            status = "error";
            errorMessage = "رابط حزمة التحديث غير صالح.";
            emitState();
            return;
        }

        final String targetUrl = url.trim();
        final String cleanSha256 = sha256Hex != null ? sha256Hex.trim().toLowerCase(Locale.US) : "";
        final String normalizedSha256 = cleanSha256.matches("^[0-9a-f]{64}$") ? cleanSha256 : "";
        this.autoInstallOnComplete = autoInstall;

        if ("downloading".equals(status) && downloadThread != null && downloadThread.isAlive()) {
            if (targetUrl.equals(currentUrl) && normalizedSha256.equals(expectedSha256)) {
                emitState();
                return;
            }
            cancelRequested = true;
        }

        File existingApk = getTargetApkFile();
        if ("ready".equals(status) && targetUrl.equals(currentUrl) && normalizedSha256.equals(expectedSha256) && isValidApkFile(existingApk) && verifySha256(existingApk, normalizedSha256)) {
            loadedBytes = existingApk.length();
            totalBytes = existingApk.length();
            percent = 100;
            emitState();
            if (autoInstall) {
                installDownloadedApk();
            }
            return;
        }

        cancelRequested = false;
        currentUrl = targetUrl;
        expectedSha256 = normalizedSha256;
        status = "downloading";
        loadedBytes = 0L;
        totalBytes = 0L;
        percent = 0;
        errorMessage = "";
        emitState();

        downloadThread = new Thread(() -> runDownloadLoop(targetUrl, normalizedSha256), "AnisApkDownloadThread");
        downloadThread.start();
    }

    public synchronized void cancelDownload() {
        cancelRequested = true;
        pendingInstallAfterPermission = false;
        status = "cancelled";
        errorMessage = "";
        emitState();
    }

    public void installDownloadedApk() {
        File apkFile = getTargetApkFile();
        if (!apkFile.exists() || !isValidApkFile(apkFile)) {
            status = "error";
            errorMessage = "ملف التحديث غير مكتمل أو غير موجود. يرجى إعادة التحميل.";
            emitState();
            return;
        }

        if (!canRequestPackageInstalls()) {
            status = "permission_required";
            pendingInstallAfterPermission = true;
            errorMessage = "يرجى تفعيل خيار السماح بتثبيت التطبيقات من هذا المصدر ثم العودة لإكمال التثبيت تلقائياً.";
            emitState();
            openInstallPermissionSettings();
            return;
        }

        launchSystemInstaller(apkFile);
    }

    private void launchSystemInstaller(File apkFile) {
        try {
            Uri apkUri = FileProvider.getUriForFile(
                activity,
                activity.getPackageName() + ".fileprovider",
                apkFile
            );

            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            status = "installing";
            errorMessage = "";
            emitState();
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(installIntent);
                } catch (Exception ex) {
                    status = "error";
                    errorMessage = "تعذر فتح مثبّت الحزم: " + ex.getMessage();
                    emitState();
                }
            });
        } catch (Exception e) {
            status = "error";
            errorMessage = "تعذر تجهيز ملف التثبيت: " + e.getMessage();
            emitState();
        }
    }

    private File getTargetApkFile() {
        File dir = new File(activity.getCacheDir(), "updates");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return new File(dir, "app-release.apk");
    }

    private boolean isValidApkFile(File file) {
        if (file == null || !file.exists() || file.length() < 5 * 1024 * 1024) {
            return false;
        }
        try (FileInputStream fis = new FileInputStream(file)) {
            int b1 = fis.read();
            int b2 = fis.read();
            if (b1 != 0x50 || b2 != 0x4B) {
                return false;
            }
        } catch (Exception e) {
            return false;
        }
        try (java.util.zip.ZipFile zipFile = new java.util.zip.ZipFile(file)) {
            return zipFile.getEntry("AndroidManifest.xml") != null && zipFile.getEntry("resources.arsc") != null;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean verifySha256(File file, String expectedHex) {
        if (expectedHex == null || expectedHex.isEmpty()) {
            return true;
        }
        try (InputStream fis = new BufferedInputStream(new FileInputStream(file), 32768)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[32768];
            int n;
            while ((n = fis.read(buffer)) != -1) {
                digest.update(buffer, 0, n);
            }
            byte[] hashBytes = digest.digest();
            StringBuilder sb = new StringBuilder(64);
            for (byte b : hashBytes) {
                String h = Integer.toHexString(0xff & b);
                if (h.length() == 1) sb.append('0');
                sb.append(h);
            }
            return expectedHex.equalsIgnoreCase(sb.toString());
        } catch (Exception e) {
            return false;
        }
    }

    private void runDownloadLoop(String initialUrl, String expectedHashHex) {
        HttpURLConnection conn = null;
        File targetApk = getTargetApkFile();
        File partFile = new File(targetApk.getParentFile(), "app-release.apk.part");

        try {
            if (partFile.exists()) {
                partFile.delete();
            }

            String activeUrl = initialUrl;
            int redirects = 0;
            int responseCode = 0;

            while (redirects < 10) {
                if (cancelRequested) {
                    return;
                }
                URL urlObj = new URL(activeUrl);
                conn = (HttpURLConnection) urlObj.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(25000);
                conn.setReadTimeout(35000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("User-Agent", "AnisAlQulub-Android-Updater/1.0");
                conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
                conn.setRequestProperty("Accept-Encoding", "identity");

                responseCode = conn.getResponseCode();
                if (responseCode == HttpURLConnection.HTTP_MOVED_PERM ||
                    responseCode == HttpURLConnection.HTTP_MOVED_TEMP ||
                    responseCode == HttpURLConnection.HTTP_SEE_OTHER ||
                    responseCode == 307 || responseCode == 308) {
                    String location = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (location == null || location.trim().isEmpty()) {
                        throw new Exception("Redirect without Location header");
                    }
                    URL resolved = new URL(urlObj, location);
                    activeUrl = resolved.toString();
                    redirects++;
                    continue;
                }
                break;
            }

            if (conn == null || (responseCode < 200 || responseCode >= 300)) {
                throw new Exception("فشل الاتصال بخادم التحميل (HTTP " + responseCode + ")");
            }

            String contentType = conn.getContentType();
            if (contentType != null && contentType.toLowerCase().contains("text/html")) {
                throw new Exception("استجاب الخادم بصفحة ويب بدلاً من ملف التطبيق.");
            }

            long contentLength = Build.VERSION.SDK_INT >= 24 ? conn.getContentLengthLong() : conn.getContentLength();
            if (contentLength > 0) {
                totalBytes = contentLength;
            }

            try (InputStream in = new BufferedInputStream(conn.getInputStream(), 16384);
                 FileOutputStream out = new FileOutputStream(partFile)) {
                byte[] buffer = new byte[16384];
                int bytesRead;
                long lastEmitAt = 0L;
                int lastEmitPct = -1;

                while ((bytesRead = in.read(buffer)) != -1) {
                    if (cancelRequested) {
                        partFile.delete();
                        return;
                    }
                    out.write(buffer, 0, bytesRead);
                    loadedBytes += bytesRead;

                    if (totalBytes > 0) {
                        percent = (int) Math.min(99, (loadedBytes * 100L) / totalBytes);
                    }

                    long now = System.currentTimeMillis();
                    if ((now - lastEmitAt >= 200L) || (percent != lastEmitPct && percent % 2 == 0)) {
                        lastEmitAt = now;
                        lastEmitPct = percent;
                        emitState();
                    }
                }
                out.flush();
            }

            if (cancelRequested) {
                partFile.delete();
                return;
            }

            if (totalBytes > 0 && loadedBytes != totalBytes) {
                partFile.delete();
                throw new Exception("اكتمل التحميل بحجم غير مطابق (" + loadedBytes + " من " + totalBytes + " بايت). يرجى إعادة المحاولة.");
            }

            if (!isValidApkFile(partFile)) {
                partFile.delete();
                throw new Exception("الملف المحمّل غير مكتمل أو تالف.");
            }

            if (!verifySha256(partFile, expectedHashHex)) {
                partFile.delete();
                throw new Exception("تعذر التحقق من سلامة حزمة التحديث (SHA-256 غير مطابق). يرجى إعادة المحاولة.");
            }

            if (targetApk.exists()) {
                targetApk.delete();
            }
            if (!partFile.renameTo(targetApk)) {
                throw new Exception("تعذر حفظ حزمة التحديث محلياً.");
            }

            loadedBytes = targetApk.length();
            if (totalBytes <= 0) {
                totalBytes = loadedBytes;
            }
            percent = 100;
            status = "ready";
            errorMessage = "";
            emitState();

            if (autoInstallOnComplete) {
                installDownloadedApk();
            }
        } catch (Exception e) {
            if (!cancelRequested) {
                if (partFile.exists()) {
                    partFile.delete();
                }
                status = "error";
                errorMessage = e.getMessage() != null ? e.getMessage() : "تعذر تحميل ملف التحديث.";
                emitState();
            }
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {}
            }
        }
    }

    public String getStateJson() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("status", status);
            obj.put("url", currentUrl);
            obj.put("loadedBytes", loadedBytes);
            obj.put("totalBytes", totalBytes);
            obj.put("percent", percent);
            obj.put("error", errorMessage);
            obj.put("canInstall", canRequestPackageInstalls());
            return obj.toString();
        } catch (Exception e) {
            return "{\\"status\\":\\"idle\\",\\"loadedBytes\\":0,\\"totalBytes\\":0,\\"percent\\":0}";
        }
    }

    private void emitState() {
        final String payload = getStateJson();
        activity.runOnUiThread(() -> {
            try {
                com.getcapacitor.Bridge bridge = activity.getBridge();
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('anis_apk_download_progress', { detail: " + payload + " }));",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }
}
`;

        const downloadServiceJava = `package ${packageName};

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class QuranDownloadService extends Service {
    public static final String CHANNEL_ID = "anis_background_downloads";
    public static final int NOTIFICATION_ID = 9002;
    public static final String ACTION_START = "com.anisalqulub.app.ACTION_START_DOWNLOAD";
    public static final String ACTION_STOP = "com.anisalqulub.app.ACTION_STOP_DOWNLOAD";
    public static volatile boolean isDownloadActive = false;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private String currentTitle = "أنيس القلوب";
    private String currentDetail = "جاري الحفظ للعمل بدون إنترنت...";

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            isDownloadActive = false;
            releaseLocks();
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            String t = intent.getStringExtra("title");
            String d = intent.getStringExtra("detail");
            if (t != null && !t.trim().isEmpty()) currentTitle = t;
            if (d != null && !d.trim().isEmpty()) currentDetail = d;
        }

        isDownloadActive = true;
        acquireLocks();

        Notification notification = buildNotification(currentTitle, currentDetail);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        return START_STICKY;
    }

    private Notification buildNotification(String title, String detail) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentPendingIntent = PendingIntent.getActivity(this, 2, openIntent, piFlags);

        int iconRes = getApplicationInfo().icon != 0 ? getApplicationInfo().icon : android.R.drawable.stat_sys_download;

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        builder
            .setContentTitle(title)
            .setContentText(detail)
            .setSmallIcon(iconRes)
            .setContentIntent(contentPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS);

        if (Build.VERSION.SDK_INT >= 33) {
            builder.setSilent(true);
        }
        if (Build.VERSION.SDK_INT < 26) {
            builder.setPriority(Notification.PRIORITY_MIN);
        }

        return builder.build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "التحميل الصامت في الخلفية",
                    NotificationManager.IMPORTANCE_MIN
                );
                channel.setDescription("مواصلة تحميل المصحف والتلاوات والتفاسير بهدوء في الخلفية");
                channel.setSound(null, null);
                channel.enableVibration(false);
                channel.setShowBadge(false);
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AnisAlQulub::BackgroundDownloadWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(6 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = Build.VERSION.SDK_INT >= 29
                        ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "AnisAlQulub::DownloadWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {}
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= 24) {
            stopForeground(Service.STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        isDownloadActive = false;
        releaseLocks();
        stopForegroundCompat();
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        isDownloadActive = false;
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

        const mainActivityJava = `package ${packageName};

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.lang.ref.WeakReference;

public class MainActivity extends BridgeActivity {
    private static WeakReference<MainActivity> activeInstance = new WeakReference<>(null);
    private ApkUpdateManager apkUpdateManager;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);
        apkUpdateManager = new ApkUpdateManager(this);
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
                webView.addJavascriptInterface(new BackgroundAudioBridge(), "AnisBackgroundAudio");
                webView.addJavascriptInterface(new BackgroundDownloadBridge(), "AnisBackgroundDownload");
                webView.addJavascriptInterface(new InAppApkUpdaterBridge(), "AnisApkUpdater");
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        if (apkUpdateManager != null) {
            apkUpdateManager.onActivityResumed();
        }
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().evaluateJavascript(
                    "window.dispatchEvent(new Event('anis_app_resumed'));",
                    null
                );
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            if ((QuranBackgroundService.isAudioActive || QuranDownloadService.isDownloadActive)
                && this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().onResume();
                this.bridge.getWebView().resumeTimers();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onStop() {
        super.onStop();
        try {
            if ((QuranBackgroundService.isAudioActive || QuranDownloadService.isDownloadActive)
                && this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().onResume();
                this.bridge.getWebView().resumeTimers();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        try {
            if (isFinishing()) {
                QuranBackgroundService.isAudioActive = false;
                QuranDownloadService.isDownloadActive = false;
                stopService(new Intent(this, QuranBackgroundService.class));
                stopService(new Intent(this, QuranDownloadService.class));
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    public static void notifyStoppedFromNotification() {
        final MainActivity activity = activeInstance.get();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            try {
                if (activity.bridge != null && activity.bridge.getWebView() != null) {
                    activity.bridge.getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('quran_audio_command', { detail: { action: 'stop_from_notification' } }));",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    private class BackgroundAudioBridge {
        @JavascriptInterface
        public void start(String title, String artist) {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, QuranBackgroundService.class);
                serviceIntent.setAction(QuranBackgroundService.ACTION_START);
                serviceIntent.putExtra("title", title != null ? title : "تلاوة القرآن الكريم");
                serviceIntent.putExtra("artist", artist != null ? artist : "أنيس القلوب");
                if (Build.VERSION.SDK_INT >= 26) {
                    startForegroundService(serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void update(String title, String artist, boolean playing) {
            if (playing) {
                start(title, artist);
            } else {
                stop();
            }
        }

        @JavascriptInterface
        public void stop() {
            try {
                QuranBackgroundService.isAudioActive = false;
                stopService(new Intent(MainActivity.this, QuranBackgroundService.class));
            } catch (Exception ignored) {}
        }
    }

    private class BackgroundDownloadBridge {
        @JavascriptInterface
        public void start(String title, String detail) {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, QuranDownloadService.class);
                serviceIntent.setAction(QuranDownloadService.ACTION_START);
                serviceIntent.putExtra("title", title != null ? title : "أنيس القلوب");
                serviceIntent.putExtra("detail", detail != null ? detail : "جاري الحفظ في الخلفية...");
                if (Build.VERSION.SDK_INT >= 26) {
                    startForegroundService(serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void update(String title, String detail) {
            if (QuranDownloadService.isDownloadActive) {
                start(title, detail);
            }
        }

        @JavascriptInterface
        public void stop() {
            try {
                QuranDownloadService.isDownloadActive = false;
                stopService(new Intent(MainActivity.this, QuranDownloadService.class));
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public boolean isActive() {
            return QuranDownloadService.isDownloadActive;
        }

        @JavascriptInterface
        public boolean isNetworkAvailable() {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm == null) return true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Network net = cm.getActiveNetwork();
                    if (net == null) return false;
                    NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                    return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
                } else {
                    NetworkInfo info = cm.getActiveNetworkInfo();
                    return info != null && info.isConnected();
                }
            } catch (Exception e) {
                return true;
            }
        }
    }

    private class InAppApkUpdaterBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public void startDownload(String url, boolean autoInstall) {
            if (apkUpdateManager != null) {
                apkUpdateManager.startDownload(url, autoInstall);
            }
        }

        @JavascriptInterface
        public void startDownloadVerified(String url, boolean autoInstall, String expectedSha256) {
            if (apkUpdateManager != null) {
                apkUpdateManager.startDownload(url, autoInstall, expectedSha256);
            }
        }

        @JavascriptInterface
        public void cancelDownload() {
            if (apkUpdateManager != null) {
                apkUpdateManager.cancelDownload();
            }
        }

        @JavascriptInterface
        public void installApk() {
            if (apkUpdateManager != null) {
                apkUpdateManager.installDownloadedApk();
            }
        }

        @JavascriptInterface
        public boolean canRequestPackageInstalls() {
            return apkUpdateManager != null && apkUpdateManager.canRequestPackageInstalls();
        }

        @JavascriptInterface
        public void openInstallPermissionSettings() {
            if (apkUpdateManager != null) {
                apkUpdateManager.openInstallPermissionSettings();
            }
        }

        @JavascriptInterface
        public String getStateJson() {
            return apkUpdateManager != null ? apkUpdateManager.getStateJson() : "{\\"status\\":\\"idle\\"}";
        }
    }
}
`;

        fs.writeFileSync(path.join(javaDir, 'QuranBackgroundService.java'), serviceJava, 'utf8');
        fs.writeFileSync(path.join(javaDir, 'QuranDownloadService.java'), downloadServiceJava, 'utf8');
        fs.writeFileSync(path.join(javaDir, 'ApkUpdateManager.java'), apkUpdateManagerJava, 'utf8');
        fs.writeFileSync(mainActPath, mainActivityJava, 'utf8');
        console.log(`✅ Configured QuranBackgroundService, QuranDownloadService, ApkUpdateManager & MainActivity bridges in ${javaDir}`);
      }
    }
  } catch (mainActErr) {
    console.warn('MainActivity configuration notice:', mainActErr);
  }

  // 8. Configure release signing and incremented versionCode. With minSdk 24+, v2/v3 are required; v1 is requested for legacy compatibility.
  try {
    const variablesGradlePath = path.join(__dirname, '..', 'android', 'variables.gradle');
    if (fs.existsSync(variablesGradlePath)) {
      let varsContent = fs.readFileSync(variablesGradlePath, 'utf8');
      // Keep compileSdkVersion = 36 for latest AndroidX libraries, but target Android 15 (35) for maximum device/installer compatibility
      if (/targetSdkVersion\s*=\s*\d+/.test(varsContent)) {
        varsContent = varsContent.replace(/targetSdkVersion\s*=\s*\d+/, 'targetSdkVersion = 35');
        fs.writeFileSync(variablesGradlePath, varsContent, 'utf8');
        console.log('✅ Set targetSdkVersion = 35 in android/variables.gradle for broad device compatibility.');
      }
    }

    const buildGradlePath = path.join(__dirname, '..', 'android', 'app', 'build.gradle');
    if (fs.existsSync(buildGradlePath)) {
      let gradleContent = fs.readFileSync(buildGradlePath, 'utf8');

      const releaseKeystore = path.join(__dirname, '..', 'android', 'app', 'release.keystore');
      if (!fs.existsSync(releaseKeystore)) {
        throw new Error('Release keystore was not restored from GitHub Actions secrets.');
      }
      if (!process.env.ANIS_RELEASE_STORE_PASSWORD) {
        throw new Error('ANIS_RELEASE_STORE_PASSWORD is not available in the build environment.');
      }

      // Calculate versionCode and versionName from the CI release version.
      let pkg = { version: '1.1.42' };
      try {
        const versionJsonPath = path.join(__dirname, '..', 'public', 'version.json');
        if (fs.existsSync(versionJsonPath)) {
          pkg = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
        } else {
          pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
        }
      } catch (e) {}

      const runNumber = parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
      const releaseVersion = process.env.RELEASE_VERSION || pkg.version || '1.1.42';
      const versionParts = releaseVersion.split('.').map(n => parseInt(n || '0', 10));
      const major = versionParts[0] || 1;
      const minor = versionParts[1] || 1;
      const patch = versionParts[2] || 0;
      const versionCode = (major * 10000) + (minor * 100) + (patch * 10) + runNumber;
      const versionName = releaseVersion;

      console.log(`ℹ️ Setting Android App versionCode=${versionCode}, versionName="${versionName}"`);

      // 1. Enforce applicationId and update versionCode & versionName
      gradleContent = gradleContent.replace(/applicationId\s+["'][^"']+["']/, 'applicationId "com.anisalqulub.app"');
      gradleContent = gradleContent.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
      gradleContent = gradleContent.replace(/versionName\s+["'][^"']+["']/, `versionName "${versionName}"`);

      // 2. Request v1 and enable v2/v3 signing. CI requires v1 only when minSdkVersion is below 24.
      if (!gradleContent.includes('signingConfigs {')) {
        const signingBlock = `    signingConfigs {
        release {
            storeFile file("release.keystore")
            storePassword System.getenv("ANIS_RELEASE_STORE_PASSWORD")
            keyAlias "anis_alqulub_release"
            keyPassword System.getenv("ANIS_RELEASE_STORE_PASSWORD")
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }\n\n`;
        gradleContent = gradleContent.replace('buildTypes {', signingBlock + 'buildTypes {');
      } else if (!gradleContent.includes('enableV3Signing')) {
        gradleContent = gradleContent.replace(
          /(keyPassword[^\n]+\n)/,
          '$1            enableV1Signing = true\n            enableV2Signing = true\n            enableV3Signing = true\n'
        );
      }

      // 3. Ensure release buildType uses signingConfig.release regardless of whitespace or debug blocks
      if (gradleContent.includes('signingConfigs {') && !gradleContent.includes('signingConfig signingConfigs.release')) {
        const buildTypesIdx = gradleContent.indexOf('buildTypes');
        if (buildTypesIdx !== -1) {
          const beforeBuildTypes = gradleContent.slice(0, buildTypesIdx);
          let afterBuildTypes = gradleContent.slice(buildTypesIdx);
          afterBuildTypes = afterBuildTypes.replace(
            /(\brelease\s*\{)/,
            '$1\n            signingConfig signingConfigs.release'
          );
          gradleContent = beforeBuildTypes + afterBuildTypes;
        }
      }

      fs.writeFileSync(buildGradlePath, gradleContent, 'utf8');
      console.log('✅ Configured Android release signing (v1 requested, v2/v3 enabled) from the protected CI environment and dynamic versionCode.');
    }
  } catch (gradleErr) {
    console.error('Android release signing configuration failed:', gradleErr.message);
    process.exitCode = 1;
  }
}

try {
  configureAndroid();
} catch (err) {
  console.error('Error configuring Android project:', err);
  process.exit(1);
}
