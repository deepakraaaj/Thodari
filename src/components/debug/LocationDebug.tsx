import { useAppStore } from '../../stores/appStore';

export function LocationDebug() {
  const myPosition = useAppStore((s) => s.myPosition);
  const user = useAppStore((s) => s.user);
  const activeRoom = useAppStore((s) => s.activeRoom);
  const groupState = useAppStore((s) => s.groupState);

  if (!user || !activeRoom || !myPosition) {
    return (
      <div className="location-debug">
        <h3>⚠️ Debug: Waiting for data...</h3>
        <p>user: {user?.id}</p>
        <p>activeRoom: {activeRoom?.id}</p>
        <p>myPosition: {myPosition ? 'present' : 'null'}</p>
      </div>
    );
  }

  return (
    <div className="location-debug">
      <div className="debug-card">
        <h3>📍 MY POSITION (filtered)</h3>
        <code>
          Lat: {myPosition.lat.toFixed(6)}<br />
          Lng: {myPosition.lng.toFixed(6)}<br />
          Accuracy: {myPosition.accuracy?.toFixed(1)}m<br />
          Timestamp: {new Date(myPosition.timestamp).toLocaleTimeString()}
        </code>
      </div>

      <div className="debug-card">
        <h3>👥 GROUP STATE (All Members)</h3>
        {groupState?.members.length ? (
          groupState.members.map((member) => (
            <div key={member.userId} style={{ marginBottom: '12px', paddingBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
              <strong>{member.displayName}</strong> {member.userId === user.id && '(me)'}
              <br />
              <code style={{ fontSize: '11px' }}>
                Lat: {member.lat.toFixed(6)}<br />
                Lng: {member.lng.toFixed(6)}<br />
                Status: {member.status}
              </code>
            </div>
          ))
        ) : (
          <span style={{ color: '#ef4444' }}>❌ No members in group state</span>
        )}
      </div>

      <style>{`
        .location-debug {
          position: fixed;
          bottom: 20px;
          right: 20px;
          width: 350px;
          max-height: 80vh;
          overflow-y: auto;
          background: rgba(24, 24, 27, 0.95);
          border: 2px solid var(--color-accent);
          border-radius: 12px;
          padding: 16px;
          font-size: 12px;
          color: #fff;
          z-index: 500;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
        }

        .location-debug h3 {
          margin: 0 0 8px 0;
          font-size: 13px;
          font-weight: 700;
          color: var(--color-accent);
        }

        .location-debug code {
          display: block;
          background: rgba(0, 0, 0, 0.3);
          padding: 8px;
          border-radius: 6px;
          font-family: var(--font-mono);
          font-size: 11px;
          line-height: 1.4;
          white-space: pre-wrap;
          word-break: break-all;
        }

        .debug-card {
          margin-bottom: 12px;
          padding-bottom: 12px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.1);
        }

        .debug-card:last-child {
          border-bottom: none;
          margin-bottom: 0;
        }
      `}</style>
    </div>
  );
}
