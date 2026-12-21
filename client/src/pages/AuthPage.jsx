import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup';
  const { login, signup } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (isSignup) await signup(f.name, f.email, f.password); else await login(f.email, f.password);
      nav(loc.state?.from || '/match/demo', { replace: true });
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  return (
    <main className="mx-auto max-w-sm px-4 py-10">
      <form onSubmit={submit} className="card space-y-4" aria-labelledby="auth-h">
        <h1 id="auth-h" className="text-xl font-bold">{isSignup ? 'Create your fan account' : 'Welcome back'}</h1>
        {isSignup && (<div><label htmlFor="name" className="mb-1 block text-sm">Name</label><input id="name" className="input" required maxLength={60} value={f.name} onChange={set('name')} autoComplete="name" /></div>)}
        <div><label htmlFor="email" className="mb-1 block text-sm">Email</label><input id="email" type="email" className="input" required value={f.email} onChange={set('email')} autoComplete="email" /></div>
        <div><label htmlFor="password" className="mb-1 block text-sm">Password</label><input id="password" type="password" className="input" required minLength={isSignup ? 8 : 1} value={f.password} onChange={set('password')} autoComplete={isSignup ? 'new-password' : 'current-password'} />
          {isSignup && <p className="mt-1 text-xs text-slate-400">At least 8 characters.</p>}</div>
        {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : isSignup ? 'Sign up' : 'Log in'}</button>
        <p className="text-center text-sm text-slate-400">{isSignup ? <>Already a fan? <Link className="text-ai underline" to="/login">Log in</Link></> : <>New here? <Link className="text-ai underline" to="/signup">Create an account</Link></>}</p>
      </form>
    </main>
  );
}
