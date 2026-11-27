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
    'android.permission.SYSTEM_ALERT_WINDOW'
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

  // 4. Ensure deep link intent-filter inside MainActivity
  if (!manifestContent.includes('android:scheme="com.anisalqulub.app"')) {
    // Remove old scheme if present
    manifestContent = manifestContent.replace(/<intent-filter[\s\S]*?android:scheme="com\.anis\.qulub"[\s\S]*?<\/intent-filter>/g, '');

    const intentFilter = `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.anisalqulub.app" android:host="auth" />
            </intent-filter>`;
    
    // Insert before closing tag of MainActivity </activity>
    manifestContent = manifestContent.replace('</activity>', `${intentFilter}\n        </activity>`);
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

  // 7. Configure MainActivity to disable user gesture requirements for audio playback in WebView
  try {
    const possibleMainActivityPaths = [
      path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'com', 'anisalqulub', 'app', 'MainActivity.java'),
      path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'com', 'anis', 'qulub', 'MainActivity.java')
    ];

    for (const mainActPath of possibleMainActivityPaths) {
      if (fs.existsSync(mainActPath)) {
        let content = fs.readFileSync(mainActPath, 'utf8');
        if (!content.includes('setMediaPlaybackRequiresUserGesture')) {
          if (content.includes('public class MainActivity extends BridgeActivity {')) {
            const replacement = `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            }
        } catch (Exception e) {}
    }`;
            content = content.replace('public class MainActivity extends BridgeActivity {', replacement);
            fs.writeFileSync(mainActPath, content, 'utf8');
            console.log(`✅ Enabled background/unrestricted audio playback in ${mainActPath}`);
          }
        }
      }
    }
  } catch (mainActErr) {
    console.warn('MainActivity configuration notice:', mainActErr);
  }

  // 8. Configure build.gradle with CI-provided release signing and incremented versionCode
  try {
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

      // 2. Inject signingConfigs block if not present
      if (!gradleContent.includes('signingConfigs {')) {
        const signingBlock = `    signingConfigs {
        release {
            storeFile file("release.keystore")
            storePassword System.getenv("ANIS_RELEASE_STORE_PASSWORD")
            keyAlias "anis_alqulub_release"
            keyPassword System.getenv("ANIS_RELEASE_STORE_PASSWORD")
        }
    }\n\n`;
        gradleContent = gradleContent.replace('buildTypes {', signingBlock + 'buildTypes {');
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
      console.log('✅ Configured release signing from protected CI environment and dynamic versionCode.');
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
