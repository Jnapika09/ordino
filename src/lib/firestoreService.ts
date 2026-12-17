import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';
import {
  Appointment,
  AttendanceRecord,
  Business,
  BusinessCustomer,
  BusySlot,
  CancelledSlot,
  OperatingHoursMap,
  QueueEntry,
  QueueSummary,
  ServiceItem,
  StaffMember,
  WaitlistEntry,
  WaitlistOffer,
} from '../shared/types';
import {
  DEFAULT_OPERATING_HOURS,
  buildSlotLockId,
  estimateWaitTime,
  getTodayDateString,
  minutesToTime,
  timeToMinutes,
} from '../shared/scheduling';

export const DEMO_IMAGES = {
  hero: '/src/assets/images/hero_queueless_lounge_1797509448423.jpg',
  clinic: '/src/assets/images/business_clinic_suite_1797509446514.jpg',
  salon: '/src/assets/images/business_salon_atelier_1797509448664.jpg',
  lab: '/src/assets/images/business_diagnostic_lab_1797509448329.jpg',
  repair: '/src/assets/images/business_service_center_1797509449996.jpg',
};

export function makeClientId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function createBusinessOnboarding(params: {
  ownerId: string;
  name: string;
  category: Business['category'];
  description: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  operatingHours: OperatingHoursMap;
  providerCount: number;
  averageServiceDuration: number;
  initialServices: { name: string; durationMinutes: number; price: number; description: string }[];
  imageUrl?: string;
}): Promise<string> {
  const businessId = makeClientId('biz');
  const batch = writeBatch(db);

  const businessDoc: Business = {
    id: businessId,
    name: params.name.trim(),
    category: params.category,
    description: params.description.trim(),
    address: params.address.trim(),
    contactPhone: params.contactPhone.trim(),
    contactEmail: params.contactEmail.trim(),
    operatingHours: params.operatingHours,
    providerCount: params.providerCount,
    averageServiceDuration: params.averageServiceDuration,
    slotCapacityPerInterval: params.providerCount,
    waitlistOfferExpiryMinutes: 15,
    queuePriorityRule: 'weighted_appointment_priority',
    requireApproval: false,
    allowWalkIns: true,
    imageUrl: params.imageUrl || DEMO_IMAGES.clinic,
    ownerId: params.ownerId,
    isActive: true,
    isDemo: false,
  };

  const bizBatch = writeBatch(db);
  bizBatch.set(doc(db, 'businesses', businessId), {
    ...businessDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const depsBatch = writeBatch(db);
  depsBatch.set(doc(db, 'business_hours', businessId), {
    id: businessId,
    businessId,
    ownerId: params.ownerId,
    schedule: params.operatingHours,
    updatedAt: serverTimestamp(),
  });

  const serviceIds: string[] = [];
  for (const svc of params.initialServices) {
    const svcId = makeClientId('svc');
    serviceIds.push(svcId);
    depsBatch.set(doc(db, 'services', svcId), {
      id: svcId,
      businessId,
      ownerId: params.ownerId,
      name: svc.name.trim(),
      description: svc.description.trim(),
      durationMinutes: svc.durationMinutes,
      bufferMinutes: 5,
      price: svc.price,
      isActive: true,
      isDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Create default lead provider record linked to owner
  const staffId = makeClientId('stf');
  depsBatch.set(doc(db, 'staff', staffId), {
    id: staffId,
    businessId,
    ownerId: params.ownerId,
    userId: params.ownerId,
    name: 'Lead Specialist',
    roleTitle: 'Senior Provider',
    workEmail: params.contactEmail,
    assignedServiceIds: serviceIds,
    workingHours: params.operatingHours,
    isAvailable: true,
    completedCount: 0,
    isDemo: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  depsBatch.set(doc(db, 'staff_schedules', staffId), {
    id: staffId,
    businessId,
    staffId,
    ownerId: params.ownerId,
    schedule: params.operatingHours,
    updatedAt: serverTimestamp(),
  });

  depsBatch.set(doc(db, 'staff_memberships', `${businessId}_${params.ownerId}`), {
    id: `${businessId}_${params.ownerId}`,
    businessId,
    ownerId: params.ownerId,
    userId: params.ownerId,
    staffId,
    isActive: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await bizBatch.commit();
    await depsBatch.commit();
    await updateDoc(doc(db, 'users', params.ownerId), {
      role: 'admin',
      businessId,
      staffId,
      updatedAt: serverTimestamp(),
    });
    return businessId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}`);
  }
}

export async function updateBusinessSettings(
  businessId: string,
  updates: Partial<Business>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'businesses', businessId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    if (updates.operatingHours) {
      await updateDoc(doc(db, 'business_hours', businessId), {
        schedule: updates.operatingHours,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `businesses/${businessId}`);
  }
}

export async function saveServiceItem(service: ServiceItem, isNew: boolean): Promise<void> {
  const ref = doc(db, 'services', service.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...service,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: service.name,
        description: service.description || '',
        durationMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes || 0,
        price: service.price,
        isActive: service.isActive,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `services/${service.id}`);
  }
}

export async function removeServiceItem(serviceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'services', serviceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `services/${serviceId}`);
  }
}

export async function saveStaffMember(member: StaffMember, isNew: boolean): Promise<void> {
  const batch = writeBatch(db);
  const staffRef = doc(db, 'staff', member.id);

  if (isNew) {
    batch.set(staffRef, {
      ...member,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'staff_schedules', member.id), {
      id: member.id,
      businessId: member.businessId,
      staffId: member.id,
      ownerId: member.ownerId,
      schedule: member.workingHours,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(staffRef, {
      userId: member.userId || '',
      name: member.name,
      roleTitle: member.roleTitle,
      workEmail: member.workEmail || '',
      assignedServiceIds: member.assignedServiceIds,
      workingHours: member.workingHours,
      isAvailable: member.isAvailable,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'staff_schedules', member.id),
      {
        id: member.id,
        businessId: member.businessId,
        staffId: member.id,
        ownerId: member.ownerId,
        schedule: member.workingHours,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  if (member.userId && member.userId.trim().length > 0) {
    const cleanUid = member.userId.trim();
    const memId = `${member.businessId}_${cleanUid}`;
    batch.set(doc(db, 'staff_memberships', memId), {
      id: memId,
      businessId: member.businessId,
      ownerId: member.ownerId,
      userId: cleanUid,
      staffId: member.id,
      isActive: member.isAvailable,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staff/${member.id}`);
  }
}

export async function toggleStaffAvailability(
  staffId: string,
  isAvailable: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'staff', staffId), {
      isAvailable,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `staff/${staffId}`);
  }
}

export async function removeStaffMember(staff: StaffMember): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'staff', staff.id));
    batch.delete(doc(db, 'staff_schedules', staff.id));
    if (staff.userId && staff.userId.trim().length > 0) {
      batch.delete(doc(db, 'staff_memberships', `${staff.businessId}_${staff.userId.trim()}`));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `staff/${staff.id}`);
  }
}

/**
 * Concurrency-Safe Queue Re-indexing & Summary Sync
 */
async function syncQueuePositionsAndSummary(
  businessId: string,
  date: string,
  activeProviders: number,
  defaultDuration: number,
  priorityRule: Business['queuePriorityRule'] = 'weighted_appointment_priority'
) {
  const qSnap = await getDocs(
    query(
      collection(db, 'queue_entries'),
      where('businessId', '==', businessId),
      where('date', '==', date),
      limit(150)
    )
  );

  const allEntries = qSnap.docs.map((d) => d.data() as QueueEntry);
  const waiting = allEntries.filter(
    (e) => e.status === 'Checked In' || e.status === 'Waiting'
  );
  const serving = allEntries.filter((e) => e.status === 'Serving');
  const completed = allEntries.filter((e) => e.status === 'Completed');
  const walkIns = allEntries.filter((e) => e.type === 'walk_in');

  // Sort waiting queue according to configurable priority rules without letting walk-ins bump scheduled appointments unfairly
  waiting.sort((a, b) => {
    if (priorityRule === 'scheduled_first') {
      if (a.type !== b.type) return a.type === 'scheduled' ? -1 : 1;
    } else if (priorityRule === 'weighted_appointment_priority') {
      const scoreA = (a.priorityScore || 0) + (a.type === 'scheduled' ? 20 : 0);
      const scoreB = (b.priorityScore || 0) + (b.type === 'scheduled' ? 20 : 0);
      if (scoreA !== scoreB) return scoreB - scoreA;
    }
    return a.queuePosition - b.queuePosition;
  });

  const batch = writeBatch(db);
  waiting.forEach((entry, index) => {
    const pos = index + 1;
    const est = estimateWaitTime({
      entries: [...serving, ...waiting.map((w, i) => ({ ...w, queuePosition: i + 1 }))],
      targetEntryId: entry.id,
      activeProviders,
      defaultServiceDuration: defaultDuration,
    });

    if (entry.queuePosition !== pos || entry.estimatedWaitMinutes !== est.estimatedWaitMinutes) {
      batch.update(doc(db, 'queue_entries', entry.id), {
        queuePosition: pos,
        estimatedWaitMinutes: est.estimatedWaitMinutes,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'appointments', entry.appointmentId), {
        queuePosition: pos,
        estimatedWaitMinutes: est.estimatedWaitMinutes,
        updatedAt: serverTimestamp(),
      });
    }
  });

  const nextEst = estimateWaitTime({
    entries: allEntries,
    activeProviders,
    defaultServiceDuration: defaultDuration,
  });

  const queueId = `${businessId}_${date}`;
  const avgWait =
    waiting.length > 0
      ? Math.round(
          waiting.reduce((acc, w) => acc + (w.estimatedWaitMinutes || defaultDuration), 0) /
            waiting.length
        )
      : 0;

  const summaryPayload: QueueSummary = {
    id: queueId,
    businessId,
    date,
    currentlyServingTokens: serving.map((s) => s.tokenNumber).slice(0, 20),
    waitingCount: waiting.length,
    servingCount: serving.length,
    completedCount: completed.length,
    walkInCount: walkIns.length,
    delayedCount: 0,
    averageWaitMinutes: avgWait,
    estimatedNextWaitMinutes: nextEst.estimatedWaitMinutes,
    isDemo: allEntries.some((e) => e.isDemo),
  };

  batch.set(
    doc(db, 'queues', queueId),
    { ...summaryPayload, updatedAt: serverTimestamp() },
    { merge: true }
  );

  await batch.commit();
}

