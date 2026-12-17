import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  Calendar,
  Clock,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Search,
  Settings,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LandingPage } from './components/LandingPage';
import { AuthPages, AuthViewMode } from './components/AuthPages';
import { BusinessDirectory } from './components/BusinessDirectory';
import { BusinessOnboarding } from './components/BusinessOnboarding';
import { CustomerSection, CustomerWorkspace } from './components/CustomerWorkspace';
import { NotificationsPanel, ProfilePage } from './components/SharedPanels';
import { QueueConsole } from './components/QueueConsole';
import { StaffConsole } from './components/StaffConsole';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminOperations } from './components/AdminOperations';
import { OperationType, db, handleFirestoreError } from './lib/firebase';
import { seedDemoEnvironment } from './lib/firestoreService';
import {
  ActivityLog,
  Appointment,
  AttendanceRecord,
  Business,
  CancelledSlot,
  QueueEntry,
  ServiceItem,
  StaffMember,
  UserRole,
  WaitlistEntry,
  WaitlistOffer,
} from './shared/types';

type AppRoute =
  | 'landing'
  | 'auth'
  | 'public-directory'
  | 'onboarding'
  | 'workspace';

type WorkspacePage =
  | 'cust-dashboard'
  | 'cust-discover'
  | 'cust-appointments'
  | 'cust-queue'
  | 'cust-waitlist'
  | 'admin-dashboard'
  | 'admin-queue'
  | 'admin-appointments'
  | 'admin-waitlist'
  | 'admin-staff'
  | 'admin-services'
  | 'admin-analytics'
  | 'admin-settings'
  | 'staff-console'
  | 'notifications'
  | 'profile';

