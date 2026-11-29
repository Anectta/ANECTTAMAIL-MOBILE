import { useEffect, useState } from 'react';
import { Network } from '@capacitor/network';

/** true quando o aparelho está conectado por Wi-Fi (para mostrar imagens sem gastar dados móveis). */
export function useOnWifi(): boolean {
  const [wifi, setWifi] = useState(false);
  useEffect(() => {
    let alive = true;
    Network.getStatus()
      .then((s) => alive && setWifi(s.connected && s.connectionType === 'wifi'))
      .catch(() => undefined);
    const handle = Network.addListener('networkStatusChange', (s) => setWifi(s.connected && s.connectionType === 'wifi'));
    return () => {
      alive = false;
      void handle.then((h) => h.remove()).catch(() => undefined);
    };
  }, []);
  return wifi;
}
