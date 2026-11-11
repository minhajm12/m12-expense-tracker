'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { TodoTask } from '@finora/shared';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  MoreHorizontal,
  Edit2,
  Trash2,
  Calendar,
  Repeat,
  AlertCircle,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { TodoIcon, getTodoColor } from './todo-icons';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface TodoTaskItemProps {
  task: TodoTask;
  showList?: boolean;
  canReorder?: boolean;
  onToggle: (task: TodoTask) => void | Promise<void>;
  onEdit: (task: TodoTask) => void;
  onDelete: (task: TodoTask) => void;
  onMoveUp?: (task: TodoTask) => void;
  onMoveDown?: (task: TodoTask) => void;
}

export function TodoTaskItem({
  task,
  showList = false,
  canReorder = false,
  onToggle,
  onEdit,
  onDelete,
  onMoveUp,
  onMoveDown,
}: TodoTaskItemProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isToggling, setIsToggling] = useState(false);

  const handleCheckboxChange = async () => {
    if (isToggling) return;
    try {
      setIsToggling(true);
      await onToggle(task);
    } finally {
      setIsToggling(false);
    }
  };

  // Determine overdue status
  const isOverdue = React.useMemo(() => {
    if (task.isCompleted || !task.dueDate || task.taskType !== 'one_time') return false;
    const due = new Date(task.dueDate);
    const now = new Date();
    // Compare YYYY-MM-DD
    const dueDay = due.toISOString().split('T')[0];
    const nowDay = now.toISOString().split('T')[0];
    return dueDay < nowDay;
  }, [task.dueDate, task.isCompleted, task.taskType]);

  const formattedDueDate = React.useMemo(() => {
    if (!task.dueDate) return null;
    try {
      const d = new Date(task.dueDate);
      return d.toLocaleDateString('en-IN', {
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return null;
    }
  }, [task.dueDate]);

  const listColor = getTodoColor(task.listColor);

  return (
    <div
      className={cn(
        'group flex items-start justify-between gap-3 p-3.5 rounded-xl border transition-all duration-150',
        task.isCompleted
          ? 'bg-muted/20 border-border/60 text-muted-foreground opacity-80'
          : 'bg-card border-border hover:border-primary/30 hover:shadow-xs'
      )}
    >
      {/* Left: Reorder controls + Checkbox */}
      <div className="flex items-start gap-2.5 pt-0.5 shrink-0">
        {canReorder && (
          <div className="flex flex-col -my-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              disabled={!onMoveUp}
              onClick={() => onMoveUp && onMoveUp(task)}
              className="text-muted-foreground hover:text-foreground disabled:opacity-30 p-0.5"
              title="Move up"
            >
              <ChevronUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!onMoveDown}
              onClick={() => onMoveDown && onMoveDown(task)}
              className="text-muted-foreground hover:text-foreground disabled:opacity-30 p-0.5"
              title="Move down"
            >
              <ChevronDown className="h-3 w-3" />
            </button>
          </div>
        )}

        <Checkbox
          checked={task.isCompleted}
          disabled={isToggling}
          onCheckedChange={handleCheckboxChange}
          aria-label={`Mark "${task.title}" as ${task.isCompleted ? 'pending' : 'completed'}`}
          className="mt-0.5"
        />
      </div>

      {/* Center: Title, Notes & Badges */}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            onClick={handleCheckboxChange}
            className={cn(
              'cursor-pointer select-none text-sm font-medium transition-colors break-words',
              task.isCompleted
                ? 'line-through text-muted-foreground'
                : 'text-foreground hover:text-primary'
            )}
          >
            {task.title}
          </span>
        </div>

        {task.description && (
          <p
            className={cn(
              'text-xs mt-1 leading-relaxed break-words',
              task.isCompleted ? 'text-muted-foreground/60 line-through' : 'text-muted-foreground'
            )}
          >
            {task.description}
          </p>
        )}

        {/* Metadata Badges */}
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          {/* Source List Badge */}
          {showList && task.listName && (
            <Link
              href={`/todo/${task.listId}`}
              className={cn(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors hover:opacity-80',
                listColor.bg,
                listColor.text,
                listColor.border
              )}
            >
              <TodoIcon name={task.listIcon} className="h-2.5 w-2.5" />
              <span>{task.listName}</span>
            </Link>
          )}

          {/* Priority Badge */}
          {task.priority && task.priority !== 'none' && (
            <span
              className={cn(
                'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider',
                task.priority === 'high'
                  ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                  : task.priority === 'medium'
                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                  : 'bg-muted text-muted-foreground border border-border'
              )}
            >
              {task.priority}
            </span>
          )}

          {/* Due Date Badge */}
          {formattedDueDate && (
            <span
              className={cn(
                'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border',
                isOverdue
                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                  : 'bg-muted/60 text-muted-foreground border-border'
              )}
            >
              {isOverdue ? <AlertCircle className="h-2.5 w-2.5" /> : <Calendar className="h-2.5 w-2.5" />}
              <span>{isOverdue ? `Overdue (${formattedDueDate})` : formattedDueDate}</span>
            </span>
          )}

          {/* Recurrence Badge */}
          {task.taskType === 'recurring' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 text-[10px] font-medium">
              <Repeat className="h-2.5 w-2.5" />
              <span>
                {task.recurrence === 'daily'
                  ? 'Daily'
                  : task.recurrenceDays && task.recurrenceDays.length > 0
                  ? `Weekly (${task.recurrenceDays.map((d) => WEEKDAYS[d]).join(', ')})`
                  : 'Weekly'}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Right: Actions Menu */}
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground shrink-0"
            aria-label="Task options"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-36 p-1">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onEdit(task);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-muted transition-colors text-left"
          >
            <Edit2 className="h-3 w-3 text-muted-foreground" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onDelete(task);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-destructive hover:bg-destructive/10 transition-colors text-left"
          >
            <Trash2 className="h-3 w-3" />
            <span>Delete</span>
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
}
