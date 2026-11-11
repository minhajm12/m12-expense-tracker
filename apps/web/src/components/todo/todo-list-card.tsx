'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { TodoList } from '@finora/shared';
import { TodoIcon, getTodoColor } from './todo-icons';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MoreHorizontal, Edit2, Trash2, CheckSquare } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TodoListCardProps {
  list: TodoList;
  onEdit: (list: TodoList) => void;
  onDelete: (list: TodoList) => void;
}

export function TodoListCard({ list, onEdit, onDelete }: TodoListCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const color = getTodoColor(list.color);

  const total = list.totalTaskCount || 0;
  const completed = list.completedTaskCount || 0;
  const pending = list.pendingTaskCount !== undefined ? list.pendingTaskCount : Math.max(0, total - completed);
  const percent = list.completionPercentage || (total > 0 ? Math.round((completed / total) * 100) : 0);

  return (
    <Card className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-border bg-card/60 p-5 shadow-xs transition-all duration-200 hover:border-primary/40 hover:bg-card hover:shadow-md">
      {/* Top Header */}
      <div className="flex items-start justify-between gap-3">
        <Link href={`/todo/${list.id}`} className="flex items-center gap-3 flex-1 min-w-0">
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105',
              color.bg,
              color.text,
              color.border
            )}
          >
            <TodoIcon name={list.icon} className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate font-semibold text-sm text-foreground group-hover:text-primary transition-colors">
                {list.name}
              </h3>
              {list.listType === 'checklist' && (
                <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-muted text-[10px] font-medium text-muted-foreground border border-border">
                  <CheckSquare className="h-2.5 w-2.5" />
                  Checklist
                </span>
              )}
            </div>
            {list.description && (
              <p className="truncate text-xs text-muted-foreground mt-0.5">
                {list.description}
              </p>
            )}
          </div>
        </Link>

        {/* Action Menu */}
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
              onClick={(e) => e.stopPropagation()}
              aria-label="More actions"
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-40 p-1">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onEdit(list);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-muted transition-colors text-left"
            >
              <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Edit List</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onDelete(list);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-destructive hover:bg-destructive/10 transition-colors text-left"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete List</span>
            </button>
          </PopoverContent>
        </Popover>
      </div>

      {/* Progress & Stats Area */}
      <Link href={`/todo/${list.id}`} className="mt-5 block pt-1">
        <div className="space-y-2">
          {/* Progress Bar */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
            <div
              className={cn(
                'h-full transition-all duration-300 rounded-full',
                percent === 100 ? 'bg-emerald-500' : 'bg-primary'
              )}
              style={{ width: `${percent}%` }}
            />
          </div>

          {/* Counts */}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              <strong className="text-foreground font-semibold">{completed}</strong> of {total} completed
            </span>
            <span className="font-medium">
              {percent}% {pending > 0 && <span className="text-muted-foreground/70">({pending} left)</span>}
            </span>
          </div>
        </div>
      </Link>
    </Card>
  );
}