export async function checkInAppointmentToQueue(
  appt: Appointment,
  business: Business,
  callerIsStaffOrAdmin = false
): Promise<QueueEntry> {
  const entryId = `q_${appt.id}`;
  const tokenNumber = appt.appointmentCode;
  const date = appt.date;
  const queueId = `${appt.businessId}_${date}`;

  try {
    let activeCount = 0;
    const queueSummarySnap = await getDoc(doc(db, 'queues', queueId));
    if (callerIsStaffOrAdmin) {
      const existingSnap = await getDocs(
        query(
          collection(db, 'queue_entries'),
          where('businessId', '==', appt.businessId),
          where('date', '==', date),
          limit(150)
        )
      );
      activeCount = existingSnap.docs.filter((d) => {
        const st = d.data().status;
        return st === 'Checked In' || st === 'Waiting';
      }).length;
    } else if (queueSummarySnap.exists()) {
      activeCount = Number(queueSummarySnap.data().waitingCount) || 0;
    }

    const newPos = activeCount + 1;
    const estWait = Math.max(
      0,
      Math.round((activeCount * (appt.serviceDuration || 25)) / Math.max(1, business.providerCount))
    );

    const queueEntry: QueueEntry = {
      id: entryId,
      businessId: appt.businessId,
      appointmentId: appt.id,
      customerId: appt.customerId,
      customerName: appt.customerName,
      customerPhone: appt.customerPhone || '',
      serviceId: appt.serviceId,
      serviceName: appt.serviceName,
      serviceDuration: appt.serviceDuration,
      staffId: appt.staffId || '',
      staffName: appt.staffName || 'Any Available Provider',
      date,
      type: appt.type,
      status: 'Waiting',
      tokenNumber,
      queuePosition: newPos,
      estimatedWaitMinutes: estWait,
      priorityScore: appt.type === 'scheduled' ? 100 : 50,
      arrivalTime: new Date().toTimeString().slice(0, 5),
      isDemo: Boolean(appt.isDemo),
    };

    await runTransaction(db, async (tx) => {
      const apptRef = doc(db, 'appointments', appt.id);
      const apptFresh = await tx.get(apptRef);
      if (!apptFresh.exists()) throw new Error('Appointment no longer exists.');
      const curStatus = apptFresh.data().status;
      if (curStatus !== 'Scheduled' && curStatus !== 'Checked In') {
        throw new Error(`Appointment cannot be checked in from status: ${curStatus}`);
      }

      tx.set(doc(db, 'queue_entries', entryId), {
        ...queueEntry,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(apptRef, {
        status: 'Waiting',
        checkedInAt: new Date().toISOString(),
        queuePosition: newPos,
        estimatedWaitMinutes: estWait,
        updatedAt: serverTimestamp(),
      });

      const notifId = makeClientId('notif');
      tx.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: appt.customerId,
        businessId: appt.businessId,
        type: 'queue_checkin',
        title: `Checked In — Token ${tokenNumber}`,
        message: `You are #${newPos} in the queue at ${business.name}. Estimated wait: ~${estWait} min.`,
        relatedId: appt.id,
        read: false,
        channel: 'in_app',
        isDemo: Boolean(appt.isDemo),
        createdAt: serverTimestamp(),
      });
    });

    if (callerIsStaffOrAdmin) {
      await syncQueuePositionsAndSummary(
        appt.businessId,
        date,
        business.providerCount,
        business.averageServiceDuration,
        business.queuePriorityRule
      );
    } else {
      const queueRef = doc(db, 'queues', queueId);
      const freshSummary = await getDoc(queueRef);
      const nextWait = Math.max(
        5,
        Math.round(
          (newPos * (business.averageServiceDuration || 25)) / Math.max(1, business.providerCount)
        )
      );
      if (freshSummary.exists()) {
        await updateDoc(queueRef, {
          waitingCount: (Number(freshSummary.data().waitingCount) || 0) + 1,
          estimatedNextWaitMinutes: nextWait,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(queueRef, {
          id: queueId,
          businessId: appt.businessId,
          date,
          currentlyServingTokens: [],
          waitingCount: 1,
          servingCount: 0,
          completedCount: 0,
          walkInCount: 0,
          delayedCount: 0,
          averageWaitMinutes: estWait,
          estimatedNextWaitMinutes: nextWait,
          isDemo: Boolean(appt.isDemo),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return queueEntry;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `queue_entries/${entryId}`);
  }
}

export async function registerWalkInCustomer(params: {
  business: Business;
  service: ServiceItem;
  staff?: StaffMember;
  customerName: string;
  customerPhone: string;
  arrivalTime: string;
  actorUid: string;
}): Promise<QueueEntry> {
  const { business, service, staff, customerName, customerPhone, arrivalTime, actorUid } = params;
  const date = getTodayDateString();
  const apptId = makeClientId('walkin');
  const entryId = `q_${apptId}`;
  const tokenNumber = `WLK-${Math.floor(100 + Math.random() * 900)}`;

  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'queue_entries'),
        where('businessId', '==', business.id),
        where('date', '==', date),
        limit(150)
      )
    );
    const waitingCount = existingSnap.docs.filter((d) => {
      const st = d.data().status;
      return st === 'Checked In' || st === 'Waiting';
    }).length;

    const pos = waitingCount + 1;
    const estWait = Math.max(
      5,
      Math.round((waitingCount * service.durationMinutes) / Math.max(1, business.providerCount))
    );
    const endTime = minutesToTime(
      Math.min(23 * 60 + 55, timeToMinutes(arrivalTime) + service.durationMinutes)
    );

    const batch = writeBatch(db);

    batch.set(doc(db, 'appointments', apptId), {
      id: apptId,
      appointmentCode: tokenNumber,
      businessId: business.id,
      businessName: business.name,
      ownerId: business.ownerId,
      customerId: actorUid,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: '',
      serviceId: service.id,
      serviceName: service.name,
      serviceDuration: service.durationMinutes,
      staffId: staff?.id || '',
      staffName: staff?.name || 'Any Available Provider',
      date,
      startTime: arrivalTime,
      endTime,
      status: 'Waiting',
      type: 'walk_in',
      queuePosition: pos,
      estimatedWaitMinutes: estWait,
      notes: 'Walk-in registration',
      isDemo: Boolean(business.isDemo),
      checkedInAt: new Date().toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const queueEntry: QueueEntry = {
      id: entryId,
      businessId: business.id,
      appointmentId: apptId,
      customerId: actorUid,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      serviceId: service.id,
      serviceName: service.name,
      serviceDuration: service.durationMinutes,
      staffId: staff?.id || '',
      staffName: staff?.name || 'Any Available Provider',
      date,
      type: 'walk_in',
      status: 'Waiting',
      tokenNumber,
      queuePosition: pos,
      estimatedWaitMinutes: estWait,
      priorityScore: 50,
      arrivalTime,
      isDemo: Boolean(business.isDemo),
    };

    batch.set(doc(db, 'queue_entries', entryId), {
      ...queueEntry,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const logId = makeClientId('log');
    batch.set(doc(db, 'activity_logs', logId), {
      id: logId,
      businessId: business.id,
      actorId: actorUid,
      actorRole: 'staff',
      action: 'WALK_IN_REGISTERED',
      entityType: 'queue_entry',
      entityId: entryId,
      details: `Registered walk-in ${customerName} (${tokenNumber}) for ${service.name}`,
      isDemo: Boolean(business.isDemo),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    await syncQueuePositionsAndSummary(
      business.id,
      date,
      business.providerCount,
      business.averageServiceDuration,
      business.queuePriorityRule
    );

    return queueEntry;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `queue_entries/${entryId}`);
  }
}

export async function updateQueueEntryStatus(params: {
  entry: QueueEntry;
  business: Business;
  newStatus: 'Serving' | 'Completed' | 'No Show' | 'Cancelled';
  staffMember?: StaffMember;
  actorUid: string;
}): Promise<void> {
  const { entry, business, newStatus, staffMember, actorUid } = params;
  const nowIso = new Date().toISOString();

  try {
    await runTransaction(db, async (tx) => {
      const entryRef = doc(db, 'queue_entries', entry.id);
      const apptRef = doc(db, 'appointments', entry.appointmentId);

      const entrySnap = await tx.get(entryRef);
      if (!entrySnap.exists()) throw new Error('Queue entry not found.');

      const entryUpdates: Record<string, unknown> = {
        status: newStatus,
        updatedAt: serverTimestamp(),
      };
      const apptUpdates: Record<string, unknown> = {
        status: newStatus,
        updatedAt: serverTimestamp(),
      };

      if (staffMember) {
        entryUpdates.staffId = staffMember.id;
        entryUpdates.staffName = staffMember.name;
        apptUpdates.staffId = staffMember.id;
        apptUpdates.staffName = staffMember.name;
      }

      if (newStatus === 'Serving') {
        entryUpdates.queuePosition = 0;
        entryUpdates.estimatedWaitMinutes = 0;
        apptUpdates.servingStartedAt = nowIso;
        apptUpdates.queuePosition = 0;
        apptUpdates.estimatedWaitMinutes = 0;
      } else if (newStatus === 'Completed') {
        entryUpdates.queuePosition = 0;
        entryUpdates.estimatedWaitMinutes = 0;
        apptUpdates.completedAt = nowIso;
      } else if (newStatus === 'Cancelled') {
        apptUpdates.cancelledAt = nowIso;
      }

      tx.update(entryRef, entryUpdates);
      tx.update(apptRef, apptUpdates);

      if (newStatus === 'Completed' || newStatus === 'No Show') {
        const attId = `att_${entry.appointmentId}`;
        tx.set(doc(db, 'attendance_records', attId), {
          id: attId,
          businessId: business.id,
          customerId: entry.customerId,
          appointmentId: entry.appointmentId,
          serviceId: entry.serviceId,
          date: entry.date,
          startTime: entry.arrivalTime || '09:00',
          hourOfDay: Number((entry.arrivalTime || '09:00').split(':')[0]) || 9,
          outcome: newStatus === 'Completed' ? 'Attended' : 'No Show',
          isDemo: Boolean(entry.isDemo),
          createdAt: serverTimestamp(),
        });
      }

      if (entry.customerId !== actorUid) {
        const notifId = makeClientId('notif');
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: entry.customerId,
          businessId: business.id,
          type: `queue_${newStatus.toLowerCase().replace(' ', '_')}`,
          title:
            newStatus === 'Serving'
              ? `Now Serving — Token ${entry.tokenNumber}`
              : newStatus === 'Completed'
              ? `Service Completed (${entry.tokenNumber})`
              : `Appointment Marked ${newStatus}`,
          message:
            newStatus === 'Serving'
              ? `Please proceed to ${staffMember?.name || entry.staffName || 'the counter'} at ${business.name}.`
              : `Your visit status for ${entry.serviceName} is now ${newStatus}.`,
          relatedId: entry.appointmentId,
          read: false,
          channel: 'in_app',
          isDemo: Boolean(entry.isDemo),
          createdAt: serverTimestamp(),
        });
      }
    });

    await syncQueuePositionsAndSummary(
      business.id,
      entry.date,
      business.providerCount,
      business.averageServiceDuration,
      business.queuePriorityRule
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `queue_entries/${entry.id}`);
  }
}

export async function updateAppointmentApproval(
  appt: Appointment,
  decision: 'Scheduled' | 'Rejected',
  actorUid: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'appointments', appt.id), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
    if (decision === 'Rejected' && appt.slotLockId) {
      batch.delete(doc(db, 'busy_slots', appt.slotLockId));
    }
    const notifId = makeClientId('notif');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: appt.customerId,
      businessId: appt.businessId,
      type: decision === 'Scheduled' ? 'appointment_approved' : 'appointment_rejected',
      title:
        decision === 'Scheduled'
          ? `Appointment Approved (${appt.appointmentCode})`
          : `Appointment Request Declined (${appt.appointmentCode})`,
      message: `${appt.serviceName} on ${appt.date} at ${appt.startTime} was ${
        decision === 'Scheduled' ? 'approved' : 'declined'
      } by ${appt.businessName}.`,
      relatedId: appt.id,
      read: false,
      channel: 'in_app',
      isDemo: Boolean(appt.isDemo),
      createdAt: serverTimestamp(),
    });
    const logId = makeClientId('log');
    batch.set(doc(db, 'activity_logs', logId), {
      id: logId,
      businessId: appt.businessId,
      actorId: actorUid,
      actorRole: 'admin',
      action: decision === 'Scheduled' ? 'APPOINTMENT_APPROVED' : 'APPOINTMENT_REJECTED',
      entityType: 'appointment',
      entityId: appt.id,
      details: `${decision} ${appt.appointmentCode} for ${appt.customerName}`,
      isDemo: Boolean(appt.isDemo),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `appointments/${appt.id}`);
  }
}

export async function joinWaitlist(params: {
  business: Business;
  service: ServiceItem;
  customerId: string;
  customerName: string;
  customerPhone: string;
  preferredDate: string;
  timeRangeStart: string;
  timeRangeEnd: string;
  preferredStaffId?: string;
}): Promise<WaitlistEntry> {
  const id = makeClientId('wl');
  const entry: WaitlistEntry = {
    id,
    businessId: params.business.id,
    businessName: params.business.name,
    customerId: params.customerId,
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    serviceId: params.service.id,
    serviceName: params.service.name,
    preferredDate: params.preferredDate,
    timeRangeStart: params.timeRangeStart,
    timeRangeEnd: params.timeRangeEnd,
    preferredStaffId: params.preferredStaffId || '',
    status: 'Waiting',
    position: 1,
    isDemo: Boolean(params.business.isDemo),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'waitlists', id), {
      ...entry,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const notifId = makeClientId('notif');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: params.customerId,
      businessId: params.business.id,
      type: 'waitlist_joined',
      title: `Joined Waitlist at ${params.business.name}`,
      message: `Watching ${params.service.name} on ${params.preferredDate} (${params.timeRangeStart}–${params.timeRangeEnd}).`,
      relatedId: id,
      read: false,
      channel: 'in_app',
      isDemo: Boolean(params.business.isDemo),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return entry;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `waitlists/${id}`);
  }
}

