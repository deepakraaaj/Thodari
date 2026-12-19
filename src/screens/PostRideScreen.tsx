import { useEffect } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { formatDistance } from '../utils/math';
import { Icon, type IconName } from '../components/ui/Icon';
import { ACTIVITIES, Mascot } from '../components/ui/kit';

function duration(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function PostRideScreen() {
  const navigate = useNavigate();
  const ride = useAppStore((s) => s.lastRide);

  // The ride is over: don't reopen it on next launch
  useEffect(() => useAppStore.setState({ activeRoom: null, rideStats: null }), []);

  const done = () => {
    useAppStore.getState().resetRideState();
    navigate('/', { replace: true });
  };

  if (!ride) return <Navigate to="/" replace />;

  const activity = ACTIVITIES[ride.context] ?? ACTIVITIES.biker;
  const regrouped = ride.alerts === 0;
  const stats: { icon: IconName; value: string; label: string }[] = [
    { icon: 'timer', value: duration(ride.endedAt - ride.startedAt), label: 'Time out' },
    { icon: 'path', value: formatDistance(ride.distanceM), label: 'You covered' },
    { icon: 'users-three', value: String(ride.maxRiders), label: ride.maxRiders === 1 ? 'Rider' : 'Riders' },
    { icon: 'bell', value: String(ride.alerts), label: ride.alerts === 1 ? 'Regroup alert' : 'Regroup alerts' },
  ];

  return (
    <div className="screen">
      <div className="screen-fill" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', paddingTop: 24 }}>
        <div className="pr-halo gt-pop"><Mascot size={110} mood="cheer" className="gt-bob" /></div>
        <p className="gt-label" style={{ marginTop: 18 }}>{activity.label} complete</p>
        <h1 className="gt-h1" style={{ marginTop: 6 }}>{ride.name}</h1>
        <p className="gt-sub" style={{ marginTop: 8, maxWidth: 300 }}>
          {ride.maxRiders <= 1
            ? 'Next time, share the code so your group can ride with you.'
            : regrouped
              ? 'Nobody got left behind. Smooth ride.'
              : `You regrouped ${ride.alerts === 1 ? 'once' : `${ride.alerts} times`}. Everyone made it.`}
        </p>

        <div className="pr-stats">
          {stats.map((s, i) => (
            <div key={s.label} className="pr-stat gt-card gt-pop" style={{ animationDelay: `${0.12 + i * 0.06}s` }}>
              <Icon name={s.icon} size={22} weight="duotone" color="var(--gt-em-d)" />
              <div className="pr-stat-value">{s.value}</div>
              <div className="pr-stat-label">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      <button className="gt-btn gt-btn--primary" onClick={done}>Done</button>

      <style>{`
        .pr-halo { width: 170px; height: 170px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
          background: radial-gradient(circle at 50% 42%, #fff 0%, var(--gt-em-soft) 68%, transparent 70%); }
        .pr-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; width: 100%; margin-top: 28px; }
        .pr-stat { padding: 16px 14px; text-align: left; }
        .pr-stat-value { font-weight: 900; font-size: 22px; letter-spacing: -.01em; margin-top: 8px; }
        .pr-stat-label { font-weight: 800; font-size: 12.5px; color: var(--gt-mute); }
      `}</style>
    </div>
  );
}
