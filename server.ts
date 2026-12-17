import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  CommitWrite,
  docPath,
  firebaseAppletConfig,
  restCommit,
  restGetDoc,
  restQueryCollection,
  toFirestoreFields,
} from './src/server/firestoreRest.ts';
import {
  buildSlotLockId,
  computeAvailableSlots,
  computeNoShowAnalytics,
  estimateWaitTime,
  getDayKeyForDate,
  minutesToTime,
  timeToMinutes,
} from './src/shared/scheduling.ts';
import {
  Appointment,
  AttendanceRecord,
  Business,
  BusySlot,
  CancelledSlot,
  QueueEntry,
  ServiceItem,
  StaffMember,
  VALIDATION_CONSTRAINTS,
  WaitlistEntry,
  WaitlistOffer,
} from './src/shared/types.ts';
import { generateOperationalInsights } from './src/server/geminiInsights.ts';

dotenv.config();

const isValidId = (val: unknown): val is string =>
  typeof val === 'string' &&
  val.length >= 1 &&
  val.length <= 128 &&
  VALIDATION_CONSTRAINTS.ID_PATTERN.test(val);

const isValidDateStr = (val: unknown): val is string =>
  typeof val === 'string' && VALIDATION_CONSTRAINTS.DATE_PATTERN.test(val);

const isValidTimeStr = (val: unknown): val is string =>
  typeof val === 'string' && VALIDATION_CONSTRAINTS.TIME_PATTERN.test(val);

function parseLockIndexFromId(lockId: string): number {
  const parts = lockId.split('_');
  const last = Number(parts[parts.length - 1]);
  return Number.isInteger(last) && last >= 0 ? last : 0;
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseAppletConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends express.Request {
  authUser?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
    idToken: string;
  };
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }
  const idToken = header.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      idToken,
    };
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? `Invalid auth token: ${err.message}` : 'Invalid auth token.',
    });
  }
}

