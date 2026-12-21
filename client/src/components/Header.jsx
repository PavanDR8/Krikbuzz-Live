import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Header() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <header className="sticky top-0 z-10 border-b border-white/10 bg-navy-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <Link to="/" className="text-lg font-extrabold tracking-tight">Krik<span className="text-live">buzz</span> <span className="text-ai">Live</span></Link>
        {user ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-slate-300 sm:inline">{user.name}{user.role === 'admin' && ' (admin)'}</span>
            <button className="btn btn-ghost" onClick={() => { logout(); nav('/login'); }}>Log out</button>
          </div>
        ) : (
          <nav className="flex gap-2"><Link className="btn btn-ghost" to="/login">Log in</Link><Link className="btn btn-primary" to="/signup">Sign up</Link></nav>
        )}
      </div>
    </header>
  );
}
