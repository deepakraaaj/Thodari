import type { ReactNode } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAppStore } from './stores/appStore';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { HomeScreen } from './screens/HomeScreen';
import { JoinRoomScreen } from './screens/JoinRoomScreen';
import { CreateRoomScreen } from './screens/CreateRoomScreen';
import { ActiveRideScreen } from './screens/ActiveRideScreen';
import { PostRideScreen } from './screens/PostRideScreen';

/** Screens that need a profile send first-timers through onboarding (keeping any invite code). */
function NeedsUser({ children }: { children: ReactNode }) {
  const user = useAppStore((s) => s.user);
  const { search } = useLocation();
  return user ? <>{children}</> : <Navigate to={`/welcome${search}`} replace />;
}

export function App() {
  const location = useLocation();
  return (
    <div className="page-in" key={location.pathname}>
      <Routes location={location}>
        <Route path="/welcome" element={<WelcomeScreen />} />
        <Route path="/" element={<NeedsUser><HomeScreen /></NeedsUser>} />
        <Route path="/join" element={<NeedsUser><JoinRoomScreen /></NeedsUser>} />
        <Route path="/create" element={<NeedsUser><CreateRoomScreen /></NeedsUser>} />
        <Route path="/active-ride" element={<NeedsUser><ActiveRideScreen /></NeedsUser>} />
        <Route path="/post-ride" element={<PostRideScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