function QueueLessApp() {
  const {
    firebaseUser,
    profile,
    authReady,
    emailVerified,
    activeRoleView,
    setActiveRoleView,
    logout,
  } = useAuth();

  const [route, setRoute] = useState<AppRoute>('landing');
  const [authMode, setAuthMode] = useState<AuthViewMode>('login');
  const [page, setPage] = useState<WorkspacePage>('cust-dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [limitationNote, setLimitationNote] = useState<string | undefined>();

  // Owned/Managed Businesses & Live Operational State
  const [ownedBusinesses, setOwnedBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [queueEntries, setQueueEntries] = useState<QueueEntry[]>([]);
  const [waitlists, setWaitlists] = useState<WaitlistEntry[]>([]);
  const [waitlistOffers, setWaitlistOffers] = useState<WaitlistOffer[]>([]);
  const [cancelledSlots, setCancelledSlots] = useState<CancelledSlot[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [seedingDemo, setSeedingDemo] = useState(false);

  // Check API capabilities on boot
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => {
        if (data?.notifications?.limitationNote) {
          setLimitationNote(data.notifications.limitationNote);
        }
      })
      .catch(() => {});
  }, []);

  // Auto-open workspace when signed in from Auth view
  useEffect(() => {
    if (authReady && firebaseUser && emailVerified && route === 'auth') {
      if (authMode === 'register-business') {
        setRoute('onboarding');
      } else {
        setRoute('workspace');
      }
    }
  }, [authReady, firebaseUser, emailVerified, route, authMode]);

  // Listen to unread notifications
  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerified) {
      setUnreadCount(0);
      return;
    }
    const unsub = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('userId', '==', firebaseUser.uid),
        where('read', '==', false),
        limit(30)
      ),
      (snap) => setUnreadCount(snap.size),
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );
    return unsub;
  }, [authReady, firebaseUser?.uid, emailVerified]);

  // Load businesses owned by user (or linked via profile.businessId)
  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerified) {
      setOwnedBusinesses([]);
      return;
    }
    const unsub = onSnapshot(
      query(
        collection(db, 'businesses'),
        where('ownerId', '==', firebaseUser.uid),
        limit(20)
      ),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Business);
        setOwnedBusinesses(list);
        if (list.length > 0 && !selectedBusinessId) {
          setSelectedBusinessId(profile?.businessId || list[0].id);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'businesses')
    );
    return unsub;
  }, [authReady, firebaseUser?.uid, emailVerified, profile?.businessId]);

  const activeBusinessId = selectedBusinessId || profile?.businessId || ownedBusinesses[0]?.id || '';
  const activeBusiness =
    ownedBusinesses.find((b) => b.id === activeBusinessId) || ownedBusinesses[0] || null;

  // Live listeners for active business (only when Admin or Staff view is active or user owns the business)
  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerified || !activeBusinessId) return;

    const unsubs = [
      onSnapshot(
        query(collection(db, 'services'), where('businessId', '==', activeBusinessId), limit(50)),
        (s) => setServices(s.docs.map((d) => d.data() as ServiceItem)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'services')
      ),
      onSnapshot(
        query(collection(db, 'staff'), where('businessId', '==', activeBusinessId), limit(50)),
        (s) => setStaffList(s.docs.map((d) => d.data() as StaffMember)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'staff')
      ),
      onSnapshot(
        query(
          collection(db, 'appointments'),
          where('businessId', '==', activeBusinessId),
          limit(100)
        ),
        (s) => {
          const rows = s.docs.map((d) => d.data() as Appointment);
          rows.sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
          setAppointments(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'appointments')
      ),
      onSnapshot(
        query(
          collection(db, 'queue_entries'),
          where('businessId', '==', activeBusinessId),
          limit(100)
        ),
        (s) => setQueueEntries(s.docs.map((d) => d.data() as QueueEntry)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'queue_entries')
      ),
      onSnapshot(
        query(collection(db, 'waitlists'), where('businessId', '==', activeBusinessId), limit(60)),
        (s) => setWaitlists(s.docs.map((d) => d.data() as WaitlistEntry)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'waitlists')
      ),
      onSnapshot(
        query(
          collection(db, 'waitlist_offers'),
          where('businessId', '==', activeBusinessId),
          limit(60)
        ),
        (s) => setWaitlistOffers(s.docs.map((d) => d.data() as WaitlistOffer)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'waitlist_offers')
      ),
      onSnapshot(
        query(
          collection(db, 'cancelled_slots'),
          where('businessId', '==', activeBusinessId),
          limit(40)
        ),
        (s) => setCancelledSlots(s.docs.map((d) => d.data() as CancelledSlot)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'cancelled_slots')
      ),
      onSnapshot(
        query(
          collection(db, 'attendance_records'),
          where('businessId', '==', activeBusinessId),
          limit(150)
        ),
        (s) => setAttendanceRecords(s.docs.map((d) => d.data() as AttendanceRecord)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'attendance_records')
      ),
      onSnapshot(
        query(
          collection(db, 'activity_logs'),
          where('businessId', '==', activeBusinessId),
          limit(40)
        ),
        (s) => {
          const logs = s.docs.map((d) => d.data() as ActivityLog);
          logs.sort((a, b) => {
            const ta = (a.createdAt as { seconds?: number })?.seconds || 0;
            const tb = (b.createdAt as { seconds?: number })?.seconds || 0;
            return tb - ta;
          });
          setActivityLogs(logs);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'activity_logs')
      ),
    ];

    return () => unsubs.forEach((u) => u());
  }, [authReady, firebaseUser?.uid, emailVerified, activeBusinessId]);

  const switchRoleWorkspace = (role: UserRole) => {
    setActiveRoleView(role);
    if (role === 'admin') setPage('admin-dashboard');
    else if (role === 'staff') setPage('staff-console');
    else setPage('cust-dashboard');
    setMobileMenuOpen(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="font-display text-xl font-semibold text-[#1F2421]">QueueLess</p>
          <p className="text-xs text-[#5C635E]">Connecting to workspace...</p>
        </div>
      </div>
    );
  }

  if (route === 'landing') {
    return (
      <LandingPage
        isAuthenticated={Boolean(firebaseUser && emailVerified)}
        onOpenWorkspace={() => {
          if (activeBusiness) {
            setActiveRoleView('admin');
            setPage('admin-dashboard');
          } else {
            setPage('cust-dashboard');
          }
          setRoute('workspace');
        }}
        onGetStarted={(mode = 'register-customer') => {
          setAuthMode(mode);
          setRoute('auth');
        }}
        onExploreBusinesses={() => setRoute('public-directory')}
      />
    );
  }

  if (route === 'public-directory') {
    return (
      <div className="min-h-screen bg-[#FAF8F4]">
        <header className="sticky top-0 z-30 bg-[#FAF8F4]/95 backdrop-blur-sm border-b border-[#E6E0D4]">
          <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
            <button
              onClick={() => setRoute('landing')}
              className="font-display text-xl font-bold tracking-tight text-[#1F2421] whitespace-nowrap shrink-0"
            >
              QueueLess
            </button>
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5C635E]">
              <button onClick={() => setRoute('landing')} className="hover:text-[#1F2421]">
                Home
              </button>
              <span className="text-[#1F2421]">Business Directory</span>
            </nav>
            <button
              onClick={() => {
                if (firebaseUser && emailVerified) setRoute('workspace');
                else {
                  setAuthMode('login');
                  setRoute('auth');
                }
              }}
              className="px-4 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
            >
              {firebaseUser && emailVerified ? 'Open Workspace' : 'Sign In'}
            </button>
          </div>
        </header>
        <main className="max-w-[1200px] mx-auto px-6 py-10">
          <BusinessDirectory
            onRequireAuth={() => {
              setAuthMode('login');
              setRoute('auth');
            }}
            onBookingConfirmed={() => {
              setPage('cust-appointments');
              setRoute('workspace');
            }}
          />
        </main>
      </div>
    );
  }

  if (route === 'auth' || (firebaseUser && !emailVerified)) {
    return (
      <AuthPages
        initialMode={authMode}
        onBackToLanding={() => setRoute('landing')}
        onAuthenticated={(mode) => {
          if (mode === 'register-business') {
            setRoute('onboarding');
          } else {
            setRoute('workspace');
          }
        }}
      />
    );
  }

  if (!firebaseUser) {
    return (
      <AuthPages
        initialMode="login"
        onBackToLanding={() => setRoute('landing')}
        onAuthenticated={() => setRoute('workspace')}
      />
    );
  }

  if (route === 'onboarding') {
    return (
      <div className="min-h-screen bg-[#FAF8F4]">
        <BusinessOnboarding
          onComplete={(bizId) => {
            setSelectedBusinessId(bizId);
            setActiveRoleView('admin');
            setPage('admin-dashboard');
            setRoute('workspace');
          }}
          onCancel={() => setRoute('workspace')}
        />
      </div>
    );
  }

  const canManageBusiness = Boolean(activeBusiness);

  const navItems: { id: WorkspacePage; label: string; icon: React.ReactNode }[] =
    activeRoleView === 'admin' && canManageBusiness
      ? [
          { id: 'admin-dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'admin-queue', label: 'Live Queue & Walk-Ins', icon: <Clock className="w-4 h-4" /> },
          { id: 'admin-appointments', label: 'Appointments', icon: <Calendar className="w-4 h-4" /> },
          { id: 'admin-waitlist', label: 'Waitlist Recovery', icon: <ListChecks className="w-4 h-4" /> },
          { id: 'admin-staff', label: 'Staff Management', icon: <Users className="w-4 h-4" /> },
          { id: 'admin-services', label: 'Services', icon: <Building2 className="w-4 h-4" /> },
          { id: 'admin-analytics', label: 'Analytics & No-Shows', icon: <BarChart3 className="w-4 h-4" /> },
          { id: 'admin-settings', label: 'Business Settings', icon: <Settings className="w-4 h-4" /> },
        ]
      : activeRoleView === 'staff' && canManageBusiness
      ? [
          { id: 'staff-console', label: 'Staff Console', icon: <Users className="w-4 h-4" /> },
          { id: 'admin-queue', label: 'Active Queue & Walk-Ins', icon: <Clock className="w-4 h-4" /> },
        ]
      : [
          { id: 'cust-dashboard', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'cust-discover', label: 'Find Businesses', icon: <Search className="w-4 h-4" /> },
          { id: 'cust-appointments', label: 'My Appointments', icon: <Calendar className="w-4 h-4" /> },
          { id: 'cust-queue', label: 'Live Queue', icon: <Clock className="w-4 h-4" /> },
          { id: 'cust-waitlist', label: 'Waitlist & Offers', icon: <ListChecks className="w-4 h-4" /> },
        ];

  const handleLaunchDemo = async () => {
    if (!firebaseUser) return;
    setSeedingDemo(true);
    try {
      const bizId = await seedDemoEnvironment({
        uid: firebaseUser.uid,
        displayName: profile?.displayName || firebaseUser.displayName || 'Demo User',
        email: firebaseUser.email || '',
      });
      setSelectedBusinessId(bizId);
      setActiveRoleView('admin');
      setPage('admin-dashboard');
    } finally {
      setSeedingDemo(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between bg-white border-r border-[#E6E0D4] p-5">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2">
            <button
              onClick={() => setRoute('landing')}
              className="font-display text-xl font-bold tracking-tight text-[#1F2421]"
            >
              QueueLess
            </button>
          </div>

          {/* Role Switcher */}
          <div className="space-y-1.5">
            <p className="px-2 text-[11px] font-medium text-[#5C635E]">Workspace View</p>
            <div className="grid grid-cols-1 gap-1">
              <button
                onClick={() => switchRoleWorkspace('customer')}
                className={`text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  activeRoleView === 'customer'
                    ? 'bg-[#FAF8F4] text-[#1F2421] border border-[#E6E0D4]'
                    : 'text-[#5C635E] hover:text-[#1F2421]'
                }`}
              >
                Customer Portal
              </button>
              {canManageBusiness && (
                <>
                  <button
                    onClick={() => switchRoleWorkspace('staff')}
                    className={`text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      activeRoleView === 'staff'
                        ? 'bg-[#FAF8F4] text-[#1F2421] border border-[#E6E0D4]'
                        : 'text-[#5C635E] hover:text-[#1F2421]'
                    }`}
                  >
                    Staff Console
                  </button>
                  <button
                    onClick={() => switchRoleWorkspace('admin')}
                    className={`text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      activeRoleView === 'admin'
                        ? 'bg-[#FAF8F4] text-[#1F2421] border border-[#E6E0D4]'
                        : 'text-[#5C635E] hover:text-[#1F2421]'
                    }`}
                  >
                    Business Admin
                  </button>
                </>
              )}
            </div>
          </div>

          {canManageBusiness && ownedBusinesses.length > 1 && activeRoleView !== 'customer' && (
            <div className="px-2">
              <label className="block text-[11px] text-[#5C635E] mb-1">Active Business</label>
              <select
                value={activeBusinessId}
                onChange={(e) => setSelectedBusinessId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg"
              >
                {ownedBusinesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  page === item.id
                    ? 'bg-[#1F2421] text-white'
                    : 'text-[#5C635E] hover:bg-[#FAF8F4] hover:text-[#1F2421]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-1 pt-4 border-t border-[#E6E0D4]">
          {!canManageBusiness && (
            <>
              <button
                onClick={() => setRoute('onboarding')}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#9E7A31] hover:bg-[#FAF8F4]"
              >
                <Building2 className="w-4 h-4" />
                <span>Register a Business</span>
              </button>
              <button
                onClick={handleLaunchDemo}
                disabled={seedingDemo}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#1F2421] hover:bg-[#FAF8F4]"
              >
                <Sparkles className="w-4 h-4 text-[#9E7A31]" />
                <span>{seedingDemo ? 'Loading Demo...' : 'Launch Sample Clinic'}</span>
              </button>
            </>
          )}

          <button
            onClick={() => setPage('notifications')}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium ${
              page === 'notifications'
                ? 'bg-[#1F2421] text-white'
                : 'text-[#5C635E] hover:bg-[#FAF8F4]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Bell className="w-4 h-4" />
              <span>Notifications</span>
            </span>
            {unreadCount > 0 && <span className="font-mono-tabular">{unreadCount}</span>}
          </button>

          <button
            onClick={() => setPage('profile')}
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium ${
              page === 'profile'
                ? 'bg-[#1F2421] text-white'
                : 'text-[#5C635E] hover:bg-[#FAF8F4]'
            }`}
          >
            <User className="w-4 h-4" />
            <span className="truncate">{profile?.displayName || 'Profile'}</span>
          </button>

          <button
            onClick={async () => {
              await logout();
              setRoute('landing');
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#5C635E] hover:text-[#991B1B] hover:bg-[#FEF2F2]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Workspace Header */}
        <header className="h-14 bg-white border-b border-[#E6E0D4] px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg border border-[#E6E0D4] text-[#1F2421]"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <div className="text-xs text-[#5C635E] truncate">
              <span className="font-medium text-[#1F2421]">QueueLess</span>
              <span className="mx-2">/</span>
              <span>
                {activeRoleView === 'admin'
                  ? 'Business Admin'
                  : activeRoleView === 'staff'
                  ? 'Staff Console'
                  : 'Customer Portal'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setPage('notifications')}
              className="p-2 rounded-lg border border-[#E6E0D4] text-[#5C635E] hover:text-[#1F2421] relative"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="ml-1 text-[11px] font-mono-tabular text-[#9E7A31]">
                  {unreadCount}
                </span>
              )}
            </button>
            {canManageBusiness ? (
              <button
                onClick={() => setRoute('onboarding')}
                className="px-3.5 py-1.5 bg-[#FAF8F4] border border-[#E6E0D4] text-xs font-medium text-[#1F2421] rounded-lg hover:border-[#B68F40] whitespace-nowrap"
              >
                New Business
              </button>
            ) : (
              <button
                onClick={() => setPage('cust-discover')}
                className="px-3.5 py-1.5 bg-[#1F2421] text-white text-xs font-medium rounded-lg whitespace-nowrap"
              >
                Book Slot
              </button>
            )}
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-b border-[#E6E0D4] p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => switchRoleWorkspace('customer')}
                className="px-3 py-1.5 text-xs border border-[#E6E0D4] rounded-lg"
              >
                Customer
              </button>
              {canManageBusiness && (
                <>
                  <button
                    onClick={() => switchRoleWorkspace('staff')}
                    className="px-3 py-1.5 text-xs border border-[#E6E0D4] rounded-lg"
                  >
                    Staff
                  </button>
                  <button
                    onClick={() => switchRoleWorkspace('admin')}
                    className="px-3 py-1.5 text-xs border border-[#E6E0D4] rounded-lg"
                  >
                    Admin
                  </button>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setPage(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium ${
                    page === item.id ? 'bg-[#1F2421] text-white' : 'bg-[#FAF8F4] text-[#1F2421]'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {page === 'notifications' && (
            <NotificationsPanel externalLimitationNote={limitationNote} />
          )}
          {page === 'profile' && <ProfilePage />}

          {page === 'cust-discover' && (
            <BusinessDirectory
              onRequireAuth={() => {
                setAuthMode('login');
                setRoute('auth');
              }}
              onBookingConfirmed={() => setPage('cust-appointments')}
            />
          )}

          {(page === 'cust-dashboard' ||
            page === 'cust-appointments' ||
            page === 'cust-queue' ||
            page === 'cust-waitlist') && (
            <CustomerWorkspace
              section={page.replace('cust-', '') as CustomerSection}
              onNavigate={(sec) => setPage(`cust-${sec}` as WorkspacePage)}
              onLaunchDemoComplete={(bizId) => {
                setSelectedBusinessId(bizId);
              }}
            />
          )}

          {page === 'staff-console' && activeBusiness && (
            <StaffConsole
              business={activeBusiness}
              services={services}
              staffList={staffList}
              appointments={appointments}
              queueEntries={queueEntries}
              currentUserId={firebaseUser.uid}
            />
          )}

          {(page === 'admin-dashboard' || page === 'admin-analytics') && activeBusiness && (
            <AdminDashboard
              mode={page === 'admin-analytics' ? 'analytics' : 'dashboard'}
              business={activeBusiness}
              services={services}
              staffList={staffList}
              appointments={appointments}
              queueEntries={queueEntries}
              attendanceRecords={attendanceRecords}
              activityLogs={activityLogs}
              onOpenQueue={() => setPage('admin-queue')}
            />
          )}

          {page === 'admin-queue' && activeBusiness && (
            <QueueConsole
              business={activeBusiness}
              services={services}
              staffList={staffList}
              appointments={appointments}
              queueEntries={queueEntries}
            />
          )}

          {(page === 'admin-appointments' ||
            page === 'admin-waitlist' ||
            page === 'admin-staff' ||
            page === 'admin-services' ||
            page === 'admin-settings') &&
            activeBusiness && (
              <AdminOperations
                tab={page.replace('admin-', '') as any}
                business={activeBusiness}
                services={services}
                staffList={staffList}
                appointments={appointments}
                waitlists={waitlists}
                waitlistOffers={waitlistOffers}
                cancelledSlots={cancelledSlots}
              />
            )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <QueueLessApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
