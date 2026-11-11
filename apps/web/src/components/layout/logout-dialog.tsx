'use client';

import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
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

interface LogoutConfirmationContextType {
  openLogoutConfirm: () => void;
  isLoggingOut: boolean;
}

const LogoutConfirmationContext = createContext<LogoutConfirmationContextType | undefined>(undefined);

export function LogoutConfirmationProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const inFlightRef = useRef(false);
  const { logout } = useAuth();
  const router = useRouter();

  const openLogoutConfirm = useCallback(() => {
    if (!isLoggingOut) {
      setIsOpen(true);
    }
  }, [isLoggingOut]);

  const handleConfirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsLoggingOut(true);

    try {
      await logout();
      setIsOpen(false);
      router.push('/login');
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setIsLoggingOut(false);
      inFlightRef.current = false;
    }
  };

  return (
    <LogoutConfirmationContext.Provider value={{ openLogoutConfirm, isLoggingOut }}>
      {children}
      <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure you want to log out?</AlertDialogTitle>
            <AlertDialogDescription>
              You will need to sign in again to access your account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isLoggingOut}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isLoggingOut}
              onClick={handleConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isLoggingOut ? 'Logging out...' : 'Log out'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </LogoutConfirmationContext.Provider>
  );
}

export function useLogoutConfirmation() {
  const context = useContext(LogoutConfirmationContext);
  if (!context) {
    throw new Error('useLogoutConfirmation must be used within a LogoutConfirmationProvider');
  }
  return context;
}