export async function dispatchWaitlistOffersForSlot(params: {
  cancelledSlot: CancelledSlot;
  waitlistEntries: WaitlistEntry[];
  actorUid: string;
}): Promise<number> {
  const { cancelledSlot, waitlistEntries } = params;
  const slotMin = timeToMinutes(cancelledSlot.startTime);

  const eligible = waitlistEntries.filter(
    (w) =>
      w.businessId === cancelledSlot.businessId &&
      w.preferredDate === cancelledSlot.date &&
      w.status === 'Waiting' &&
      w.serviceId === cancelledSlot.serviceId &&
      slotMin >= timeToMinutes(w.timeRangeStart) &&
      slotMin <= timeToMinutes(w.timeRangeEnd)
  );

  if (eligible.length === 0) return 0;

  const batch = writeBatch(db);
  for (const w of eligible) {
    const offerId = makeClientId('offer');
    const offer: WaitlistOffer = {
      id: offerId,
      businessId: cancelledSlot.businessId,
      businessName: cancelledSlot.businessName,
      waitlistId: w.id,
      customerId: w.customerId,
      serviceId: cancelledSlot.serviceId,
      serviceName: cancelledSlot.serviceName,
      staffId: cancelledSlot.staffId || '',
      staffName: cancelledSlot.staffName || 'Any Available Provider',
      date: cancelledSlot.date,
      startTime: cancelledSlot.startTime,
      endTime: cancelledSlot.endTime,
      cancelledSlotId: cancelledSlot.id,
      status: 'Pending',
      expiresAtMs: cancelledSlot.expiresAtMs,
      isDemo: Boolean(cancelledSlot.isDemo),
    };

    batch.set(doc(db, 'waitlist_offers', offerId), {
      ...offer,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'waitlists', w.id), {
      status: 'Offered',
      updatedAt: serverTimestamp(),
    });

    const notifId = makeClientId('notif');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: w.customerId,
      businessId: cancelledSlot.businessId,
      type: 'waitlist_offer',
      title: `Slot Available at ${cancelledSlot.businessName}`,
      message: `${cancelledSlot.serviceName} opened on ${cancelledSlot.date} at ${cancelledSlot.startTime}. Claim before it expires!`,
      relatedId: offerId,
      read: false,
      channel: 'in_app',
      isDemo: Boolean(cancelledSlot.isDemo),
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return eligible.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'waitlist_offers');
  }
}

