import { useEffect, useState } from 'react';

function detectAIStudioPreview(): boolean {
  if (typeof window === 'undefined') return false;

  // 0. Never show GitHub on the published Shared App URL (ais-pre-*)
  if (/^ais-pre-/i.test(window.location.hostname)) {
    return false;
  }

  // 1. Always hide inside Capacitor, Cordova, React Native, or local-asset Android APK wrappers
  const isNativeWrapper =
    Boolean((window as { Capacitor?: unknown }).Capacitor) ||
    Boolean((window as { Cordova?: unknown }).Cordova) ||
    Boolean((window as { ReactNativeWebView?: unknown }).ReactNativeWebView) ||
    ['file:', 'capacitor:', 'ionic:', 'app:'].includes(window.location.protocol) ||
    window.location.hostname === 'appassets.androidplatform.net';

  if (isNativeWrapper) {
    return false;
  }

  // 2. Native Google AI Studio Android app referrer -> show
  const isAIStudioAndroidReferrer =
    /^android-app:\/\/com\.google\.android\.apps\.aistudio/i.test(
      document.referrer
    );
  if (isAIStudioAndroidReferrer) {
    return true;
  }

  // 3. Embedded inside AI Studio Preview iframe (Desktop Web, Mobile PWA, or AI Studio App)
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  let isAIStudioAncestor = false;
  let hasAncestorOrigins = false;
  try {
    const origins = window.location.ancestorOrigins;
    if (origins && origins.length > 0) {
      hasAncestorOrigins = true;
      isAIStudioAncestor = Array.from(origins).some((origin) =>
        /aistudio\.google\.com|ai\.studio|makersuite\.google\.com|usercontent\.goog/i.test(origin)
      );
    }
  } catch {
    // Ignore cross-origin restrictions
  }

  if (isAIStudioAncestor || (isInIframe && !hasAncestorOrigins)) {
    return true;
  }

  // 4. Hide inside any standalone Android WebView APK
  const isWebViewApk =
    /;\s*wv\)/i.test(window.navigator.userAgent) ||
    document.referrer.startsWith('android-app://');

  if (isWebViewApk) {
    return false;
  }

  // 5. Always hide inside installed PWA, WebAPK, or Trusted Web Activity (TWA) APK
  const isStandaloneApp =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    Boolean((window.navigator as { standalone?: boolean }).standalone);

  if (isStandaloneApp) {
    return false;
  }

  // 6. Hide when opened directly via link in Desktop or Mobile browser tabs
  return false;
}

/**
 * Returns true ONLY inside the AI Studio Preview iframe (or AI Studio Android app),
 * and false when opened as a direct link on desktop/mobile browsers or inside an installed PWA/APK.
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
