import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useGroupState } from '../../hooks/useGroupState';
import { useHaptics } from '../../hooks/useHaptics';
import { speak } from '../../services/voiceControl';
import { RidePermissions } from '../../services/ridePermissions';
import { motionOf, navigateTo, placeName, relativeTo } from '../../services/whereabouts';
import { haversineMeters } from '../../utils/math';
import { useAppStore } from '../../stores/appStore';
import type { MemberLocation } from '../../types';

interface Focus {
  userId: string;   // who the card is about
  aboutMe: boolean; // I'm the one away: card points me to the nearest rider
  place: string | null;
}

const initials = (name: string) =>
  name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

/**
 * Separation alert that answers "where are they?": place, distance and
 * direction from me, stopped or moving, plus one-tap navigation.
 * Screen on: card + haptic/voice. Locked: high-priority notification.
 */
export function SeparationAlert() {
  const { members, separatedMembers, suppressVisual, context } = useGroupState();
  const { fire }        = useHaptics();
  const myPosition      = useAppStore((s) => s.myPosition);
  const myId            = useAppStore((s) => s.user?.id);
  const alertPreference = useAppStore((s) => s.alertPreference);
  const isAlertsMuted   = useAppStore((s) => s.isAlertsMuted);

  const [focus, setFocus] = useState<Focus | null>(null);
  const prevIds = useRef<Set<string>>(new Set());

  const announce = (title: string, body: string, separated: boolean) => {
    if (isAlertsMuted || alertPreference === 'silent') return;
    if (document.visibilityState === 'hidden' && Capacitor.getPlatform() === 'android') {
      RidePermissions.notifyAlert({ title, body }).catch(() => {});
      return;
    }
    fire(separated ? 'separated' : 'allGood');
    if (alertPreference === 'voice') speak(`${title}. ${body}`);
  };

  const separatedKey = separatedMembers.map((m) => m.userId).sort().join(',');

  useEffect(() => {
    const ids = new Set(separatedMembers.map((m) => m.userId));
    const newly = separatedMembers.filter((m) => !prevIds.current.has(m.userId));
    const hadAny = prevIds.current.size > 0;
    prevIds.current = ids;

    if (ids.size === 0) {
      setFocus(null);
      if (hadAny) announce('Group together', 'Everyone is back together.', false);
      return;
    }
    if (newly.length === 0) return;

    const others = newly.filter((m) => m.userId !== myId);
    const aboutMe = others.length === 0;
    const target = aboutMe ? nearestTo(myPosition, members, myId) : others[0];
    if (!target) return;

    let cancelled = false;
    (async () => {
      const place = await placeName(target.lat, target.lng);
      if (cancelled) return;
      setFocus({ userId: target.userId, aboutMe, place });

      const where = [relativeTo(myPosition, target), motionOf(target), place && `near ${place}`]
        .filter(Boolean).join(', ');
      const more = others.length > 1 ? ` (+${others.length - 1} more)` : '';
      announce(
        aboutMe ? "You're away from the group" : `${target.displayName} got separated${more}`,
        aboutMe ? `Nearest is ${target.displayName}: ${where}.` : `${where}.`,
        true
      );
    })();
    return () => { cancelled = true; };
  }, [separatedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live values: distance and motion refresh on every sync while the card is up.
  const member = focus && members.find((m) => m.userId === focus.userId);
  if (!focus || !member || suppressVisual) return null;

  const walking = context === 'trekking' || context === 'pilgrimage' || context === 'family' || context === 'tour_guide';
  const motion = motionOf(member);

  return (
    <div className="sep-alert" role="alert" aria-live="assertive">
      <div className="sep-head">
        <div className="sep-avatar" style={{ background: member.avatarColor }}>{initials(member.displayName)}</div>
        <div className="sep-title">
          {focus.aboutMe ? "You're away from the group" : `${member.displayName} got separated`}
          {focus.aboutMe && <span className="sep-sub">Nearest rider: {member.displayName}</span>}
        </div>
      </div>

      {focus.place && (
        <div className="sep-place">
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor" />
          </svg>
          Near {focus.place}
        </div>
      )}
      <div className="sep-meta">
        {relativeTo(myPosition, member)}
        {motion && <> · <span className={member.stoppedSince !== null ? 'sep-stopped' : ''}>{motion}</span></>}
      </div>

      <div className="sep-actions">
        <button className="sep-btn sep-btn--primary" onClick={() => navigateTo(member, walking)}>
          Navigate to {member.displayName.split(' ')[0]}
        </button>
        <button className="sep-btn" onClick={() => setFocus(null)}>OK</button>
      </div>

      <style>{`
        .sep-alert {
          pointer-events: auto;
          width: min(100%, 440px);
          background: #fff;
          color: var(--gt-ink, #11201A);
          border-radius: 24px;
          padding: 18px 18px 16px;
          box-shadow: 0 14px 34px rgba(17, 32, 26, 0.22);
          font-family: var(--gt-font, inherit);
          animation: sep-in 0.32s cubic-bezier(.2, .9, .3, 1.2);
        }
        @keyframes sep-in { from { transform: translateY(-14px) scale(.97); opacity: 0; } }
        .sep-head { display: flex; align-items: center; gap: 12px; }
        .sep-avatar {
          width: 40px; height: 40px; border-radius: 50%; flex: none;
          display: flex; align-items: center; justify-content: center;
          color: #fff; font-weight: 900; font-size: 14px;
          box-shadow: 0 0 0 5px rgba(240, 86, 58, 0.18);
        }
        .sep-title { font-weight: 900; font-size: 18px; letter-spacing: -0.01em; display: flex; flex-direction: column; }
        .sep-sub { font-size: 12.5px; font-weight: 700; color: var(--gt-mute, #7C8A84); margin-top: 2px; }
        .sep-place { display: flex; align-items: center; gap: 6px; margin-top: 14px; font-weight: 800; font-size: 14.5px; color: var(--gt-em-d, #0B7D53); }
        .sep-meta { margin-top: 6px; font-weight: 700; font-size: 13.5px; color: var(--gt-mute, #7C8A84); }
        .sep-stopped { color: var(--gt-warn-d, #C13E26); }
        .sep-actions { display: flex; gap: 10px; margin-top: 16px; }
        .sep-btn {
          flex: 1; border: none; border-radius: 16px; padding: 14px 10px;
          font: inherit; font-weight: 900; font-size: 13.5px; letter-spacing: .05em; text-transform: uppercase;
          background: #fff; color: var(--gt-mute, #7C8A84);
          box-shadow: inset 0 0 0 2px var(--gt-line, #ECEFEA), 0 4px 0 var(--gt-line, #ECEFEA);
          transition: transform .09s ease, box-shadow .09s ease; cursor: pointer;
        }
        .sep-btn--primary { flex: 2; background: var(--gt-em, #0FA56E); color: #fff; box-shadow: 0 4px 0 var(--gt-em-d, #0B7D53); }
        .sep-btn:active { transform: translateY(4px); box-shadow: none; }
      `}</style>
    </div>
  );
}

function nearestTo(me: { lat: number; lng: number } | null, members: MemberLocation[], myId?: string) {
  if (!me) return null;
  let best: MemberLocation | null = null;
  let bestD = Infinity;
  for (const m of members) {
    if (m.userId === myId || m.status === 'offline') continue;
    const d = haversineMeters(me.lat, me.lng, m.lat, m.lng);
    if (d < bestD) { bestD = d; best = m; }
  }
  return best;
}
