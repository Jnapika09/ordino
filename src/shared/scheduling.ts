import {
  AttendanceRecord,
  AvailableSlot,
  Business,
  BusySlot,
  DayKey,
  NoShowAnalyticsResult,
  OperatingHoursMap,
  QueueEntry,
  ServiceItem,
  StaffMember,
  WaitTimeEstimate,
} from './types.ts';

export const DEFAULT_OPERATING_HOURS: OperatingHoursMap = {
  mon: { open: '09:00', close: '18:00', enabled: true },
  tue: { open: '09:00', close: '18:00', enabled: true },
  wed: { open: '09:00', close: '18:00', enabled: true },
  thu: { open: '09:00', close: '18:00', enabled: true },
  fri: { open: '09:00', close: '18:00', enabled: true },
  sat: { open: '09:30', close: '15:00', enabled: true },
  sun: { open: '10:00', close: '14:00', enabled: false },
};

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getDayKeyForDate(dateStr: string): DayKey {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  const map: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[d.getUTCDay()];
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildSlotLockId(
  businessId: string,
  staffId: string | undefined,
  date: string,
  startTime: string,
  slotIndex = 0
): string {
  const cleanStaff = staffId && staffId !== 'any' ? staffId : 'any';
  const cleanDate = date.replace(/-/g, '');
  const cleanTime = startTime.replace(/:/g, '');
  return `${businessId}_${cleanStaff}_${cleanDate}_${cleanTime}_${slotIndex}`.slice(0, 128);
}

export function computeAvailableSlots(params: {
  business: Business;
  service: ServiceItem;
  staffList: StaffMember[];
  selectedStaffId?: string;
  date: string;
  busySlots: BusySlot[];
}): { slots: AvailableSlot[]; closedReason?: string } {
  const { business, service, staffList, selectedStaffId, date, busySlots } = params;
  const dayKey = getDayKeyForDate(date);
  const bizHours = business.operatingHours?.[dayKey];

  if (!bizHours || !bizHours.enabled) {
    return {
      slots: [],
      closedReason: `${business.name} is closed on ${dayKey.toUpperCase()}.`,
    };
  }

  const bizOpenMin = timeToMinutes(bizHours.open);
  const bizCloseMin = timeToMinutes(bizHours.close);
  const duration = service.durationMinutes || business.averageServiceDuration || 30;
  const buffer = service.bufferMinutes || 0;
  const step = Math.max(15, Math.min(duration + buffer, 60));

  const eligibleStaff = staffList.filter((s) => {
    if (!s.isAvailable) return false;
    if (selectedStaffId && selectedStaffId !== 'any' && s.id !== selectedStaffId) return false;
    if (s.assignedServiceIds.length > 0 && !s.assignedServiceIds.includes(service.id)) {
      return false;
    }
    const stHours = s.workingHours?.[dayKey];
    return Boolean(stHours && stHours.enabled);
  });

  if (eligibleStaff.length === 0 && staffList.length > 0) {
    return {
      slots: [],
      closedReason:
        selectedStaffId && selectedStaffId !== 'any'
          ? 'Selected staff member is unavailable or does not work on this day.'
          : 'No eligible staff members are scheduled to work on this day.',
    };
  }

  const dayBusy = busySlots.filter((b) => b.businessId === business.id && b.date === date);
  const slots: AvailableSlot[] = [];

  for (let startMin = bizOpenMin; startMin + duration <= bizCloseMin; startMin += step) {
    const endMin = startMin + duration;
    const startTime = minutesToTime(startMin);
    const endTime = minutesToTime(endMin);

    if (eligibleStaff.length > 0) {
      const freeStaffIds: string[] = [];
      for (const st of eligibleStaff) {
        const stHours = st.workingHours?.[dayKey];
        if (!stHours || !stHours.enabled) continue;
        const stOpen = timeToMinutes(stHours.open);
        const stClose = timeToMinutes(stHours.close);
        if (startMin < stOpen || endMin > stClose) continue;

        const hasConflict = dayBusy.some((b) => {
          if (b.staffId && b.staffId !== 'any' && b.staffId !== st.id) return false;
          const bStart = timeToMinutes(b.startTime);
          const bEnd = timeToMinutes(b.endTime);
          return startMin < bEnd && endMin > bStart;
        });

        if (!hasConflict) {
          freeStaffIds.push(st.id);
        }
      }

      if (freeStaffIds.length > 0) {
        const chosenStaff =
          selectedStaffId && selectedStaffId !== 'any' ? selectedStaffId : freeStaffIds[0];
        slots.push({
          startTime,
          endTime,
          remainingCapacity: freeStaffIds.length,
          totalCapacity: eligibleStaff.length,
          availableStaffIds: freeStaffIds,
          lockId: buildSlotLockId(business.id, chosenStaff, date, startTime, 0),
        });
      }
    } else {
      const maxCap = Math.max(1, business.slotCapacityPerInterval || business.providerCount || 1);
      const overlappingCount = dayBusy.filter((b) => {
        const bStart = timeToMinutes(b.startTime);
        const bEnd = timeToMinutes(b.endTime);
        return startMin < bEnd && endMin > bStart;
      }).length;

      if (overlappingCount < maxCap) {
        slots.push({
          startTime,
          endTime,
          remainingCapacity: maxCap - overlappingCount,
          totalCapacity: maxCap,
          availableStaffIds: [],
          lockId: buildSlotLockId(business.id, 'any', date, startTime, overlappingCount),
        });
      }
    }
  }

  return { slots };
}

export function estimateWaitTime(params: {
  entries: QueueEntry[];
  targetEntryId?: string;
  activeProviders: number;
  defaultServiceDuration: number;
  delayedCount?: number;
}): WaitTimeEstimate {
  const { entries, targetEntryId, activeProviders, defaultServiceDuration, delayedCount = 0 } = params;
  const providers = Math.max(1, activeProviders);

  const activeWaiting = entries
    .filter((e) => e.status === 'Checked In' || e.status === 'Waiting')
    .sort((a, b) => a.queuePosition - b.queuePosition);

  const serving = entries.filter((e) => e.status === 'Serving');
  const walkInsWaiting = activeWaiting.filter((e) => e.type === 'walk_in').length;

  let aheadEntries = activeWaiting;
  if (targetEntryId) {
    const idx = activeWaiting.findIndex((e) => e.id === targetEntryId);
    if (idx >= 0) {
      aheadEntries = activeWaiting.slice(0, idx);
    }
  }

  const totalAheadMinutes = aheadEntries.reduce(
    (sum, item) => sum + (item.serviceDuration || defaultServiceDuration),
    0
  );

  // Remaining time for currently serving slots (approx 50% remaining on average)
  const servingRemainingAvg =
    serving.length > 0
      ? Math.round(
          serving.reduce((sum, s) => sum + Math.round((s.serviceDuration || defaultServiceDuration) * 0.45), 0) /
            providers
        )
      : 0;

  const delayBuffer = delayedCount * 5;
  const rawEstimate = Math.round(totalAheadMinutes / providers + servingRemainingAvg + delayBuffer);

  return {
    estimatedWaitMinutes: Math.max(0, rawEstimate),
    factors: [
      {
        label: 'Customers ahead',
        value: `${aheadEntries.length} (${walkInsWaiting} walk-ins)`,
        impact: `+${Math.round(totalAheadMinutes / providers)} min base`,
      },
      {
        label: 'Active service providers',
        value: `${providers} provider${providers === 1 ? '' : 's'}`,
        impact: `Parallel capacity ÷ ${providers}`,
      },
      {
        label: 'In-progress services',
        value: `${serving.length} active`,
        impact: `+${servingRemainingAvg} min turnover`,
      },
      {
        label: 'Schedule delays',
        value: `${delayedCount} delayed`,
        impact: `+${delayBuffer} min buffer`,
      },
    ],
    disclaimer:
      'Approximate waiting time calculated from live queue depth, service durations, and active providers. Actual service times may vary.',
  };
}

export function computeNoShowAnalytics(
  records: AttendanceRecord[],
  referenceDateStr: string = getTodayDateString()
): NoShowAnalyticsResult {
  const eligible = records.filter((r) => r.outcome === 'Attended' || r.outcome === 'No Show');
  const attendedCount = records.filter((r) => r.outcome === 'Attended').length;
  const cancelledCount = records.filter((r) => r.outcome === 'Cancelled').length;
  const noShowCount = records.filter((r) => r.outcome === 'No Show').length;

  const calcRate = (items: AttendanceRecord[]) => {
    const elig = items.filter((i) => i.outcome === 'Attended' || i.outcome === 'No Show');
    if (elig.length === 0) return 0;
    const ns = elig.filter((i) => i.outcome === 'No Show').length;
    return Number(((ns / elig.length) * 100).toFixed(1));
  };

  const refDate = new Date(`${referenceDateStr}T00:00:00Z`).getTime();
  const oneDayMs = 86400000;

  const dailyRecords = records.filter((r) => r.date === referenceDateStr);
  const weeklyRecords = records.filter((r) => {
    const t = new Date(`${r.date}T00:00:00Z`).getTime();
    return refDate - t >= 0 && refDate - t < 7 * oneDayMs;
  });
  const monthlyRecords = records.filter((r) => {
    const t = new Date(`${r.date}T00:00:00Z`).getTime();
    return refDate - t >= 0 && refDate - t < 30 * oneDayMs;
  });

  // Hourly breakdown
  const hourBuckets = new Map<number, { total: number; noShows: number }>();
  for (const r of eligible) {
    const bucket = hourBuckets.get(r.hourOfDay) || { total: 0, noShows: 0 };
    bucket.total += 1;
    if (r.outcome === 'No Show') bucket.noShows += 1;
    hourBuckets.set(r.hourOfDay, bucket);
  }

  const hourlyBreakdown = Array.from(hourBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([hour, stats]) => ({
      hour: `${String(hour).padStart(2, '0')}:00`,
      total: stats.total,
      noShows: stats.noShows,
      rate: Number(((stats.noShows / stats.total) * 100).toFixed(1)),
    }));

  // Repeat customer patterns
  const custMap = new Map<string, { total: number; noShows: number }>();
  for (const r of eligible) {
    const c = custMap.get(r.customerId) || { total: 0, noShows: 0 };
    c.total += 1;
    if (r.outcome === 'No Show') c.noShows += 1;
    custMap.set(r.customerId, c);
  }

  const repeatRiskCustomers = Array.from(custMap.entries())
    .map(([customerId, stats]) => {
      const rate = Number(((stats.noShows / stats.total) * 100).toFixed(1));
      let riskTier: 'Low' | 'Moderate' | 'Elevated' = 'Low';
      if (stats.noShows >= 2 || rate >= 40) riskTier = 'Elevated';
      else if (stats.noShows === 1 || rate >= 20) riskTier = 'Moderate';
      return {
        customerId,
        totalVisits: stats.total,
        noShowCount: stats.noShows,
        noShowRate: rate,
        riskTier,
      };
    })
    .filter((c) => c.noShowCount > 0)
    .sort((a, b) => b.noShowRate - a.noShowRate || b.noShowCount - a.noShowCount)
    .slice(0, 10);

  return {
    totalEligible: eligible.length,
    attendedCount,
    cancelledCount,
    noShowCount,
    overallNoShowRate: calcRate(records),
    dailyRate: calcRate(dailyRecords),
    weeklyRate: calcRate(weeklyRecords),
    monthlyRate: calcRate(monthlyRecords),
    hourlyBreakdown,
    repeatRiskCustomers,
    methodologyNote:
      'Rates are computed statistically as (No-Show Appointments / Eligible Appointments) × 100. Rule-based risk tiers are strictly informational and never automatically deny customer bookings.',
  };
}
