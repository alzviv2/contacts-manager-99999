import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const hadControllerOnBoot = Boolean(navigator.serviceWorker.controller);
  let reloadingForUpdate = false;
  let lastUpdateCheckAt = 0;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadControllerOnBoot || reloadingForUpdate) return;
    const guardKey = 'pwa_sw_reloaded_at';
    try {
      const prev = Number(window.sessionStorage.getItem(guardKey) || '0');
      if (Date.now() - prev < 10_000) return;
      window.sessionStorage.setItem(guardKey, String(Date.now()));
    } catch {
      // Ignore storage access errors in restricted contexts
    }
    reloadingForUpdate = true;
    window.location.reload();
  });

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const checkForSwUpdate = () => {
        if (!navigator.onLine) return;
        const now = Date.now();
        if (now - lastUpdateCheckAt < 60_000) return;
        lastUpdateCheckAt = now;
        void registration.update().catch(() => {});
      };

      window.setInterval(checkForSwUpdate, 15 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForSwUpdate();
        }
      });
      window.addEventListener('online', checkForSwUpdate);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
