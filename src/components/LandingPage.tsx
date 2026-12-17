import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  LineChart,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { DEMO_IMAGES } from '../lib/firestoreService';

interface LandingPageProps {
  onGetStarted: (mode?: 'login' | 'register-customer' | 'register-business') => void;
  onExploreBusinesses: () => void;
  isAuthenticated: boolean;
  onOpenWorkspace: () => void;
}

const FAQS = [
  {
    q: 'How does QueueLess prevent double-booking and slot collisions?',
    a: 'Every confirmed appointment writes an atomic slot lock in Firestore inside a server-validated transaction. If two customers request the same provider and time simultaneously, only the first succeeds and the second receives an immediate prompt to choose another slot or join the waitlist.',
  },
  {
    q: 'How are walk-in customers handled without delaying scheduled visitors?',
    a: 'Staff register walk-ins directly into the live queue with configurable priority rules—such as Weighted Appointment Priority or Scheduled-First ordering—so walk-ins fill available provider capacity without pushing booked appointments behind.',
  },
  {
    q: 'What happens when a customer cancels an appointment last minute?',
    a: 'Cancelling frees the slot lock immediately and publishes an open slot release event. Matching waitlisted customers receive in-app offers with a configurable expiry window and claim the slot on a concurrency-safe, first-confirmed basis.',
  },
  {
    q: 'How are waiting time estimates and no-show risks calculated?',
    a: 'Waiting times combine active queue depth, service durations, active providers, and current service progress into a transparent approximation. No-show analysis uses historical attendance rates by hour and customer visit history without ever automatically denying bookings.',
  },
];

