import { Activity, CalendarDays, Disc3, Home, Lightbulb, Link2, ListChecks, Music2, Palette, Send, Trash2, Clapperboard, type LucideIcon } from 'lucide-react';
import type { Section } from '../../shared/types';

export interface NavItem { id: Section; to: string; label: string; short: string; icon: LucideIcon }
export const NAV: NavItem[] = [
  { id: 'home', to: '/', label: 'Home', short: 'Home', icon: Home },
  { id: 'beats', to: '/beats', label: 'Beats', short: 'Beats', icon: Music2 },
  { id: 'queue', to: '/queue', label: 'Visuals queue', short: 'Queue', icon: Clapperboard },
  { id: 'post', to: '/post', label: 'Ready to post', short: 'Post', icon: Send },
  { id: 'calendar', to: '/calendar', label: 'Calendar', short: 'Calendar', icon: CalendarDays },
  { id: 'links', to: '/links', label: 'Links', short: 'Links', icon: Link2 },
  { id: 'tracker', to: '/tracker', label: 'Tracker', short: 'Tracker', icon: ListChecks },
  { id: 'releases', to: '/releases', label: 'Releases', short: 'Releases', icon: Disc3 },
  { id: 'ideas', to: '/ideas', label: 'Ideas', short: 'Ideas', icon: Lightbulb },
  { id: 'brand', to: '/brand', label: 'Brand kit', short: 'Brand', icon: Palette },
  { id: 'activity', to: '/activity', label: 'Activity', short: 'Activity', icon: Activity },
  { id: 'trash', to: '/trash', label: 'Trash', short: 'Trash', icon: Trash2 },
];
export const TABS: Section[] = ['home', 'beats', 'queue', 'post'];
