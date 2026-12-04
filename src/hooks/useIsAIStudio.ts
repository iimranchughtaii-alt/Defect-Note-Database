import { useEffect, useState } from 'react';

function detectAIStudioPreview(): boolean {
  if (typeof window === 'undefined') return true;

  // 1. Embedded inside AI Studio Preview iframe (Desktop Web or AI Studio Mobile PWA)
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  let isAIStudioAncestor = false;
  try {
    const origins = window.location.ancestorOrigins;
    if (origins && origins.length > 0) {
      isAIStudioAncestor = Array.from(origins).some((origin) =>
        /aistudio\.google\.com|ai\.studio|makersuite\.google\.com/i.test(origin)
      );
    }
  } catch {
    // Ignore cross-origin restrictions
  }

  if (isInIframe || isAIStudioAncestor) {
    return true;
  }

  // 2. Installed PWA, WebAPK, or Trusted Web Activity (TWA) APK
  const isStandaloneApp =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    Boolean((window.navigator as { standalone?: boolean }).standalone);

  if (isStandaloneApp) {
    return false;
  }

  // 3. Capacitor, Cordova, React Native, or local-asset Android APK wrappers
  const isNativeWrapper =
    Boolean((window as { Capacitor?: unknown }).Capacitor) ||
    Boolean((window as { Cordova?: unknown }).Cordova) ||
    Boolean((window as { ReactNativeWebView?: unknown }).ReactNativeWebView) ||
    ['file:', 'capacitor:', 'ionic:', 'app:'].includes(window.location.protocol) ||
    window.location.hostname === 'appassets.androidplatform.net';

  if (isNativeWrapper) {
    return false;
  }

  // 4. Native Android Studio WebView APK (even if pointing to ais-dev/ais-pre URL)
  // Only allow if opened directly from Google AI Studio's Android app.
  const isAIStudioAndroidReferrer =
    /^android-app:\/\/com\.google\.android\.apps\.aistudio/i.test(
      document.referrer
    );
  if (isAIStudioAndroidReferrer) {
    return true;
  }

  const isWebViewApk =
    /;\s*wv\)/i.test(window.navigator.userAgent) ||
    document.referrer.startsWith('android-app://');

  if (isWebViewApk) {
    return false;
  }

  // 5. Regular browser preview on AI Studio URLs or local development
  const hostname = window.location.hostname;
  const isAIStudioPreviewHost =
    /^(ais-dev-|ais-pre-).*\.run\.app$/i.test(hostname) ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1';

  return isAIStudioPreviewHost;
}

/**
 * Returns true in AI Studio preview (desktop, browser tab, or AI Studio mobile app/PWA)
 * and false inside any installed PWA, TWA, Capacitor/Cordova APK, or Android WebView APK.
 */
export function useIsAIStudio(): boolean {
  const [isPreview, setIsPreview] = useState<boolean>(() =>
    detectAIStudioPreview()
  );

  useEffect(() => {
    const update = () => setIsPreview(detectAIStudioPreview());
    update();

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const fullscreenQuery = window.matchMedia('(display-mode: fullscreen)');
    const minimalQuery = window.matchMedia('(display-mode: minimal-ui)');
    standaloneQuery.addEventListener('change', update);
    fullscreenQuery.addEventListener('change', update);
    minimalQuery.addEventListener('change', update);

    return () => {
      standaloneQuery.removeEventListener('change', update);
      fullscreenQuery.removeEventListener('change', update);
      minimalQuery.removeEventListener('change', update);
    };
  }, []);

  return isPreview;
}
