import React, { useState } from 'react';
import { Check, Plus, Send, Trash2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/apiClient';
import {
  checkInAppointmentToQueue,
  dispatchWaitlistOffersForSlot,
  makeClientId,
  removeServiceItem,
  removeStaffMember,
  saveServiceItem,
  saveStaffMember,
  updateAppointmentApproval,
  updateBusinessSettings,
} from '../lib/firestoreService';
import { DEFAULT_OPERATING_HOURS } from '../shared/scheduling';
import {
  Appointment,
  Business,
  CancelledSlot,
  DayKey,
  OperatingHoursMap,
  QueuePriorityRule,
  ServiceItem,
  StaffMember,
  WaitlistEntry,
  WaitlistOffer,
} from '../shared/types';

export type AdminOperationsTab =
  | 'appointments'
  | 'waitlist'
  | 'staff'
  | 'services'
  | 'settings';

interface AdminOperationsProps {
  tab: AdminOperationsTab;
  business: Business;
  services: ServiceItem[];
  staffList: StaffMember[];
  appointments: Appointment[];
  waitlists: WaitlistEntry[];
  waitlistOffers: WaitlistOffer[];
  cancelledSlots: CancelledSlot[];
}

const DAY_KEYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function AdminOperations({
  tab,
  business,
  services,
  staffList,
  appointments,
  waitlists,
  waitlistOffers,
  cancelledSlots,
}: AdminOperationsProps) {
  const { firebaseUser } = useAuth();
  const [statusFilter, setStatusFilter] = useState('All');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Service Form State
  const [svcName, setSvcName] = useState('');
  const [svcDesc, setSvcDesc] = useState('');
  const [svcDuration, setSvcDuration] = useState(30);
  const [svcBuffer, setSvcBuffer] = useState(5);
  const [svcPrice, setSvcPrice] = useState(75);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);

  // Staff Form State
  const [stName, setStName] = useState('');
  const [stRole, setStRole] = useState('');
  const [stEmail, setStEmail] = useState('');
  const [stUserId, setStUserId] = useState('');
  const [stServices, setStServices] = useState<string[]>([]);
  const [stHours, setStHours] = useState<OperatingHoursMap>(
    business.operatingHours || DEFAULT_OPERATING_HOURS
  );
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);

  // Settings State
  const [settings, setSettings] = useState({
    name: business.name,
    address: business.address,
    contactPhone: business.contactPhone,
    providerCount: business.providerCount,
    averageServiceDuration: business.averageServiceDuration,
    slotCapacityPerInterval: business.slotCapacityPerInterval || business.providerCount,
    waitlistOfferExpiryMinutes: business.waitlistOfferExpiryMinutes || 15,
    queuePriorityRule: business.queuePriorityRule || 'weighted_appointment_priority',
    requireApproval: Boolean(business.requireApproval),
    allowWalkIns: business.allowWalkIns !== false,
    operatingHours: business.operatingHours || DEFAULT_OPERATING_HOURS,
  });

  const handleCancelAppointment = async (appt: Appointment) => {
    setBusyId(appt.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/appointments/${appt.id}/cancel`, {
        method: 'POST',
        requireAuth: true,
      });
      setFeedback({ type: 'ok', text: `Cancelled ${appt.appointmentCode} and released slot.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Cancel failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setBusyId('svc');
    setFeedback(null);
    try {
      const id = editingServiceId || makeClientId('svc');
      await saveServiceItem(
        {
          id,
          businessId: business.id,
          ownerId: business.ownerId,
          name: svcName.trim(),
          description: svcDesc.trim(),
          durationMinutes: svcDuration,
          bufferMinutes: svcBuffer,
          price: svcPrice,
          isActive: true,
          isDemo: Boolean(business.isDemo),
        },
        !editingServiceId
      );
      setSvcName('');
      setSvcDesc('');
      setEditingServiceId(null);
      setFeedback({ type: 'ok', text: 'Service saved.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save service.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setBusyId('staff');
    setFeedback(null);
    try {
      const id = editingStaffId || makeClientId('stf');
      await saveStaffMember(
        {
          id,
          businessId: business.id,
          ownerId: business.ownerId,
          userId: stUserId.trim(),
          name: stName.trim(),
          roleTitle: stRole.trim(),
          workEmail: stEmail.trim(),
          assignedServiceIds: stServices,
          workingHours: stHours,
          isAvailable: true,
          completedCount: 0,
          isDemo: Boolean(business.isDemo),
        },
        !editingStaffId
      );
      setStName('');
      setStRole('');
      setStEmail('');
      setStUserId('');
      setStServices([]);
      setEditingStaffId(null);
      setFeedback({ type: 'ok', text: 'Staff member saved.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save staff.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('settings');
    setFeedback(null);
    try {
      await updateBusinessSettings(business.id, settings);
      setFeedback({ type: 'ok', text: 'Business settings & operating hours updated.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save settings.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* APPOINTMENTS MANAGEMENT */}
      {tab === 'appointments' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#9E7A31] mb-1">{business.name}</p>
              <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                Appointment Management
              </h1>
            </div>
            <div className="flex flex-wrap gap-1 p-1 bg-[#F3EFE6] rounded-lg">
              {['All', 'Pending Approval', 'Scheduled', 'Waiting', 'Completed', 'Cancelled'].map(
                (st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                      statusFilter === st ? 'bg-white text-[#1F2421]' : 'text-[#5C635E]'
                    }`}
                  >
                    {st}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl overflow-hidden">
            <div className="divide-y divide-[#E6E0D4]">
              {appointments
                .filter((a) => statusFilter === 'All' || a.status === statusFilter)
                .map((appt) => (
                  <div
                    key={appt.id}
                    className="p-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#1F2421]">
                        {appt.customerName} ·{' '}
                        <span className="font-mono-tabular text-xs text-[#5C635E]">
                          {appt.appointmentCode}
                        </span>
                      </p>
                      <p className="text-xs text-[#5C635E] mt-0.5 tabular-nums">
                        {appt.serviceName} · {appt.date} {appt.startTime}–{appt.endTime} ·{' '}
                        {appt.staffName || 'Any Provider'} · Status: {appt.status}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {appt.status === 'Pending Approval' && firebaseUser && (
                        <>
                          <button
                            onClick={() =>
                              updateAppointmentApproval(appt, 'Scheduled', firebaseUser.uid)
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1F2421] text-white text-xs rounded-lg"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            onClick={() =>
                              updateAppointmentApproval(appt, 'Rejected', firebaseUser.uid)
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#FECACA] text-[#991B1B] text-xs rounded-lg"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </>
                      )}
                      {appt.status === 'Scheduled' && (
                        <button
                          onClick={() => checkInAppointmentToQueue(appt, business)}
                          className="px-3 py-1.5 bg-[#1F2421] text-white text-xs rounded-lg"
                        >
                          Check In
                        </button>
                      )}
                      {['Pending Approval', 'Scheduled', 'Waiting'].includes(appt.status) && (
                        <button
                          onClick={() => handleCancelAppointment(appt)}
                          disabled={busyId === appt.id}
                          className="px-3 py-1.5 bg-white border border-[#E6E0D4] text-xs rounded-lg hover:border-[#991B1B] hover:text-[#991B1B]"
                        >
                          Cancel &amp; Release
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* WAITLIST MANAGEMENT */}
      {tab === 'waitlist' && (
        <div className="space-y-6">
          <div>
            <p className="text-xs font-medium text-[#9E7A31] mb-1">Vacant-Slot Recovery</p>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
              Waitlist Management
            </h1>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Waitlisted Visitors', val: waitlists.filter((w) => w.status === 'Waiting').length },
              { label: 'Open Cancelled Slots', val: cancelledSlots.filter((c) => c.status === 'open').length },
              { label: 'Accepted Offers', val: waitlistOffers.filter((o) => o.status === 'Accepted').length },
              {
                label: 'Declined / Expired',
                val: waitlistOffers.filter((o) => o.status === 'Declined' || o.status === 'Expired').length,
              },
            ].map((stat) => (
              <div key={stat.label} className="bg-white border border-[#E6E0D4] rounded-xl p-4">
                <p className="text-xs text-[#5C635E]">{stat.label}</p>
                <p className="font-display text-2xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                  {stat.val}
                </p>
              </div>
            ))}
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              Open Cancelled Slots — Match &amp; Notify Waitlist
            </h2>
            {cancelledSlots.filter((c) => c.status === 'open').length === 0 ? (
              <p className="text-xs text-[#5C635E]">No unallocated cancelled slots.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {cancelledSlots
                  .filter((c) => c.status === 'open')
                  .map((slot) => (
                    <div
                      key={slot.id}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs"
                    >
                      <div>
                        <p className="text-sm font-medium text-[#1F2421]">{slot.serviceName}</p>
                        <p className="text-[#5C635E] tabular-nums">
                          {slot.date} · {slot.startTime}–{slot.endTime} ·{' '}
                          {slot.staffName || 'Any Provider'}
                        </p>
                      </div>
                      <button
                        onClick={async () => {
                          if (!firebaseUser) return;
                          const count = await dispatchWaitlistOffersForSlot({
                            cancelledSlot: slot,
                            waitlistEntries: waitlists,
                            actorUid: firebaseUser.uid,
                          });
                          setFeedback({
                            type: 'ok',
                            text:
                              count > 0
                                ? `Sent waitlist offers to ${count} matching customer(s).`
                                : 'No waiting customers matched this service & time window.',
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1F2421] text-white rounded-lg font-medium"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Dispatch Matching Offers</span>
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              Waitlist Queue ({waitlists.length})
            </h2>
            <div className="divide-y divide-[#E6E0D4] text-xs">
              {waitlists.map((w) => (
                <div key={w.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#1F2421]">
                      #{w.position} · {w.customerName}
                    </p>
                    <p className="text-[#5C635E] tabular-nums">
                      {w.serviceName} · {w.preferredDate} ({w.timeRangeStart}–{w.timeRangeEnd})
                    </p>
                  </div>
                  <span className="font-medium text-[#9E7A31]">{w.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STAFF MANAGEMENT */}
      {tab === 'staff' && (
        <div className="space-y-6">
          <div>
            <p className="text-xs font-medium text-[#9E7A31] mb-1">{business.name}</p>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
              Staff Management
            </h1>
          </div>

          <form
            onSubmit={handleSaveStaff}
            className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              {editingStaffId ? 'Edit Staff Member' : 'Add Staff Member'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={stName}
                onChange={(e) => setStName(e.target.value)}
                placeholder="Full name"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
              />
              <input
                type="text"
                required
                value={stRole}
                onChange={(e) => setStRole(e.target.value)}
                placeholder="Title (e.g. Specialist)"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
              />
              <input
                type="email"
                value={stEmail}
                onChange={(e) => setStEmail(e.target.value)}
                placeholder="Work email"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
              />
              <input
                type="text"
                value={stUserId}
                onChange={(e) => setStUserId(e.target.value)}
                placeholder="Optional User UID (for login)"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-[#1F2421] mb-2">Assigned Services</p>
              <div className="flex flex-wrap gap-3">
                {services.map((s) => (
                  <label key={s.id} className="inline-flex items-center gap-1.5 text-xs text-[#5C635E]">
                    <input
                      type="checkbox"
                      checked={stServices.includes(s.id)}
                      onChange={(e) =>
                        setStServices((prev) =>
                          e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                        )
                      }
                      className="accent-[#1F2421]"
                    />
                    <span>{s.name}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2">
              {DAY_KEYS.map((day) => (
                <div key={day} className="p-2 rounded-lg bg-[#FAF8F4] border border-[#E6E0D4] text-xs">
                  <label className="flex items-center gap-1.5 font-medium uppercase mb-1">
                    <input
                      type="checkbox"
                      checked={stHours[day]?.enabled}
                      onChange={(e) =>
                        setStHours((prev) => ({
                          ...prev,
                          [day]: { ...prev[day], enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>{day}</span>
                  </label>
                  {stHours[day]?.enabled && (
                    <div className="space-y-1">
                      <input
                        type="time"
                        value={stHours[day].open}
                        onChange={(e) =>
                          setStHours((prev) => ({
                            ...prev,
                            [day]: { ...prev[day], open: e.target.value },
                          }))
                        }
                        className="w-full px-1 py-0.5 bg-white border border-[#E6E0D4] rounded text-[11px]"
                      />
                      <input
                        type="time"
                        value={stHours[day].close}
                        onChange={(e) =>
                          setStHours((prev) => ({
                            ...prev,
                            [day]: { ...prev[day], close: e.target.value },
                          }))
                        }
                        className="w-full px-1 py-0.5 bg-white border border-[#E6E0D4] rounded text-[11px]"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={busyId === 'staff'}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingStaffId ? 'Update Staff' : 'Add Staff Member'}</span>
              </button>
              {editingStaffId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingStaffId(null);
                    setStName('');
                    setStRole('');
                  }}
                  className="text-xs text-[#5C635E]"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl divide-y divide-[#E6E0D4]">
            {staffList.map((st) => (
              <div key={st.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#1F2421]">
                    {st.name} · <span className="text-xs text-[#5C635E]">{st.roleTitle}</span>
                  </p>
                  <p className="text-xs text-[#5C635E] mt-0.5">
                    {st.isAvailable ? 'Available' : 'Unavailable'} ·{' '}
                    {st.assignedServiceIds.length} services · {st.completedCount || 0} completed
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setEditingStaffId(st.id);
                      setStName(st.name);
                      setStRole(st.roleTitle);
                      setStEmail(st.workEmail || '');
                      setStUserId(st.userId || '');
                      setStServices(st.assignedServiceIds || []);
                      setStHours(st.workingHours || DEFAULT_OPERATING_HOURS);
                    }}
                    className="px-3 py-1.5 bg-white border border-[#E6E0D4] text-xs rounded-lg"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => removeStaffMember(st.id)}
                    className="p-1.5 text-[#5C635E] hover:text-[#991B1B]"
                    aria-label="Delete staff"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SERVICE MANAGEMENT */}
      {tab === 'services' && (
        <div className="space-y-6">
          <div>
            <p className="text-xs font-medium text-[#9E7A31] mb-1">{business.name}</p>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
              Service Catalog
            </h1>
          </div>

          <form
            onSubmit={handleSaveService}
            className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              {editingServiceId ? 'Edit Service' : 'Add Service'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                required
                value={svcName}
                onChange={(e) => setSvcName(e.target.value)}
                placeholder="Service name"
                className="lg:col-span-2 px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
              />
              <input
                type="number"
                min={5}
                max={480}
                required
                value={svcDuration}
                onChange={(e) => setSvcDuration(Number(e.target.value))}
                placeholder="Duration (min)"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
              />
              <input
                type="number"
                min={0}
                max={60}
                value={svcBuffer}
                onChange={(e) => setSvcBuffer(Number(e.target.value))}
                placeholder="Buffer (min)"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
              />
              <input
                type="number"
                min={0}
                required
                value={svcPrice}
                onChange={(e) => setSvcPrice(Number(e.target.value))}
                placeholder="Price ($)"
                className="px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
              />
            </div>
            <input
              type="text"
              value={svcDesc}
              onChange={(e) => setSvcDesc(e.target.value)}
              placeholder="Short description for customers"
              className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
            />
            <button
              type="submit"
              disabled={busyId === 'svc'}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{editingServiceId ? 'Update Service' : 'Save Service'}</span>
            </button>
          </form>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl divide-y divide-[#E6E0D4]">
            {services.map((s) => (
              <div key={s.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#1F2421]">{s.name}</p>
                  <p className="text-xs text-[#5C635E] mt-0.5 tabular-nums">
                    {s.durationMinutes} min (+{s.bufferMinutes || 0}m buffer) · ${s.price} ·{' '}
                    {s.description || 'No description'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setEditingServiceId(s.id);
                      setSvcName(s.name);
                      setSvcDesc(s.description || '');
                      setSvcDuration(s.durationMinutes);
                      setSvcBuffer(s.bufferMinutes || 0);
                      setSvcPrice(s.price);
                    }}
                    className="px-3 py-1.5 bg-white border border-[#E6E0D4] text-xs rounded-lg"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => removeServiceItem(s.id)}
                    className="p-1.5 text-[#5C635E] hover:text-[#991B1B]"
                    aria-label="Delete service"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BUSINESS SETTINGS */}
      {tab === 'settings' && (
        <div className="max-w-3xl space-y-6">
          <div>
            <p className="text-xs font-medium text-[#9E7A31] mb-1">Configuration</p>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
              Business Settings &amp; Rules
            </h1>
          </div>

          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-6"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#1F2421] mb-1">
                  Business Name
                </label>
                <input
                  type="text"
                  required
                  value={settings.name}
                  onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1F2421] mb-1">
                  Contact Phone
                </label>
                <input
                  type="text"
                  required
                  value={settings.contactPhone}
                  onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#1F2421] mb-1">Address</label>
                <input
                  type="text"
                  required
                  value={settings.address}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1F2421] mb-1">
                  Queue Priority Rule
                </label>
                <select
                  value={settings.queuePriorityRule}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      queuePriorityRule: e.target.value as QueuePriorityRule,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg bg-white"
                >
                  <option value="weighted_appointment_priority">
                    Weighted Appointment Priority (Recommended)
                  </option>
                  <option value="scheduled_first">Scheduled First</option>
                  <option value="fifo_arrival">First-In First-Out Arrival</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1F2421] mb-1">
                  Waitlist Offer Expiry (minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={settings.waitlistOfferExpiryMinutes}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      waitlistOfferExpiryMinutes: Number(e.target.value) || 15,
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-[#E6E0D4] text-sm">
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settings.requireApproval}
                  onChange={(e) => setSettings({ ...settings, requireApproval: e.target.checked })}
                  className="accent-[#1F2421]"
                />
                <span>Require admin approval before confirming customer bookings</span>
              </label>
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={settings.allowWalkIns}
                  onChange={(e) => setSettings({ ...settings, allowWalkIns: e.target.checked })}
                  className="accent-[#1F2421]"
                />
                <span>Allow staff to register walk-in visitors into the live queue</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busyId === 'settings'}
              className="px-5 py-2.5 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834]"
            >
              {busyId === 'settings' ? 'Saving...' : 'Save Business Settings'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
