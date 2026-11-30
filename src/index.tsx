import { initPolyfills } from './utils/polyfills';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './main-styles.css';
import { initSafeAreaManager } from './utils/safeArea';

// Initialize Cross-Device Compatibility Layer & Polyfills immediately
initPolyfills();

// Initialize Safe Area & System Insets Management for Android APK, iOS, and Web
initSafeAreaManager();

// Confirm native OTA bundle boot & dismiss splash ONLY on native Capacitor Android/iOS APK
if (typeof window !== 'undefined') {
  try {
    const isNative = (window as any).Capacitor?.isNativePlatform?.() ?? false;
    if (isNative) {
      import('./services/nativeOtaService').then(({ notifyNativeOtaAppReady }) => {
        notifyNativeOtaAppReady();
      }).catch(() => {});
      import('@capacitor/splash-screen').then(({ SplashScreen }) => {
        SplashScreen.hide().catch(() => {});
      }).catch(() => {});
    }
  } catch {}
}

// Global safety net: prevent aborted requests, audio autoplay rejections, quota limits, or auth network timeouts from freezing the app
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = typeof reason === 'string' ? reason : reason?.message || '';
    const code = (reason as any)?.code || '';
    if (
      code === 'auth/network-request-failed' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      msg.includes('auth/network-request-failed') ||
      msg.includes('network-request-failed') ||
      reason?.name === 'AbortError' ||
      reason?.name === 'NotAllowedError' ||
      msg.includes('aborted') ||
      msg.includes('play() failed') ||
      msg.includes('The play() request was interrupted') ||
      msg.includes('user did not interact') ||
      msg.includes('ResizeObserver') ||
      msg.includes('AudioContext') ||
      msg.includes('quota') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('Failed to fetch')
    ) {
      event.preventDefault();
    }
  });

  window.addEventListener('error', (event) => {
    const msg = event.message || '';
    if (
      msg.includes('ResizeObserver') ||
      msg.includes('Script error.') ||
      msg.includes('auth/network-request-failed') ||
      msg.includes('network-request-failed')
    ) {
      event.preventDefault();
    }
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

if (typeof window !== 'undefined') {
  (window as any).__ANIS_APP_MOUNTED__ = true;
}

// Manage Service Worker for Web/PWA only (never inside native Capacitor Android APK)
const isNativeCapacitorApp = typeof window !== 'undefined' && Boolean((window as any).Capacitor?.isNativePlatform?.());

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD && !isNativeCapacitorApp) {
    const registerSW = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          const activeWorker = reg.active || navigator.serviceWorker.controller;
          if (activeWorker) {
            activeWorker.postMessage({ type: 'CHECK_PWA_UPDATE' });

            const installedVersion = localStorage.getItem('anis_apk_installed_version');
            if (installedVersion) {
              activeWorker.postMessage({
                type: 'CHECK_APK_UPDATE',
                installedVersion: installedVersion
              });
            }
          }

          reg.addEventListener('updatefound', () => {
            const installingWorker = reg.installing;
            if (installingWorker) {
              installingWorker.addEventListener('statechange', () => {
                if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                  console.log('New app update available and installed in background, skipping waiting');
                  installingWorker.postMessage({ type: 'SKIP_WAITING' });
                }
              });
            }
          });
        })
        .catch((err) => console.warn('SW registration warning:', err));

      let refreshing = false;
      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
    };

    if (document.readyState === 'complete') {
      registerSW();
    } else {
      window.addEventListener('load', registerSW);
    }
  } else {
    // In development or native Capacitor APK, unregister any existing Service Worker so local bundled assets and remote update checks are never intercepted
    navigator.serviceWorker.getRegistrations().then(registrations => {
      for (const registration of registrations) {
        registration.unregister();
      }
    }).catch(() => {});
  }
}