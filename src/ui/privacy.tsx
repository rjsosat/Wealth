import { useSyncExternalStore } from 'react';

const KEY = 'wealth:hide-total';
const listeners = new Set<() => void>();

const read = (): boolean => {
  // Oculto hasta que el usuario elija mostrarlo: la app puede abrirse delante de otros.
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
};
let hidden = read();

/** Privacidad del total: recuerda la elección en este dispositivo. */
export function useHiddenTotal(): [boolean, () => void] {
  const value = useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => hidden);
  const toggle = () => {
    hidden = !hidden;
    try { localStorage.setItem(KEY, hidden ? '1' : '0'); } catch { /* solo esta sesión */ }
    listeners.forEach((fn) => fn());
  };
  return [value, toggle];
}
