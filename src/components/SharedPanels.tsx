import React, { useEffect, useState } from 'react';
import { Bell, Check, CheckCircle2, Info, User } from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { markNotificationRead } from '../lib/firestoreService';
import { AppNotification } from '../shared/types';

export function NotificationsPanel({
  externalLimitationNote,
}: {
  externalLimitationNote?: string;
}) {
  const { firebaseUser, authReady, emailVerified } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerified) return;
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', firebaseUser.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as AppNotification);
        rows.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds || 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds || 0;
          return tb - ta;
        });
        setNotifications(rows);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );
    return unsub;
  }, [authReady, firebaseUser?.uid, emailVerified]);

  const markAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => markNotificationRead(n.id)));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#9E7A31] mb-1">In-App Inbox</p>
          <h1 className="font-display text-2xl font-semibold text-[#1F2421]">Notifications</h1>
        </div>
        {notifications.some((n) => !n.read) && (
          <button
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E6E0D4] rounded-lg text-xs font-medium text-[#1F2421] hover:border-[#B68F40]"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Mark All Read</span>
          </button>
        )}
      </div>

      <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4] flex items-start gap-3 text-xs text-[#5C635E]">
        <Info className="w-4 h-4 text-[#9E7A31] shrink-0 mt-0.5" />
        <span>
          {externalLimitationNote ||
            'External Email and SMS notification gateways are not configured in this environment. QueueLess delivers live in-app notifications in real time.'}
        </span>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-white border border-[#E6E0D4] animate-pulse" />
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <div className="bg-white border border-[#E6E0D4] rounded-2xl p-12 text-center">
          <Bell className="w-7 h-7 text-[#9E7A31] mx-auto mb-2" />
          <p className="font-medium text-[#1F2421]">No notifications yet</p>
          <p className="text-xs text-[#5C635E] mt-1">
            Booking confirmations, queue position updates, and waitlist offers will appear here.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E6E0D4] rounded-2xl divide-y divide-[#E6E0D4]">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-5 flex items-start justify-between gap-4 ${
                !n.read ? 'bg-[#FAF8F4]/70' : ''
              }`}
            >
              <div>
                <p className="text-sm font-medium text-[#1F2421]">
                  {n.title}
                  {n.isDemo && (
                    <span className="ml-2 text-xs font-normal text-[#5C635E]">· Sample</span>
                  )}
                </p>
                <p className="text-xs text-[#5C635E] mt-1 leading-relaxed">{n.message}</p>
              </div>
              {!n.read ? (
                <button
                  onClick={() => markNotificationRead(n.id)}
                  className="text-xs font-medium text-[#9E7A31] hover:underline whitespace-nowrap shrink-0"
                >
                  Mark read
                </button>
              ) : (
                <span className="text-xs text-[#5C635E] whitespace-nowrap shrink-0">Read</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfilePage() {
  const { firebaseUser, profile, updateUserProfile } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [prefs, setPrefs] = useState(
    profile?.notificationPrefs || {
      inAppBookings: true,
      inAppQueueUpdates: true,
      inAppWaitlistOffers: true,
    }
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setPhone(profile.phone || '');
      if (profile.notificationPrefs) setPrefs(profile.notificationPrefs);
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    await updateUserProfile({
      displayName: displayName.trim(),
      phone: phone.trim(),
      notificationPrefs: prefs,
    });
    setSaving(false);
    setSaved(true);
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <p className="text-xs font-medium text-[#9E7A31] mb-1">Account Settings</p>
        <h1 className="font-display text-2xl font-semibold text-[#1F2421]">User Profile</h1>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-5"
      >
        <div className="flex items-center gap-3 pb-4 border-b border-[#E6E0D4]">
          <div className="w-10 h-10 rounded-full bg-[#F3EFE6] flex items-center justify-center text-[#1F2421]">
            <User className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-[#1F2421]">{profile?.email}</p>
            <p className="text-xs text-[#5C635E]">
              Role: {profile?.role || 'customer'} · UID:{' '}
              <span className="font-mono-tabular">{firebaseUser?.uid.slice(0, 12)}...</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#1F2421] mb-1">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#1F2421] mb-1">Phone Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#E6E0D4] space-y-2.5">
          <p className="text-xs font-medium text-[#1F2421]">In-App Notification Preferences</p>
          {[
            { key: 'inAppBookings', label: 'Booking confirmations, reschedules, and cancellations' },
            { key: 'inAppQueueUpdates', label: 'Check-in and live queue position alerts' },
            { key: 'inAppWaitlistOffers', label: 'Recovered waitlist slot offers' },
          ].map((item) => (
            <label key={item.key} className="flex items-center gap-2.5 text-sm text-[#5C635E]">
              <input
                type="checkbox"
                checked={prefs[item.key as keyof typeof prefs]}
                onChange={(e) =>
                  setPrefs((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
                className="accent-[#1F2421]"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        {saved && (
          <div className="p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>Profile preferences saved.</span>
          </div>
        )}

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
