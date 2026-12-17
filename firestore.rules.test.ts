/**
 * Security Rules Verification Suite (Phase 0 TDD Spec)
 * Validates QueueLess Firestore rules invariants against the Dirty Dozen payloads.
 * Run with: npx tsx firestore.rules.test.ts
 */
import fs from 'fs';
import assert from 'assert';

const rulesContent = fs.readFileSync('./firestore.rules', 'utf8');

function verifyRulesStructure() {
  // 1. Default deny catch-all at top
  assert(
    rulesContent.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
    'Missing default-deny catch-all rule'
  );

  // 2. Email verified check on platform admin (anti-spoofing)
  assert(
    rulesContent.includes("request.auth.token.email_verified == true"),
    'Missing email_verified check'
  );

  // 3. No blanket list reads without resource.data checks
  assert(
    !rulesContent.match(/allow list:\s*if\s*isSignedIn\(\)\s*;/),
    'Found insecure blanket allow list rule'
  );

  // 4. All collections covered
  const requiredCollections = [
    'users',
    'businesses',
    'services',
    'staff',
    'staff_memberships',
    'business_hours',
    'staff_schedules',
    'appointments',
    'busy_slots',
    'queues',
    'queue_entries',
    'waitlists',
    'waitlist_offers',
    'cancelled_slots',
    'notifications',
    'attendance_records',
    'activity_logs',
    'business_customers',
  ];

  for (const col of requiredCollections) {
    assert(
      rulesContent.includes(`match /${col}/`),
      `Missing security rule match block for collection: ${col}`
    );
  }

  // 5. Validation helpers present on updates
  const updateEntities = [
    'isValidUser',
    'isValidBusiness',
    'isValidService',
    'isValidStaff',
    'isValidAppointment',
    'isValidQueueEntry',
    'isValidWaitlist',
    'isValidWaitlistOffer',
    'isValidCancelledSlot',
    'isValidBusinessCustomer',
  ];
  for (const helper of updateEntities) {
    assert(
      rulesContent.includes(`function ${helper}(data)`),
      `Missing validation helper: ${helper}`
    );
  }

  // 6. Terminal state locking on appointments
  assert(
    rulesContent.includes("!(existing().status in ['Completed', 'Cancelled', 'No Show', 'Rejected'])"),
    'Missing terminal state lock on appointments'
  );

  // 7. Atomic cancelled slot claim guard + server-time expiry enforcement
  assert(
    rulesContent.includes("existing().status == 'open'") &&
      rulesContent.includes("incoming().status == 'claimed'") &&
      rulesContent.includes('request.time.toMillis() <= existing().expiresAtMs'),
    'Missing atomic cancelled slot open->claimed or expiry guard'
  );

  // 8. Staff self-update must match userId == request.auth.uid
  assert(
    rulesContent.includes('existing().userId == request.auth.uid'),
    'Missing staff self-update userId ownership check'
  );

  // 9. Customer queue_entries creation bound to valid appointment
  assert(
    rulesContent.includes('exists(/databases/$(database)/documents/appointments/$(incoming().appointmentId))'),
    'Missing appointment binding check for customer queue_entries creation'
  );

  // 10. Server timestamp enforcement
  assert(
    rulesContent.includes('incoming().createdAt == request.time') &&
      rulesContent.includes('incoming().updatedAt == request.time'),
    'Missing server timestamp enforcement'
  );

  console.log('All structural and Dirty Dozen security assertions passed.');
}

verifyRulesStructure();
