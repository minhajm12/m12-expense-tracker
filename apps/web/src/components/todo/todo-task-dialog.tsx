'use client';

import React, { useState, useEffect, useRef } from 'react';
import { formatDateToInput } from '@finora/shared';
import {
  TodoList,
  TodoTask,
  TodoTaskPriority,
  TodoTaskRecurrence,
  TodoTaskType,
} from '@finora/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DatePicker } from '@/components/ui/date-picker';
import { cn } from '@/lib/utils';
import { TodoIcon, getTodoColor } from './todo-icons';

const WEEKDAYS = [
  { day: 0, label: 'Sun' },
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
  { day: 6, label: 'Sat' },
];

const PRIORITIES: { id: TodoTaskPriority; label: string; color: string }[] = [
  { id: 'none', label: 'None', color: 'text-muted-foreground' },
  { id: 'low', label: 'Low', color: 'text-blue-400' },
  { id: 'medium', label: 'Medium', color: 'text-amber-400' },
  { id: 'high', label: 'High', color: 'text-rose-400' },
];

interface TodoTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task?: TodoTask | null;
  lists: TodoList[];
  defaultListId?: string;
  onSave: (data: {
    listId: string;
    title: string;
    description?: string;
    priority: TodoTaskPriority;
    dueDate?: string | null;
    taskType: TodoTaskType;
    recurrence: TodoTaskRecurrence;
    recurrenceDays?: number[];
  }) => Promise<boolean>;
}

export function TodoTaskDialog({
  open,
  onOpenChange,
  task,
  lists,
  defaultListId,
  onSave,
}: TodoTaskDialogProps) {
  const isEditing = Boolean(task);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [listId, setListId] = useState(defaultListId || lists[0]?.id || '');
  const [priority, setPriority] = useState<TodoTaskPriority>('none');
  const [dueDate, setDueDate] = useState<string>('');
  const [recurrence, setRecurrence] = useState<TodoTaskRecurrence>('none');
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([1, 2, 3, 4, 5]); // default Mon-Fri
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (task) {
        setTitle(task.title);
        setDescription(task.description || '');
        setListId(task.listId);
        setPriority(task.priority || 'none');
        setDueDate(task.dueDate ? formatDateToInput(task.dueDate) : '');
        setRecurrence(task.recurrence || 'none');
        setRecurrenceDays(task.recurrenceDays || [1, 2, 3, 4, 5]);
      } else {
        setTitle('');
        setDescription('');
        setListId(defaultListId || lists[0]?.id || '');
        setPriority('none');
        setDueDate('');
        setRecurrence('none');
        setRecurrenceDays([1, 2, 3, 4, 5]);
      }
      setError(null);
    }
    wasOpenRef.current = open;
  }, [open, task, defaultListId, lists]);

  const toggleWeekday = (day: number) => {
    setRecurrenceDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Task title is required');
      return;
    }
    if (!listId) {
      setError('Please select a list');
      return;
    }
    if (recurrence === 'weekly' && recurrenceDays.length === 0) {
      setError('Please select at least one day for weekly recurrence');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const taskType: TodoTaskType = recurrence !== 'none' ? 'recurring' : 'one_time';

      const success = await onSave({
        listId,
        title: trimmedTitle,
        description: description.trim() || undefined,
        priority,
        dueDate: recurrence === 'none' && dueDate ? dueDate : null,
        taskType,
        recurrence,
        recurrenceDays: recurrence === 'weekly' ? recurrenceDays : [],
      });

      if (success) {
        onOpenChange(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save task');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Task' : 'Add New Task'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Modify task parameters, priority, recurrence, or schedule.'
              : 'Create a task or recurring habit in your selected list.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {error && (
            <div className="p-2.5 rounded-lg bg-destructive/10 text-destructive text-xs font-medium border border-destructive/20">
              {error}
            </div>
          )}

          {/* Title */}
          <div className="space-y-1.5">
            <Label htmlFor="task-title" className="text-xs">
              Task Title <span className="text-destructive">*</span>
            </Label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="What needs to be done?"
              maxLength={200}
              autoFocus
            />
          </div>

          {/* Description / Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="task-notes" className="text-xs">
              Notes / Sub-items <span className="text-muted-foreground">(Optional)</span>
            </Label>
            <textarea
              id="task-notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Additional details, references, or instructions..."
              rows={2}
              maxLength={1000}
              className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-xs shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          {/* List Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs">
              List <span className="text-destructive">*</span>
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto p-1 border rounded-lg">
              {lists.map((l) => {
                const color = getTodoColor(l.color);
                const isSelected = listId === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setListId(l.id)}
                    className={cn(
                      'flex items-center gap-2 p-2 rounded-lg text-left text-xs transition-all border',
                      isSelected
                        ? 'border-primary bg-primary/10 text-foreground font-semibold shadow-2xs'
                        : 'border-border/60 hover:bg-muted/40 text-muted-foreground'
                    )}
                  >
                    <div
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded shrink-0',
                        color.bg,
                        color.text
                      )}
                    >
                      <TodoIcon name={l.icon} className="h-3 w-3" />
                    </div>
                    <span className="truncate">{l.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Priority & Recurrence Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Priority */}
            <div className="space-y-1.5">
              <Label className="text-xs">Priority</Label>
              <div className="grid grid-cols-4 gap-1">
                {PRIORITIES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPriority(p.id)}
                    className={cn(
                      'p-1.5 text-center text-xs rounded-lg border transition-all',
                      priority === p.id
                        ? 'border-primary bg-primary/10 font-bold text-foreground'
                        : 'border-border text-muted-foreground hover:bg-muted/40'
                    )}
                  >
                    <span className={p.color}>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Recurrence Type */}
            <div className="space-y-1.5">
              <Label className="text-xs">Repeat / Recurrence</Label>
              <div className="grid grid-cols-3 gap-1">
                {[
                  { id: 'none', label: 'None' },
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRecurrence(r.id as TodoTaskRecurrence)}
                    className={cn(
                      'p-1.5 text-center text-xs rounded-lg border transition-all',
                      recurrence === r.id
                        ? 'border-primary bg-primary/10 font-semibold text-foreground'
                        : 'border-border text-muted-foreground hover:bg-muted/40'
                    )}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Recurrence Weekdays (if Weekly) */}
          {recurrence === 'weekly' && (
            <div className="space-y-1.5 p-3 rounded-lg border border-border bg-muted/20">
              <Label className="text-xs">Repeat on Days</Label>
              <div className="flex items-center justify-between gap-1 mt-1">
                {WEEKDAYS.map((w) => {
                  const isChecked = recurrenceDays.includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      onClick={() => toggleWeekday(w.day)}
                      className={cn(
                        'flex h-8 flex-1 items-center justify-center rounded-lg text-xs font-semibold transition-all border',
                        isChecked
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted'
                      )}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Due Date (for one-time tasks) */}
          {recurrence === 'none' && (
            <div className="space-y-1.5">
              <Label className="text-xs">Due Date (Optional)</Label>
              <DatePicker
                value={dueDate}
                onChange={(val) => setDueDate(val)}
                placeholder="Select task due date"
              />
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
