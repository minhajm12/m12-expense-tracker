'use client';

import React, { useEffect, useState } from 'react';
import { Bell, ShieldCheck, Clock, AlertTriangle, TrendingUp, HandCoins, Settings2 } from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationPreferences,
} from '@finora/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { useAuth } from '@/lib/auth-context';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { useNotifications } from '@/lib/notifications';
import { cn } from '@/lib/utils';

type BooleanPrefKey =
  | 'upcomingReminders'
  | 'overdueAlerts'
  | 'investmentChitReminders'
  | 'lendingBorrowingReminders'
  | 'accountSecurityAlerts'
  | 'systemNotifications';

const TOGGLE_ITEMS: Array<{
  key: BooleanPrefKey;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  colorClass: string;
}> = [
  {
    key: 'upcomingReminders',
    title: 'Upcoming Payment Reminders',
    description:
      'Receive timely reminders ahead of credit card billing due dates, upcoming EMI installments, and recurring bills.',
    icon: Clock,
    colorClass: 'bg-purple-500/10 text-purple-500 border-purple-500/20',
  },
  {
    key: 'overdueAlerts',
    title: 'Overdue Obligation Alerts',
    description:
      'Highlight unpaid statements, missed EMIs, overdue contributions, and overdue repayments once their due date has passed.',
    icon: AlertTriangle,
    colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20',
  },
  {
    key: 'investmentChitReminders',
    title: 'Investment & Chit Fund Alerts',
    description:
      'Notify for due monthly investment contributions, chit fund draw reminders, and pending winner payouts.',
    icon: TrendingUp,
    colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
  },
  {
    key: 'lendingBorrowingReminders',
    title: 'Lending & Borrowing Reminders',
    description:
      'Track receivables and repayments only for active lending or borrowing entries that have an explicit due date.',
    icon: HandCoins,
    colorClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
  },
  {
    key: 'systemNotifications',
    title: 'Budget & System Alerts',
    description:
      'Receive alerts when category budgets cross their warning threshold or exceed their configured spending limit.',
    icon: Settings2,
    colorClass: 'bg-sky-500/10 text-sky-500 border-sky-500/20',
  },
  {
    key: 'accountSecurityAlerts',
    title: 'Account Security Alerts',
    description:
      'Stay informed about important security actions such as password changes, password resets, and verified email updates.',
    icon: ShieldCheck,
    colorClass: 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20',
  },
];

export function NotificationPreferencesCard() {
  const { user, refreshUser } = useAuth();
  const { syncNow } = useNotifications();
  const [prefs, setPrefs] = useState<NotificationPreferences>(
    user?.preferences?.notifications || DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const loadPreferences = async () => {
      try {
        const res = await authFetch(`${getApiUrl()}/api/v1/notifications/preferences`, {
          method: 'GET',
          cache: 'no-store',
        });
        if (res.ok && active) {
          const json = await res.json();
          if (json.success && json.data?.notifications) {
            setPrefs({
              ...DEFAULT_NOTIFICATION_PREFERENCES,
              ...json.data.notifications,
            });
          }
        }
      } catch {
        // Fallback to user profile value cleanly
      }
    };
    loadPreferences();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const persistPreferences = async (patch: Partial<NotificationPreferences>) => {
    const previous = prefs;
    const nextPrefs: NotificationPreferences = { ...prefs, ...patch };
    setPrefs(nextPrefs);
    setSaving(true);

    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/notifications/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        if (json.data?.notifications) {
          setPrefs({
            ...DEFAULT_NOTIFICATION_PREFERENCES,
            ...json.data.notifications,
          });
        }
        await refreshUser(true);
        syncNow(true);
        toast.success('Notification preferences updated.');
      } else {
        setPrefs(previous);
        toast.error(json.error?.message || 'Failed to update notification preferences.');
      }
    } catch {
      setPrefs(previous);
      toast.error('Network error while updating notification preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card id="notifications" className="border-border shadow-xs scroll-mt-20">
      <CardHeader>
        <div className="flex flex-col xsm:flex-row xsm:items-center xsm:justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-500/15 text-purple-500 border border-purple-500/20">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold">Notification Preferences</CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Choose which reminders, alerts, and lead windows appear in your Notification Center.
              </CardDescription>
            </div>
          </div>
          {saving && (
            <Badge variant="outline" className="text-[10px] self-start xsm:self-auto">
              Saving...
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Category Toggles */}
        <div className="divide-y divide-border/60">
          {TOGGLE_ITEMS.map((item) => {
            const Icon = item.icon;
            const checked = Boolean(prefs[item.key]);
            return (
              <div
                key={item.key}
                className="py-4 first:pt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                      item.colorClass
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-foreground">{item.title}</h3>
                      <Badge variant={checked ? 'success' : 'secondary'} className="text-[10px]">
                        {checked ? 'Active' : 'Muted'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label={item.title}
                      checked={checked}
                      onChange={() => persistPreferences({ [item.key]: !checked })}
                      disabled={saving}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary" />
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        {/* Lead Window Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-border bg-muted/20 p-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              Credit Card Bill Lead Window
            </label>
            <p className="text-[11px] text-muted-foreground">
              Remind before a generated statement&apos;s payment due date.
            </p>
            <Select
              value={String(prefs.creditCardReminderDays)}
              disabled={saving || !prefs.upcomingReminders}
              onValueChange={(val) =>
                persistPreferences({
                  creditCardReminderDays: Number(val) as 1 | 3 | 5 | 7,
                })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select lead days" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 day before due date</SelectItem>
                <SelectItem value="3">3 days before due date</SelectItem>
                <SelectItem value="5">5 days before due date</SelectItem>
                <SelectItem value="7">7 days before due date</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              EMI, Investment &amp; Lending Lead Window
            </label>
            <p className="text-[11px] text-muted-foreground">
              Remind ahead of scheduled EMI, investment, chit draw, or lending due dates.
            </p>
            <Select
              value={String(prefs.obligationReminderDays)}
              disabled={saving || !prefs.upcomingReminders}
              onValueChange={(val) =>
                persistPreferences({
                  obligationReminderDays: Number(val) as 0 | 1 | 3 | 5,
                })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select lead days" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">On due date only</SelectItem>
                <SelectItem value="1">1 day before due date</SelectItem>
                <SelectItem value="3">3 days before due date</SelectItem>
                <SelectItem value="5">5 days before due date</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
