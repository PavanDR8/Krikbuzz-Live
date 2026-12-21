import { Navigate, Route, Routes } from 'react-router-dom';
import Header from './components/Header.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import AuthPage from './pages/AuthPage.jsx';
import MatchPage from './pages/MatchPage.jsx';

export default function App() {
  return (
    <>
      <a href="#main" className="sr-only-live focus:not-sr-only">Skip to content</a>
      <Header />
      <div id="main">
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
          <Route path="/match/:id?" element={<ProtectedRoute><MatchPage /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/match/demo" replace />} />
        </Routes>
      </div>
    </>
  );
}
