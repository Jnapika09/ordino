import React, { useState } from 'react';
import { CheckCircle2, Clock, Play, UserPlus, Users, XCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  checkInAppointmentToQueue,
  registerWalkInCustomer,
  updateQueueEntryStatus,
} from '../lib/firestoreService';
import { estimateWaitTime, getTodayDateString } from '../shared/scheduling';
import { Appointment, Business, QueueEntry, ServiceItem, StaffMember } from '../shared/types';

interface QueueConsoleProps {
  business: Business;
  services: ServiceItem[];
  staffList: StaffMember[];
  appointments: Appointment[];
  queueEntries: QueueEntry[];
  restrictToStaffId?: string;
}

export function QueueConsole({
  business,
  services,
  staffList,
  appointments,
  queueEntries,
  restrictToStaffId,
}: QueueConsoleProps) {
  const { firebaseUser } = useAuth();
  const today = getTodayDateString();

  // Walk-in form state
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInServiceId, setWalkInServiceId] = useState(services[0]?.id || '');
  const [walkInStaffId, setWalkInStaffId] = useState(restrictToStaffId || 'any');
  const [walkInArrival, setWalkInArrival] = useState(() => new Date().toTimeString().slice(0, 5));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const visibleEntries = queueEntries.filter((e) => {
    if (e.date !== today) return false;
    if (restrictToStaffId && e.staffId && e.staffId !== restrictToStaffId) return false;
    return true;
  });

  const serving = visibleEntries.filter((e) => e.status === 'Serving');
  const waiting = visibleEntries
    .filter((e) => e.status === 'Waiting' || e.status === 'Checked In')
    .sort((a, b) => a.queuePosition - b.queuePosition);
  const completed = visibleEntries.filter((e) => e.status === 'Completed');
  const walkInsCount = visibleEntries.filter((e) => e.type === 'walk_in').length;

  const todayScheduledForCheckIn = appointments.filter(
    (a) =>
      a.date === today &&
      a.status === 'Scheduled' &&
      (!restrictToStaffId || !a.staffId || a.staffId === restrictToStaffId)
  );

  const delayedAppointments = todayScheduledForCheckIn.filter(
    (a) => a.startTime < new Date().toTimeString().slice(0, 5)
  );

  const activeProviders = Math.max(
    1,
    staffList.filter((s) => s.isAvailable).length || business.providerCount
  );

  const waitEstimate = estimateWaitTime({
    entries: visibleEntries,
    activeProviders,
    defaultServiceDuration: business.averageServiceDuration,
    delayedCount: delayedAppointments.length,
  });

  const avgWait =
    waiting.length > 0
      ? Math.round(
          waiting.reduce((acc, item) => acc + item.estimatedWaitMinutes, 0) / waiting.length
        )
      : 0;

  const handleAction = async (
    entry: QueueEntry,
    status: 'Serving' | 'Completed' | 'No Show' | 'Cancelled'
  ) => {
    if (!firebaseUser) return;
    setBusyId(entry.id);
    setMessage(null);
    try {
      const st = staffList.find((s) => s.id === (entry.staffId || restrictToStaffId));
      await updateQueueEntryStatus({
        entry,
        business,
        newStatus: status,
        staffMember: st,
        actorUid: firebaseUser.uid,
      });
      setMessage({ type: 'ok', text: `Updated ${entry.tokenNumber} (${entry.customerName}) to ${status}.` });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Queue update failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckIn = async (appt: Appointment) => {
    setBusyId(appt.id);
    setMessage(null);
    try {
      await checkInAppointmentToQueue(appt, business);
      setMessage({
        type: 'ok',
        text: `Checked in ${appt.customerName} (${appt.appointmentCode}) into live queue.`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Check-in failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRegisterWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const svc = services.find((s) => s.id === (walkInServiceId || services[0]?.id));
    if (!svc) {
      setMessage({ type: 'err', text: 'Please create an active service before registering walk-ins.' });
      return;
    }

    setBusyId('walkin');
    setMessage(null);
    try {
      const st = staffList.find((s) => s.id === walkInStaffId);
      const entry = await registerWalkInCustomer({
        business,
        service: svc,
        staff: st,
        customerName: walkInName,
        customerPhone: walkInPhone,
        arrivalTime: walkInArrival,
        actorUid: firebaseUser.uid,
      });
      setMessage({
        type: 'ok',
        text: `Walk-in registered: ${entry.customerName} · Token ${entry.tokenNumber} (Position #${entry.queuePosition}).`,
      });
      setWalkInName('');
      setWalkInPhone('');
      setShowWalkIn(false);
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Walk-in registration failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#9E7A31] mb-1">
            Live Queue Engine · {today}
          </p>
          <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
            Queue &amp; Walk-In Console
          </h1>
        </div>
        {business.allowWalkIns && (
          <button
            onClick={() => setShowWalkIn(!showWalkIn)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
          >
            <UserPlus className="w-4 h-4" />
            <span>{showWalkIn ? 'Close Walk-In Form' : 'Register Walk-In'}</span>
          </button>
        )}
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
            message.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <span>{message.text}</span>
          <button onClick={() => setMessage(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Queue KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Serving Now', val: serving.length },
          { label: 'Waiting in Queue', val: waiting.length },
          { label: 'Avg Wait (Est.)', val: `${avgWait}m` },
          { label: 'Next Walk-In Est.', val: `~${waitEstimate.estimatedWaitMinutes}m` },
          { label: 'Walk-Ins Today', val: walkInsCount },
          { label: 'Completed Today', val: completed.length },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-[#E6E0D4] rounded-xl p-4">
            <p className="text-xs text-[#5C635E]">{kpi.label}</p>
            <p className="font-display text-2xl font-semibold text-[#1F2421] mt-1 tabular-nums">
              {kpi.val}
            </p>
          </div>
        ))}
      </div>

      {/* Walk-In Registration Form */}
      {showWalkIn && (
        <form
          onSubmit={handleRegisterWalkIn}
          className="bg-white border border-[#B68F40] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#1F2421]">
              Register Walk-In Customer
            </h2>
            <span className="text-xs text-[#5C635E]">
              Rule: {business.queuePriorityRule.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              required
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              placeholder="Customer name"
              className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
            />
            <input
              type="tel"
              required
              value={walkInPhone}
              onChange={(e) => setWalkInPhone(e.target.value)}
              placeholder="Contact phone"
              className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
            />
            <select
              value={walkInServiceId || services[0]?.id || ''}
              onChange={(e) => setWalkInServiceId(e.target.value)}
              className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg bg-white"
            >
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.durationMinutes}m)
                </option>
              ))}
            </select>
            <select
              value={walkInStaffId}
              onChange={(e) => setWalkInStaffId(e.target.value)}
              className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg bg-white"
            >
              <option value="any">Any Available Staff</option>
              {staffList.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={walkInArrival}
              onChange={(e) => setWalkInArrival(e.target.value)}
              className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            <p className="text-xs text-[#5C635E]">
              Scheduled appointments keep priority weighting so walk-ins fill open capacity fairly.
            </p>
            <button
              type="submit"
              disabled={busyId === 'walkin'}
              className="px-5 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
            >
              {busyId === 'walkin' ? 'Adding...' : 'Add to Live Queue'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Currently Serving & Active Waiting Queue */}
        <div className="lg:col-span-8 space-y-6">
          {/* Currently Serving */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
            <h2 className="font-display text-lg font-semibold text-[#1F2421] mb-4">
              Currently Serving ({serving.length})
            </h2>
            {serving.length === 0 ? (
              <p className="text-sm text-[#5C635E]">
                No visitor is currently being served. Call the next customer from the waiting list.
              </p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {serving.map((entry) => (
                  <div
                    key={entry.id}
                    className="py-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#1F2421]">
                        {entry.customerName} ·{' '}
                        <span className="font-mono-tabular text-[#9E7A31]">
                          {entry.tokenNumber}
                        </span>
                      </p>
                      <p className="text-xs text-[#5C635E] mt-0.5">
                        {entry.serviceName} ({entry.serviceDuration}m) · Provider:{' '}
                        {entry.staffName || 'Desk'}
                      </p>
                    </div>
                    <button
                      onClick={() => handleAction(entry, 'Completed')}
                      disabled={busyId === entry.id}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Complete Service</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Waiting Queue */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                Next in Queue ({waiting.length})
              </h2>
              <span className="text-xs text-[#5C635E]">Real-time synchronized</span>
            </div>

            {waiting.length === 0 ? (
              <p className="text-sm text-[#5C635E] py-4">
                The waiting queue is empty. Check in a scheduled appointment or register a walk-in.
              </p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {waiting.map((entry) => (
                  <div
                    key={entry.id}
                    className="py-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4">
                      <span className="font-mono-tabular text-lg font-semibold text-[#1F2421] w-8">
                        #{entry.queuePosition}
                      </span>
                      <div>
                        <p className="text-sm font-medium text-[#1F2421]">
                          {entry.customerName} ·{' '}
                          <span className="font-mono-tabular text-xs text-[#5C635E]">
                            {entry.tokenNumber}
                          </span>
                        </p>
                        <p className="text-xs text-[#5C635E] mt-0.5 tabular-nums">
                          {entry.serviceName} · {entry.type === 'walk_in' ? 'Walk-in' : 'Scheduled'}{' '}
                          · Est. wait ~{entry.estimatedWaitMinutes}m
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleAction(entry, 'Serving')}
                        disabled={busyId === entry.id}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Start Serving</span>
                      </button>
                      <button
                        onClick={() => handleAction(entry, 'No Show')}
                        disabled={busyId === entry.id}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#E6E0D4] text-xs rounded-lg hover:border-[#991B1B] hover:text-[#991B1B]"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>No Show</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Scheduled Check-Ins & Wait Estimate Breakdown */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Awaiting Check-In ({todayScheduledForCheckIn.length})
              </h2>
              {delayedAppointments.length > 0 && (
                <span className="text-xs text-[#D97706] font-medium">
                  {delayedAppointments.length} delayed
                </span>
              )}
            </div>

            {todayScheduledForCheckIn.length === 0 ? (
              <p className="text-xs text-[#5C635E]">All scheduled arrivals checked in.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {todayScheduledForCheckIn.map((appt) => (
                  <div key={appt.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[#1F2421]">
                        {appt.customerName} ·{' '}
                        <span className="font-mono-tabular">{appt.startTime}</span>
                      </p>
                      <p className="text-xs text-[#5C635E]">{appt.serviceName}</p>
                    </div>
                    <button
                      onClick={() => handleCheckIn(appt)}
                      disabled={busyId === appt.id}
                      className="px-3 py-1.5 bg-[#FAF8F4] border border-[#E6E0D4] text-xs font-medium rounded-lg hover:border-[#B68F40] shrink-0"
                    >
                      Check In
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Transparent Wait-Time Engine Breakdown */}
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#9E7A31]" />
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Wait-Time Estimation Factors
              </h2>
            </div>
            <div className="space-y-2.5 text-xs">
              {waitEstimate.factors.map((f) => (
                <div key={f.label} className="flex items-center justify-between">
                  <div>
                    <p className="text-[#1F2421] font-medium">{f.label}</p>
                    <p className="text-[#5C635E]">{f.value}</p>
                  </div>
                  <span className="font-mono-tabular text-[#9E7A31]">{f.impact}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[#5C635E] pt-3 border-t border-[#E6E0D4] leading-relaxed">
              {waitEstimate.disclaimer}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
