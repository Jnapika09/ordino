import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/apiClient';
import {
  checkInAppointmentToQueue,
  declineWaitlistOffer,
  seedDemoEnvironment,
} from '../lib/firestoreService';
import { getTodayDateString } from '../shared/scheduling';
import {
  Appointment,
  Business,
  CancelledSlot,
  QueueEntry,
  QueueSummary,
  WaitlistEntry,
  WaitlistOffer,
} from '../shared/types';

export type CustomerSection =
  | 'dashboard'
  | 'discover'
  | 'appointments'
  | 'queue'
  | 'waitlist';

interface CustomerWorkspaceProps {
  section: CustomerSection;
  onNavigate: (section: CustomerSection) => void;
  onLaunchDemoComplete: (businessId: string) => void;
}

export function CustomerWorkspace({
  section,
  onNavigate,
  onLaunchDemoComplete,
}: CustomerWorkspaceProps) {
  const { firebaseUser, profile, authReady, emailVerified } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>([]);
  const [waitlists, setWaitlists] = useState<WaitlistEntry[]>([]);
  const [offers, setOffers] = useState<WaitlistOffer[]>([]);
  const [openSlots, setOpenSlots] = useState<CancelledSlot[]>([]);
  const [queueSummary, setQueueSummary] = useState<QueueSummary | null>(null);
  const [selectedAppt, setSelectedAppt] = useState<Appointment | null>(null);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [newDate, setNewDate] = useState(getTodayDateString());
  const [newTime, setNewTime] = useState('10:00');
  const [availableTimes, setAvailableTimes] = useState<string[]>([]);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerified) return;
    const uid = firebaseUser.uid;

    const unsubAppts = onSnapshot(
      query(collection(db, 'appointments'), where('customerId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Appointment);
        list.sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
        setAppointments(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'appointments')
    );

    const unsubQueue = onSnapshot(
      query(collection(db, 'queue_entries'), where('customerId', '==', uid), limit(25)),
      (snap) => {
        setQueueEntries(snap.docs.map((d) => d.data() as QueueEntry));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'queue_entries')
    );

    const unsubWaitlists = onSnapshot(
      query(collection(db, 'waitlists'), where('customerId', '==', uid), limit(25)),
      (snap) => {
        setWaitlists(snap.docs.map((d) => d.data() as WaitlistEntry));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'waitlists')
    );

    const unsubOffers = onSnapshot(
      query(collection(db, 'waitlist_offers'), where('customerId', '==', uid), limit(25)),
      (snap) => {
        setOffers(snap.docs.map((d) => d.data() as WaitlistOffer));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'waitlist_offers')
    );

    const unsubOpenSlots = onSnapshot(
      query(collection(db, 'cancelled_slots'), where('status', '==', 'open'), limit(20)),
      (snap) => {
        setOpenSlots(snap.docs.map((d) => d.data() as CancelledSlot));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'cancelled_slots')
    );

    return () => {
      unsubAppts();
      unsubQueue();
      unsubWaitlists();
      unsubOffers();
      unsubOpenSlots();
    };
  }, [authReady, firebaseUser?.uid, emailVerified]);

  const activeQueueEntry = queueEntries.find(
    (q) => q.status === 'Waiting' || q.status === 'Checked In' || q.status === 'Serving'
  );

  useEffect(() => {
    if (!activeQueueEntry) {
      setQueueSummary(null);
      return;
    }
    const qId = `${activeQueueEntry.businessId}_${activeQueueEntry.date}`;
    const unsub = onSnapshot(
      doc(db, 'queues', qId),
      (snap) => {
        if (snap.exists()) setQueueSummary(snap.data() as QueueSummary);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `queues/${qId}`)
    );
    return unsub;
  }, [activeQueueEntry?.businessId, activeQueueEntry?.date]);

  const handleCheckIn = async (appt: Appointment) => {
    setBusyAction(appt.id);
    setFeedback(null);
    try {
      const bizSnap = await getDoc(doc(db, 'businesses', appt.businessId));
      if (!bizSnap.exists()) throw new Error('Business record not found.');
      await checkInAppointmentToQueue(appt, bizSnap.data() as Business);
      setFeedback({
        type: 'ok',
        msg: `Checked in for ${appt.serviceName} (${appt.appointmentCode}). Live queue tracking is active.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Check-in failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancel = async (appt: Appointment) => {
    setBusyAction(appt.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/appointments/${appt.id}/cancel`, {
        method: 'POST',
        requireAuth: true,
      });
      setFeedback({
        type: 'ok',
        msg: `Appointment ${appt.appointmentCode} cancelled and slot released to waitlist.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Cancellation failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const loadRescheduleSlots = async (appt: Appointment, dateStr: string) => {
    try {
      const res = await apiFetch<{ slots: { startTime: string }[] }>('/api/slots/available', {
        method: 'POST',
        body: {
          businessId: appt.businessId,
          serviceId: appt.serviceId,
          staffId: appt.staffId || 'any',
          date: dateStr,
        },
      });
      const times = (res.slots || []).map((s) => s.startTime);
      setAvailableTimes(times);
      if (times.length > 0) setNewTime(times[0]);
    } catch {
      setAvailableTimes([]);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setBusyAction(rescheduleTarget.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/appointments/${rescheduleTarget.id}/reschedule`, {
        method: 'POST',
        requireAuth: true,
        body: { newDate, newStartTime: newTime },
      });
      setFeedback({
        type: 'ok',
        msg: `Rescheduled ${rescheduleTarget.appointmentCode} to ${newDate} at ${newTime}.`,
      });
      setRescheduleTarget(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Reschedule failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimSlot = async (
    cancelledSlotId: string,
    waitlistId?: string,
    offerId?: string
  ) => {
    if (!firebaseUser) return;
    setBusyAction(cancelledSlotId);
    setFeedback(null);
    try {
      const res = await apiFetch<{ appointmentCode: string }>('/api/waitlist/claim', {
        method: 'POST',
        requireAuth: true,
        body: {
          cancelledSlotId,
          waitlistId,
          offerId,
          customerName: profile?.displayName || firebaseUser.displayName || 'Customer',
          customerPhone: profile?.phone || '',
        },
      });
      setFeedback({
        type: 'ok',
        msg: `Claimed waitlist slot! Confirmed with Appointment ID ${res.appointmentCode}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to claim slot.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSeedDemo = async () => {
    if (!firebaseUser) return;
    setSeeding(true);
    setFeedback(null);
    try {
      const bizId = await seedDemoEnvironment({
        uid: firebaseUser.uid,
        displayName: profile?.displayName || firebaseUser.displayName || 'Demo User',
        email: firebaseUser.email || '',
      });
      setFeedback({
        type: 'ok',
        msg: 'Sample Clinic environment created. Explore appointments, live queue, waitlist, and admin/staff consoles.',
      });
      onLaunchDemoComplete(bizId);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to initialize sample data.',
      });
    } finally {
      setSeeding(false);
    }
  };

  const upcoming = appointments.filter((a) =>
    ['Pending Approval', 'Scheduled', 'Checked In', 'Waiting', 'Serving'].includes(a.status)
  );
  const past = appointments.filter((a) =>
    ['Completed', 'Cancelled', 'No Show', 'Rejected'].includes(a.status)
  );
  const nextAppt = upcoming[0];

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)} className="underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* CUSTOMER DASHBOARD */}
      {section === 'dashboard' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#9E7A31] mb-1">Customer Overview</p>
              <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                Welcome back, {profile?.displayName || 'Guest'}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {appointments.length === 0 && (
                <button
                  onClick={handleSeedDemo}
                  disabled={seeding}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#E6E0D4] text-xs font-medium text-[#1F2421] rounded-lg hover:border-[#B68F40] disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#9E7A31]" />
                  <span>{seeding ? 'Setting up Sample Clinic...' : 'Launch Sample Clinic'}</span>
                </button>
              )}
              <button
                onClick={() => onNavigate('discover')}
                className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
              >
                Book Appointment
              </button>
            </div>
          </div>

          {/* Primary KPI / Live Status Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
              <p className="text-xs text-[#5C635E]">Next Appointment</p>
              {nextAppt ? (
                <>
                  <p className="font-display text-lg font-semibold text-[#1F2421] mt-1">
                    {nextAppt.serviceName}
                  </p>
                  <p className="text-xs text-[#5C635E] mt-1">
                    {nextAppt.businessName} ·{' '}
                    <span className="font-mono-tabular">
                      {nextAppt.date} {nextAppt.startTime}
                    </span>
                  </p>
                  <p className="text-xs font-medium text-[#9E7A31] mt-3">
                    Status: {nextAppt.status} · ID {nextAppt.appointmentCode}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-display text-lg font-semibold text-[#1F2421] mt-1">
                    No upcoming bookings
                  </p>
                  <button
                    onClick={() => onNavigate('discover')}
                    className="text-xs font-medium text-[#9E7A31] hover:underline mt-3"
                  >
                    Browse available businesses
                  </button>
                </>
              )}
            </div>

            <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
              <p className="text-xs text-[#5C635E]">Live Queue Position</p>
              {activeQueueEntry ? (
                <>
                  <p className="font-display text-3xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                    {activeQueueEntry.status === 'Serving'
                      ? 'Now Serving'
                      : `#${activeQueueEntry.queuePosition}`}
                  </p>
                  <p className="text-xs text-[#5C635E] mt-1">
                    Token <span className="font-mono-tabular">{activeQueueEntry.tokenNumber}</span>{' '}
                    · Est. wait ~{activeQueueEntry.estimatedWaitMinutes} min
                  </p>
                  <button
                    onClick={() => onNavigate('queue')}
                    className="text-xs font-medium text-[#9E7A31] hover:underline mt-3"
                  >
                    Open live queue tracker
                  </button>
                </>
              ) : (
                <>
                  <p className="font-display text-lg font-semibold text-[#1F2421] mt-1">
                    Not in active queue
                  </p>
                  <p className="text-xs text-[#5C635E] mt-1">
                    Check in on appointment day to track your live position.
                  </p>
                </>
              )}
            </div>

            <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
              <p className="text-xs text-[#5C635E]">Waitlist &amp; Open Offers</p>
              <p className="font-display text-3xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {offers.filter((o) => o.status === 'Pending').length}
              </p>
              <p className="text-xs text-[#5C635E] mt-1">
                Pending slot recovery offers · {waitlists.filter((w) => w.status === 'Waiting').length}{' '}
                active requests
              </p>
              <button
                onClick={() => onNavigate('waitlist')}
                className="text-xs font-medium text-[#9E7A31] hover:underline mt-3"
              >
                Manage waitlist offers
              </button>
            </div>
          </div>

          {/* Upcoming Appointments List */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                Upcoming Schedule
              </h2>
              <button
                onClick={() => onNavigate('appointments')}
                className="text-xs font-medium text-[#9E7A31] hover:underline"
              >
                View all appointments
              </button>
            </div>

            {upcoming.length === 0 ? (
              <p className="text-sm text-[#5C635E] py-4">
                You have no scheduled appointments. Browse clinics, salons, or labs to book a slot.
              </p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {upcoming.slice(0, 4).map((a) => (
                  <div
                    key={a.id}
                    className="py-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#1F2421]">
                        {a.serviceName} ·{' '}
                        <span className="font-mono-tabular text-xs text-[#5C635E]">
                          {a.appointmentCode}
                        </span>
                      </p>
                      <p className="text-xs text-[#5C635E] mt-0.5">
                        {a.businessName} · {a.date} {a.startTime}–{a.endTime} · {a.staffName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-medium text-[#1F2421]">{a.status}</span>
                      {a.status === 'Scheduled' && (
                        <button
                          onClick={() => handleCheckIn(a)}
                          disabled={busyAction === a.id}
                          className="px-3 py-1.5 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                        >
                          Check In
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MY APPOINTMENTS & DETAILS */}
      {section === 'appointments' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#9E7A31] mb-1">Schedule History</p>
              <h1 className="font-display text-2xl font-semibold text-[#1F2421]">My Appointments</h1>
            </div>
            <button
              onClick={() => onNavigate('discover')}
              className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
            >
              New Booking
            </button>
          </div>

          {selectedAppt && (
            <div className="bg-white border border-[#B68F40] rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-[#9E7A31] font-medium">
                    Appointment Details · {selectedAppt.appointmentCode}
                  </p>
                  <h2 className="font-display text-xl font-semibold text-[#1F2421] mt-0.5">
                    {selectedAppt.serviceName} at {selectedAppt.businessName}
                  </h2>
                </div>
                <button
                  onClick={() => setSelectedAppt(null)}
                  className="text-xs text-[#5C635E] hover:text-[#1F2421]"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs pt-3 border-t border-[#E6E0D4]">
                <div>
                  <span className="text-[#5C635E]">Date &amp; Time</span>
                  <p className="font-mono-tabular font-medium text-[#1F2421] mt-0.5">
                    {selectedAppt.date} · {selectedAppt.startTime}–{selectedAppt.endTime}
                  </p>
                </div>
                <div>
                  <span className="text-[#5C635E]">Provider</span>
                  <p className="font-medium text-[#1F2421] mt-0.5">
                    {selectedAppt.staffName || 'Any Available'}
                  </p>
                </div>
                <div>
                  <span className="text-[#5C635E]">Status</span>
                  <p className="font-medium text-[#1F2421] mt-0.5">{selectedAppt.status}</p>
                </div>
                <div>
                  <span className="text-[#5C635E]">Type</span>
                  <p className="font-medium text-[#1F2421] mt-0.5">
                    {selectedAppt.recoveredFromWaitlist
                      ? 'Recovered from Waitlist'
                      : selectedAppt.type === 'walk_in'
                      ? 'Walk-in'
                      : 'Scheduled'}
                  </p>
                </div>
              </div>
              {selectedAppt.notes && (
                <p className="text-xs text-[#5C635E]">Notes: {selectedAppt.notes}</p>
              )}
            </div>
          )}

          {/* Reschedule Modal Inline */}
          {rescheduleTarget && (
            <form
              onSubmit={handleRescheduleSubmit}
              className="bg-white border border-[#B68F40] rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                  Reschedule {rescheduleTarget.appointmentCode}
                </h2>
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="text-xs text-[#5C635E]"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1">New Date</label>
                  <input
                    type="date"
                    value={newDate}
                    min={getTodayDateString()}
                    onChange={(e) => {
                      setNewDate(e.target.value);
                      loadRescheduleSlots(rescheduleTarget, e.target.value);
                    }}
                    className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1">
                    Available Slot
                  </label>
                  <select
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg bg-white font-mono-tabular"
                  >
                    {availableTimes.length === 0 ? (
                      <option value="">No open slots on this date</option>
                    ) : (
                      availableTimes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={availableTimes.length === 0 || busyAction === rescheduleTarget.id}
                className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834] disabled:opacity-50"
              >
                Confirm New Time
              </button>
            </form>
          )}

          {/* Upcoming Table */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E0D4]">
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Upcoming Appointments ({upcoming.length})
              </h2>
            </div>
            {upcoming.length === 0 ? (
              <p className="p-6 text-sm text-[#5C635E]">No upcoming appointments.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {upcoming.map((a) => (
                  <div
                    key={a.id}
                    className="p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FAF8F4]/50"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-[#1F2421]">
                        <span>{a.serviceName}</span>
                        <span className="text-[#5C635E]">·</span>
                        <span className="font-mono-tabular text-xs text-[#5C635E]">
                          {a.appointmentCode}
                        </span>
                        {a.isDemo && (
                          <span className="text-xs text-[#9E7A31] font-normal">· Sample</span>
                        )}
                      </div>
                      <p className="text-xs text-[#5C635E] tabular-nums">
                        {a.businessName} · {a.date} {a.startTime}–{a.endTime} · {a.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => setSelectedAppt(a)}
                        className="px-3 py-1.5 bg-white border border-[#E6E0D4] text-xs rounded-lg hover:border-[#B68F40]"
                      >
                        Details
                      </button>
                      {a.status === 'Scheduled' && (
                        <>
                          <button
                            onClick={() => handleCheckIn(a)}
                            disabled={busyAction === a.id}
                            className="px-3 py-1.5 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                          >
                            Check In
                          </button>
                          <button
                            onClick={() => {
                              setRescheduleTarget(a);
                              setNewDate(a.date);
                              loadRescheduleSlots(a, a.date);
                            }}
                            className="px-3 py-1.5 bg-white border border-[#E6E0D4] text-xs rounded-lg hover:border-[#B68F40]"
                          >
                            Reschedule
                          </button>
                        </>
                      )}
                      {['Pending Approval', 'Scheduled', 'Checked In', 'Waiting'].includes(
                        a.status
                      ) && (
                        <button
                          onClick={() => handleCancel(a)}
                          disabled={busyAction === a.id}
                          className="px-3 py-1.5 bg-white border border-[#FECACA] text-[#991B1B] text-xs rounded-lg hover:bg-[#FEF2F2]"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Past Appointments */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E0D4]">
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Past Appointments ({past.length})
              </h2>
            </div>
            {past.length === 0 ? (
              <p className="p-6 text-sm text-[#5C635E]">No previous appointments recorded.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {past.map((a) => (
                  <div
                    key={a.id}
                    className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <p className="font-medium text-sm text-[#1F2421]">
                        {a.serviceName} · <span className="font-mono-tabular">{a.appointmentCode}</span>
                      </p>
                      <p className="text-[#5C635E] mt-0.5">
                        {a.businessName} · {a.date} {a.startTime}
                      </p>
                    </div>
                    <span className="font-medium text-[#5C635E]">{a.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* LIVE QUEUE TRACKING */}
      {section === 'queue' && (
        <div className="space-y-6">
          <div>
            <p className="text-xs font-medium text-[#9E7A31] mb-1">Real-Time Queue</p>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
              Live Queue Tracking
            </h1>
          </div>

          {!activeQueueEntry ? (
            <div className="bg-white border border-[#E6E0D4] rounded-2xl p-10 text-center space-y-3">
              <Clock className="w-8 h-8 text-[#9E7A31] mx-auto" />
              <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                You are not currently checked into a queue
              </h2>
              <p className="text-sm text-[#5C635E] max-w-md mx-auto">
                Check in for an upcoming appointment from My Appointments to track your live
                queue token and waiting-time estimate.
              </p>
              <button
                onClick={() => onNavigate('appointments')}
                className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg"
              >
                Go to My Appointments
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white border border-[#E6E0D4] rounded-2xl p-8 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#9E7A31] font-medium">
                      Token {activeQueueEntry.tokenNumber}
                    </p>
                    <h2 className="font-display text-2xl font-semibold text-[#1F2421] mt-1">
                      {activeQueueEntry.serviceName}
                    </h2>
                    <p className="text-xs text-[#5C635E] mt-1">
                      Provider: {activeQueueEntry.staffName || 'Assigned at Desk'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-[#5C635E]">Queue Position</p>
                    <p className="font-display text-4xl font-semibold text-[#1F2421] tabular-nums">
                      {activeQueueEntry.status === 'Serving'
                        ? 'Serving'
                        : `#${activeQueueEntry.queuePosition}`}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-6 border-t border-[#E6E0D4]">
                  <div>
                    <p className="text-xs text-[#5C635E]">Estimated Wait</p>
                    <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                      ~{activeQueueEntry.estimatedWaitMinutes} min
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C635E]">Total Waiting</p>
                    <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                      {queueSummary?.waitingCount ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C635E]">Currently Serving</p>
                    <p className="font-mono-tabular text-sm font-semibold text-[#1F2421] mt-1.5">
                      {queueSummary?.currentlyServingTokens?.join(', ') || '—'}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[#5C635E] pt-4 border-t border-[#E6E0D4]">
                  Approximate waiting time calculated from customers ahead (
                  {Math.max(0, activeQueueEntry.queuePosition - 1)}), service duration (
                  {activeQueueEntry.serviceDuration} min), and active service providers. Actual
                  times may vary.
                </p>
              </div>

              <div className="lg:col-span-5 bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
                <h3 className="font-display text-base font-semibold text-[#1F2421]">
                  How Your Estimate Updates
                </h3>
                <ul className="space-y-3 text-xs text-[#5C635E] leading-relaxed">
                  <li>
                    <strong className="text-[#1F2421]">Live Sync:</strong> Updates automatically as
                    visitors check in, begin service, or complete visits.
                  </li>
                  <li>
                    <strong className="text-[#1F2421]">Fair Priority:</strong> Scheduled
                    appointments retain priority weight over unbooked walk-in arrivals.
                  </li>
                  <li>
                    <strong className="text-[#1F2421]">Notification Alert:</strong> Check your
                    in-app notifications when your token transitions to Serving.
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* WAITLIST & SLOT RECOVERY */}
      {section === 'waitlist' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#9E7A31] mb-1">Slot Recovery</p>
              <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                Smart Waitlist &amp; Offers
              </h1>
            </div>
            <button
              onClick={() => onNavigate('discover')}
              className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg"
            >
              Join Another Waitlist
            </button>
          </div>

          {/* Pending Direct Offers */}
          {offers.length > 0 && (
            <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                Your Waitlist Offers
              </h2>
              <div className="divide-y divide-[#E6E0D4]">
                {offers.map((off) => {
                  const expired = Date.now() > off.expiresAtMs && off.status === 'Pending';
                  const minsLeft = Math.max(
                    0,
                    Math.ceil((off.expiresAtMs - Date.now()) / 60000)
                  );
                  return (
                    <div
                      key={off.id}
                      className="py-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-[#1F2421]">
                          {off.serviceName} at {off.businessName}
                        </p>
                        <p className="text-xs text-[#5C635E] mt-0.5 tabular-nums">
                          {off.date} · {off.startTime}–{off.endTime} ·{' '}
                          {expired
                            ? 'Expired'
                            : off.status === 'Pending'
                            ? `Expires in ${minsLeft} min`
                            : `Status: ${off.status}`}
                        </p>
                      </div>
                      {off.status === 'Pending' && !expired && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() =>
                              handleClaimSlot(off.cancelledSlotId, off.waitlistId, off.id)
                            }
                            disabled={busyAction === off.cancelledSlotId}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Accept &amp; Claim Slot</span>
                          </button>
                          <button
                            onClick={() => declineWaitlistOffer(off)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E6E0D4] text-xs rounded-lg hover:border-[#991B1B]"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Decline</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Open Released Cancelled Slots Matching Waitlists */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                  Open Cancelled Slots (First-Confirmed Claim)
                </h2>
                <p className="text-xs text-[#5C635E] mt-0.5">
                  Recently cancelled slots available for immediate atomic claiming.
                </p>
              </div>
              <RefreshCw className="w-4 h-4 text-[#9E7A31]" />
            </div>

            {openSlots.length === 0 ? (
              <p className="text-sm text-[#5C635E]">No open cancelled slots right now.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {openSlots.map((slot) => {
                  const matchingWaitlist = waitlists.find(
                    (w) =>
                      w.businessId === slot.businessId &&
                      w.preferredDate === slot.date &&
                      (w.status === 'Waiting' || w.status === 'Offered')
                  );
                  return (
                    <div
                      key={slot.id}
                      className="py-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-[#1F2421]">
                          {slot.serviceName} · {slot.businessName}
                        </p>
                        <p className="text-xs text-[#5C635E] mt-0.5 tabular-nums">
                          {slot.date} · {slot.startTime}–{slot.endTime} ·{' '}
                          {slot.staffName || 'Any Provider'}
                        </p>
                      </div>
                      <button
                        onClick={() => handleClaimSlot(slot.id, matchingWaitlist?.id)}
                        disabled={busyAction === slot.id}
                        className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834] disabled:opacity-50"
                      >
                        {busyAction === slot.id ? 'Claiming...' : 'Claim Open Slot'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Customer Waitlist Requests */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#1F2421]">
              My Waitlist Requests ({waitlists.length})
            </h2>
            {waitlists.length === 0 ? (
              <p className="text-sm text-[#5C635E]">
                You are not on any waitlists. Join a waitlist from any fully booked business page.
              </p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {waitlists.map((w) => (
                  <div
                    key={w.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#1F2421]">
                        {w.serviceName} · {w.businessName}
                      </p>
                      <p className="text-[#5C635E] mt-0.5 tabular-nums">
                        Preferred: {w.preferredDate} ({w.timeRangeStart}–{w.timeRangeEnd}) · Position #
                        {w.position}
                      </p>
                    </div>
                    <span className="font-medium text-[#9E7A31] flex items-center gap-1">
                      <Timer className="w-3.5 h-3.5" />
                      <span>{w.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
