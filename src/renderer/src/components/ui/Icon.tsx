import {
  ArrowLeftRight,
  Captions,
  CaptionsOff,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EllipsisVertical,
  EyeOff,
  FolderOpen,
  History,
  Image,
  Info,
  Maximize,
  Minimize,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
  type LucideIcon
} from 'lucide-react';

/**
 * Every glyph in the app, drawn from Lucide so they share one stroke, one
 * corner radius and one optical size. The set used to be hand-drawn paths with
 * a few Lucide ones mixed in, and the two families sat side by side in the
 * player and the top bar at visibly different weights.
 *
 * Lucide renders inline SVG, so the strict CSP is unaffected — nothing is
 * fetched and there is no icon font. Call sites still name icons rather than
 * importing components, so swapping a glyph is a change to this map alone.
 */
const ICONS = {
  search: Search,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  play: Play,
  plus: Plus,
  trash: Trash2,
  close: X,
  settings: Settings,
  swap: ArrowLeftRight,
  user: User,
  pause: Pause,
  'skip-back': RotateCcw,
  'skip-forward': RotateCw,
  volume: Volume2,
  mute: VolumeX,
  expand: Maximize,
  collapse: Minimize,
  more: EllipsisVertical,
  check: Check,
  'eye-off': EyeOff,
  maximize: Maximize,
  image: Image,
  pencil: Pencil,
  info: Info,
  refresh: RefreshCw,
  history: History,
  captions: Captions,
  'captions-off': CaptionsOff,
  folder: FolderOpen
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/**
 * Play and pause read as transport controls only when solid; outlined, the
 * play triangle looks like a "next" chevron at small sizes.
 */
const FILLED = new Set<IconName>(['play', 'pause']);

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
}

export function Icon({ name, size = 16, className }: IconProps): React.JSX.Element {
  const Glyph = ICONS[name];
  return (
    <Glyph
      className={className}
      size={size}
      /* Lucide's default is 2; 1.8 is what the app was drawn at, and keeps
         the glyphs from looking heavier than the 13px text beside them. */
      strokeWidth={1.8}
      fill={FILLED.has(name) ? 'currentColor' : 'none'}
      aria-hidden="true"
      focusable="false"
    />
  );
}
