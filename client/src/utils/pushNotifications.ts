import { api } from '../api/client';

export type PushSupportState =
  | 'unsupported'
  | 'ios_needs_pwa'
  | 'denied'
  | 'prompt'
  | 'enabled';

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getBrowserPushCapability(): {
  supported: boolean;
  iosNeedsPwa: boolean;
  permission: NotificationPermission | 'unsupported';
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, iosNeedsPwa: false, permission: 'unsupported' };
  }
  if (isIosDevice() && !isStandalonePwa()) {
    return { supported: false, iosNeedsPwa: true, permission: 'unsupported' };
  }
  const supported = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  if (!supported) {
    return { supported: false, iosNeedsPwa: false, permission: 'unsupported' };
  }
  return { supported: true, iosNeedsPwa: false, permission: Notification.permission };
}

export async function registerNexusServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (import.meta.env.VITE_PUBLIC_DEMO === 'true') return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch {
    return null;
  }
}

export async function getActivePushState(): Promise<PushSupportState> {
  const cap = getBrowserPushCapability();
  if (cap.iosNeedsPwa) return 'ios_needs_pwa';
  if (!cap.supported) return 'unsupported';
  if (cap.permission === 'denied') return 'denied';
  if (cap.permission !== 'granted') return 'prompt';

  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = await reg?.pushManager?.getSubscription();
    return sub ? 'enabled' : 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function syncExistingPushSubscription(): Promise<boolean> {
  const cap = getBrowserPushCapability();
  if (!cap.supported || cap.permission !== 'granted') return false;
  if (import.meta.env.VITE_PUBLIC_DEMO === 'true') return false;

  try {
    const reg = (await registerNexusServiceWorker()) || (await navigator.serviceWorker.ready);
    if (!reg?.pushManager) return false;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
    await api.subscribePush({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    });
    return true;
  } catch {
    return false;
  }
}

export async function enablePushNotifications(): Promise<{
  state: PushSupportState;
  error?: string;
}> {
  const cap = getBrowserPushCapability();
  if (cap.iosNeedsPwa) {
    return {
      state: 'ios_needs_pwa',
      error: 'На iPhone/iPad добавьте NEXUS на экран «Домой» (Поделиться → На экран «Домой»), чтобы включить push-уведомления.',
    };
  }
  if (!cap.supported) {
    return {
      state: 'unsupported',
      error: 'Ваш браузер не поддерживает фоновые Web Push-уведомления.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    return {
      state: 'denied',
      error: 'Уведомления заблокированы в настройках браузера. Разрешите их для этого сайта в настройках.',
    };
  }
  if (permission !== 'granted') {
    return { state: 'prompt' };
  }

  try {
    await registerNexusServiceWorker();
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await api.getPushPublicKey();

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(publicKey);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }

    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      throw new Error('Браузер вернул неполную push-подписку.');
    }

    await api.subscribePush({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    });

    // Show immediate confirmation notification with NEXUS icon so user sees it right away
    try {
      await reg.showNotification('NEXUS 2.0', {
        body: 'Уведомления включены — новые сообщения появятся здесь и на экране блокировки.',
        icon: '/nexus-icon-192.png',
        badge: '/nexus-badge-96.png',
        tag: 'nexus-welcome-push',
      });
    } catch {
      // non-fatal
    }

    return { state: 'enabled' };
  } catch (err) {
    return {
      state: 'prompt',
      error: err instanceof Error ? err.message : 'Не удалось подключить уведомления.',
    };
  }
}

export async function disablePushNotifications(): Promise<PushSupportState> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/sw.js');
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      await api.unsubscribePush(endpoint).catch(() => {});
    }
  } catch {
    // ignore
  }
  return getActivePushState();
}