function makeCode(): string {
  return `QL-${Math.floor(1000 + Math.random() * 9000)}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // Health & platform capabilities endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'QueueLess API',
      firebaseConfigured: Boolean(firebaseAppletConfig.projectId && firebaseAppletConfig.firestoreDatabaseId),
      geminiAvailable: Boolean(process.env.GEMINI_API_KEY),
      notifications: {
        inApp: true,
        email: false,
        sms: false,
        limitationNote:
          'External Email and SMS gateways are not configured in this environment. QueueLess delivers live in-app notifications.',
      },
    });
  });

  // Public/Authenticated Slot Availability Check
  app.post('/api/slots/available', async (req, res) => {
    try {
      const { businessId, serviceId, staffId, date } = (req.body || {}) as {
        businessId?: unknown;
        serviceId?: unknown;
        staffId?: unknown;
        date?: unknown;
      };

      if (!isValidId(businessId) || !isValidId(serviceId) || !isValidDateStr(date)) {
        res.status(400).json({ error: 'Valid businessId, serviceId, and YYYY-MM-DD date are required.' });
        return;
      }
      if (staffId !== undefined && staffId !== 'any' && !isValidId(staffId)) {
        res.status(400).json({ error: 'Invalid staffId format.' });
        return;
      }

      const authHeader = req.headers.authorization;
      const idToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

      const [business, service, staffList, busySlots] = await Promise.all([
        restGetDoc<Business>('businesses', businessId, idToken),
        restGetDoc<ServiceItem>('services', serviceId, idToken),
        restQueryCollection<StaffMember>(
          'staff',
          [{ field: 'businessId', op: 'EQUAL', value: businessId }],
          50,
          idToken
        ),
        restQueryCollection<BusySlot>(
          'busy_slots',
          [
            { field: 'businessId', op: 'EQUAL', value: businessId },
            { field: 'date', op: 'EQUAL', value: date },
          ],
          200,
          idToken
        ),
      ]);

      if (!business) {
        res.status(404).json({ error: 'Business not found.' });
        return;
      }
      if (!service || service.businessId !== businessId) {
        res.status(404).json({ error: 'Service not found for this business.' });
        return;
      }

      const availability = computeAvailableSlots({
        business,
        service,
        staffList,
        selectedStaffId: typeof staffId === 'string' ? staffId : undefined,
        date,
        busySlots,
      });

      res.json(availability);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to calculate slot availability.',
      });
    }
  });

  // Server-Validated & Concurrency-Safe Appointment Booking
  app.post('/api/appointments/book', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address before booking.' });
        return;
      }

      const {
        businessId,
        serviceId,
        staffId,
        date,
        startTime,
        customerName,
        customerPhone,
        notes,
      } = (req.body || {}) as {
        businessId?: unknown;
        serviceId?: unknown;
        staffId?: unknown;
        date?: unknown;
        startTime?: unknown;
        customerName?: unknown;
        customerPhone?: unknown;
        notes?: unknown;
      };

      if (
        !isValidId(businessId) ||
        !isValidId(serviceId) ||
        !isValidDateStr(date) ||
        !isValidTimeStr(startTime) ||
        typeof customerName !== 'string' ||
        customerName.trim().length === 0
      ) {
        res.status(400).json({
          error: 'Valid businessId, serviceId, date (YYYY-MM-DD), startTime (HH:MM), and customerName are required.',
        });
        return;
      }
      if (staffId !== undefined && staffId !== 'any' && !isValidId(staffId)) {
        res.status(400).json({ error: 'Invalid staffId format.' });
        return;
      }

      const cleanCustomerName = customerName.trim();
      const cleanCustomerPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
      const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
      const cleanStaffId = typeof staffId === 'string' ? staffId : undefined;

      const [business, service, staffList, busySlots] = await Promise.all([
        restGetDoc<Business>('businesses', businessId, user.idToken),
        restGetDoc<ServiceItem>('services', serviceId, user.idToken),
        restQueryCollection<StaffMember>(
          'staff',
          [{ field: 'businessId', op: 'EQUAL', value: businessId }],
          50,
          user.idToken
        ),
        restQueryCollection<BusySlot>(
          'busy_slots',
          [
            { field: 'businessId', op: 'EQUAL', value: businessId },
            { field: 'date', op: 'EQUAL', value: date },
          ],
          200,
          user.idToken
        ),
      ]);

      if (!business || !business.isActive) {
        res.status(404).json({ error: 'Business not found or inactive.' });
        return;
      }
      if (!service || service.businessId !== businessId || !service.isActive) {
        res.status(404).json({ error: 'Service not found or inactive.' });
        return;
      }

      // Revalidate slot availability server-side
      const { slots, closedReason } = computeAvailableSlots({
        business,
        service,
        staffList,
        selectedStaffId: cleanStaffId,
        date,
        busySlots,
      });

      if (closedReason) {
        res.status(400).json({ error: closedReason });
        return;
      }

      const matchingSlot = slots.find((s) => s.startTime === startTime);
      if (!matchingSlot) {
        res.status(409).json({
          error:
            'Selected time slot is unavailable, outside operating/staff hours, or already booked.',
        });
        return;
      }

      const assignedStaffId =
        cleanStaffId &&
        cleanStaffId !== 'any' &&
        matchingSlot.availableStaffIds.includes(cleanStaffId)
          ? cleanStaffId
          : matchingSlot.availableStaffIds[0] || '';
      const assignedStaff = staffList.find((s) => s.id === assignedStaffId);
      const lockIndex =
        staffList.length === 0 ? parseLockIndexFromId(matchingSlot.lockId) : 0;
      const lockId = buildSlotLockId(businessId, assignedStaffId || 'any', date, startTime, lockIndex);

      const apptId = makeId('appt');
      const appointmentCode = makeCode();
      const status = business.requireApproval ? 'Pending Approval' : 'Scheduled';
      const notifId = makeId('notif');
      const logId = makeId('log');

      const apptPayload: Record<string, unknown> = {
        id: apptId,
        appointmentCode,
        businessId: business.id,
        businessName: business.name,
        ownerId: business.ownerId,
        customerId: user.uid,
        customerName: cleanCustomerName.slice(0, 120),
        customerPhone: cleanCustomerPhone.slice(0, 32),
        customerEmail: (user.email || '').slice(0, 160),
        serviceId: service.id,
        serviceName: service.name,
        serviceDuration: service.durationMinutes,
        staffId: assignedStaffId,
        staffName: assignedStaff?.name || 'Any Available Provider',
        date,
        startTime,
        endTime: matchingSlot.endTime,
        status,
        type: 'scheduled',
        notes: cleanNotes.slice(0, 500),
        recoveredFromWaitlist: false,
        slotLockId: lockId,
        isDemo: Boolean(business.isDemo),
      };

      const lockPayload: Record<string, unknown> = {
        id: lockId,
        businessId: business.id,
        staffId: assignedStaffId,
        date,
        startTime,
        endTime: matchingSlot.endTime,
        appointmentId: apptId,
        customerId: user.uid,
        isDemo: Boolean(business.isDemo),
      };

      const notifPayload: Record<string, unknown> = {
        id: notifId,
        userId: user.uid,
        businessId: business.id,
        type: 'appointment_confirmed',
        title:
          status === 'Pending Approval'
            ? `Appointment Request Sent (${appointmentCode})`
            : `Appointment Confirmed (${appointmentCode})`,
        message: `${service.name} at ${business.name} on ${date} at ${startTime}.`,
        relatedId: apptId,
        read: false,
        channel: 'in_app',
        isDemo: Boolean(business.isDemo),
      };

      const logPayload: Record<string, unknown> = {
        id: logId,
        businessId: business.id,
        actorId: user.uid,
        actorRole: 'customer',
        action: 'APPOINTMENT_BOOKED',
        entityType: 'appointment',
        entityId: apptId,
        details: `Booked ${service.name} on ${date} ${startTime} (${appointmentCode})`,
        isDemo: Boolean(business.isDemo),
      };

      try {
        await restCommit(
          [
            {
              update: { name: docPath('busy_slots', lockId), fields: toFirestoreFields(lockPayload) },
              currentDocument: { exists: false },
              updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            },
            {
              update: { name: docPath('appointments', apptId), fields: toFirestoreFields(apptPayload) },
              currentDocument: { exists: false },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
            {
              update: { name: docPath('notifications', notifId), fields: toFirestoreFields(notifPayload) },
              currentDocument: { exists: false },
              updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            },
            {
              update: { name: docPath('activity_logs', logId), fields: toFirestoreFields(logPayload) },
              currentDocument: { exists: false },
              updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            },
          ],
          user.idToken
        );
      } catch (commitErr) {
        const errObj = commitErr as Error & { status?: number };
        if (errObj.status === 409 || errObj.message.includes('ALREADY_EXISTS')) {
          res.status(409).json({
            error: 'This slot was just booked by another customer. Please choose another time.',
          });
          return;
        }
        throw commitErr;
      }

      res.status(201).json({
        appointment: { ...apptPayload, createdAt: new Date().toISOString() },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to book appointment.',
      });
    }
  });

  // Server-Validated Appointment Cancellation + Waitlist Slot Release
  app.post('/api/appointments/:id/cancel', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address before cancelling.' });
        return;
      }

      const apptId = String(req.params.id);
      if (!isValidId(apptId)) {
        res.status(400).json({ error: 'Invalid appointment ID.' });
        return;
      }

      const appt = await restGetDoc<Appointment>('appointments', apptId, user.idToken);
      if (!appt) {
        res.status(404).json({ error: 'Appointment not found.' });
        return;
      }

      const [business, queueEntry, membership] = await Promise.all([
        restGetDoc<Business>('businesses', appt.businessId, user.idToken),
        restGetDoc<QueueEntry>('queue_entries', `q_${appt.id}`, user.idToken).catch(() => null),
        restGetDoc<{ isActive?: boolean }>(
          'staff_memberships',
          `${appt.businessId}_${user.uid}`,
          user.idToken
        ).catch(() => null),
      ]);

      const isAuthorized =
        appt.customerId === user.uid ||
        business?.ownerId === user.uid ||
        Boolean(membership?.isActive);
      if (!isAuthorized) {
        res.status(403).json({ error: 'Forbidden: you cannot cancel this appointment.' });
        return;
      }

      if (['Completed', 'Cancelled', 'No Show', 'Rejected'].includes(appt.status)) {
        res.status(400).json({ error: `Cannot cancel an appointment in status ${appt.status}.` });
        return;
      }

      const nowIso = new Date().toISOString();
      const writes: CommitWrite[] = [];

      writes.push({
        update: {
          name: docPath('appointments', apptId),
          fields: toFirestoreFields({
            ...appt,
            status: 'Cancelled',
            cancelledAt: nowIso,
          }),
        },
        updateMask: { fieldPaths: ['status', 'cancelledAt', 'updatedAt'] },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });

      if (queueEntry && queueEntry.status !== 'Cancelled' && queueEntry.status !== 'Completed') {
        writes.push({
          update: {
            name: docPath('queue_entries', queueEntry.id),
            fields: toFirestoreFields({
              ...queueEntry,
              status: 'Cancelled',
            }),
          },
          updateMask: { fieldPaths: ['status', 'updatedAt'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      if (appt.slotLockId) {
        writes.push({ delete: docPath('busy_slots', appt.slotLockId) });
      }

      let cancelledSlotPayload: Record<string, unknown> | null = null;
      if (appt.type === 'scheduled') {
        const slotReleaseId = makeId('cslot');
        const expiryMins = business?.waitlistOfferExpiryMinutes || 15;
        cancelledSlotPayload = {
          id: slotReleaseId,
          businessId: appt.businessId,
          businessName: appt.businessName,
          serviceId: appt.serviceId,
          serviceName: appt.serviceName,
          serviceDuration: appt.serviceDuration,
          staffId: appt.staffId || '',
          staffName: appt.staffName || '',
          date: appt.date,
          startTime: appt.startTime,
          endTime: appt.endTime,
          cancelledAppointmentId: appt.id,
          status: 'open',
          claimedByUid: '',
          expiresAtMs: Date.now() + expiryMins * 60 * 1000,
          isDemo: Boolean(appt.isDemo),
        };

        writes.push({
          update: {
            name: docPath('cancelled_slots', slotReleaseId),
            fields: toFirestoreFields(cancelledSlotPayload),
          },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        });
      }

      const attendanceId = `att_${appt.id}`;
      writes.push({
        update: {
          name: docPath('attendance_records', attendanceId),
          fields: toFirestoreFields({
            id: attendanceId,
            businessId: appt.businessId,
            customerId: appt.customerId,
            appointmentId: appt.id,
            serviceId: appt.serviceId,
            date: appt.date,
            startTime: appt.startTime,
            hourOfDay: Number(appt.startTime.split(':')[0]) || 9,
            outcome: 'Cancelled',
            isDemo: Boolean(appt.isDemo),
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });

      const notifId = makeId('notif');
      writes.push({
        update: {
          name: docPath('notifications', notifId),
          fields: toFirestoreFields({
            id: notifId,
            userId: appt.customerId,
            businessId: appt.businessId,
            type: 'appointment_cancelled',
            title: `Appointment Cancelled (${appt.appointmentCode})`,
            message: `Your ${appt.serviceName} slot on ${appt.date} at ${appt.startTime} was cancelled and released to the waitlist.`,
            relatedId: appt.id,
            read: false,
            channel: 'in_app',
            isDemo: Boolean(appt.isDemo),
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });

      const logId = makeId('log');
      writes.push({
        update: {
          name: docPath('activity_logs', logId),
          fields: toFirestoreFields({
            id: logId,
            businessId: appt.businessId,
            actorId: user.uid,
            actorRole: business?.ownerId === user.uid ? 'admin' : 'customer',
            action: 'APPOINTMENT_CANCELLED',
            entityType: 'appointment',
            entityId: appt.id,
            details: `Cancelled ${appt.appointmentCode} (${appt.date} ${appt.startTime}); slot released for waitlist recovery.`,
            isDemo: Boolean(appt.isDemo),
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });

      await restCommit(writes, user.idToken);

      res.json({
        cancelled: true,
        releasedSlot: cancelledSlotPayload,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to cancel appointment.',
      });
    }
  });

  // Server-Validated Appointment Rescheduling
  app.post('/api/appointments/:id/reschedule', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address before rescheduling.' });
        return;
      }

      const apptId = String(req.params.id);
      if (!isValidId(apptId)) {
        res.status(400).json({ error: 'Invalid appointment ID.' });
        return;
      }

      const { newDate, newStartTime, newStaffId } = (req.body || {}) as {
        newDate?: unknown;
        newStartTime?: unknown;
        newStaffId?: unknown;
      };

      if (!isValidDateStr(newDate) || !isValidTimeStr(newStartTime)) {
        res.status(400).json({ error: 'Valid YYYY-MM-DD newDate and HH:MM newStartTime are required.' });
        return;
      }
      if (newStaffId !== undefined && newStaffId !== 'any' && !isValidId(newStaffId)) {
        res.status(400).json({ error: 'Invalid newStaffId format.' });
        return;
      }

      const appt = await restGetDoc<Appointment>('appointments', apptId, user.idToken);
      if (!appt) {
        res.status(404).json({ error: 'Appointment not found.' });
        return;
      }
      if (appt.type === 'walk_in' || !['Pending Approval', 'Scheduled'].includes(appt.status)) {
        res.status(400).json({
          error: `Cannot reschedule a ${appt.type} appointment in status ${appt.status}.`,
        });
        return;
      }

      const [business, service, staffList, busySlots, membership] = await Promise.all([
        restGetDoc<Business>('businesses', appt.businessId, user.idToken),
        restGetDoc<ServiceItem>('services', appt.serviceId, user.idToken),
        restQueryCollection<StaffMember>(
          'staff',
          [{ field: 'businessId', op: 'EQUAL', value: appt.businessId }],
          50,
          user.idToken
        ),
        restQueryCollection<BusySlot>(
          'busy_slots',
          [
            { field: 'businessId', op: 'EQUAL', value: appt.businessId },
            { field: 'date', op: 'EQUAL', value: newDate },
          ],
          200,
          user.idToken
        ),
        restGetDoc<{ isActive?: boolean }>(
          'staff_memberships',
          `${appt.businessId}_${user.uid}`,
          user.idToken
        ).catch(() => null),
      ]);

      const isAuthorized =
        appt.customerId === user.uid ||
        business?.ownerId === user.uid ||
        Boolean(membership?.isActive);
      if (!isAuthorized) {
        res.status(403).json({ error: 'Forbidden: you cannot reschedule this appointment.' });
        return;
      }

      if (!business || !service) {
        res.status(404).json({ error: 'Business or service not found.' });
        return;
      }

      const filteredBusy = busySlots.filter((b) => b.appointmentId !== appt.id);
      const cleanNewStaffId = typeof newStaffId === 'string' ? newStaffId : undefined;
      const targetStaffId = cleanNewStaffId || appt.staffId || 'any';
      const { slots, closedReason } = computeAvailableSlots({
        business,
        service,
        staffList,
        selectedStaffId: targetStaffId,
        date: newDate,
        busySlots: filteredBusy,
      });

      if (closedReason) {
        res.status(400).json({ error: closedReason });
        return;
      }

      const matchingSlot = slots.find((s) => s.startTime === newStartTime);
      if (!matchingSlot) {
        res.status(409).json({ error: 'Requested reschedule slot is unavailable.' });
        return;
      }

      const assignedStaffId =
        targetStaffId !== 'any' && matchingSlot.availableStaffIds.includes(targetStaffId)
          ? targetStaffId
          : matchingSlot.availableStaffIds[0] || '';
      const assignedStaff = staffList.find((s) => s.id === assignedStaffId);
      const lockIndex =
        staffList.length === 0 ? parseLockIndexFromId(matchingSlot.lockId) : 0;
      const newLockId = buildSlotLockId(
        appt.businessId,
        assignedStaffId || 'any',
        newDate,
        newStartTime,
        lockIndex
      );

      const writes: CommitWrite[] = [];
      if (appt.slotLockId && appt.slotLockId !== newLockId) {
        writes.push({ delete: docPath('busy_slots', appt.slotLockId) });
      }

      writes.push({
        update: {
          name: docPath('busy_slots', newLockId),
          fields: toFirestoreFields({
            id: newLockId,
            businessId: appt.businessId,
            staffId: assignedStaffId,
            date: newDate,
            startTime: newStartTime,
            endTime: matchingSlot.endTime,
            appointmentId: appt.id,
            customerId: appt.customerId,
            isDemo: Boolean(appt.isDemo),
          }),
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });

      writes.push({
        update: {
          name: docPath('appointments', appt.id),
          fields: toFirestoreFields({
            ...appt,
            date: newDate,
            startTime: newStartTime,
            endTime: matchingSlot.endTime,
            staffId: assignedStaffId,
            staffName: assignedStaff?.name || 'Any Available Provider',
            slotLockId: newLockId,
            status: 'Scheduled',
          }),
        },
        updateMask: {
          fieldPaths: [
            'date',
            'startTime',
            'endTime',
            'staffId',
            'staffName',
            'slotLockId',
            'status',
            'updatedAt',
          ],
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });

      const notifId = makeId('notif');
      writes.push({
        update: {
          name: docPath('notifications', notifId),
          fields: toFirestoreFields({
            id: notifId,
            userId: appt.customerId,
            businessId: appt.businessId,
            type: 'appointment_rescheduled',
            title: `Appointment Rescheduled (${appt.appointmentCode})`,
            message: `Moved to ${newDate} at ${newStartTime} (${business.name}).`,
            relatedId: appt.id,
            read: false,
            channel: 'in_app',
            isDemo: Boolean(appt.isDemo),
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });

      await restCommit(writes, user.idToken);
      res.json({ rescheduled: true, date: newDate, startTime: newStartTime, endTime: matchingSlot.endTime });
    } catch (err) {
      const errObj = err as Error & { status?: number };
      if (errObj.status === 409 || errObj.message.includes('ALREADY_EXISTS')) {
        res.status(409).json({ error: 'Selected reschedule slot was just booked by someone else.' });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reschedule.' });
    }
  });

  // Concurrency-Safe Waitlist Slot Recovery Claim
  app.post('/api/waitlist/claim', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address before claiming waitlist slots.' });
        return;
      }

      const { cancelledSlotId, waitlistId, offerId, customerName, customerPhone } = (req.body || {}) as {
        cancelledSlotId?: unknown;
        waitlistId?: unknown;
        offerId?: unknown;
        customerName?: unknown;
        customerPhone?: unknown;
      };

      if (!isValidId(cancelledSlotId) || typeof customerName !== 'string' || customerName.trim().length === 0) {
        res.status(400).json({ error: 'Valid cancelledSlotId and customerName are required.' });
        return;
      }
      if (waitlistId !== undefined && waitlistId !== '' && !isValidId(waitlistId)) {
        res.status(400).json({ error: 'Invalid waitlistId format.' });
        return;
      }
      if (offerId !== undefined && offerId !== '' && !isValidId(offerId)) {
        res.status(400).json({ error: 'Invalid offerId format.' });
        return;
      }

      const cleanCustomerName = customerName.trim();
      const cleanCustomerPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';

      const slot = await restGetDoc<CancelledSlot>('cancelled_slots', cancelledSlotId, user.idToken);
      if (!slot) {
        res.status(404).json({ error: 'Cancelled slot release not found.' });
        return;
      }
      if (slot.status !== 'open') {
        res.status(409).json({ error: 'This slot has already been claimed by another customer.' });
        return;
      }
      if (Date.now() > slot.expiresAtMs) {
        res.status(410).json({ error: 'This waitlist offer has expired.' });
        return;
      }

      const business = await restGetDoc<Business>('businesses', slot.businessId, user.idToken);
      if (!business) {
        res.status(404).json({ error: 'Business not found.' });
        return;
      }

      const apptId = makeId('appt');
      const code = makeCode();
      const lockId = buildSlotLockId(
        slot.businessId,
        slot.staffId || 'any',
        slot.date,
        slot.startTime,
        0
      );

      const writes: CommitWrite[] = [
        {
          update: {
            name: docPath('cancelled_slots', slot.id),
            fields: toFirestoreFields({
              ...slot,
              status: 'claimed',
              claimedByUid: user.uid,
            }),
          },
          currentDocument: slot._updateTime ? { updateTime: slot._updateTime } : { exists: true },
          updateMask: { fieldPaths: ['status', 'claimedByUid', 'updatedAt'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: docPath('busy_slots', lockId),
            fields: toFirestoreFields({
              id: lockId,
              businessId: slot.businessId,
              staffId: slot.staffId || '',
              date: slot.date,
              startTime: slot.startTime,
              endTime: slot.endTime,
              appointmentId: apptId,
              customerId: user.uid,
              isDemo: Boolean(slot.isDemo),
            }),
          },
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: docPath('appointments', apptId),
            fields: toFirestoreFields({
              id: apptId,
              appointmentCode: code,
              businessId: slot.businessId,
              businessName: slot.businessName,
              ownerId: business.ownerId,
              customerId: user.uid,
              customerName: cleanCustomerName.slice(0, 120),
              customerPhone: cleanCustomerPhone.slice(0, 32),
              customerEmail: (user.email || '').slice(0, 160),
              serviceId: slot.serviceId,
              serviceName: slot.serviceName,
              serviceDuration: slot.serviceDuration,
              staffId: slot.staffId || '',
              staffName: slot.staffName || 'Any Available Provider',
              date: slot.date,
              startTime: slot.startTime,
              endTime: slot.endTime,
              status: 'Scheduled',
              type: 'scheduled',
              recoveredFromWaitlist: true,
              slotLockId: lockId,
              isDemo: Boolean(slot.isDemo),
            }),
          },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      ];

      if (typeof waitlistId === 'string' && waitlistId.length > 0) {
        const wl = await restGetDoc<WaitlistEntry>('waitlists', waitlistId, user.idToken);
        if (wl && wl.customerId === user.uid && wl.businessId === slot.businessId) {
          writes.push({
            update: {
              name: docPath('waitlists', waitlistId),
              fields: toFirestoreFields({ ...wl, status: 'Accepted' }),
            },
            updateMask: { fieldPaths: ['status', 'updatedAt'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }
      }

      if (typeof offerId === 'string' && offerId.length > 0) {
        const off = await restGetDoc<WaitlistOffer>('waitlist_offers', offerId, user.idToken);
        if (
          off &&
          off.customerId === user.uid &&
          off.status === 'Pending' &&
          off.cancelledSlotId === slot.id
        ) {
          writes.push({
            update: {
              name: docPath('waitlist_offers', offerId),
              fields: toFirestoreFields({ ...off, status: 'Accepted' }),
            },
            updateMask: { fieldPaths: ['status', 'updatedAt'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }
      }

      const notifId = makeId('notif');
      writes.push({
        update: {
          name: docPath('notifications', notifId),
          fields: toFirestoreFields({
            id: notifId,
            userId: user.uid,
            businessId: slot.businessId,
            type: 'waitlist_claimed',
            title: `Waitlist Slot Claimed (${code})`,
            message: `Confirmed recovered slot for ${slot.serviceName} on ${slot.date} at ${slot.startTime}.`,
            relatedId: apptId,
            read: false,
            channel: 'in_app',
            isDemo: Boolean(slot.isDemo),
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      });

      try {
        await restCommit(writes, user.idToken);
      } catch (commitErr) {
        const errObj = commitErr as Error & { status?: number };
        if (
          errObj.status === 409 ||
          errObj.status === 412 ||
          errObj.message.includes('ABORTED') ||
          errObj.message.includes('FAILED_PRECONDITION') ||
          errObj.message.includes('ALREADY_EXISTS')
        ) {
          res.status(409).json({
            error: 'Another waitlisted customer claimed this slot moments earlier.',
          });
          return;
        }
        throw commitErr;
      }

      res.status(201).json({ claimed: true, appointmentId: apptId, appointmentCode: code });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to claim waitlist slot.',
      });
    }
  });

  // Dynamic Waiting-Time Estimation API
  app.post('/api/queue/estimate', (req, res) => {
    const body = (req.body || {}) as {
      entries?: unknown;
      targetEntryId?: unknown;
      activeProviders?: unknown;
      defaultServiceDuration?: unknown;
      delayedCount?: unknown;
    };

    if (body.entries !== undefined && !Array.isArray(body.entries)) {
      res.status(400).json({ error: 'entries must be an array of QueueEntry objects.' });
      return;
    }

    const activeProviders =
      typeof body.activeProviders === 'number' && Number.isFinite(body.activeProviders)
        ? Math.max(1, Math.min(100, body.activeProviders))
        : 1;
    const defaultServiceDuration =
      typeof body.defaultServiceDuration === 'number' && Number.isFinite(body.defaultServiceDuration)
        ? Math.max(5, Math.min(480, body.defaultServiceDuration))
        : 30;
    const delayedCount =
      typeof body.delayedCount === 'number' && Number.isFinite(body.delayedCount)
        ? Math.max(0, Math.min(500, body.delayedCount))
        : 0;

    const estimate = estimateWaitTime({
      entries: (body.entries as QueueEntry[]) || [],
      targetEntryId: typeof body.targetEntryId === 'string' ? body.targetEntryId : undefined,
      activeProviders,
      defaultServiceDuration,
      delayedCount,
    });
    res.json(estimate);
  });

  // Explainable No-Show Statistical Analysis API
  app.post('/api/analytics/noshow', (req, res) => {
    const body = (req.body || {}) as {
      records?: unknown;
      referenceDate?: unknown;
    };

    if (body.records !== undefined && !Array.isArray(body.records)) {
      res.status(400).json({ error: 'records must be an array of AttendanceRecord objects.' });
      return;
    }
    if (body.referenceDate !== undefined && !isValidDateStr(body.referenceDate)) {
      res.status(400).json({ error: 'referenceDate must use YYYY-MM-DD format.' });
      return;
    }

    const result = computeNoShowAnalytics(
      (body.records as AttendanceRecord[]) || [],
      typeof body.referenceDate === 'string' ? body.referenceDate : undefined
    );
    res.json(result);
  });

  // Server-Side Gemini API Operational Insights
  app.post('/api/insights/operational', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address.' });
        return;
      }

      const payload = (req.body || {}) as {
        businessId?: unknown;
        businessName?: unknown;
        category?: unknown;
        totalAppointments?: unknown;
        completedCount?: unknown;
        cancelledCount?: unknown;
        noShowRate?: unknown;
        averageWaitMinutes?: unknown;
        walkInCount?: unknown;
        recoveredSlots?: unknown;
        peakHours?: unknown;
      };

      if (
        !isValidId(payload.businessId) ||
        typeof payload.businessName !== 'string' ||
        typeof payload.category !== 'string'
      ) {
        res.status(400).json({ error: 'Valid businessId, businessName, and category are required.' });
        return;
      }

      const [business, membership] = await Promise.all([
        restGetDoc<Business>('businesses', payload.businessId, user.idToken),
        restGetDoc<{ isActive?: boolean }>(
          'staff_memberships',
          `${payload.businessId}_${user.uid}`,
          user.idToken
        ).catch(() => null),
      ]);

      const isAuthorized =
        Boolean(business && business.ownerId === user.uid) || Boolean(membership?.isActive);
      if (!isAuthorized) {
        res.status(403).json({
          error: 'Forbidden: operational insights are restricted to business owners and staff.',
        });
        return;
      }

      const insights = await generateOperationalInsights({
        businessName: payload.businessName,
        category: payload.category,
        totalAppointments: Number(payload.totalAppointments) || 0,
        completedCount: Number(payload.completedCount) || 0,
        cancelledCount: Number(payload.cancelledCount) || 0,
        noShowRate: Number(payload.noShowRate) || 0,
        averageWaitMinutes: Number(payload.averageWaitMinutes) || 0,
        walkInCount: Number(payload.walkInCount) || 0,
        recoveredSlots: Number(payload.recoveredSlots) || 0,
        peakHours: Array.isArray(payload.peakHours)
          ? (payload.peakHours as { hour: string; count: number }[])
          : [],
      });
      res.json(insights);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to generate operational insights from Gemini API.',
      });
    }
  });

  // Safe JSON error middleware for body-parser / unexpected API errors (prevents stack trace leaks)
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    if (err) {
      res.status(500).json({ error: 'Internal API error.' });
      return;
    }
    next();
  });

  // Vite middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QueueLess server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start QueueLess server:', err);
  process.exit(1);
});
