import assert from 'assert';
import {
  DEFAULT_OPERATING_HOURS,
  computeAvailableSlots,
  computeNoShowAnalytics,
  estimateWaitTime,
} from '../src/shared/scheduling.ts';
import { AttendanceRecord, Business, BusySlot, QueueEntry, ServiceItem, StaffMember } from '../src/shared/types.ts';

const biz: Business = {
  id: 'biz_test',
  name: 'Test Clinic',
  category: 'Clinics',
  address: '100 Main St',
  contactPhone: '555-0100',
  operatingHours: DEFAULT_OPERATING_HOURS,
  providerCount: 1,
  averageServiceDuration: 30,
  slotCapacityPerInterval: 1,
  waitlistOfferExpiryMinutes: 15,
  queuePriorityRule: 'weighted_appointment_priority',
  requireApproval: false,
  allowWalkIns: true,
  ownerId: 'owner_1',
  isActive: true,
};

const svc: ServiceItem = {
  id: 'svc_1',
  businessId: 'biz_test',
  ownerId: 'owner_1',
  name: 'Consult',
  durationMinutes: 30,
  price: 80,
  isActive: true,
};

const staff: StaffMember[] = [
  {
    id: 'st_1',
    businessId: 'biz_test',
    ownerId: 'owner_1',
    name: 'Dr. Test',
    roleTitle: 'MD',
    assignedServiceIds: ['svc_1'],
    workingHours: {
      ...DEFAULT_OPERATING_HOURS,
      mon: { open: '09:00', close: '12:00', enabled: true },
    },
    isAvailable: true,
  },
];

// 1. Outside business hours (Sunday disabled)
const sunday = computeAvailableSlots({
  business: biz,
  service: svc,
  staffList: staff,
  selectedStaffId: 'st_1',
  date: '2026-12-20', // Sunday
  busySlots: [],
});
assert.strictEqual(sunday.slots.length, 0, 'Closed Sunday must return 0 slots');
assert(sunday.closedReason?.includes('closed'), 'Should explain closed day');

// 2. Staff working hours limit (Monday closes at 12:00 for staff even though biz closes at 18:00)
const busy: BusySlot[] = [
  {
    id: 'lock_1',
    businessId: 'biz_test',
    staffId: 'st_1',
    date: '2026-12-21', // Monday
    startTime: '09:00',
    endTime: '09:30',
    appointmentId: 'appt_1',
    customerId: 'cust_1',
  },
];

const monday = computeAvailableSlots({
  business: biz,
  service: svc,
  staffList: staff,
  selectedStaffId: 'st_1',
  date: '2026-12-21',
  busySlots: busy,
});
assert(!monday.slots.some((s) => s.startTime === '09:00'), 'Booked 09:00 slot must be excluded');
assert(!monday.slots.some((s) => s.startTime >= '12:00'), 'Slots outside staff 12:00 close must be excluded');
assert(monday.slots.some((s) => s.startTime === '09:30'), '09:30 slot must be open');

// 3. Dynamic Wait Time Estimation
const qEntries: QueueEntry[] = [
  {
    id: 'q1',
    businessId: 'biz_test',
    appointmentId: 'a1',
    customerId: 'c1',
    customerName: 'A',
    serviceId: 'svc_1',
    serviceName: 'Consult',
    serviceDuration: 30,
    date: '2026-12-21',
    type: 'scheduled',
    status: 'Serving',
    tokenNumber: 'QL-1',
    queuePosition: 0,
    estimatedWaitMinutes: 0,
  },
  {
    id: 'q2',
    businessId: 'biz_test',
    appointmentId: 'a2',
    customerId: 'c2',
    customerName: 'B',
    serviceId: 'svc_1',
    serviceName: 'Consult',
    serviceDuration: 30,
    date: '2026-12-21',
    type: 'scheduled',
    status: 'Waiting',
    tokenNumber: 'QL-2',
    queuePosition: 1,
    estimatedWaitMinutes: 14,
  },
  {
    id: 'q3',
    businessId: 'biz_test',
    appointmentId: 'a3',
    customerId: 'c3',
    customerName: 'C',
    serviceId: 'svc_1',
    serviceName: 'Consult',
    serviceDuration: 30,
    date: '2026-12-21',
    type: 'walk_in',
    status: 'Waiting',
    tokenNumber: 'WLK-3',
    queuePosition: 2,
    estimatedWaitMinutes: 44,
  },
];
const waitEst = estimateWaitTime({
  entries: qEntries,
  targetEntryId: 'q3',
  activeProviders: 1,
  defaultServiceDuration: 30,
});
assert(waitEst.estimatedWaitMinutes > 30, 'Second person waiting behind 30m visit should wait > 30m');
assert(waitEst.factors.length === 4, 'Wait estimate must return transparent factors');

// 4. Explainable No-Show Analytics
const records: AttendanceRecord[] = [
  { id: '1', businessId: 'b', customerId: 'c1', appointmentId: 'a1', serviceId: 's', date: '2026-12-17', startTime: '09:00', hourOfDay: 9, outcome: 'Attended' },
  { id: '2', businessId: 'b', customerId: 'c2', appointmentId: 'a2', serviceId: 's', date: '2026-12-17', startTime: '10:00', hourOfDay: 10, outcome: 'No Show' },
  { id: '3', businessId: 'b', customerId: 'c2', appointmentId: 'a3', serviceId: 's', date: '2026-12-16', startTime: '10:00', hourOfDay: 10, outcome: 'No Show' },
  { id: '4', businessId: 'b', customerId: 'c3', appointmentId: 'a4', serviceId: 's', date: '2026-12-17', startTime: '11:00', hourOfDay: 11, outcome: 'Cancelled' },
];
const noShow = computeNoShowAnalytics(records, '2026-12-17');
assert.strictEqual(noShow.totalEligible, 3, 'Cancelled should be excluded from eligible denominator');
assert.strictEqual(noShow.noShowCount, 2);
assert.strictEqual(noShow.overallNoShowRate, 66.7);
assert.strictEqual(noShow.repeatRiskCustomers[0].riskTier, 'Elevated');

console.log('All QueueLess scheduling, wait-time, and no-show unit tests passed.');
