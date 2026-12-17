# QueueLess Firestore Security Specification

## 1. Data Invariants
1. **Identity & Privilege Escalation Prevention**: A user document in `/users/{userId}` can only be created with `role == 'customer'` (unless the user is the verified bootstrapped platform admin). Promotion to `'admin'` requires owning an existing `/businesses/{businessId}` document (`ownerId == request.auth.uid`), and promotion to `'staff'` requires an active `/staff_memberships/{businessId}_{uid}` created by that business's owner.
2. **Multi-Tenant Business Isolation**: Appointments, queue entries, waitlists, waitlist offers, attendance records, activity logs, and business customer profiles (`/business_customers`) for `businessId` are strictly readable and writable only by the owning customer (`customerId == request.auth.uid`) or verified members of `businessId` (the business `ownerId` or an active `staff_memberships` record). Staff or admins of Business A cannot read or mutate Business B's private records.
3. **Customer Privacy (PII Isolation)**: Customer `users/{userId}` documents (email, phone) are strictly readable only by `userId` or platform admin. Public slot availability checks use `/busy_slots` and `/cancelled_slots`, which contain zero customer PII.
4. **Concurrency-Safe Double Booking Prevention**: Every scheduled appointment creates an atomic lock in `/busy_slots/{lockId}` inside a transaction/commit with precondition `exists == false`. Two customers cannot create the same `busy_slots/{lockId}`.
5. **Concurrency-Safe Waitlist Claiming**: A cancelled slot creates a `/cancelled_slots/{slotReleaseId}` with `status: 'open'`. Claiming it requires transitioning `status` from `'open'` to `'claimed'` before `request.time.toMillis() <= existing().expiresAtMs` atomically alongside creating `/busy_slots/{lockId}` and `/appointments/{appointmentId}`. Two customers racing to claim the same slot cannot both succeed.
6. **Terminal State Locking**: Once an appointment reaches `'Completed'`, `'Cancelled'`, `'No Show'`, or `'Rejected'`, customers and staff cannot revert or mutate it (only the business owner or platform admin can override if necessary).
7. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Role Self-Escalation**: `CREATE /users/attacker` with `{ uid: "attacker", role: "admin", ... }` -> `PERMISSION_DENIED`.
2. **Cross-Customer Appointment Read**: `GET /appointments/appt_customerA` authenticated as `customerB` -> `PERMISSION_DENIED`.
3. **Cross-Business Staff Read**: `LIST /appointments` where `businessId == "biz_B"` authenticated as staff of `biz_A` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: `CREATE /businesses/biz_1` with `{ ..., isPlatformVerified: true }` -> `PERMISSION_DENIED` (`hasOnly` check).
5. **ID Poisoning**: `CREATE /appointments/` + `'A'.repeat(200)` -> `PERMISSION_DENIED` (`isValidId` size & regex).
6. **Email Spoofing**: Request with `request.auth.token.email == 'smadhusudhan9885249346@gmail.com'` and `email_verified == false` -> `PERMISSION_DENIED`.
7. **Orphaned Appointment**: `CREATE /appointments/appt_orphan` referencing non-existent `businessId: "non_existent"` -> `PERMISSION_DENIED` (`exists()` check).
8. **Timestamp Forgery**: `CREATE /appointments/appt_1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Terminal State Tampering**: Customer calls `UPDATE /appointments/appt_completed` changing `status` from `'Completed'` to `'Scheduled'` -> `PERMISSION_DENIED`.
10. **Customer Forging Staff Check-in / Serving**: Customer calls `UPDATE /appointments/appt_1` setting `status: 'Serving'` -> `PERMISSION_DENIED`.
11. **Double Claim on Cancelled Slot**: Customer B attempts `UPDATE /cancelled_slots/slot_1` when `existing().status == 'claimed'` -> `PERMISSION_DENIED`.
12. **PII Blanket Read**: Authenticated `customerB` attempts `GET /users/customerA` -> `PERMISSION_DENIED`.

## 3. Verification
See `/firestore.rules.test.ts` for automated assertion coverage of all 12 adversarial payloads and valid workflow transitions.
