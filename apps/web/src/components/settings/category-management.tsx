'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { CategoryIcon, ICON_MAP } from '@/components/ui/category-icon';
import {
  Plus,
  Edit2,
  Trash2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Tag,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';
import { emitDataChange } from '@/lib/data-sync';

interface CategoryItem {
  id: string;
  name: string;
  type: 'expense' | 'income' | 'investment';
  icon?: string;
  color?: string;
  isCustom: boolean;
  isEnabled: boolean;
  isProtected?: boolean;
}

const PRESET_COLORS = [
  '#f97316', '#ea580c', '#eab308', '#84cc16', '#10b981',
  '#06b6d4', '#0284c7', '#3b82f6', '#6366f1', '#8b5cf6',
  '#a855f7', '#d946ef', '#ec4899', '#ef4444', '#64748b',
];

export function CategoryManagement() {
  const [activeTab, setActiveTab] = useState<'expense' | 'income'>('expense');
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Add Category Dialog State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addType, setAddType] = useState<'expense' | 'income'>('expense');
  const [addIcon, setAddIcon] = useState('Folder');
  const [addColor, setAddColor] = useState('#10b981');
  const [addEnabled, setAddEnabled] = useState(true);
  const [savingAdd, setSavingAdd] = useState(false);

  // Edit Category Dialog State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState('Folder');
  const [editColor, setEditColor] = useState('#10b981');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Category Alert Dialog State
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingCategory, setDeletingCategory] = useState<CategoryItem | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/categories`, {
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setCategories(json.data || []);
      }
    } catch {
      toast.error('Failed to load categories');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  // Toggle Category Enabled / Disabled
  const handleToggleEnabled = async (category: CategoryItem, currentVal: boolean) => {
    const newVal = !currentVal;
    if (!newVal && category.name.trim().toLowerCase() === 'refunds received') {
      toast.error('The "Refunds received" category is required and cannot be disabled.');
      return;
    }

    // Optimistic update
    setCategories((prev) =>
      prev.map((c) => (c.id === category.id ? { ...c, isEnabled: newVal } : c))
    );

    try {
      const res = await fetch(`${getApiUrl()}/api/v1/categories/${category.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isEnabled: newVal }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(
          newVal
            ? `Category "${category.name}" enabled for new transactions`
            : `Category "${category.name}" disabled (historical records preserved)`
        );
        emitDataChange('categories');
      } else {
        // Revert
        setCategories((prev) =>
          prev.map((c) => (c.id === category.id ? { ...c, isEnabled: currentVal } : c))
        );
        toast.error(json.error?.message || 'Failed to update category status');
      }
    } catch {
      setCategories((prev) =>
        prev.map((c) => (c.id === category.id ? { ...c, isEnabled: currentVal } : c))
      );
      toast.error('Network error toggling category');
    }
  };

  // Open Add Category Modal
  const openAddModal = (type: 'expense' | 'income') => {
    setAddType(type);
    setAddName('');
    setAddIcon(type === 'income' ? 'TrendingUp' : 'ShoppingBag');
    setAddColor(type === 'income' ? '#10b981' : '#f97316');
    setAddEnabled(true);
    setShowAddModal(true);
  };

  // Submit Add Category
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addName.trim()) {
      toast.error('Category name is required');
      return;
    }

    setSavingAdd(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: addName.trim(),
          type: addType,
          icon: addIcon,
          color: addColor,
          isEnabled: addEnabled,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Category "${addName.trim()}" created successfully!`);
        setShowAddModal(false);
        fetchCategories();
        emitDataChange('categories');
      } else {
        toast.error(json.error?.message || 'Failed to create category');
      }
    } catch {
      toast.error('Network error creating category');
    } finally {
      setSavingAdd(false);
    }
  };

  // Open Edit Modal
  const openEditModal = (category: CategoryItem) => {
    setEditingCategory(category);
    setEditName(category.name);
    setEditIcon(category.icon || 'Folder');
    setEditColor(category.color || '#10b981');
    setShowEditModal(true);
  };

  // Submit Edit Category
  const handleUpdateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !editName.trim()) return;

    setSavingEdit(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/categories/${editingCategory.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: editName.trim(),
          icon: editIcon,
          color: editColor,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Category "${editName.trim()}" updated successfully!`);
        setShowEditModal(false);
        fetchCategories();
        emitDataChange('categories');
        emitDataChange('transactions');
      } else {
        toast.error(json.error?.message || 'Failed to update category');
      }
    } catch {
      toast.error('Network error updating category');
    } finally {
      setSavingEdit(false);
    }
  };

  // Open Delete Alert Dialog
  const openDeleteModal = (category: CategoryItem) => {
    setDeletingCategory(category);
    setShowDeleteModal(true);
  };

  // Confirm Delete Category
  const handleConfirmDelete = async () => {
    if (!deletingCategory) return;
    setDeletingLoading(true);

    try {
      const res = await fetch(`${getApiUrl()}/api/v1/categories/${deletingCategory.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(
          json.message ||
            `Category "${deletingCategory.name}" deleted. Linked transactions moved to Uncategorized.`
        );
        setShowDeleteModal(false);
        setDeletingCategory(null);
        fetchCategories();
        emitDataChange('categories');
        emitDataChange('transactions');
      } else {
        toast.error(json.error?.message || 'Failed to delete category');
      }
    } catch {
      toast.error('Network error deleting category');
    } finally {
      setDeletingLoading(false);
    }
  };

  const currentTabCategories = categories.filter((c) => c.type === activeTab);

  return (
    <Card className="border-border bg-card shadow-xs">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-border">
        <div>
          <CardTitle className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Tag className="h-5 w-5 text-primary" />
            Category Items Management
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground mt-0.5">
            Control which categories are available for new transactions. Disabling a category preserves
            all historical transactions.
          </CardDescription>
        </div>

        <Button
          size="sm"
          onClick={() => openAddModal(activeTab)}
          className="rounded-xl flex items-center gap-1.5 text-xs font-semibold shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </Button>
      </CardHeader>

      <CardContent className="pt-5 space-y-4">
        {/* Type Tabs */}
        <Tabs value={activeTab} onValueChange={(val: string) => setActiveTab(val as 'expense' | 'income')}>
          <div className="flex items-center justify-between pb-2">
            <TabsList className="bg-muted/70 p-1 rounded-xl">
              <TabsTrigger
                value="expense"
                className="flex items-center gap-1.5 text-xs font-medium py-1 px-3 rounded-lg data-[state=active]:bg-card"
              >
                <TrendingDown className="h-3.5 w-3.5 text-rose-500" />
                Expense Categories ({categories.filter((c) => c.type === 'expense').length})
              </TabsTrigger>
              <TabsTrigger
                value="income"
                className="flex items-center gap-1.5 text-xs font-medium py-1 px-3 rounded-lg data-[state=active]:bg-card"
              >
                <TrendingUp className="h-3.5 w-3.5 text-[#05A100]" />
                Income Categories ({categories.filter((c) => c.type === 'income').length})
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value={activeTab} className="mt-3 space-y-2">
            {loading ? (
              <div className="py-8 text-center text-xs text-muted-foreground">Loading categories...</div>
            ) : currentTabCategories.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No {activeTab} categories found. Click &quot;Add Category&quot; to create one.
              </div>
            ) : (
              <div className="divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-card/60">
                {currentTabCategories.map((cat) => {
                  const isRefundCategory = cat.name.trim().toLowerCase() === 'refunds received';

                  return (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between p-3 sm:px-4 hover:bg-muted/30 transition-colors gap-3"
                    >
                      {/* Left: Checkbox, Icon, Name, Badges */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Checkbox
                          checked={cat.isEnabled}
                          disabled={isRefundCategory}
                          onCheckedChange={() => handleToggleEnabled(cat, cat.isEnabled)}
                          aria-label={`Toggle ${cat.name}`}
                          className="data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                        />

                        <div
                          className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: `${cat.color || '#10b981'}20`,
                            color: cat.color || '#10b981',
                          }}
                        >
                          <CategoryIcon name={cat.icon} className="h-4 w-4" />
                        </div>

                        <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-medium ${
                              cat.isEnabled ? 'text-foreground' : 'text-muted-foreground line-through opacity-70'
                            }`}
                          >
                            {cat.name}
                          </span>

                          {cat.isProtected && (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1 font-normal text-muted-foreground border-border flex items-center gap-1"
                            >
                              <ShieldCheck className="h-3 w-3 text-primary" />
                              Protected
                            </Badge>
                          )}

                          {cat.isCustom && (
                            <Badge variant="secondary" className="text-[10px] py-0 px-1 font-normal">
                              Custom
                            </Badge>
                          )}
                        </div>
                      </div>

                      {/* Right: Actions */}
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(cat)}
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                          title="Edit Category"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>

                        {!cat.isProtected && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openDeleteModal(cat)}
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-rose-500"
                            title="Delete Category"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>

      {/* Add Category Dialog */}
      <Dialog open={showAddModal} onOpenChange={setShowAddModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              Add New {addType === 'income' ? 'Income' : 'Expense'} Category
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define a new category to categorize your {addType} transactions.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCategory} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Category Name *
              </label>
              <Input
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder="e.g. Health & Fitness"
                required
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Category Type
              </label>
              <Select
                value={addType}
                onValueChange={(val) => setAddType(val as 'expense' | 'income')}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="expense">Expense</SelectItem>
                  <SelectItem value="income">Income</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Icon
              </label>
              <Select value={addIcon} onValueChange={setAddIcon}>
                <SelectTrigger className="h-9 text-sm flex items-center gap-2">
                  <CategoryIcon name={addIcon} className="h-4 w-4" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {Object.keys(ICON_MAP).map((iconKey) => (
                    <SelectItem key={iconKey} value={iconKey}>
                      <div className="flex items-center gap-2 text-xs">
                        <CategoryIcon name={iconKey} className="h-3.5 w-3.5" />
                        <span>{iconKey}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Color Accent
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setAddColor(c)}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      addColor === c ? 'scale-125 ring-2 ring-foreground ring-offset-2 ring-offset-card' : 'opacity-80'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <Checkbox
                id="add-enabled"
                checked={addEnabled}
                onCheckedChange={(checked: boolean | 'indeterminate') => setAddEnabled(Boolean(checked))}
              />
              <label htmlFor="add-enabled" className="text-xs text-foreground cursor-pointer font-medium">
                Enable immediately for transaction dropdowns
              </label>
            </div>

            <DialogFooter className="pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAddModal(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingAdd}>
                {savingAdd ? 'Creating...' : 'Create Category'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Category Dialog */}
      <Dialog open={showEditModal} onOpenChange={setShowEditModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              Edit Category: {editingCategory?.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Modify the name, icon, or accent color for this category.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpdateCategory} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Category Name *
              </label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Icon
              </label>
              <Select value={editIcon} onValueChange={setEditIcon}>
                <SelectTrigger className="h-9 text-sm flex items-center gap-2">
                  <CategoryIcon name={editIcon} className="h-4 w-4" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {Object.keys(ICON_MAP).map((iconKey) => (
                    <SelectItem key={iconKey} value={iconKey}>
                      <div className="flex items-center gap-2 text-xs">
                        <CategoryIcon name={iconKey} className="h-3.5 w-3.5" />
                        <span>{iconKey}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Color Accent
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setEditColor(c)}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      editColor === c ? 'scale-125 ring-2 ring-foreground ring-offset-2 ring-offset-card' : 'opacity-80'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <DialogFooter className="pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowEditModal(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingEdit}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Category Confirmation Dialog */}
      <AlertDialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-500">
              <AlertTriangle className="h-5 w-5" />
              Permanently Delete Category?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs text-muted-foreground pt-1">
              <p>
                Are you sure you want to permanently delete the category{' '}
                <strong className="text-foreground font-semibold">
                  &quot;{deletingCategory?.name}&quot;
                </strong>
                ?
              </p>
              <p className="bg-rose-500/10 border border-rose-500/20 text-rose-400 p-2.5 rounded-lg text-xs font-medium">
                <strong>Warning:</strong> This cannot be undone by re-enabling. All existing transactions
                referencing this category will be preserved but transitioned to{' '}
                <strong>&quot;Uncategorized&quot;</strong>.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deletingLoading}
              className="bg-rose-600 hover:bg-rose-700 text-white font-medium"
            >
              {deletingLoading ? 'Deleting...' : 'Permanently Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
