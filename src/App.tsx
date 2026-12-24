import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useAppStore } from './stores/appStore';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { HomeScreen } from './screens/HomeScreen';
import { JoinRoomScreen } from './screens/JoinRoomScreen';
import { CreateRoomScreen } from './screens/CreateRoomScreen';
import { TrackFriendScreen } from './screens/TrackFriendScreen';
import { ActiveRideScreen } from './screens/ActiveRideScreen';
import { PostRideScreen } from './screens/PostRideScreen';
import { DestinationScreen } from './screens/DestinationScreen';
import { StopsScreen } from './screens/StopsScreen';
import { HowItWorksScreen } from './screens/HowItWorksScreen';
import { TripScreen } from './screens/TripScreen';
import { Loading } from './components/Loading';
import { MetSheet } from './components/trip/MetSheet';
import { RideGate } from './components/ride/RideGate';
import { WakeOverlay } from './components/trip/WakeOverlay';
import { useSoloAlarmTracking } from './hooks/useSoloAlarmTracking';
import { useLockedTalkSetup } from './services/lockedTalk';
import { useRideTracking } from './hooks/useRideTracking';

/** Screens that need a profile send first-timers through onboarding (keeping any invite code). */
function NeedsUser({ children }: { children: ReactNode }) {
  const user = useAppStore((s) => s.user);
  const { search } = useLocation();
  return user ? <>{children}</> : <Navigate to={`/welcome${search}`} replace />;
}

/** Invite links (https://…/j/CODE or thodari://join/CODE) open the app; send them to the join flow. */
function useInviteLinks() {
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  navRef.current = navigate;
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let last = '';
    const open = (url?: string) => {
      const code = url?.match(/(?:\/j\/|join\/)([A-Za-z0-9]{6})/)?.[1]?.toUpperCase();
      if (!code || url === last) return;
      last = url!;
      const { user, activeRoom } = useAppStore.getState();
      if (activeRoom?.code === code) navRef.current('/active-ride'); // already riding with them
      else navRef.current(user ? `/join?code=${code}` : `/welcome?join=${code}`);
    };
    // Runs once: getLaunchUrl keeps returning the launch link, so re-running would re-open it.
    CapApp.getLaunchUrl().then((r) => open(r?.url));
    const sub = CapApp.addListener('appUrlOpen', (e) => open(e.url));
    return () => { sub.then((h) => h.remove()); };
  }, []);
}

/** Android's Back: closes an open sheet, else goes back a screen; from a first screen or a ride, leaves the app running. */
function useBackButton() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const backRef = useRef<(canGoBack: boolean) => void>(() => {});
  backRef.current = (canGoBack) => {
    if (document.querySelector('.gt-sheet-backdrop')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    else if (['/', '/welcome', '/active-ride'].includes(pathname)) CapApp.minimizeApp();
    else if (canGoBack) navigate(-1);
    else navigate('/', { replace: true });
  };
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const sub = CapApp.addListener('backButton', (e) => backRef.current(e.canGoBack));
    return () => { sub.then((h) => h.remove()); };
  }, []);
}

/** The opening screen never stands between someone and a ride, a running alarm or an invite. */
function opensQuietly(path: string, search: string) {
  const { activeRoom, destination } = useAppStore.getState();
  return !['/', '/welcome'].includes(path) || search.includes('join=') || !!activeRoom || (!!destination && !destination.rang);
}

export function App() {
  const location = useLocation();
  const [loading, setLoading] = useState(() => !opensQuietly(location.pathname, location.search));
  // An invite link that opened the app arrives a moment after start-up
  useEffect(() => { if (opensQuietly(location.pathname, location.search)) setLoading(false); }, [location]);
  useInviteLinks();
  useBackButton();
  useSoloAlarmTracking();
  useLockedTalkSetup();
  // Not while still inviting (/create) or once the ride is over (/post-ride)
  useRideTracking(!['/create', '/post-ride'].includes(location.pathname));
  return (
    <div className="page-in" key={location.pathname}>
      {loading ? <Loading onDone={() => setLoading(false)} /> : <Routes location={location}>
        <Route path="/welcome" element={<WelcomeScreen />} />
        <Route path="/how" element={<HowItWorksScreen />} />
        <Route path="/" element={<NeedsUser><HomeScreen /></NeedsUser>} />
        <Route path="/join" element={<NeedsUser><JoinRoomScreen /></NeedsUser>} />
        <Route path="/create" element={<NeedsUser><CreateRoomScreen /></NeedsUser>} />
        <Route path="/track" element={<NeedsUser><TrackFriendScreen /></NeedsUser>} />
        <Route path="/active-ride" element={<NeedsUser><ActiveRideScreen /></NeedsUser>} />
        <Route path="/post-ride" element={<PostRideScreen />} />
        <Route path="/destination" element={<NeedsUser><DestinationScreen /></NeedsUser>} />
        <Route path="/stops" element={<NeedsUser><StopsScreen /></NeedsUser>} />
        <Route path="/trip" element={<NeedsUser><TripScreen /></NeedsUser>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>}
      {!loading && <RideGate />}
      <MetSheet />
      <WakeOverlay />
    </div>
  );
}