export function LandingPage({
  onGetStarted,
  onExploreBusinesses,
  isAuthenticated,
  onOpenWorkspace,
}: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#1F2421]">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-[#FAF8F4]/95 backdrop-blur-sm border-b border-[#E6E0D4]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#1F2421] whitespace-nowrap shrink-0"
          >
            QueueLess
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C635E]">
            <a
              href="#how-it-works"
              className="hover:text-[#1F2421] transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#features"
              className="hover:text-[#1F2421] transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <button
              onClick={onExploreBusinesses}
              className="hover:text-[#1F2421] transition-colors whitespace-nowrap shrink-0"
            >
              Businesses
            </button>
            <a
              href="#faq"
              className="hover:text-[#1F2421] transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            {isAuthenticated ? (
              <button
                onClick={onOpenWorkspace}
                className="px-4 py-2 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                onClick={() => onGetStarted('register-customer')}
                className="px-4 py-2 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors whitespace-nowrap shrink-0"
              >
                Get Started
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="max-w-[1200px] mx-auto px-6 pt-14 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium tracking-wide text-[#9E7A31] mb-4">
              Less Waiting · Smarter Scheduling
            </p>
            <h1
              className="font-display font-semibold text-[#1F2421] leading-[1.08] mb-6"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
            >
              Your Time Matters. Every Queue Can Be Smarter.
            </h1>
            <p className="text-base md:text-lg text-[#5C635E] leading-relaxed max-w-[54ch] mb-8">
              Appointments, walk-ins and waiting lists — managed intelligently in one place for
              clinics, diagnostic laboratories, salons, and service centres.
            </p>

            <div className="flex flex-wrap items-center gap-4 mb-10">
              <button
                onClick={() =>
                  isAuthenticated ? onOpenWorkspace() : onGetStarted('register-customer')
                }
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#1F2421] text-white text-sm font-semibold rounded-lg hover:bg-[#323834] transition-colors whitespace-nowrap shrink-0"
              >
                <span>{isAuthenticated ? 'Go to Workspace' : 'Get Started'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#features"
                className="inline-flex items-center gap-2 px-5 py-3 bg-white border border-[#E6E0D4] text-[#1F2421] text-sm font-medium rounded-lg hover:border-[#B68F40] transition-colors whitespace-nowrap shrink-0"
              >
                Explore Features
              </a>
              <button
                onClick={onExploreBusinesses}
                className="text-sm font-medium text-[#9E7A31] hover:underline underline-offset-4 px-2 py-2 whitespace-nowrap shrink-0"
              >
                Browse Businesses
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#5C635E] pt-6 border-t border-[#E6E0D4]">
              <span>Clinics &amp; Labs</span>
              <span aria-hidden="true">·</span>
              <span>Salons &amp; Studios</span>
              <span aria-hidden="true">·</span>
              <span>Repair &amp; Service Centres</span>
              <span aria-hidden="true">·</span>
              <span>Real-Time Queue Engine</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[340px] lg:min-h-[440px] rounded-2xl overflow-hidden border border-[#E6E0D4] bg-[#F3EFE6]">
              {!heroImgFailed ? (
                <img
                  src={DEMO_IMAGES.hero}
                  alt="Calm sunlit clinic and wellness reception lounge"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-10 text-center">
                  <CalendarClock className="w-10 h-10 text-[#B68F40] mb-3" />
                  <p className="font-display text-lg font-medium text-[#1F2421]">
                    QueueLess Operations Lounge
                  </p>
                  <p className="text-sm text-[#5C635E] mt-1">
                    Predictable schedules for staff and calm arrivals for visitors.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-Width Operational Proof Strip Below Hero */}
        <div className="mt-12 grid grid-cols-2 md:grid-cols-4 gap-4 bg-white border border-[#E6E0D4] rounded-2xl p-6">
          <div>
            <p className="text-xs text-[#5C635E]">Slot Integrity</p>
            <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
              Atomic Lock
            </p>
            <p className="text-xs text-[#5C635E] mt-0.5">Zero double-booking conflicts</p>
          </div>
          <div>
            <p className="text-xs text-[#5C635E]">Waitlist Recovery</p>
            <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
              Instant Match
            </p>
            <p className="text-xs text-[#5C635E] mt-0.5">First-confirmed slot claiming</p>
          </div>
          <div>
            <p className="text-xs text-[#5C635E]">Wait Time Engine</p>
            <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
              Live Factors
            </p>
            <p className="text-xs text-[#5C635E] mt-0.5">Depth, duration &amp; staff count</p>
          </div>
          <div>
            <p className="text-xs text-[#5C635E]">Attendance Insights</p>
            <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
              Explainable
            </p>
            <p className="text-xs text-[#5C635E] mt-0.5">Hourly &amp; daily no-show rates</p>
          </div>
        </div>
      </section>

      {/* How QueueLess Works */}
      <section id="how-it-works" className="border-t border-[#E6E0D4] bg-white py-20">
        <div className="max-w-[1200px] mx-auto px-6">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium text-[#9E7A31] mb-2">How QueueLess Works</p>
            <h2 className="font-display text-3xl font-semibold text-[#1F2421]">
              One continuous flow from discovery to completed service.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            {[
              {
                num: '01. Book or Join',
                desc: 'Customers browse verified operating hours, choose a service and provider, and lock a slot — or join a time-range waitlist when full.',
              },
              {
                num: '02. Check In & Track',
                desc: 'Arriving visitors check in alongside staff-registered walk-ins. Queue positions and wait approximations update live in Firestore.',
              },
              {
                num: '03. Serve & Complete',
                desc: 'Staff call the next eligible visitor according to configured priority rules, complete the visit, and automatically advance the line.',
              },
              {
                num: '04. Recover & Learn',
                desc: 'Cancellations immediately release open slots to waitlisted visitors while attendance records power transparent no-show analytics.',
              },
            ].map((step) => (
              <div key={step.num} className="pt-4 border-t border-[#E6E0D4]">
                <h3 className="font-display text-lg font-semibold text-[#1F2421] mb-2">
                  {step.num}
                </h3>
                <p className="text-sm text-[#5C635E] leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Asymmetric Grid */}
      <section id="features" className="py-20 max-w-[1200px] mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-[#9E7A31] mb-2">Core Capabilities</p>
            <h2 className="font-display text-3xl font-semibold text-[#1F2421]">
              Operational tools built for busy front desks.
            </h2>
          </div>
          <button
            onClick={() => onGetStarted('register-business')}
            className="text-sm font-medium text-[#1F2421] hover:text-[#9E7A31] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Register a Business</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 bg-white border border-[#E6E0D4] rounded-2xl p-8">
            <div className="flex items-center justify-between mb-4">
              <Clock className="w-5 h-5 text-[#9E7A31]" />
              <span className="text-xs text-[#5C635E]">Live Queue Engine</span>
            </div>
            <h3 className="font-display text-xl font-semibold text-[#1F2421] mb-2">
              Unified Scheduled &amp; Walk-in Queue Management
            </h3>
            <p className="text-sm text-[#5C635E] leading-relaxed max-w-xl">
              Process check-ins, register walk-in visitors, and start or complete appointments with
              atomic queue re-indexing. Configurable priority rules ensure scheduled appointments
              aren’t displaced by walk-in surges.
            </p>
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-8">
            <div className="flex items-center justify-between mb-4">
              <RefreshCw className="w-5 h-5 text-[#9E7A31]" />
              <span className="text-xs text-[#5C635E]">Slot Recovery</span>
            </div>
            <h3 className="font-display text-xl font-semibold text-[#1F2421] mb-2">
              Smart Waitlist Offers
            </h3>
            <p className="text-sm text-[#5C635E] leading-relaxed">
              Automatically match cancellations to waitlisted customers by service and time window
              with expiring claim offers.
            </p>
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-8">
            <div className="flex items-center justify-between mb-4">
              <LineChart className="w-5 h-5 text-[#9E7A31]" />
              <span className="text-xs text-[#5C635E]">Attendance Metrics</span>
            </div>
            <h3 className="font-display text-xl font-semibold text-[#1F2421] mb-2">
              Explainable No-Show Analysis
            </h3>
            <p className="text-sm text-[#5C635E] leading-relaxed">
              Track daily, weekly, and monthly no-show rates by hour of day and repeat attendance
              history from real database records.
            </p>
          </div>

          <div className="md:col-span-2 bg-white border border-[#E6E0D4] rounded-2xl p-8">
            <div className="flex items-center justify-between mb-4">
              <ShieldCheck className="w-5 h-5 text-[#9E7A31]" />
              <span className="text-xs text-[#5C635E]">Role-Based Security</span>
            </div>
            <h3 className="font-display text-xl font-semibold text-[#1F2421] mb-2">
              Multi-Business &amp; Multi-Staff Isolation
            </h3>
            <p className="text-sm text-[#5C635E] leading-relaxed max-w-xl">
              Business owners configure operating hours, service buffers, and staff schedules.
              Firestore security rules and backend token verification prevent cross-business or
              cross-customer data access.
            </p>
          </div>
        </div>
      </section>

      {/* Benefits Split: Businesses vs Customers */}
      <section className="border-t border-[#E6E0D4] bg-white py-20">
        <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 md:grid-cols-2 gap-10">
          <div className="p-8 rounded-2xl bg-[#FAF8F4] border border-[#E6E0D4]">
            <p className="text-xs font-medium text-[#9E7A31] mb-2">For Service Businesses</p>
            <h3 className="font-display text-2xl font-semibold text-[#1F2421] mb-5">
              Recover lost capacity and balance staff workload.
            </h3>
            <ul className="space-y-3 text-sm text-[#1F2421]">
              {[
                'Prevent overlapping bookings with server-validated staff & business hours.',
                'Fill last-minute cancellations from your matched waitlist automatically.',
                'Register walk-ins into real queue capacity without front-desk friction.',
                'Monitor completion rates, hourly arrivals, and no-show windows in real time.',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#9E7A31] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-8 rounded-2xl bg-[#FAF8F4] border border-[#E6E0D4]">
            <p className="text-xs font-medium text-[#9E7A31] mb-2">For Customers &amp; Patients</p>
            <h3 className="font-display text-2xl font-semibold text-[#1F2421] mb-5">
              Arrive when it is actually your turn.
            </h3>
            <ul className="space-y-3 text-sm text-[#1F2421]">
              {[
                'See real open slots by service duration and preferred specialist.',
                'Track your live queue position and transparent wait-time estimate.',
                'Reschedule or cancel cleanly, or join a waitlist for earlier openings.',
                'Receive instant in-app confirmations, position updates, and slot offers.',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Users className="w-4 h-4 text-[#9E7A31] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 max-w-[900px] mx-auto px-6">
        <div className="mb-10">
          <p className="text-xs font-medium text-[#9E7A31] mb-2">Questions &amp; Answers</p>
          <h2 className="font-display text-3xl font-semibold text-[#1F2421]">
            Frequently asked questions
          </h2>
        </div>

        <div className="divide-y divide-[#E6E0D4] border-y border-[#E6E0D4]">
          {FAQS.map((item, idx) => {
            const open = openFaq === idx;
            return (
              <div key={item.q} className="py-5">
                <button
                  onClick={() => setOpenFaq(open ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left"
                >
                  <span className="font-medium text-[#1F2421]">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#5C635E] shrink-0 transition-transform ${
                      open ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {open && (
                  <p className="mt-3 text-sm text-[#5C635E] leading-relaxed pr-8">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E6E0D4] bg-white py-10">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#5C635E]">
          <div>
            <span className="font-display font-semibold text-sm text-[#1F2421]">QueueLess</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>Less Waiting. Smarter Scheduling.</span>
          </div>
          <div className="flex items-center gap-6">
            <button onClick={onExploreBusinesses} className="hover:text-[#1F2421]">
              Business Directory
            </button>
            <button onClick={() => onGetStarted('login')} className="hover:text-[#1F2421]">
              Sign In
            </button>
            <button
              onClick={() => onGetStarted('register-business')}
              className="hover:text-[#1F2421]"
            >
              Business Onboarding
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