export async function declineWaitlistOffer(offer: WaitlistOffer): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'waitlist_offers', offer.id), {
      status: 'Declined',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'waitlists', offer.waitlistId), {
      status: 'Declined',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `waitlist_offers/${offer.id}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

function dateOffsetStr(daysOffset: number): string {
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  base.setDate(base.getDate() + daysOffset);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const CAREPOINT_OPERATING_HOURS: OperatingHoursMap = {
  mon: { open: '08:00', close: '19:00', enabled: true },
  tue: { open: '08:00', close: '19:00', enabled: true },
  wed: { open: '08:00', close: '19:00', enabled: true },
  thu: { open: '08:00', close: '19:00', enabled: true },
  fri: { open: '08:00', close: '19:00', enabled: true },
  sat: { open: '08:30', close: '17:00', enabled: true },
  sun: { open: '09:00', close: '15:00', enabled: true },
};

/**
 * Seeds a complete, clearly marked CarePoint Multi-Speciality Clinic Demo Environment
 * in Cloud Firestore using sequential batches so all Firestore rules and invariants hold.
 */
export async function seedDemoEnvironment(params: {
  uid: string;
  displayName: string;
  email: string;
}): Promise<string> {
  const { uid, displayName, email } = params;
  const today = getTodayDateString();
  const yesterday = dateOffsetStr(-1);
  const tomorrow = dateOffsetStr(1);
  const suffix = uid.slice(0, 6);

  const clinicId = `demo_carepoint_${suffix}`;

  // 1. Business: CarePoint Multi-Speciality Clinic
  const clinic: Business = {
    id: clinicId,
    name: 'CarePoint Multi-Speciality Clinic',
    category: 'Clinics',
    description:
      'Multi-speciality outpatient healthcare clinic offering General, Dental, Dermatology, Pediatric, and Diagnostic consultations with live queue tracking and automated waitlist recovery.',
    address: '450 CarePoint Medical Plaza, Suite 300',
    contactPhone: '+1 (555) 234-8900',
    contactEmail: 'carepoint-demo@demo.queueless.local',
    operatingHours: CAREPOINT_OPERATING_HOURS,
    providerCount: 5,
    averageServiceDuration: 22,
    slotCapacityPerInterval: 5,
    waitlistOfferExpiryMinutes: 25,
    queuePriorityRule: 'weighted_appointment_priority',
    requireApproval: false,
    allowWalkIns: true,
    imageUrl: DEMO_IMAGES.clinic,
    ownerId: uid,
    isActive: true,
    isDemo: true,
  };

  // Batch 1: Business root doc (must exist before dependent docs evaluate exists(businesses/{id}))
  const bizBatch = writeBatch(db);
  bizBatch.set(doc(db, 'businesses', clinic.id), {
    ...clinic,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Five Healthcare Services (exact names & durations)
  const svcGeneral = `svc_cp_gen_${suffix}`;
  const svcDental = `svc_cp_den_${suffix}`;
  const svcDerm = `svc_cp_der_${suffix}`;
  const svcPed = `svc_cp_ped_${suffix}`;
  const svcDiag = `svc_cp_dia_${suffix}`;

  const services: ServiceItem[] = [
    {
      id: svcGeneral,
      businessId: clinicId,
      ownerId: uid,
      name: 'General Consultation',
      description: 'Primary care clinical examination, vitals assessment, and care plan.',
      durationMinutes: 15,
      bufferMinutes: 5,
      price: 75,
      isActive: true,
      isDemo: true,
    },
    {
      id: svcDental,
      businessId: clinicId,
      ownerId: uid,
      name: 'Dental Consultation',
      description: 'Comprehensive oral evaluation, periodontal check, and dental care plan.',
      durationMinutes: 30,
      bufferMinutes: 5,
      price: 120,
      isActive: true,
      isDemo: true,
    },
    {
      id: svcDerm,
      businessId: clinicId,
      ownerId: uid,
      name: 'Dermatology Consultation',
      description: 'Skin, hair, and nail evaluation with targeted treatment guidance.',
      durationMinutes: 20,
      bufferMinutes: 5,
      price: 110,
      isActive: true,
      isDemo: true,
    },
    {
      id: svcPed,
      businessId: clinicId,
      ownerId: uid,
      name: 'Pediatric Consultation',
      description: 'Child wellness check, developmental review, and acute pediatric care.',
      durationMinutes: 20,
      bufferMinutes: 5,
      price: 95,
      isActive: true,
      isDemo: true,
    },
    {
      id: svcDiag,
      businessId: clinicId,
      ownerId: uid,
      name: 'Diagnostic Consultation',
      description: 'Preventive screening review, ECG/lab interpretation, and diagnostic planning.',
      durationMinutes: 25,
      bufferMinutes: 5,
      price: 130,
      isActive: true,
      isDemo: true,
    },
  ];

  // 3. Five Doctors / Service Providers with schedules & availability
  const doc1 = `stf_cp_maya_${suffix}`;
  const doc2 = `stf_cp_rohan_${suffix}`;
  const doc3 = `stf_cp_meera_${suffix}`;
  const doc4 = `stf_cp_arjun_${suffix}`;
  const doc5 = `stf_cp_kavita_${suffix}`;

  const staffList: StaffMember[] = [
    {
      id: doc1,
      businessId: clinicId,
      ownerId: uid,
      userId: uid,
      name: 'Dr. Maya Deshmukh',
      roleTitle: 'Lead General Physician',
      workEmail: 'maya.deshmukh@demo.queueless.local',
      assignedServiceIds: [svcGeneral, svcDiag],
      workingHours: CAREPOINT_OPERATING_HOURS,
      isAvailable: true,
      completedCount: 0,
      isDemo: true,
    },
    {
      id: doc2,
      businessId: clinicId,
      ownerId: uid,
      userId: '',
      name: 'Dr. Rohan Kulkarni',
      roleTitle: 'Senior Dental Surgeon',
      workEmail: 'rohan.kulkarni@demo.queueless.local',
      assignedServiceIds: [svcDental, svcGeneral],
      workingHours: CAREPOINT_OPERATING_HOURS,
      isAvailable: true,
      completedCount: 0,
      isDemo: true,
    },
    {
      id: doc3,
      businessId: clinicId,
      ownerId: uid,
      userId: '',
      name: 'Dr. Meera Nair',
      roleTitle: 'Consultant Dermatologist',
      workEmail: 'meera.nair@demo.queueless.local',
      assignedServiceIds: [svcDerm],
      workingHours: {
        ...CAREPOINT_OPERATING_HOURS,
        sun: { open: '10:00', close: '14:00', enabled: false },
      },
      isAvailable: true,
      completedCount: 0,
      isDemo: true,
    },
    {
      id: doc4,
      businessId: clinicId,
      ownerId: uid,
      userId: '',
      name: 'Dr. Arjun Verma',
      roleTitle: 'Consultant Pediatrician',
      workEmail: 'arjun.verma@demo.queueless.local',
      assignedServiceIds: [svcPed, svcGeneral],
      workingHours: CAREPOINT_OPERATING_HOURS,
      isAvailable: true,
      completedCount: 0,
      isDemo: true,
    },
    {
      id: doc5,
      businessId: clinicId,
      ownerId: uid,
      userId: '',
      name: 'Dr. Kavita Rao',
      roleTitle: 'Diagnostic & Preventive Specialist',
      workEmail: 'kavita.rao@demo.queueless.local',
      assignedServiceIds: [svcDiag, svcGeneral],
      workingHours: CAREPOINT_OPERATING_HOURS,
      isAvailable: true,
      completedCount: 0,
      isDemo: true,
    },
  ];

  // 4. Twenty Realistic Demo Customer Profiles (clearly synthetic @demo.queueless.local)
  const customerSeeds = [
    { name: 'Aarav Sharma (Demo)', email: 'aarav.sharma@demo.queueless.local', phone: '+1 (555) 010-1001', svc: [svcGeneral, svcDiag], svcNames: ['General Consultation', 'Diagnostic Consultation'], hist: 4, comp: 3, canc: 1, ns: 0 },
    { name: 'Priya Menon (Demo)', email: 'priya.menon@demo.queueless.local', phone: '+1 (555) 010-1002', svc: [svcDental], svcNames: ['Dental Consultation'], hist: 3, comp: 3, canc: 0, ns: 0 },
    { name: 'Daniel Brooks (Demo)', email: 'daniel.brooks@demo.queueless.local', phone: '+1 (555) 010-1003', svc: [svcDerm, svcGeneral], svcNames: ['Dermatology Consultation', 'General Consultation'], hist: 5, comp: 3, canc: 0, ns: 2 },
    { name: 'Hannah Kim (Demo)', email: 'hannah.kim@demo.queueless.local', phone: '+1 (555) 010-1004', svc: [svcPed], svcNames: ['Pediatric Consultation'], hist: 4, comp: 4, canc: 0, ns: 0 },
    { name: 'Vikram Joshi (Demo)', email: 'vikram.joshi@demo.queueless.local', phone: '+1 (555) 010-1005', svc: [svcDiag], svcNames: ['Diagnostic Consultation'], hist: 3, comp: 2, canc: 1, ns: 0 },
    { name: 'Chloe Bennett (Demo)', email: 'chloe.bennett@demo.queueless.local', phone: '+1 (555) 010-1006', svc: [svcDerm], svcNames: ['Dermatology Consultation'], hist: 2, comp: 2, canc: 0, ns: 0 },
    { name: 'Lucas Fernandez (Demo)', email: 'lucas.fernandez@demo.queueless.local', phone: '+1 (555) 010-1007', svc: [svcGeneral, svcDental], svcNames: ['General Consultation', 'Dental Consultation'], hist: 4, comp: 3, canc: 0, ns: 1 },
    { name: 'Ananya Iyer (Demo)', email: 'ananya.iyer@demo.queueless.local', phone: '+1 (555) 010-1008', svc: [svcPed, svcGeneral], svcNames: ['Pediatric Consultation', 'General Consultation'], hist: 3, comp: 3, canc: 0, ns: 0 },
    { name: 'Ethan Clarke (Demo)', email: 'ethan.clarke@demo.queueless.local', phone: '+1 (555) 010-1009', svc: [svcDiag, svcGeneral], svcNames: ['Diagnostic Consultation', 'General Consultation'], hist: 2, comp: 1, canc: 0, ns: 1 },
    { name: 'Maya Lin (Demo)', email: 'maya.lin@demo.queueless.local', phone: '+1 (555) 010-1010', svc: [svcDental], svcNames: ['Dental Consultation'], hist: 3, comp: 3, canc: 0, ns: 0 },
    { name: 'Noah Goldstein (Demo)', email: 'noah.goldstein@demo.queueless.local', phone: '+1 (555) 010-1011', svc: [svcGeneral], svcNames: ['General Consultation'], hist: 2, comp: 2, canc: 0, ns: 0 },
    { name: 'Diya Kapoor (Demo)', email: 'diya.kapoor@demo.queueless.local', phone: '+1 (555) 010-1012', svc: [svcDerm], svcNames: ['Dermatology Consultation'], hist: 3, comp: 2, canc: 1, ns: 0 },
    { name: 'Samuel Osei (Demo)', email: 'samuel.osei@demo.queueless.local', phone: '+1 (555) 010-1013', svc: [svcDiag], svcNames: ['Diagnostic Consultation'], hist: 4, comp: 4, canc: 0, ns: 0 },
    { name: 'Sofia Rossi (Demo)', email: 'sofia.rossi@demo.queueless.local', phone: '+1 (555) 010-1014', svc: [svcDental, svcDerm], svcNames: ['Dental Consultation', 'Dermatology Consultation'], hist: 3, comp: 2, canc: 1, ns: 0 },
    { name: 'Kabir Malhotra (Demo)', email: 'kabir.malhotra@demo.queueless.local', phone: '+1 (555) 010-1015', svc: [svcGeneral], svcNames: ['General Consultation'], hist: 2, comp: 1, canc: 0, ns: 1 },
    { name: 'Olivia Grant (Demo)', email: 'olivia.grant@demo.queueless.local', phone: '+1 (555) 010-1016', svc: [svcPed], svcNames: ['Pediatric Consultation'], hist: 2, comp: 2, canc: 0, ns: 0 },
    { name: 'Benjamin Carter (Demo)', email: 'benjamin.carter@demo.queueless.local', phone: '+1 (555) 010-1017', svc: [svcDiag], svcNames: ['Diagnostic Consultation'], hist: 3, comp: 3, canc: 0, ns: 0 },
    { name: 'Ishaan Tiwari (Demo)', email: 'ishaan.tiwari@demo.queueless.local', phone: '+1 (555) 010-1018', svc: [svcGeneral], svcNames: ['General Consultation'], hist: 2, comp: 2, canc: 0, ns: 0 },
    { name: 'Clara Novak (Demo)', email: 'clara.novak@demo.queueless.local', phone: '+1 (555) 010-1019', svc: [svcDerm], svcNames: ['Dermatology Consultation'], hist: 2, comp: 2, canc: 0, ns: 0 },
    { name: 'Zara Siddiqui (Demo)', email: 'zara.siddiqui@demo.queueless.local', phone: '+1 (555) 010-1020', svc: [svcDental], svcNames: ['Dental Consultation'], hist: 3, comp: 2, canc: 1, ns: 0 },
  ];

  const demoCustomers: BusinessCustomer[] = customerSeeds.map((c, idx) => ({
    id: `cust_cp_${suffix}_${idx + 1}`,
    businessId: clinicId,
    ownerId: uid,
    name: c.name,
    email: c.email,
    phone: c.phone,
    preferredServiceIds: c.svc,
    preferredServiceNames: c.svcNames,
    appointmentHistoryCount: c.hist,
    completedVisits: c.comp,
    cancelledVisits: c.canc,
    noShowVisits: c.ns,
    lastVisitDate: idx < 8 ? today : dateOffsetStr(-(idx + 1)),
    notes: 'Demo patient profile for CarePoint Multi-Speciality Clinic.',
    isDemo: true,
  }));

  // Batch 2: business_hours, services, staff, staff_schedules, staff_memberships, business_customers
  const catalogBatch = writeBatch(db);
  catalogBatch.set(doc(db, 'business_hours', clinic.id), {
    id: clinic.id,
    businessId: clinic.id,
    ownerId: uid,
    schedule: clinic.operatingHours,
    updatedAt: serverTimestamp(),
  });
  for (const s of services) {
    catalogBatch.set(doc(db, 'services', s.id), {
      ...s,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const st of staffList) {
    catalogBatch.set(doc(db, 'staff', st.id), {
      ...st,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    catalogBatch.set(doc(db, 'staff_schedules', st.id), {
      id: st.id,
      businessId: st.businessId,
      staffId: st.id,
      ownerId: uid,
      schedule: st.workingHours,
      updatedAt: serverTimestamp(),
    });
  }
  catalogBatch.set(doc(db, 'staff_memberships', `${clinicId}_${uid}`), {
    id: `${clinicId}_${uid}`,
    businessId: clinicId,
    ownerId: uid,
    userId: uid,
    staffId: doc1,
    isActive: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  for (const cust of demoCustomers) {
    catalogBatch.set(doc(db, 'business_customers', cust.id), {
      ...cust,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Helper to resolve service & staff metadata cleanly
  const svcMap = new Map(services.map((s) => [s.id, s]));
  const stfMap = new Map(staffList.map((s) => [s.id, s]));

  interface ApptBlueprint {
    id: string;
    code: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    customerId: string;
    serviceId: string;
    staffId: string;
    date: string;
    startTime: string;
    status: Appointment['status'];
    type: 'scheduled' | 'walk_in';
    recoveredFromWaitlist?: boolean;
    lockSlot?: boolean;
    arrivalTime?: string;
    notes?: string;
  }

  const nowMs = Date.now();
  const blueprints: ApptBlueprint[] = [
    // === TODAY: 5 Completed (Active Queue Completed) ===
    { id: `appt_cp_t_c1_${suffix}`, code: 'CP-1001', customerName: customerSeeds[0].name, customerPhone: customerSeeds[0].phone, customerEmail: customerSeeds[0].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: today, startTime: '08:15', status: 'Completed', type: 'scheduled', arrivalTime: '08:10' },
    { id: `appt_cp_t_c2_${suffix}`, code: 'CP-1002', customerName: customerSeeds[1].name, customerPhone: customerSeeds[1].phone, customerEmail: customerSeeds[1].email, customerId: uid, serviceId: svcDental, staffId: doc2, date: today, startTime: '08:30', status: 'Completed', type: 'scheduled', arrivalTime: '08:24' },
    { id: `appt_cp_t_c3_${suffix}`, code: 'CP-1003', customerName: customerSeeds[5].name, customerPhone: customerSeeds[5].phone, customerEmail: customerSeeds[5].email, customerId: uid, serviceId: svcDerm, staffId: doc3, date: today, startTime: '08:40', status: 'Completed', type: 'scheduled', arrivalTime: '08:36' },
    { id: `appt_cp_t_c4_${suffix}`, code: 'CP-1004', customerName: customerSeeds[3].name, customerPhone: customerSeeds[3].phone, customerEmail: customerSeeds[3].email, customerId: uid, serviceId: svcPed, staffId: doc4, date: today, startTime: '08:45', status: 'Completed', type: 'scheduled', arrivalTime: '08:41' },
    { id: `appt_cp_t_c5_${suffix}`, code: 'CP-1005', customerName: customerSeeds[4].name, customerPhone: customerSeeds[4].phone, customerEmail: customerSeeds[4].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: today, startTime: '08:50', status: 'Completed', type: 'scheduled', arrivalTime: '08:46' },

    // === TODAY: 2 Currently Serving across 2 DIFFERENT Providers (Dr. Maya + Dr. Rohan) ===
    { id: `appt_cp_t_s1_${suffix}`, code: 'CP-1011', customerName: customerSeeds[6].name, customerPhone: customerSeeds[6].phone, customerEmail: customerSeeds[6].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: today, startTime: '09:30', status: 'Serving', type: 'scheduled', lockSlot: true, arrivalTime: '09:22' },
    { id: `appt_cp_t_s2_${suffix}`, code: 'CP-1012', customerName: customerSeeds[9].name, customerPhone: customerSeeds[9].phone, customerEmail: customerSeeds[9].email, customerId: uid, serviceId: svcDental, staffId: doc2, date: today, startTime: '09:30', status: 'Serving', type: 'scheduled', lockSlot: true, arrivalTime: '09:25' },

    // === TODAY: 8 Waiting (6 Scheduled + 2 Walk-In) ===
    { id: `appt_cp_t_w1_${suffix}`, code: 'CP-1021', customerName: `${displayName} (You - Queue #1)`, customerPhone: '+1 (555) 019-9901', customerEmail: email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: today, startTime: '10:00', status: 'Waiting', type: 'scheduled', lockSlot: true, arrivalTime: '09:42' },
    { id: `appt_cp_t_w2_${suffix}`, code: 'CP-1022', customerName: customerSeeds[10].name, customerPhone: customerSeeds[10].phone, customerEmail: customerSeeds[10].email, customerId: uid, serviceId: svcDerm, staffId: doc3, date: today, startTime: '10:00', status: 'Waiting', type: 'scheduled', lockSlot: true, arrivalTime: '09:45' },
    { id: `appt_cp_t_w3_${suffix}`, code: 'WLK-401', customerName: customerSeeds[11].name, customerPhone: customerSeeds[11].phone, customerEmail: customerSeeds[11].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: today, startTime: '10:15', status: 'Waiting', type: 'walk_in', arrivalTime: '09:49', notes: 'Walk-in customer' },
    { id: `appt_cp_t_w4_${suffix}`, code: 'CP-1023', customerName: customerSeeds[12].name, customerPhone: customerSeeds[12].phone, customerEmail: customerSeeds[12].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: today, startTime: '10:15', status: 'Waiting', type: 'scheduled', lockSlot: true, arrivalTime: '09:51' },
    { id: `appt_cp_t_w5_${suffix}`, code: 'CP-1024', customerName: customerSeeds[15].name, customerPhone: customerSeeds[15].phone, customerEmail: customerSeeds[15].email, customerId: uid, serviceId: svcPed, staffId: doc4, date: today, startTime: '10:20', status: 'Waiting', type: 'scheduled', lockSlot: true, arrivalTime: '09:54' },
    { id: `appt_cp_t_w6_${suffix}`, code: 'CP-1025', customerName: customerSeeds[13].name, customerPhone: customerSeeds[13].phone, customerEmail: customerSeeds[13].email, customerId: uid, serviceId: svcDental, staffId: doc2, date: today, startTime: '10:30', status: 'Waiting', type: 'scheduled', lockSlot: true, arrivalTime: '09:58' },
    { id: `appt_cp_t_w7_${suffix}`, code: 'WLK-402', customerName: customerSeeds[14].name, customerPhone: customerSeeds[14].phone, customerEmail: customerSeeds[14].email, customerId: uid, serviceId: svcPed, staffId: doc4, date: today, startTime: '10:40', status: 'Waiting', type: 'walk_in', arrivalTime: '10:02', notes: 'Walk-in customer' },
    { id: `appt_cp_t_w8_${suffix}`, code: 'CP-1026', customerName: customerSeeds[16].name, customerPhone: customerSeeds[16].phone, customerEmail: customerSeeds[16].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: today, startTime: '10:45', status: 'Waiting', type: 'scheduled', lockSlot: true, arrivalTime: '10:06' },

    // === TODAY: 2 Checked In ===
    { id: `appt_cp_t_ci1_${suffix}`, code: 'CP-1031', customerName: customerSeeds[17].name, customerPhone: customerSeeds[17].phone, customerEmail: customerSeeds[17].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: today, startTime: '11:00', status: 'Checked In', type: 'scheduled', lockSlot: true, arrivalTime: '10:12' },
    { id: `appt_cp_t_ci2_${suffix}`, code: 'CP-1032', customerName: customerSeeds[18].name, customerPhone: customerSeeds[18].phone, customerEmail: customerSeeds[18].email, customerId: uid, serviceId: svcDerm, staffId: doc3, date: today, startTime: '11:00', status: 'Checked In', type: 'scheduled', lockSlot: true, arrivalTime: '10:15' },

    // === TODAY: Upcoming Scheduled, Pending Approval, Cancelled (open slot), No Show ===
    { id: `appt_cp_t_sch1_${suffix}`, code: 'CP-1041', customerName: `${displayName} (Today Check-In Ready)`, customerPhone: '+1 (555) 019-9901', customerEmail: email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: today, startTime: '14:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_t_sch2_${suffix}`, code: 'CP-1042', customerName: customerSeeds[19].name, customerPhone: customerSeeds[19].phone, customerEmail: customerSeeds[19].email, customerId: uid, serviceId: svcDental, staffId: doc2, date: today, startTime: '15:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_t_pend_${suffix}`, code: 'CP-1043', customerName: customerSeeds[7].name, customerPhone: customerSeeds[7].phone, customerEmail: customerSeeds[7].email, customerId: uid, serviceId: svcPed, staffId: doc4, date: today, startTime: '16:00', status: 'Pending Approval', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_t_canc_${suffix}`, code: 'CP-1039', customerName: customerSeeds[11].name, customerPhone: customerSeeds[11].phone, customerEmail: customerSeeds[11].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: today, startTime: '11:30', status: 'Cancelled', type: 'scheduled' },
    { id: `appt_cp_t_ns_${suffix}`, code: 'CP-1009', customerName: customerSeeds[2].name, customerPhone: customerSeeds[2].phone, customerEmail: customerSeeds[2].email, customerId: uid, serviceId: svcDerm, staffId: doc3, date: today, startTime: '09:20', status: 'No Show', type: 'scheduled' },

    // === YESTERDAY (4 appointments) ===
    { id: `appt_cp_y1_${suffix}`, code: 'CP-0981', customerName: customerSeeds[0].name, customerPhone: customerSeeds[0].phone, customerEmail: customerSeeds[0].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: yesterday, startTime: '09:30', status: 'Completed', type: 'scheduled' },
    { id: `appt_cp_y2_${suffix}`, code: 'CP-0982', customerName: customerSeeds[1].name, customerPhone: customerSeeds[1].phone, customerEmail: customerSeeds[1].email, customerId: uid, serviceId: svcDental, staffId: doc2, date: yesterday, startTime: '11:00', status: 'Completed', type: 'scheduled' },
    { id: `appt_cp_y3_${suffix}`, code: 'CP-0983', customerName: customerSeeds[4].name, customerPhone: customerSeeds[4].phone, customerEmail: customerSeeds[4].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: yesterday, startTime: '14:00', status: 'Cancelled', type: 'scheduled' },
    { id: `appt_cp_y4_${suffix}`, code: 'CP-0984', customerName: customerSeeds[8].name, customerPhone: customerSeeds[8].phone, customerEmail: customerSeeds[8].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: yesterday, startTime: '16:30', status: 'No Show', type: 'scheduled' },

    // === TOMORROW (4 appointments) ===
    { id: `appt_cp_tm1_${suffix}`, code: 'CP-1101', customerName: `${displayName} (Tomorrow Visit)`, customerPhone: '+1 (555) 019-9901', customerEmail: email, customerId: uid, serviceId: svcDental, staffId: doc2, date: tomorrow, startTime: '10:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_tm2_${suffix}`, code: 'CP-1102', customerName: customerSeeds[3].name, customerPhone: customerSeeds[3].phone, customerEmail: customerSeeds[3].email, customerId: uid, serviceId: svcPed, staffId: doc4, date: tomorrow, startTime: '11:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_tm3_${suffix}`, code: 'CP-1103', customerName: customerSeeds[5].name, customerPhone: customerSeeds[5].phone, customerEmail: customerSeeds[5].email, customerId: uid, serviceId: svcDerm, staffId: doc3, date: tomorrow, startTime: '13:30', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_tm4_${suffix}`, code: 'CP-1104', customerName: customerSeeds[12].name, customerPhone: customerSeeds[12].phone, customerEmail: customerSeeds[12].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: tomorrow, startTime: '15:00', status: 'Pending Approval', type: 'scheduled', lockSlot: true },

    // === NEXT 7 DAYS (+2d to +7d, including 1 recovered waitlist slot) ===
    { id: `appt_cp_n2_${suffix}`, code: 'CP-1121', customerName: customerSeeds[6].name, customerPhone: customerSeeds[6].phone, customerEmail: customerSeeds[6].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: dateOffsetStr(2), startTime: '09:30', status: 'Scheduled', type: 'scheduled', lockSlot: true, recoveredFromWaitlist: true },
    { id: `appt_cp_n3_${suffix}`, code: 'CP-1131', customerName: customerSeeds[9].name, customerPhone: customerSeeds[9].phone, customerEmail: customerSeeds[9].email, customerId: uid, serviceId: svcDental, staffId: doc2, date: dateOffsetStr(3), startTime: '11:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_n4_${suffix}`, code: 'CP-1141', customerName: customerSeeds[7].name, customerPhone: customerSeeds[7].phone, customerEmail: customerSeeds[7].email, customerId: uid, serviceId: svcPed, staffId: doc4, date: dateOffsetStr(4), startTime: '10:30', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_n5_${suffix}`, code: 'CP-1151', customerName: customerSeeds[11].name, customerPhone: customerSeeds[11].phone, customerEmail: customerSeeds[11].email, customerId: uid, serviceId: svcDerm, staffId: doc3, date: dateOffsetStr(5), startTime: '14:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_n6_${suffix}`, code: 'CP-1161', customerName: customerSeeds[16].name, customerPhone: customerSeeds[16].phone, customerEmail: customerSeeds[16].email, customerId: uid, serviceId: svcDiag, staffId: doc5, date: dateOffsetStr(6), startTime: '12:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
    { id: `appt_cp_n7_${suffix}`, code: 'CP-1171', customerName: customerSeeds[17].name, customerPhone: customerSeeds[17].phone, customerEmail: customerSeeds[17].email, customerId: uid, serviceId: svcGeneral, staffId: doc1, date: dateOffsetStr(7), startTime: '10:00', status: 'Scheduled', type: 'scheduled', lockSlot: true },
  ];

  // Historical 30-day appointments (-2d to -28d) for real Firestore analytics
  const historicalSpecs: Array<{
    daysAgo: number;
    custIdx: number;
    svcId: string;
    stfId: string;
    time: string;
    status: Appointment['status'];
    recovered?: boolean;
  }> = [
    { daysAgo: 2, custIdx: 2, svcId: svcDerm, stfId: doc3, time: '16:30', status: 'No Show' },
    { daysAgo: 3, custIdx: 3, svcId: svcPed, stfId: doc4, time: '10:30', status: 'Completed' },
    { daysAgo: 4, custIdx: 0, svcId: svcGeneral, stfId: doc1, time: '09:00', status: 'Completed', recovered: true },
    { daysAgo: 5, custIdx: 14, svcId: svcGeneral, stfId: doc1, time: '17:00', status: 'No Show' },
    { daysAgo: 6, custIdx: 1, svcId: svcDental, stfId: doc2, time: '11:30', status: 'Completed' },
    { daysAgo: 8, custIdx: 12, svcId: svcDiag, stfId: doc5, time: '10:00', status: 'Completed' },
    { daysAgo: 9, custIdx: 13, svcId: svcDental, stfId: doc2, time: '15:00', status: 'Cancelled' },
    { daysAgo: 11, custIdx: 6, svcId: svcGeneral, stfId: doc1, time: '09:30', status: 'Completed' },
    { daysAgo: 13, custIdx: 5, svcId: svcDerm, stfId: doc3, time: '13:00', status: 'Completed' },
    { daysAgo: 15, custIdx: 2, svcId: svcGeneral, stfId: doc1, time: '16:00', status: 'No Show' },
    { daysAgo: 17, custIdx: 7, svcId: svcPed, stfId: doc4, time: '10:00', status: 'Completed' },
    { daysAgo: 19, custIdx: 16, svcId: svcDiag, stfId: doc5, time: '11:00', status: 'Completed' },
    { daysAgo: 21, custIdx: 19, svcId: svcDental, stfId: doc2, time: '14:30', status: 'Cancelled' },
    { daysAgo: 24, custIdx: 10, svcId: svcGeneral, stfId: doc1, time: '09:15', status: 'Completed' },
    { daysAgo: 26, custIdx: 18, svcId: svcDerm, stfId: doc3, time: '12:00', status: 'Completed' },
    { daysAgo: 28, custIdx: 4, svcId: svcDiag, stfId: doc5, time: '10:30', status: 'Completed' },
  ];

  historicalSpecs.forEach((h, i) => {
    const c = customerSeeds[h.custIdx];
    blueprints.push({
      id: `appt_cp_h_${i + 1}_${suffix}`,
      code: `CP-08${String(10 + i)}`,
      customerName: c.name,
      customerPhone: c.phone,
      customerEmail: c.email,
      customerId: uid,
      serviceId: h.svcId,
      staffId: h.stfId,
      date: dateOffsetStr(-h.daysAgo),
      startTime: h.time,
      status: h.status,
      type: 'scheduled',
      recoveredFromWaitlist: Boolean(h.recovered),
    });
  });

  // Build Appointments, BusySlots, QueueEntries, AttendanceRecords
  const appointmentsBatch = writeBatch(db);
  const opsBatch = writeBatch(db);

  const rawQueueEntries: QueueEntry[] = [];
  let attendanceIdx = 0;

  for (const bp of blueprints) {
    const svc = svcMap.get(bp.serviceId)!;
    const stf = stfMap.get(bp.staffId)!;
    const endTime = minutesToTime(
      Math.min(23 * 60 + 55, timeToMinutes(bp.startTime) + svc.durationMinutes)
    );
    const lockId = bp.lockSlot
      ? buildSlotLockId(clinicId, stf.id, bp.date, bp.startTime, 0)
      : '';

    const apptDoc: Appointment = {
      id: bp.id,
      appointmentCode: bp.code,
      businessId: clinicId,
      businessName: clinic.name,
      ownerId: uid,
      customerId: bp.customerId,
      customerName: bp.customerName,
      customerPhone: bp.customerPhone,
      customerEmail: bp.customerEmail,
      serviceId: svc.id,
      serviceName: svc.name,
      serviceDuration: svc.durationMinutes,
      staffId: stf.id,
      staffName: stf.name,
      date: bp.date,
      startTime: bp.startTime,
      endTime,
      status: bp.status,
      type: bp.type,
      queuePosition: bp.status === 'Waiting' || bp.status === 'Checked In' ? 1 : 0,
      estimatedWaitMinutes: 0,
      notes: bp.notes || '',
      recoveredFromWaitlist: Boolean(bp.recoveredFromWaitlist),
      slotLockId: lockId,
      isDemo: true,
    };

    if (bp.status === 'Waiting' || bp.status === 'Checked In' || bp.status === 'Serving') {
      apptDoc.checkedInAt = new Date(nowMs - 20 * 60000).toISOString();
    }
    if (bp.status === 'Serving') {
      apptDoc.servingStartedAt = new Date(nowMs - 7 * 60000).toISOString();
    }
    if (bp.status === 'Completed' && bp.date === today) {
      apptDoc.completedAt = new Date(nowMs - 45 * 60000).toISOString();
    }
    if (bp.status === 'Cancelled' && bp.date === today) {
      apptDoc.cancelledAt = new Date(nowMs - 15 * 60000).toISOString();
    }

    if (bp.date === today && ['Completed', 'Serving', 'Waiting', 'Checked In'].includes(bp.status)) {
      rawQueueEntries.push({
        id: `q_${bp.id}`,
        businessId: clinicId,
        appointmentId: bp.id,
        customerId: bp.customerId,
        customerName: bp.customerName,
        customerPhone: bp.customerPhone,
        serviceId: svc.id,
        serviceName: svc.name,
        serviceDuration: svc.durationMinutes,
        staffId: stf.id,
        staffName: stf.name,
        date: today,
        type: bp.type,
        status: bp.status as QueueEntry['status'],
        tokenNumber: bp.code,
        queuePosition: 0,
        estimatedWaitMinutes: 0,
        priorityScore: bp.type === 'scheduled' ? 100 : 50,
        arrivalTime: bp.arrivalTime || bp.startTime,
        isDemo: true,
      });
    }

    if (lockId && !['Cancelled', 'No Show', 'Rejected', 'Completed'].includes(bp.status)) {
      const lock: BusySlot = {
        id: lockId,
        businessId: clinicId,
        staffId: stf.id,
        date: bp.date,
        startTime: bp.startTime,
        endTime,
        appointmentId: bp.id,
        customerId: bp.customerId,
        isDemo: true,
      };
      appointmentsBatch.set(doc(db, 'busy_slots', lockId), {
        ...lock,
        createdAt: serverTimestamp(),
      });
    }

    if (['Completed', 'Cancelled', 'No Show'].includes(bp.status)) {
      const recId = `att_${bp.id}`;
      const outcome: AttendanceRecord['outcome'] =
        bp.status === 'Completed'
          ? 'Attended'
          : bp.status === 'Cancelled'
          ? 'Cancelled'
          : 'No Show';
      opsBatch.set(doc(db, 'attendance_records', recId), {
        id: recId,
        businessId: clinicId,
        customerId: `pat_cp_${(attendanceIdx % 20) + 1}`,
        appointmentId: bp.id,
        serviceId: svc.id,
        date: bp.date,
        startTime: bp.startTime,
        hourOfDay: Number(bp.startTime.split(':')[0]) || 9,
        outcome,
        isDemo: true,
        createdAt: serverTimestamp(),
      });
      attendanceIdx += 1;
    }

    // Store appointment (updated queuePosition/estimatedWaitMinutes computed right below)
    if (!(bp.date === today && (bp.status === 'Waiting' || bp.status === 'Checked In'))) {
      appointmentsBatch.set(doc(db, 'appointments', bp.id), {
        ...apptDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Calculate active queue positions & wait-time estimates using the actual scheduling engine!
  const activeWaitingQueue = rawQueueEntries.filter(
    (q) => q.status === 'Waiting' || q.status === 'Checked In'
  );
  activeWaitingQueue.sort((a, b) => {
    const scoreA = (a.priorityScore || 0) + (a.type === 'scheduled' ? 20 : 0);
    const scoreB = (b.priorityScore || 0) + (b.type === 'scheduled' ? 20 : 0);
    if (scoreA !== scoreB) return scoreB - scoreA;
    return (a.arrivalTime || '').localeCompare(b.arrivalTime || '');
  });

  const servingQueue = rawQueueEntries.filter((q) => q.status === 'Serving');
  const completedQueue = rawQueueEntries.filter((q) => q.status === 'Completed');

  const positionedWaiting = activeWaitingQueue.map((entry, idx) => ({
    ...entry,
    queuePosition: idx + 1,
  }));
  const fullQueueSnapshot = [...servingQueue, ...positionedWaiting, ...completedQueue];

  for (const w of positionedWaiting) {
    const est = estimateWaitTime({
      entries: fullQueueSnapshot,
      targetEntryId: w.id,
      activeProviders: 5,
      defaultServiceDuration: clinic.averageServiceDuration,
    });
    w.estimatedWaitMinutes = est.estimatedWaitMinutes;

    // Also finalize matching Appointment doc with computed queuePosition & estimatedWaitMinutes
    const bp = blueprints.find((b) => `q_${b.id}` === w.id)!;
    const svc = svcMap.get(bp.serviceId)!;
    const stf = stfMap.get(bp.staffId)!;
    const endTime = minutesToTime(
      Math.min(23 * 60 + 55, timeToMinutes(bp.startTime) + svc.durationMinutes)
    );
    const lockId = bp.lockSlot
      ? buildSlotLockId(clinicId, stf.id, bp.date, bp.startTime, 0)
      : '';

    appointmentsBatch.set(doc(db, 'appointments', bp.id), {
      id: bp.id,
      appointmentCode: bp.code,
      businessId: clinicId,
      businessName: clinic.name,
      ownerId: uid,
      customerId: bp.customerId,
      customerName: bp.customerName,
      customerPhone: bp.customerPhone,
      customerEmail: bp.customerEmail,
      serviceId: svc.id,
      serviceName: svc.name,
      serviceDuration: svc.durationMinutes,
      staffId: stf.id,
      staffName: stf.name,
      date: bp.date,
      startTime: bp.startTime,
      endTime,
      status: bp.status,
      type: bp.type,
      queuePosition: w.queuePosition,
      estimatedWaitMinutes: w.estimatedWaitMinutes,
      notes: bp.notes || '',
      recoveredFromWaitlist: false,
      slotLockId: lockId,
      isDemo: true,
      checkedInAt: new Date(nowMs - 20 * 60000).toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const qe of fullQueueSnapshot) {
    opsBatch.set(doc(db, 'queue_entries', qe.id), {
      ...qe,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const nextEstimate = estimateWaitTime({
    entries: fullQueueSnapshot,
    activeProviders: 5,
    defaultServiceDuration: clinic.averageServiceDuration,
  });
  const avgActiveWait =
    positionedWaiting.length > 0
      ? Math.round(
          positionedWaiting.reduce((acc, w) => acc + w.estimatedWaitMinutes, 0) /
            positionedWaiting.length
        )
      : 0;

  opsBatch.set(doc(db, 'queues', `${clinicId}_${today}`), {
    id: `${clinicId}_${today}`,
    businessId: clinicId,
    date: today,
    currentlyServingTokens: servingQueue.map((s) => s.tokenNumber),
    waitingCount: positionedWaiting.length,
    servingCount: servingQueue.length,
    completedCount: completedQueue.length,
    walkInCount: fullQueueSnapshot.filter((q) => q.type === 'walk_in').length,
    delayedCount: 0,
    averageWaitMinutes: avgActiveWait,
    estimatedNextWaitMinutes: nextEstimate.estimatedWaitMinutes,
    isDemo: true,
    updatedAt: serverTimestamp(),
  });

  // 5. Waitlist Records (9 entries: 6 Waiting, 1 Offered/Pending, 1 Accepted, 1 Expired) + Cancelled Slots & Offers
  const openSlotId = `cslot_cp_open_${suffix}`;
  const acceptedSlotId = `cslot_cp_acc_${suffix}`;
  const expiredSlotId = `cslot_cp_exp_${suffix}`;

  const waitlistRecords: WaitlistEntry[] = [
    {
      id: `wl_cp_1_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: `${displayName} (Demo Offer Recipient)`,
      customerPhone: '+1 (555) 019-9901',
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      preferredDate: today,
      timeRangeStart: '10:00',
      timeRangeEnd: '13:00',
      preferredStaffId: doc1,
      status: 'Offered',
      position: 1,
      isDemo: true,
    },
    {
      id: `wl_cp_2_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[1].name,
      customerPhone: customerSeeds[1].phone,
      serviceId: svcDental,
      serviceName: 'Dental Consultation',
      preferredDate: today,
      timeRangeStart: '11:00',
      timeRangeEnd: '15:00',
      preferredStaffId: doc2,
      status: 'Waiting',
      position: 2,
      isDemo: true,
    },
    {
      id: `wl_cp_3_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[5].name,
      customerPhone: customerSeeds[5].phone,
      serviceId: svcDerm,
      serviceName: 'Dermatology Consultation',
      preferredDate: today,
      timeRangeStart: '12:00',
      timeRangeEnd: '16:00',
      preferredStaffId: doc3,
      status: 'Waiting',
      position: 3,
      isDemo: true,
    },
    {
      id: `wl_cp_4_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[3].name,
      customerPhone: customerSeeds[3].phone,
      serviceId: svcPed,
      serviceName: 'Pediatric Consultation',
      preferredDate: today,
      timeRangeStart: '13:00',
      timeRangeEnd: '17:00',
      preferredStaffId: doc4,
      status: 'Waiting',
      position: 4,
      isDemo: true,
    },
    {
      id: `wl_cp_5_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[4].name,
      customerPhone: customerSeeds[4].phone,
      serviceId: svcDiag,
      serviceName: 'Diagnostic Consultation',
      preferredDate: tomorrow,
      timeRangeStart: '08:30',
      timeRangeEnd: '12:00',
      preferredStaffId: doc5,
      status: 'Waiting',
      position: 5,
      isDemo: true,
    },
    {
      id: `wl_cp_6_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[10].name,
      customerPhone: customerSeeds[10].phone,
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      preferredDate: today,
      timeRangeStart: '11:00',
      timeRangeEnd: '14:30',
      preferredStaffId: doc1,
      status: 'Waiting',
      position: 6,
      isDemo: true,
    },
    {
      id: `wl_cp_7_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[18].name,
      customerPhone: customerSeeds[18].phone,
      serviceId: svcDerm,
      serviceName: 'Dermatology Consultation',
      preferredDate: tomorrow,
      timeRangeStart: '14:00',
      timeRangeEnd: '18:00',
      preferredStaffId: doc3,
      status: 'Waiting',
      position: 7,
      isDemo: true,
    },
    {
      id: `wl_cp_8_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[6].name,
      customerPhone: customerSeeds[6].phone,
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      preferredDate: dateOffsetStr(2),
      timeRangeStart: '09:00',
      timeRangeEnd: '12:00',
      preferredStaffId: doc1,
      status: 'Accepted',
      position: 8,
      isDemo: true,
    },
    {
      id: `wl_cp_9_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      customerId: uid,
      customerName: customerSeeds[13].name,
      customerPhone: customerSeeds[13].phone,
      serviceId: svcDental,
      serviceName: 'Dental Consultation',
      preferredDate: yesterday,
      timeRangeStart: '10:00',
      timeRangeEnd: '13:00',
      preferredStaffId: doc2,
      status: 'Expired',
      position: 9,
      isDemo: true,
    },
  ];

  for (const w of waitlistRecords) {
    opsBatch.set(doc(db, 'waitlists', w.id), {
      ...w,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const cancelledSlotsSeed: CancelledSlot[] = [
    {
      id: openSlotId,
      businessId: clinicId,
      businessName: clinic.name,
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      serviceDuration: 15,
      staffId: doc1,
      staffName: 'Dr. Maya Deshmukh',
      date: today,
      startTime: '11:30',
      endTime: '11:45',
      cancelledAppointmentId: `appt_cp_t_canc_${suffix}`,
      status: 'open',
      claimedByUid: '',
      expiresAtMs: nowMs + 25 * 60 * 1000,
      isDemo: true,
    },
    {
      id: acceptedSlotId,
      businessId: clinicId,
      businessName: clinic.name,
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      serviceDuration: 15,
      staffId: doc1,
      staffName: 'Dr. Maya Deshmukh',
      date: dateOffsetStr(2),
      startTime: '09:30',
      endTime: '09:45',
      cancelledAppointmentId: `appt_cp_n2_${suffix}`,
      status: 'claimed',
      claimedByUid: uid,
      expiresAtMs: nowMs + 60 * 60 * 1000,
      isDemo: true,
    },
    {
      id: expiredSlotId,
      businessId: clinicId,
      businessName: clinic.name,
      serviceId: svcDental,
      serviceName: 'Dental Consultation',
      serviceDuration: 30,
      staffId: doc2,
      staffName: 'Dr. Rohan Kulkarni',
      date: yesterday,
      startTime: '11:30',
      endTime: '12:00',
      cancelledAppointmentId: `appt_cp_y3_${suffix}`,
      status: 'expired',
      claimedByUid: '',
      expiresAtMs: Math.max(1, nowMs - 1800 * 1000),
      isDemo: true,
    },
  ];

  for (const cs of cancelledSlotsSeed) {
    opsBatch.set(doc(db, 'cancelled_slots', cs.id), {
      ...cs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const offersSeed: WaitlistOffer[] = [
    {
      id: `offer_cp_pending_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      waitlistId: `wl_cp_1_${suffix}`,
      customerId: uid,
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      staffId: doc1,
      staffName: 'Dr. Maya Deshmukh',
      date: today,
      startTime: '11:30',
      endTime: '11:45',
      cancelledSlotId: openSlotId,
      status: 'Pending',
      expiresAtMs: nowMs + 25 * 60 * 1000,
      isDemo: true,
    },
    {
      id: `offer_cp_accepted_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      waitlistId: `wl_cp_8_${suffix}`,
      customerId: uid,
      serviceId: svcGeneral,
      serviceName: 'General Consultation',
      staffId: doc1,
      staffName: 'Dr. Maya Deshmukh',
      date: dateOffsetStr(2),
      startTime: '09:30',
      endTime: '09:45',
      cancelledSlotId: acceptedSlotId,
      status: 'Accepted',
      expiresAtMs: nowMs + 60 * 60 * 1000,
      isDemo: true,
    },
    {
      id: `offer_cp_expired_${suffix}`,
      businessId: clinicId,
      businessName: clinic.name,
      waitlistId: `wl_cp_9_${suffix}`,
      customerId: uid,
      serviceId: svcDental,
      serviceName: 'Dental Consultation',
      staffId: doc2,
      staffName: 'Dr. Rohan Kulkarni',
      date: yesterday,
      startTime: '11:30',
      endTime: '12:00',
      cancelledSlotId: expiredSlotId,
      status: 'Expired',
      expiresAtMs: Math.max(1, nowMs - 1800 * 1000),
      isDemo: true,
    },
  ];

  for (const off of offersSeed) {
    opsBatch.set(doc(db, 'waitlist_offers', off.id), {
      ...off,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 6. All 6 In-App Notification Categories
  const demoNotifications = [
    {
      id: `notif_cp_1_${suffix}`,
      type: 'appointment_confirmed',
      title: 'Appointment Confirmed (CP-1101)',
      message: `Your Dental Consultation with Dr. Rohan Kulkarni at CarePoint Multi-Speciality Clinic is confirmed for ${tomorrow} at 10:00.`,
      relatedId: `appt_cp_tm1_${suffix}`,
      read: false,
    },
    {
      id: `notif_cp_2_${suffix}`,
      type: 'appointment_reminder',
      title: 'Upcoming Appointment Reminder (CP-1041)',
      message: `Reminder: Diagnostic Consultation with Dr. Kavita Rao is scheduled today at 14:00. Check in 10 minutes early.`,
      relatedId: `appt_cp_t_sch1_${suffix}`,
      read: false,
    },
    {
      id: `notif_cp_3_${suffix}`,
      type: 'queue_position_update',
      title: 'Queue Position Updated — #1 Next (CP-1021)',
      message: 'You moved up to position #1 in Dr. Maya Deshmukh’s queue at CarePoint Multi-Speciality Clinic.',
      relatedId: `appt_cp_t_w1_${suffix}`,
      read: false,
    },
    {
      id: `notif_cp_4_${suffix}`,
      type: 'appointment_cancelled',
      title: 'Appointment Cancelled & Slot Released (CP-1039)',
      message: `The 11:30 General Consultation slot on ${today} was cancelled and released to the CarePoint waitlist.`,
      relatedId: `appt_cp_t_canc_${suffix}`,
      read: true,
    },
    {
      id: `notif_cp_5_${suffix}`,
      type: 'waitlist_offer',
      title: 'Waitlist Slot Available — CarePoint Multi-Speciality Clinic',
      message: `An 11:30 General Consultation slot opened today with Dr. Maya Deshmukh. Claim it from Waitlist & Offers before it expires.`,
      relatedId: `offer_cp_pending_${suffix}`,
      read: false,
    },
    {
      id: `notif_cp_6_${suffix}`,
      type: 'waitlist_claimed',
      title: 'Waitlist Slot Claimed Successfully (CP-1121)',
      message: `Recovered slot confirmed for General Consultation on ${dateOffsetStr(2)} at 09:30 with Dr. Maya Deshmukh.`,
      relatedId: `appt_cp_n2_${suffix}`,
      read: true,
    },
  ];

  for (const n of demoNotifications) {
    opsBatch.set(doc(db, 'notifications', n.id), {
      ...n,
      userId: uid,
      businessId: clinicId,
      channel: 'in_app',
      isDemo: true,
      createdAt: serverTimestamp(),
    });
  }

  opsBatch.set(doc(db, 'activity_logs', `log_cp_demo_${suffix}`), {
    id: `log_cp_demo_${suffix}`,
    businessId: clinicId,
    actorId: uid,
    actorRole: 'admin',
    action: 'CAREPOINT_DEMO_SEEDED',
    entityType: 'business',
    entityId: clinicId,
    details:
      'Populated CarePoint Multi-Speciality Clinic: 5 doctors, 5 services, 20 customers, 52 appointments, live queue (8 waiting, 2 checked-in, 2 serving, 5 completed, 2 walk-ins), and 9 waitlist records.',
    isDemo: true,
    createdAt: serverTimestamp(),
  });

  try {
    await bizBatch.commit();
    await catalogBatch.commit();
    await appointmentsBatch.commit();
    await opsBatch.commit();
    await updateDoc(doc(db, 'users', uid), {
      role: 'admin',
      businessId: clinicId,
      staffId: doc1,
      updatedAt: serverTimestamp(),
    });
    return clinicId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${clinicId}`);
  }
}

