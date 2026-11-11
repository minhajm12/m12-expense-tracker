'use client';

import React, { useState, useEffect } from 'react';
import { TodoList, TodoListType } from '@finora/shared';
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
import {
  TODO_ICON_OPTIONS,
  TODO_COLOR_OPTIONS,
  TodoIcon,
  getTodoColor,
} from './todo-icons';
import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';

interface TodoListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list?: TodoList | null;
  onSave: (data: {
    name: string;
    description?: string;
    icon?: string;
    color?: string;
    listType: TodoListType;
  }) => Promise<boolean>;
}

export function TodoListDialog({
  open,
  onOpenChange,
  list,
  onSave,
}: TodoListDialogProps) {
  const isEditing = Boolean(list);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('list');
  const [color, setColor] = useState('zinc');
  const [listType, setListType] = useState<TodoListType>('standard');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      if (list) {
        setName(list.name);
        setDescription(list.description || '');
        setIcon(list.icon || 'list');
        setColor(list.color || 'zinc');
        setListType(list.listType || 'standard');
      } else {
        setName('');
        setDescription('');
        setIcon('list');
        setColor('zinc');
        setListType('standard');
      }
      setError(null);
    }
  }, [open, list]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('List name is required');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const success = await onSave({
        name: trimmedName,
        description: description.trim() || undefined,
        icon,
        color,
        listType,
      });

      if (success) {
        onOpenChange(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save list');
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedColor = getTodoColor(color);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit List' : 'Create New List'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update list details, appearance, and checklist behavior.'
              : 'Add an independent task list to organize your daily activities.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {error && (
            <div className="p-2.5 rounded-lg bg-destructive/10 text-destructive text-xs font-medium border border-destructive/20">
              {error}
            </div>
          )}

          {/* List Name */}
          <div className="space-y-1.5">
            <Label htmlFor="list-name" className="text-xs">
              List Name <span className="text-destructive">*</span>
            </Label>
            <div className="relative flex items-center">
              <div
                className={cn(
                  'absolute left-2.5 flex h-6 w-6 items-center justify-center rounded-md border',
                  selectedColor.bg,
                  selectedColor.text,
                  selectedColor.border
                )}
              >
                <TodoIcon name={icon} className="h-3.5 w-3.5" />
              </div>
              <Input
                id="list-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Work, Grocery, Daily Habits..."
                className="pl-11"
                maxLength={60}
                autoFocus
              />
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="list-desc" className="text-xs">
              Description <span className="text-muted-foreground">(Optional)</span>
            </Label>
            <Input
              id="list-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief summary or context..."
              maxLength={300}
            />
          </div>

          {/* List Type: Standard vs Reusable Checklist */}
          <div className="space-y-1.5">
            <Label className="text-xs">List Behavior</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setListType('standard')}
                className={cn(
                  'flex flex-col items-start p-2.5 rounded-lg border text-left transition-all',
                  listType === 'standard'
                    ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary'
                    : 'border-border bg-card/50 text-muted-foreground hover:bg-muted/50'
                )}
              >
                <span className="text-xs font-semibold text-foreground">Standard List</span>
                <span className="text-[10px] text-muted-foreground mt-0.5">
                  Tasks, habits, and recurring work
                </span>
              </button>

              <button
                type="button"
                onClick={() => setListType('checklist')}
                className={cn(
                  'flex flex-col items-start p-2.5 rounded-lg border text-left transition-all',
                  listType === 'checklist'
                    ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary'
                    : 'border-border bg-card/50 text-muted-foreground hover:bg-muted/50'
                )}
              >
                <span className="text-xs font-semibold text-foreground">Reusable Checklist</span>
                <span className="text-[10px] text-muted-foreground mt-0.5">
                  Groceries & reusable shopping items
                </span>
              </button>
            </div>
          </div>

          {/* Color Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs">Accent Color</Label>
            <div className="flex items-center gap-2">
              {TODO_COLOR_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  className={cn(
                    'h-6 w-6 rounded-full flex items-center justify-center transition-all',
                    c.dot,
                    color === c.id ? 'ring-2 ring-primary ring-offset-2 ring-offset-background scale-110' : 'opacity-70 hover:opacity-100'
                  )}
                  title={c.label}
                >
                  {color === c.id && <Check className="h-3 w-3 text-white stroke-[3]" />}
                </button>
              ))}
            </div>
          </div>

          {/* Icon Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs">Icon</Label>
            <div className="grid grid-cols-8 gap-1.5 p-2 rounded-lg border border-border bg-muted/20">
              {TODO_ICON_OPTIONS.map((item) => {
                const IconComponent = item.icon;
                const isSelected = icon === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setIcon(item.id)}
                    title={item.label}
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-md transition-all',
                      isSelected
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                  >
                    <IconComponent className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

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
              {isSubmitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create List'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
