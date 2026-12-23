import type { ComponentType, CSSProperties } from 'react';
import {
  Alarm, ArrowLeft, BookmarkSimple, ArrowRight, Backpack, Bell, Broadcast, CaretDown, CaretRight, CaretUp,
  Car, Check, CheckCircle, ClockCounterClockwise, Compass, Copy, Crosshair, Eye,
  FlagCheckered, FlowerLotus, GasPump, GearSix, Hand, Info, Key, Lightning,
  Lock, MagnifyingGlass, MapPin, MapTrifold, Microphone, Motorcycle, Mountains,
  NavigationArrow, Package, Path, PlayCircle, Plus, QrCode, ShareNetwork, ShieldCheck, SignOut,
  SpeakerHigh, SpeakerSlash, Timer, Trash, User, Users, UsersThree, Vibrate, Warning,
  WarningCircle, X,
} from '@phosphor-icons/react';
import type { IconProps as PhosphorProps, IconWeight } from '@phosphor-icons/react';

/** One icon family (Phosphor) for the whole app. Never use emoji in UI. */
const ICONS = {
  // general UI
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'chevron-right': CaretRight,
  'chevron-up': CaretUp,
  'chevron-down': CaretDown,
  check: Check,
  'check-circle': CheckCircle,
  'alert-circle': WarningCircle,
  warning: Warning,
  info: Info,
  play: PlayCircle,
  plus: Plus,
  x: X,
  trash: Trash,
  search: MagnifyingGlass,
  settings: GearSix,
  'log-out': SignOut,
  copy: Copy,
  qr: QrCode,
  'share-2': ShareNetwork,
  key: Key,
  lock: Lock,
  history: ClockCounterClockwise,
  timer: Timer,
  zap: Lightning,
  bell: Bell,
  alarm: Alarm,
  bookmark: BookmarkSimple,
  // people & places
  user: User,
  users: Users,
  'users-three': UsersThree,
  map: MapTrifold,
  'map-pin': MapPin,
  compass: Compass,
  navigate: NavigationArrow,
  crosshair: Crosshair,
  path: Path,
  broadcast: Broadcast,
  // alert modes
  eye: Eye,
  shield: ShieldCheck,
  vibrate: Vibrate,
  volume: SpeakerHigh,
  silence: SpeakerSlash,
  mic: Microphone,
  // activities
  motorcycle: Motorcycle,
  mountains: Mountains,
  car: Car,
  lotus: FlowerLotus,
  backpack: Backpack,
  package: Package,
  // ride pins
  hand: Hand,
  'gas-pump': GasPump,
  flag: FlagCheckered,
} satisfies Record<string, ComponentType<PhosphorProps>>;

export type IconName = keyof typeof ICONS;

interface IconProps {
  name: IconName;
  size?: number | string;
  weight?: IconWeight;
  className?: string;
  style?: CSSProperties;
  color?: string;
}

export function Icon({ name, size = 24, weight = 'bold', className, style, color }: IconProps) {
  const Cmp = ICONS[name];
  if (!Cmp) return null;
  return (
    <Cmp
      size={size}
      weight={weight}
      color={color}
      className={`icon icon-${name} ${className || ''}`}
      style={style}
      aria-hidden="true"
    />
  );
}
