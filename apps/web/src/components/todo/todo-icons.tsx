'use client';

import React from 'react';
import {
  Briefcase,
  ShoppingCart,
  Home,
  CheckSquare,
  Dumbbell,
  BookOpen,
  Heart,
  Folder,
  Star,
  Gift,
  Coffee,
  List,
  Sparkles,
  Clock,
  Flag,
  Zap,
  LucideIcon,
} from 'lucide-react';

export const TODO_ICON_OPTIONS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'list', label: 'List', icon: List },
  { id: 'briefcase', label: 'Work', icon: Briefcase },
  { id: 'shopping-cart', label: 'Grocery', icon: ShoppingCart },
  { id: 'home', label: 'Home', icon: Home },
  { id: 'check-square', label: 'Checklist', icon: CheckSquare },
  { id: 'dumbbell', label: 'Fitness', icon: Dumbbell },
  { id: 'book-open', label: 'Learning', icon: BookOpen },
  { id: 'heart', label: 'Health', icon: Heart },
  { id: 'folder', label: 'Projects', icon: Folder },
  { id: 'star', label: 'Important', icon: Star },
  { id: 'gift', label: 'Shopping', icon: Gift },
  { id: 'coffee', label: 'Habits', icon: Coffee },
  { id: 'sparkles', label: 'Ideas', icon: Sparkles },
  { id: 'clock', label: 'Routine', icon: Clock },
  { id: 'flag', label: 'Goals', icon: Flag },
  { id: 'zap', label: 'Quick', icon: Zap },
];

export const TODO_COLOR_OPTIONS = [
  { id: 'zinc', label: 'Neutral', bg: 'bg-zinc-500/10', text: 'text-zinc-400', border: 'border-zinc-500/20', dot: 'bg-zinc-400' },
  { id: 'blue', label: 'Blue', bg: 'bg-blue-500/10', text: 'text-blue-400', border: 'border-blue-500/20', dot: 'bg-blue-400' },
  { id: 'emerald', label: 'Emerald', bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/20', dot: 'bg-emerald-400' },
  { id: 'amber', label: 'Amber', bg: 'bg-amber-500/10', text: 'text-amber-400', border: 'border-amber-500/20', dot: 'bg-amber-400' },
  { id: 'rose', label: 'Rose', bg: 'bg-rose-500/10', text: 'text-rose-400', border: 'border-rose-500/20', dot: 'bg-rose-400' },
  { id: 'purple', label: 'Purple', bg: 'bg-purple-500/10', text: 'text-purple-400', border: 'border-purple-500/20', dot: 'bg-purple-400' },
  { id: 'cyan', label: 'Cyan', bg: 'bg-cyan-500/10', text: 'text-cyan-400', border: 'border-cyan-500/20', dot: 'bg-cyan-400' },
];

export function getTodoColor(colorId?: string) {
  return (
    TODO_COLOR_OPTIONS.find((c) => c.id === colorId) ||
    TODO_COLOR_OPTIONS[0]
  );
}

export function TodoIcon({
  name,
  className = 'h-4 w-4',
}: {
  name?: string;
  className?: string;
}) {
  const match = TODO_ICON_OPTIONS.find((item) => item.id === name);
  const IconComponent = match ? match.icon : List;
  return <IconComponent className={className} />;
}
