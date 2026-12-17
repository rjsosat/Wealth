import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store/store';
import { LedgerSheet } from './LedgerSheet';

const REOPEN_AFTER = 30 * 60_000;

/**
 * Al abrir la app muestra los movimientos por confirmar, del más antiguo al más nuevo.
 * La ✕ solo cierra la ventana: nada se borra, y vuelve a salir la próxima vez que se abre la app.
 */
export function PendingPopup({ busy }: { busy: boolean }) {
  const { ledger, remote } = useStore();
  const [closed, setClosed] = useState(false);
  const [later, setLater] = useState<Set<string>>(new Set());
  // Espera la primera sincronización para no mostrar algo ya confirmado en otro dispositivo.
  const [armed, setArmed] = useState(false);
  const synced = !!remote && !remote.syncing && !remote.error && !!remote.lastSync;
  useEffect(() => { if (synced) setArmed(true); }, [synced]);

  // En el iPhone la app queda en memoria: volver tras un rato cuenta como abrirla.
  const hiddenAt = useRef<number | null>(null);
  const reload = remote?.reload;
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hiddenAt.current = Date.now(); return; }
      if (hiddenAt.current && Date.now() - hiddenAt.current > REOPEN_AFTER) {
        setClosed(false);
        setLater(new Set());
        setArmed(false);
        reload?.();
      }
      hiddenAt.current = null;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [reload]);

  const pending = useMemo(() => (ledger ? [...ledger.rows.values()] : [])
    .filter((r) => r.confirmation?.toLowerCase() === 'pending')
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date)), [ledger]);
  const queue = pending.filter((r) => !later.has(r.id));
  // Es parte de abrir la app: si ya se revisó todo o el usuario está en otra cosa, no interrumpe después.
  const done = armed && (!queue.length || busy);
  useEffect(() => { if (done) setClosed(true); }, [done]);

  if (!ledger || !armed || closed || busy || !queue.length) return null;
  const current = queue[0];
  return (
    <LedgerSheet key={current.id} ledger={ledger} id={current.id} onClose={() => setClosed(true)}
      review={{ count: pending.length, onLater: () => setLater((s) => new Set(s).add(current.id)) }} />
  );
}
