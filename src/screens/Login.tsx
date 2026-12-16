import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export function Login({ client }: { client: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setMsg({ kind: 'error', text: error.message === 'Invalid login credentials' ? 'Email o contraseña incorrectos.' : error.message });
  };

  const magicLink = async () => {
    if (!email.trim()) { setMsg({ kind: 'error', text: 'Escribe tu email primero.' }); return; }
    setBusy(true);
    setMsg(null);
    const { error } = await client.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + window.location.pathname },
    });
    setBusy(false);
    setMsg(error ? { kind: 'error', text: error.message } : { kind: 'info', text: 'Te enviamos un enlace para entrar. Ábrelo en este dispositivo.' });
  };

  return (
    <div className="app">
      <main className="screen" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingBottom: 'calc(var(--sab) + 32px)' }}>
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <img src="./icon.svg" alt="" width={72} height={72} style={{ borderRadius: 18 }} />
          <h1 style={{ fontSize: 30, margin: '14px 0 4px' }}>Wealth</h1>
          <p className="muted" style={{ margin: 0 }}>Entra para ver tus finanzas.</p>
        </div>
        <form onSubmit={signIn} className="card">
          <label className="field"><span>Email</span>
            <input className="input" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="field"><span>Contraseña</span>
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {msg && <p className={`small ${msg.kind === 'error' ? 'neg' : 'pos'}`} role="alert">{msg.text}</p>}
          <button className="btn" type="submit" disabled={busy || !email || !password}>{busy ? 'Entrando…' : 'Entrar'}</button>
          <button className="btn secondary" type="button" disabled={busy} onClick={magicLink}>Enviarme un enlace por email</button>
        </form>
      </main>
    </div>
  );
}
