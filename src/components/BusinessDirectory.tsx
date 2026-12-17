import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  Search,
  UserCheck,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/apiClient';
import { DEMO_IMAGES, joinWaitlist } from '../lib/firestoreService';
import { getTodayDateString } from '../shared/scheduling';
import {
  Appointment,
  AvailableSlot,
  BUSINESS_CATEGORIES,
  Business,
  ServiceItem,
  StaffMember,
} from '../shared/types';

interface BusinessDirectoryProps {
  onRequireAuth: () => void;
  onBookingConfirmed?: (appt: Appointment) => void;
}

export function BusinessDirectory({
  onRequireAuth,
  onBookingConfirmed,
}: BusinessDirectoryProps) {
  const { firebaseUser, profile, emailVerified } = useAuth();
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedBusiness, setSelectedBusiness] = useState<Business | null>(null);

  // Business Details & Booking State
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState('any');
  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [closedReason, setClosedReason] = useState<string | undefined>();
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [customerName, setCustomerName] = useState(profile?.displayName || '');
  const [customerPhone, setCustomerPhone] = useState(profile?.phone || '');
  const [notes, setNotes] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmedAppt, setConfirmedAppt] = useState<Appointment | null>(null);

  // Waitlist State
  const [waitlistMode, setWaitlistMode] = useState(false);
  const [wlStart, setWlStart] = useState('09:00');
  const [wlEnd, setWlEnd] = useState('17:00');
  const [wlSuccess, setWlSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.displayName && !customerName) setCustomerName(profile.displayName);
    if (profile?.phone && !customerPhone) setCustomerPhone(profile.phone);
  }, [profile]);

  useEffect(() => {
    async function loadDirectory() {
      setLoading(true);
      try {
        const snap = await getDocs(
          query(collection(db, 'businesses'), where('isActive', '==', true), limit(50))
        );
        setBusinesses(snap.docs.map((d) => d.data() as Business));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'businesses');
      } finally {
        setLoading(false);
      }
    }
    loadDirectory();
  }, []);

  useEffect(() => {
    if (!selectedBusiness) return;
    const bizId = selectedBusiness.id;
    async function loadBizDetails() {
      try {
        const [svcSnap, stSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'services'),
              where('businessId', '==', bizId),
              where('isActive', '==', true),
              limit(40)
            )
          ),
          getDocs(
            query(
              collection(db, 'staff'),
              where('businessId', '==', bizId),
              where('isAvailable', '==', true),
              limit(40)
            )
          ),
        ]);
        const svcs = svcSnap.docs.map((d) => d.data() as ServiceItem);
        const stfs = stSnap.docs.map((d) => d.data() as StaffMember);
        setServices(svcs);
        setStaffList(stfs);
        if (svcs.length > 0) setSelectedServiceId(svcs[0].id);
        setSelectedStaffId('any');
        setConfirmedAppt(null);
        setBookingError(null);
        setWlSuccess(null);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `services/${bizId}`);
      }
    }
    loadBizDetails();
  }, [selectedBusiness]);

  const fetchSlots = async (bizId: string, svcId: string, stId: string, date: string) => {
    if (!bizId || !svcId || !date) return;
    setLoadingSlots(true);
    setSelectedSlot(null);
    setBookingError(null);
    try {
      const res = await apiFetch<{ slots: AvailableSlot[]; closedReason?: string }>(
        '/api/slots/available',
        {
          method: 'POST',
          body: { businessId: bizId, serviceId: svcId, staffId: stId, date },
        }
      );
      setSlots(res.slots || []);
      setClosedReason(res.closedReason);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Unable to fetch time slots.');
    } finally {
      setLoadingSlots(false);
    }
  };

  useEffect(() => {
    if (selectedBusiness && selectedServiceId && selectedDate) {
      fetchSlots(selectedBusiness.id, selectedServiceId, selectedStaffId, selectedDate);
    }
  }, [selectedBusiness?.id, selectedServiceId, selectedStaffId, selectedDate]);

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !emailVerified) {
      onRequireAuth();
      return;
    }
    if (!selectedBusiness || !selectedServiceId || !selectedSlot) return;

    setBookingBusy(true);
    setBookingError(null);
    try {
      const res = await apiFetch<{ appointment: Appointment }>('/api/appointments/book', {
        method: 'POST',
        requireAuth: true,
        body: {
          businessId: selectedBusiness.id,
          serviceId: selectedServiceId,
          staffId: selectedStaffId,
          date: selectedDate,
          startTime: selectedSlot.startTime,
          customerName: customerName.trim() || profile?.displayName || 'Customer',
          customerPhone: customerPhone.trim(),
          notes: notes.trim(),
        },
      });
      setConfirmedAppt(res.appointment);
      await fetchSlots(selectedBusiness.id, selectedServiceId, selectedStaffId, selectedDate);
      if (onBookingConfirmed) onBookingConfirmed(res.appointment);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Booking failed.');
    } finally {
      setBookingBusy(false);
    }
  };

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !emailVerified) {
      onRequireAuth();
      return;
    }
    const svc = services.find((s) => s.id === selectedServiceId);
    if (!selectedBusiness || !svc) return;
    setBookingBusy(true);
    setBookingError(null);
    try {
      await joinWaitlist({
        business: selectedBusiness,
        service: svc,
        customerId: firebaseUser.uid,
        customerName: customerName.trim() || profile?.displayName || 'Customer',
        customerPhone: customerPhone.trim(),
        preferredDate: selectedDate,
        timeRangeStart: wlStart,
        timeRangeEnd: wlEnd,
        preferredStaffId: selectedStaffId === 'any' ? '' : selectedStaffId,
      });
      setWlSuccess(
        `Added to ${selectedBusiness.name} waitlist for ${selectedDate} (${wlStart}–${wlEnd}). You will receive an in-app offer if a slot opens.`
      );
      setWaitlistMode(false);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Failed to join waitlist.');
    } finally {
      setBookingBusy(false);
    }
  };

  const filteredBusinesses = businesses.filter((b) => {
    const matchesCat = selectedCategory === 'All' || b.category === selectedCategory;
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      b.name.toLowerCase().includes(q) ||
      b.address.toLowerCase().includes(q) ||
      b.category.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  if (selectedBusiness) {
    const selectedService = services.find((s) => s.id === selectedServiceId);

    return (
      <div className="space-y-6">
        <button
          onClick={() => setSelectedBusiness(null)}
          className="inline-flex items-center gap-2 text-sm text-[#5C635E] hover:text-[#1F2421]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Business Directory</span>
        </button>

        {/* Business Details Header */}
        <div className="bg-white border border-[#E6E0D4] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 min-h-[240px] bg-[#F3EFE6]">
            <img
              src={selectedBusiness.imageUrl || DEMO_IMAGES.clinic}
              alt={selectedBusiness.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[#9E7A31] mb-1">
                {selectedBusiness.category}
                {selectedBusiness.isDemo ? ' · Sample Data' : ''}
              </p>
              <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                {selectedBusiness.name}
              </h1>
              <p className="text-sm text-[#5C635E] mt-2 leading-relaxed">
                {selectedBusiness.description ||
                  'Scheduled appointments and real-time queue management enabled.'}
              </p>
            </div>

            <div className="mt-6 pt-5 border-t border-[#E6E0D4] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-[#5C635E]">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#9E7A31] shrink-0" />
                <span>{selectedBusiness.address}</span>
              </div>
              <div className="flex items-start gap-2">
                <Phone className="w-4 h-4 text-[#9E7A31] shrink-0" />
                <span>{selectedBusiness.contactPhone}</span>
              </div>
              <div className="flex items-start gap-2">
                <UserCheck className="w-4 h-4 text-[#9E7A31] shrink-0" />
                <span>{selectedBusiness.providerCount} service providers</span>
              </div>
            </div>
          </div>
        </div>

        {/* Booking Flow or Confirmation */}
        {confirmedAppt ? (
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-8">
            <div className="flex items-start gap-4">
              <CheckCircle2 className="w-7 h-7 text-[#16A34A] shrink-0 mt-0.5" />
              <div className="space-y-3">
                <h2 className="font-display text-xl font-semibold text-[#1F2421]">
                  Booking Confirmed
                </h2>
                <p className="text-sm text-[#5C635E]">
                  Your appointment has been validated and locked on the schedule.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#E6E0D4] text-sm">
                  <div>
                    <p className="text-xs text-[#5C635E]">Appointment ID</p>
                    <p className="font-mono-tabular font-semibold text-[#1F2421] mt-0.5">
                      {confirmedAppt.appointmentCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C635E]">Service</p>
                    <p className="font-medium text-[#1F2421] mt-0.5">
                      {confirmedAppt.serviceName}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C635E]">Date &amp; Time</p>
                    <p className="font-mono-tabular font-medium text-[#1F2421] mt-0.5">
                      {confirmedAppt.date} · {confirmedAppt.startTime}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#5C635E]">Status</p>
                    <p className="font-medium text-[#1F2421] mt-0.5">{confirmedAppt.status}</p>
                  </div>
                </div>
                <div className="pt-3">
                  <button
                    onClick={() => setConfirmedAppt(null)}
                    className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                  >
                    Book Another Slot
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Service, Staff, Date & Slots */}
            <div className="lg:col-span-7 bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-6">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1F2421] mb-3">
                  1. Select Service &amp; Provider
                </h2>
                <div className="space-y-2.5">
                  {services.map((svc) => (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => setSelectedServiceId(svc.id)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors flex items-center justify-between gap-4 ${
                        selectedServiceId === svc.id
                          ? 'border-[#B68F40] bg-[#FAF8F4]'
                          : 'border-[#E6E0D4] hover:border-[#C6A25A]'
                      }`}
                    >
                      <div>
                        <p className="font-medium text-sm text-[#1F2421]">{svc.name}</p>
                        <p className="text-xs text-[#5C635E] mt-0.5">{svc.description}</p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-sm font-semibold text-[#1F2421]">${svc.price}</p>
                        <p className="text-xs text-[#5C635E]">{svc.durationMinutes} min</p>
                      </div>
                    </button>
                  ))}
                  {services.length === 0 && (
                    <p className="text-sm text-[#5C635E]">No active services configured.</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E6E0D4]">
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                    Preferred Staff Member
                  </label>
                  <select
                    value={selectedStaffId}
                    onChange={(e) => setSelectedStaffId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg bg-white focus:outline-none focus:border-[#B68F40]"
                  >
                    <option value="any">Any Available Staff</option>
                    {staffList
                      .filter(
                        (st) =>
                          st.assignedServiceIds.length === 0 ||
                          st.assignedServiceIds.includes(selectedServiceId)
                      )
                      .map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.roleTitle})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                    Appointment Date
                  </label>
                  <input
                    type="date"
                    value={selectedDate}
                    min={getTodayDateString()}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg tabular-nums focus:outline-none focus:border-[#B68F40]"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-[#E6E0D4]">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-base font-semibold text-[#1F2421]">
                    2. Available Time Slots
                  </h3>
                  {selectedService && (
                    <span className="text-xs text-[#5C635E] tabular-nums">
                      {selectedService.durationMinutes} min duration
                    </span>
                  )}
                </div>

                {loadingSlots ? (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <div key={n} className="h-10 rounded-lg bg-[#F3EFE6] animate-pulse" />
                    ))}
                  </div>
                ) : closedReason ? (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4] text-sm text-[#5C635E]">
                    {closedReason}
                  </div>
                ) : slots.length === 0 ? (
                  <div className="p-5 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4] space-y-3">
                    <p className="text-sm text-[#1F2421] font-medium">
                      All slots are currently booked on {selectedDate}.
                    </p>
                    <p className="text-xs text-[#5C635E]">
                      Join the smart waitlist to be notified immediately when a cancellation opens.
                    </p>
                    <button
                      type="button"
                      onClick={() => setWaitlistMode(true)}
                      className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834]"
                    >
                      Join Waitlist for {selectedDate}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {slots.map((slot) => {
                        const active = selectedSlot?.startTime === slot.startTime;
                        return (
                          <button
                            key={slot.startTime}
                            type="button"
                            onClick={() => {
                              setSelectedSlot(slot);
                              setWaitlistMode(false);
                            }}
                            className={`py-2.5 px-3 rounded-lg border text-xs font-mono-tabular transition-colors ${
                              active
                                ? 'bg-[#1F2421] text-white border-[#1F2421]'
                                : 'bg-white text-[#1F2421] border-[#E6E0D4] hover:border-[#B68F40]'
                            }`}
                          >
                            {slot.startTime}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setWaitlistMode(!waitlistMode)}
                      className="text-xs font-medium text-[#9E7A31] hover:underline"
                    >
                      {waitlistMode
                        ? 'Cancel waitlist request'
                        : 'Need an earlier or full time? Join Waitlist instead'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Confirmation or Waitlist Form */}
            <div className="lg:col-span-5 bg-white border border-[#E6E0D4] rounded-2xl p-6 h-fit">
              {wlSuccess && (
                <div className="mb-4 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
                  {wlSuccess}
                </div>
              )}
              {bookingError && (
                <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                  {bookingError}
                </div>
              )}

              {waitlistMode ? (
                <form onSubmit={handleJoinWaitlist} className="space-y-4">
                  <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                    Join Smart Waitlist
                  </h2>
                  <p className="text-xs text-[#5C635E]">
                    Specify your preferred time window on {selectedDate}.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#1F2421] mb-1">
                        Earliest Time
                      </label>
                      <input
                        type="time"
                        value={wlStart}
                        onChange={(e) => setWlStart(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#1F2421] mb-1">
                        Latest Time
                      </label>
                      <input
                        type="time"
                        value={wlEnd}
                        onChange={(e) => setWlEnd(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1F2421] mb-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1F2421] mb-1">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6E0D4] rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={bookingBusy}
                    className="w-full py-2.5 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] disabled:opacity-60"
                  >
                    {bookingBusy ? 'Submitting...' : 'Join Waitlist'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmBooking} className="space-y-4">
                  <h2 className="font-display text-lg font-semibold text-[#1F2421]">
                    3. Confirm Booking
                  </h2>

                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4] space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#5C635E]">Business</span>
                      <span className="font-medium text-[#1F2421]">{selectedBusiness.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5C635E]">Service</span>
                      <span className="font-medium text-[#1F2421]">
                        {selectedService?.name || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5C635E]">Date &amp; Slot</span>
                      <span className="font-mono-tabular font-medium text-[#1F2421]">
                        {selectedDate} · {selectedSlot ? `${selectedSlot.startTime}–${selectedSlot.endTime}` : 'Select a slot'}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1F2421] mb-1">
                      Visitor Name
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1F2421] mb-1">
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+1 (555) 012-3456"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1F2421] mb-1">
                      Notes (optional)
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Reason for visit or arrival notes"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={!selectedSlot || bookingBusy}
                    className="w-full py-2.5 px-4 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors disabled:opacity-50"
                  >
                    {!firebaseUser
                      ? 'Sign In to Confirm Booking'
                      : bookingBusy
                      ? 'Validating & Locking Slot...'
                      : 'Confirm Appointment'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#9E7A31] mb-1">Business Discovery</p>
          <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
            Find a clinic, studio, or service centre
          </h1>
        </div>
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[#5C635E] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, category, or address..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
          />
        </div>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {['All', ...BUSINESS_CATEGORIES].map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === cat
                ? 'bg-[#1F2421] text-white border-[#1F2421]'
                : 'bg-white text-[#5C635E] border-[#E6E0D4] hover:text-[#1F2421]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 rounded-2xl bg-white border border-[#E6E0D4] animate-pulse" />
          ))}
        </div>
      ) : filteredBusinesses.length === 0 ? (
        <div className="bg-white border border-[#E6E0D4] rounded-2xl p-12 text-center">
          <Calendar className="w-8 h-8 text-[#9E7A31] mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-[#1F2421]">
            No matching businesses found
          </h2>
          <p className="text-sm text-[#5C635E] mt-1 max-w-md mx-auto">
            Try clearing your filter, register a new business, or initialize the Sample Clinic
            from your dashboard.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredBusinesses.map((biz) => (
            <div
              key={biz.id}
              className="bg-white border border-[#E6E0D4] rounded-2xl overflow-hidden flex flex-col justify-between hover:border-[#B68F40] transition-colors"
            >
              <div>
                <div className="aspect-[4/3] bg-[#F3EFE6] overflow-hidden">
                  <img
                    src={biz.imageUrl || DEMO_IMAGES.clinic}
                    alt={biz.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6">
                  <p className="text-xs text-[#9E7A31] font-medium mb-1">
                    {biz.category}
                    {biz.isDemo ? ' · Sample Data' : ''}
                  </p>
                  <h3 className="font-display text-lg font-semibold text-[#1F2421]">{biz.name}</h3>
                  <p className="text-xs text-[#5C635E] mt-2 line-clamp-2 leading-relaxed">
                    {biz.description || biz.address}
                  </p>
                </div>
              </div>
              <div className="px-6 pb-6 pt-3 border-t border-[#E6E0D4] flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 text-[#5C635E] tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Avg {biz.averageServiceDuration}m</span>
                </div>
                <button
                  onClick={() => setSelectedBusiness(biz)}
                  className="px-3.5 py-2 bg-[#1F2421] text-white font-medium rounded-lg hover:bg-[#323834] transition-colors"
                >
                  View &amp; Book
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
