'use client';

import React, { useState } from 'react';
import { Plus, CornerDownLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TodoTaskInlineInputProps {
  placeholder?: string;
  onAddTask: (title: string) => Promise<boolean>;
  className?: string;
}

export function TodoTaskInlineInput({
  placeholder = '+ Add a task, press Enter to save...',
  onAddTask,
  className,
}: TodoTaskInlineInputProps) {
  const [title, setTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || isSubmitting) return;

    try {
      setIsSubmitting(true);
      const success = await onAddTask(trimmed);
      if (success) {
        setTitle('');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={cn(
        'relative flex items-center rounded-xl border border-dashed border-border bg-card/40 px-3 py-2.5 transition-all focus-within:border-primary focus-within:bg-card focus-within:ring-1 focus-within:ring-primary',
        className
      )}
    >
      <Plus className="h-4 w-4 text-muted-foreground mr-2.5 shrink-0" />
      <input
        type="text"
        value={title}
        disabled={isSubmitting}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={isSubmitting ? 'Adding task...' : placeholder}
        className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground/60 outline-none"
      />
      {title.trim().length > 0 && (
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex h-6 items-center gap-1 rounded-md bg-primary px-2 text-[10px] font-semibold text-primary-foreground shadow-xs shrink-0 transition-opacity hover:opacity-90"
        >
          <span>Add</span>
          <CornerDownLeft className="h-2.5 w-2.5" />
        </button>
      )}
    </form>
  );
}
