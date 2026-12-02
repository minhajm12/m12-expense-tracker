'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  User,
  Mail,
  Phone,
  Camera,
  Trash2,
  Upload,
  X,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ShieldCheck,
  Pencil,
  KeyRound,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { authFetch, getApiUrl, setAuthToken } from '@/lib/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { UserAvatar, clearAvatarBlobCache } from '@/components/ui/user-avatar';
import { toast } from '@/components/ui/toast';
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

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
]);

function formatAccountDate(dateStr?: string) {
  if (!dateStr) return 'Unavailable';
  try {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return 'Unavailable';
  }
}

export default function ProfilePage() {
  const { user, updateUser, refreshUser } = useAuth();
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Personal Information State
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Email Change OTP Workflow State
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [submittingEmail, setSubmittingEmail] = useState(false);

  // Profile Photo Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showRemovePhotoDialog, setShowRemovePhotoDialog] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);

  // Security & Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  // Keep form inputs synced if auth user hydrates
  useEffect(() => {
    if (user) {
      setFullName(user.fullName || '');
      setPhoneNumber(user.phoneNumber || '');
    }
  }, [user?.fullName, user?.phoneNumber]);

  // Revoke preview URL cleanly on change or unmount
  useEffect(() => {
    return () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  const handleEditProfileJump = () => {
    fullNameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => fullNameInputRef.current?.focus(), 250);
  };

  // --- Photo Selection & Validation ---
  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
      setPhotoError('Unsupported file format. Please select a JPEG, PNG, WebP, or AVIF image.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setPhotoError('Profile image must be 3 MB or smaller.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    const objUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewObjectUrl(objUrl);
  };

  const handleCancelPhotoPreview = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setSelectedFile(null);
    setPreviewObjectUrl(null);
    setPhotoError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUploadPhoto = async () => {
    if (!selectedFile || uploadingPhoto) return;
    if (selectedFile.size > MAX_IMAGE_BYTES) {
      setPhotoError('Profile image must be 3 MB or smaller.');
      return;
    }

    setUploadingPhoto(true);
    setPhotoError(null);
    try {
      const formData = new FormData();
      formData.append('image', selectedFile);

      const res = await authFetch(`${getApiUrl()}/api/v1/auth/profile-image`, {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();

      if (res.ok && json.success && json.data?.user) {
        clearAvatarBlobCache();
        updateUser(json.data.user);
        handleCancelPhotoPreview();
        toast.success('Profile photo updated across your account.');
      } else {
        const msg = json.error?.message || 'Failed to upload profile photo.';
        setPhotoError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error uploading profile photo.';
      setPhotoError(msg);
      toast.error(msg);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleConfirmRemovePhoto = async () => {
    if (removingPhoto) return;
    setRemovingPhoto(true);
    setPhotoError(null);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/auth/profile-image`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (res.ok && json.success && json.data?.user) {
        clearAvatarBlobCache();
        updateUser(json.data.user);
        handleCancelPhotoPreview();
        setShowRemovePhotoDialog(false);
        toast.success('Profile photo removed.');
      } else {
        toast.error(json.error?.message || 'Failed to remove profile photo.');
      }
    } catch {
      toast.error('Network error removing profile photo.');
    } finally {
      setRemovingPhoto(false);
    }
  };

  // --- Personal Information Save ---
  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phoneNumber.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setProfileError('Full name must be between 2 and 100 characters.');
      return;
    }

    if (trimmedPhone && !/^\+?[0-9\s\-()]{7,20}$/.test(trimmedPhone)) {
      setProfileError('Please enter a valid phone number (7–20 digits).');
      return;
    }

    setSavingProfile(true);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/auth/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: trimmedName,
          phoneNumber: trimmedPhone || null,
        }),
      });
      const json = await res.json();

      if (res.ok && json.success && json.data?.user) {
        updateUser(json.data.user);
        toast.success('Personal information saved.');
      } else {
        const msg = json.error?.message || 'Failed to update profile.';
        setProfileError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error saving profile details.';
      setProfileError(msg);
      toast.error(msg);
    } finally {
      setSavingProfile(false);
    }
  };

  // --- Verified Email Change Flow ---
  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    const trimmed = newEmailInput.trim().toLowerCase();
    if (!trimmed || !/^\S+@\S+\.\S+$/.test(trimmed)) {
      setEmailError('Please enter a valid email address.');
      return;
    }

    setSubmittingEmail(true);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/auth/me/request-email-change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newEmail: trimmed }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        if (json.data?.user) updateUser(json.data.user);
        toast.success(`Verification OTP sent to ${trimmed}.`);
      } else {
        setEmailError(json.error?.message || 'Failed to initiate email change.');
      }
    } catch {
      setEmailError('Network error sending verification code.');
    } finally {
      setSubmittingEmail(false);
    }
  };

  const handleVerifyEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    const code = emailOtpInput.trim();
    if (!/^\d{6}$/.test(code)) {
      setEmailError('Please enter the 6-digit verification code.');
      return;
    }

    setSubmittingEmail(true);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/auth/me/verify-email-change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp: code }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data?.user) {
        updateUser(json.data.user);
        setEditingEmail(false);
        setNewEmailInput('');
        setEmailOtpInput('');
        toast.success('Email address verified and updated.');
      } else {
        setEmailError(json.error?.message || 'Verification failed.');
      }
    } catch {
      setEmailError('Network error verifying email change.');
    } finally {
      setSubmittingEmail(false);
    }
  };

  const handleCancelPendingEmail = async () => {
    setSubmittingEmail(true);
    setEmailError(null);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/auth/me/pending-email`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (res.ok && json.success && json.data?.user) {
        updateUser(json.data.user);
      } else {
        await refreshUser(true);
      }
      setEditingEmail(false);
      setNewEmailInput('');
      setEmailOtpInput('');
    } catch {
      toast.error('Failed to cancel pending email change.');
    } finally {
      setSubmittingEmail(false);
    }
  };

  // --- Password Update ---
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }

    if (
      newPassword.length < 8 ||
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      setPasswordError(
        'New password must be at least 8 characters with uppercase, lowercase, and numeric characters.'
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const json = await res.json();

      if (res.ok && json.success) {
        if (json.data?.token) {
          setAuthToken(json.data.token);
        }
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        toast.success('Password updated successfully. Your session remains active.');
      } else {
        const msg = json.error?.message || 'Unable to change password.';
        setPasswordError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error changing password.';
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) return null;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Profile Settings</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage your personal identity, profile picture, password security, and account status
          </p>
        </div>
      </div>

      {/* 1. Profile Overview Card */}
      <Card className="border-border bg-card shadow-sm overflow-hidden">
        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex flex-col xsm:flex-row items-start xsm:items-center gap-4 min-w-0">
              <UserAvatar user={user} size="xl" className="ring-2 ring-purple-500/30" />
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-foreground truncate">
                    {user.fullName}
                  </h2>
                  {user.isEmailVerified ? (
                    <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[11px] gap-1">
                      <CheckCircle2 className="h-3 w-3" />
                      Verified Email
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-amber-500/40 text-amber-400 text-[11px]">
                      Email Unverified
                    </Badge>
                  )}
                  {user.role === 'admin' && (
                    <Badge className="bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[11px] uppercase">
                      Admin
                    </Badge>
                  )}
                </div>

                <p className="text-sm text-muted-foreground flex items-center gap-1.5 truncate">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-purple-400" />
                  <span className="truncate">{user.email}</span>
                </p>

                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  Member since {formatAccountDate(user.createdAt)}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleEditProfileJump}
              className="gap-1.5 self-start md:self-center border-purple-500/30 hover:border-purple-500/60"
            >
              <Pencil className="h-3.5 w-3.5 text-purple-400" />
              Edit Profile
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Main Content Grid: Left Column (Photo + Account Info) / Right Column (Personal Info + Security) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column */}
        <div className="lg:col-span-5 space-y-6">
          {/* 2. Profile Photo Section */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Camera className="h-4 w-4 text-purple-400" />
                  Profile Photo
                </CardTitle>
                <Badge variant="warning" className="text-[10px]">
                  Max 3 MB
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Stored securely in MongoDB Atlas. Supports JPEG, PNG, WebP, or AVIF.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="flex flex-col xsm:flex-row items-center gap-4 p-4 rounded-xl bg-muted/30 border border-border/70">
                <UserAvatar
                  user={user}
                  previewUrl={previewObjectUrl}
                  size="xl"
                  className={previewObjectUrl ? 'ring-2 ring-purple-500' : undefined}
                />

                <div className="space-y-2 text-center xsm:text-left min-w-0 flex-1">
                  {selectedFile ? (
                    <>
                      <p className="text-xs font-semibold text-purple-400 flex items-center justify-center xsm:justify-start gap-1">
                        <Sparkles className="h-3.5 w-3.5" />
                        Preview Ready
                      </p>
                      <p className="text-xs text-foreground truncate font-mono">{selectedFile.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {(selectedFile.size / 1024).toFixed(0)} KB &bull; Ready to upload
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-medium text-foreground">
                        {user.hasProfileImage ? 'Custom profile image active' : 'Default initials avatar active'}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Images are square-cropped cleanly to avoid distortion in the sidebar and header.
                      </p>
                    </>
                  )}
                </div>
              </div>

              {photoError && (
                <div className="rounded-lg bg-destructive/15 border border-destructive/30 p-2.5 text-xs text-destructive flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{photoError}</span>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                onChange={handleFileSelected}
                className="hidden"
                aria-label="Choose profile image"
              />

              {selectedFile ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleUploadPhoto}
                    isLoading={uploadingPhoto}
                    className="gap-1.5 flex-1 bg-purple-600 hover:bg-purple-700 text-white"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingPhoto ? 'Uploading...' : 'Upload Photo'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCancelPhotoPreview}
                    disabled={uploadingPhoto}
                    className="gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    className="gap-1.5 flex-1"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {user.hasProfileImage ? 'Replace Photo' : 'Upload Photo'}
                  </Button>

                  {user.hasProfileImage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowRemovePhotoDialog(true)}
                      className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 3. Account Information Card */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-purple-400" />
                Account Information
              </CardTitle>
              <CardDescription className="text-xs">
                Verified system status and metadata for your account
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">Account Status</span>
                <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px]">
                  {user.isActive ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">Email Verification</span>
                <span className="font-semibold text-foreground">
                  {user.isEmailVerified ? 'Verified' : 'Pending'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">Setup Status</span>
                <span className="font-semibold text-foreground">
                  {user.isOnboardingCompleted ? 'Completed' : 'In Progress'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">Account Created</span>
                <span className="font-mono text-foreground">{formatAccountDate(user.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">Last Profile Update</span>
                <span className="font-mono text-foreground">{formatAccountDate(user.updatedAt)}</span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-muted-foreground">Primary Currency</span>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {user.currency || 'INR'}
                </Badge>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-7 space-y-6">
          {/* 4. Personal Information Form */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <User className="h-4 w-4 text-purple-400" />
                Personal Information
              </CardTitle>
              <CardDescription className="text-xs">
                Update your display name and contact phone number. Changes sync immediately across the header and sidebar.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
              <form onSubmit={handleSavePersonalInfo} className="space-y-4">
                {profileError && (
                  <div className="rounded-lg bg-destructive/15 border border-destructive/30 p-2.5 text-xs text-destructive flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{profileError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-fullName"
                      className="flex items-center gap-1.5 h-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      <User className="h-3 w-3 shrink-0" />
                      <span>Full Name *</span>
                    </label>
                    <Input
                      id="profile-fullName"
                      ref={fullNameInputRef}
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      maxLength={100}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-phoneNumber"
                      className="flex items-center gap-1.5 h-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      <Phone className="h-3 w-3 shrink-0" />
                      <span>Phone Number (Optional)</span>
                    </label>
                    <Input
                      id="profile-phoneNumber"
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+91 98765 43210"
                      maxLength={25}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="submit" size="sm" isLoading={savingProfile}>
                    {savingProfile ? 'Saving...' : 'Save Personal Details'}
                  </Button>
                </div>
              </form>

              {/* Email Management Block (Protected with Existing OTP Verification Flow) */}
              <div className="pt-4 border-t border-border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Email Address
                    </p>
                    <p className="text-sm font-medium text-foreground mt-0.5 flex items-center gap-2">
                      {user.email}
                      {user.isEmailVerified && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      )}
                    </p>
                  </div>

                  {!editingEmail && !user.pendingEmail && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingEmail(true);
                        setEmailError(null);
                      }}
                      className="text-xs w-fit"
                    >
                      Change Email
                    </Button>
                  )}
                </div>

                {(editingEmail || user.pendingEmail) && (
                  <div className="rounded-xl border border-purple-500/30 bg-purple-500/[0.04] p-4 space-y-3">
                    {emailError && (
                      <div className="rounded-lg bg-destructive/15 border border-destructive/30 p-2 text-xs text-destructive">
                        {emailError}
                      </div>
                    )}

                    {!user.pendingEmail ? (
                      <form onSubmit={handleRequestEmailChange} className="space-y-3">
                        <p className="text-xs text-muted-foreground">
                          For account security, changing your email requires verifying a 6-digit OTP sent to the new address. Your current email stays active until verified.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <Input
                            type="email"
                            value={newEmailInput}
                            onChange={(e) => setNewEmailInput(e.target.value)}
                            placeholder="new.email@example.com"
                            className="flex-1"
                            required
                          />
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" isLoading={submittingEmail}>
                              Send OTP
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingEmail(false);
                                setNewEmailInput('');
                                setEmailError(null);
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyEmailChange} className="space-y-3">
                        <p className="text-xs text-foreground">
                          Enter the 6-digit verification code sent to{' '}
                          <span className="font-semibold text-purple-400">{user.pendingEmail}</span>
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <Input
                            type="text"
                            maxLength={6}
                            value={emailOtpInput}
                            onChange={(e) => setEmailOtpInput(e.target.value.replace(/\D/g, ''))}
                            placeholder="6-digit OTP"
                            className="sm:w-44 font-mono tracking-widest"
                            required
                          />
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" isLoading={submittingEmail}>
                              Verify &amp; Update
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleCancelPendingEmail}
                              disabled={submittingEmail}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* 5. Security & Password Card */}
          <Card className="border-border bg-card shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Lock className="h-4 w-4 text-purple-400" />
                    Security &amp; Password
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Change your password using strong password requirements
                  </CardDescription>
                </div>

                <Link
                  href="/forgot-password"
                  className="text-xs text-purple-400 hover:underline inline-flex items-center gap-1 font-medium w-fit"
                >
                  <KeyRound className="h-3 w-3" />
                  Reset via Email OTP
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            </CardHeader>

            <CardContent>
              <form onSubmit={handleChangePassword} className="space-y-4">
                {passwordError && (
                  <div className="rounded-lg bg-destructive/15 border border-destructive/30 p-2.5 text-xs text-destructive flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{passwordError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="current-password"
                    className="flex items-center gap-1.5 h-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Current Password *
                  </label>
                  <div className="relative">
                    <Input
                      id="current-password"
                      type={showCurrentPwd ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="pr-10"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPwd((p) => !p)}
                      className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                      aria-label={showCurrentPwd ? 'Hide current password' : 'Show current password'}
                    >
                      {showCurrentPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="new-password"
                      className="flex items-center gap-1.5 h-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      New Password *
                    </label>
                    <div className="relative">
                      <Input
                        id="new-password"
                        type={showNewPwd ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 8 chars (A-z, 0-9)"
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPwd((p) => !p)}
                        className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                        aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                      >
                        {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="confirm-password"
                      className="flex items-center gap-1.5 h-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      Confirm New Password *
                    </label>
                    <div className="relative">
                      <Input
                        id="confirm-password"
                        type={showConfirmPwd ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPwd((p) => !p)}
                        className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                        aria-label={showConfirmPwd ? 'Hide password confirmation' : 'Show password confirmation'}
                      >
                        {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-muted-foreground">
                  Must be at least 8 characters and include an uppercase letter, a lowercase letter, and a number.
                </p>

                <div className="flex justify-end">
                  <Button type="submit" size="sm" isLoading={savingPassword}>
                    {savingPassword ? 'Updating...' : 'Update Password'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Confirm Remove Photo Dialog */}
      <AlertDialog open={showRemovePhotoDialog} onOpenChange={setShowRemovePhotoDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove profile photo?</AlertDialogTitle>
            <AlertDialogDescription>
              Your uploaded profile photo will be permanently deleted and replaced by your default initials avatar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingPhoto}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmRemovePhoto}
              disabled={removingPhoto}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removingPhoto ? 'Removing...' : 'Remove Photo'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
