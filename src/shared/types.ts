export type UserRole = 'customer' | 'staff' | 'admin';

export type BusinessCategory =
  | 'Clinics'
  | 'Diagnostic laboratories'
  | 'Salons'
  | 'Repair centres'
  | 'Consultation centres'
  | 'Other service businesses';

export const BUSINESS_CATEGORIES: BusinessCategory[] = [
  'Clinics',
  'Diagnostic laboratories',
  'Salons',
  'Repair centres',
  'Consultation centres',
  'Other service businesses',
];

export type AppointmentStatus =
  | 'Pending Approval'
  | 'Scheduled'
  | 'Checked In'
  | 'Waiting'
  | 'Serving'
  | 'Completed'
  | 'Cancelled'
  | 'No Show'
  | 'Rejected';

export type QueueStatus =
  | 'Checked In'
  | 'Waiting'
  | 'Serving'
  | 'Completed'
  | 'Cancelled'
  | 'No Show';

export type QueuePriorityRule =
  | 'scheduled_first'
  | 'fifo_arrival'
  | 'weighted_appointment_priority';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface DayHours {
  open: string; // HH:MM
  close: string; // HH:MM
  enabled: boolean;
}

export type OperatingHoursMap = Record<DayKey, DayHours>;

export const VALIDATION_CONSTRAINTS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  TIME_PATTERN: /^\d{2}:\d{2}$/,
  MAX_NAME_LENGTH: 120,
  MAX_DESC_LENGTH: 800,
  MAX_NOTES_LENGTH: 500,
  MAX_PHONE_LENGTH: 32,
  MAX_ADDRESS_LENGTH: 240,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  businessId?: string;
  staffId?: string;
  photoUrl?: string;
  notificationPrefs?: {
    inAppBookings: boolean;
    inAppQueueUpdates: boolean;
    inAppWaitlistOffers: boolean;
  };
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Business {
  id: string;
  name: string;
  category: BusinessCategory;
  description?: string;
  address: string;
  contactPhone: string;
  contactEmail?: string;
  operatingHours: OperatingHoursMap;
  providerCount: number;
  averageServiceDuration: number;
  slotCapacityPerInterval: number;
  waitlistOfferExpiryMinutes: number;
  queuePriorityRule: QueuePriorityRule;
  requireApproval: boolean;
  allowWalkIns: boolean;
  imageUrl?: string;
  ownerId: string;
  isActive: boolean;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceItem {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  description?: string;
  durationMinutes: number;
  bufferMinutes?: number;
  price: number;
  isActive: boolean;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffMember {
  id: string;
  businessId: string;
  ownerId: string;
  userId?: string;
  name: string;
  roleTitle: string;
  workEmail?: string;
  assignedServiceIds: string[];
  workingHours: OperatingHoursMap;
  isAvailable: boolean;
  completedCount?: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Appointment {
  id: string;
  appointmentCode: string;
  businessId: string;
  businessName: string;
  ownerId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  serviceId: string;
  serviceName: string;
  serviceDuration: number;
  staffId?: string;
  staffName?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  status: AppointmentStatus;
  type: 'scheduled' | 'walk_in';
  queuePosition?: number;
  estimatedWaitMinutes?: number;
  notes?: string;
  recoveredFromWaitlist?: boolean;
  slotLockId?: string;
  isDemo?: boolean;
  checkedInAt?: string;
  servingStartedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusySlot {
  id: string;
  businessId: string;
  staffId?: string;
  date: string;
  startTime: string;
  endTime: string;
  appointmentId: string;
  customerId: string;
  isDemo?: boolean;
  createdAt?: unknown;
}

export interface QueueSummary {
  id: string;
  businessId: string;
  date: string;
  currentlyServingTokens: string[];
  waitingCount: number;
  servingCount: number;
  completedCount: number;
  walkInCount: number;
  delayedCount: number;
  averageWaitMinutes: number;
  estimatedNextWaitMinutes: number;
  isDemo?: boolean;
  updatedAt?: unknown;
}

export interface QueueEntry {
  id: string;
  businessId: string;
  appointmentId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  serviceId: string;
  serviceName: string;
  serviceDuration: number;
  staffId?: string;
  staffName?: string;
  date: string;
  type: 'scheduled' | 'walk_in';
  status: QueueStatus;
  tokenNumber: string;
  queuePosition: number;
  estimatedWaitMinutes: number;
  priorityScore?: number;
  arrivalTime?: string;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WaitlistEntry {
  id: string;
  businessId: string;
  businessName: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  serviceId: string;
  serviceName: string;
  preferredDate: string;
  timeRangeStart: string;
  timeRangeEnd: string;
  preferredStaffId?: string;
  status: 'Waiting' | 'Offered' | 'Accepted' | 'Declined' | 'Expired' | 'Cancelled';
  position: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WaitlistOffer {
  id: string;
  businessId: string;
  businessName: string;
  waitlistId: string;
  customerId: string;
  serviceId: string;
  serviceName: string;
  staffId?: string;
  staffName?: string;
  date: string;
  startTime: string;
  endTime: string;
  cancelledSlotId: string;
  status: 'Pending' | 'Accepted' | 'Declined' | 'Expired' | 'ClaimedByOther';
  expiresAtMs: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CancelledSlot {
  id: string;
  businessId: string;
  businessName: string;
  serviceId: string;
  serviceName: string;
  serviceDuration: number;
  staffId?: string;
  staffName?: string;
  date: string;
  startTime: string;
  endTime: string;
  cancelledAppointmentId: string;
  status: 'open' | 'claimed' | 'expired';
  claimedByUid?: string;
  expiresAtMs: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  userId: string;
  businessId?: string;
  type: string;
  title: string;
  message: string;
  relatedId?: string;
  read: boolean;
  channel: 'in_app';
  isDemo?: boolean;
  createdAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  businessId: string;
  customerId: string;
  appointmentId: string;
  serviceId: string;
  date: string;
  startTime: string;
  hourOfDay: number;
  outcome: 'Attended' | 'Cancelled' | 'No Show';
  isDemo?: boolean;
  createdAt?: unknown;
}

export interface ActivityLog {
  id: string;
  businessId: string;
  actorId: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  isDemo?: boolean;
  createdAt?: unknown;
}

export interface BusinessCustomer {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  email: string;
  phone: string;
  preferredServiceIds: string[];
  preferredServiceNames: string[];
  appointmentHistoryCount: number;
  completedVisits?: number;
  cancelledVisits?: number;
  noShowVisits?: number;
  lastVisitDate?: string;
  notes?: string;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AvailableSlot {
  startTime: string;
  endTime: string;
  remainingCapacity: number;
  totalCapacity: number;
  availableStaffIds: string[];
  lockId: string;
}

export interface WaitTimeEstimate {
  estimatedWaitMinutes: number;
  factors: {
    label: string;
    value: string;
    impact: string;
  }[];
  disclaimer: string;
}

export interface NoShowAnalyticsResult {
  totalEligible: number;
  attendedCount: number;
  cancelledCount: number;
  noShowCount: number;
  overallNoShowRate: number;
  dailyRate: number;
  weeklyRate: number;
  monthlyRate: number;
  hourlyBreakdown: {
    hour: string;
    total: number;
    noShows: number;
    rate: number;
  }[];
  repeatRiskCustomers: {
    customerId: string;
    totalVisits: number;
    noShowCount: number;
    noShowRate: number;
    riskTier: 'Low' | 'Moderate' | 'Elevated';
  }[];
  methodologyNote: string;
}
