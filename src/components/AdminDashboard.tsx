import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle, BarChart3, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { computeNoShowAnalytics, getTodayDateString } from '../shared/scheduling';
import {
  ActivityLog,
  Appointment,
  AttendanceRecord,
  Business,
  QueueEntry,
  ServiceItem,
  StaffMember,
} from '../shared/types';

interface AdminDashboardProps {
  mode: 'dashboard' | 'analytics';
  business: Business;
  services: ServiceItem[];
  staffList: StaffMember[];
  appointments: Appointment[];
  queueEntries: QueueEntry[];
  attendanceRecords: AttendanceRecord[];
  activityLogs: ActivityLog[];
  onOpenQueue: () => void;
}

interface GeminiInsightResult {
  summary: string;
  bottlenecks: string[];
  recommendations: string[];
  noShowGuidance: string;
}

export function AdminDashboard({
  mode,
  business,
  services,
  staffList,
  appointments,
  queueEntries,
  attendanceRecords,
  activityLogs,
  onOpenQueue,
}: AdminDashboardProps) {
  const today = getTodayDateString();
  const [dateFilter, setDateFilter] = useState<'all' | 'today'>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);
  const [insights, setInsights] = useState<GeminiInsightResult | null>(null);

  const filteredAppts = useMemo(() => {
    return appointments.filter((a) => {
      if (dateFilter === 'today' && a.date !== today) return false;
      if (serviceFilter !== 'all' && a.serviceId !== serviceFilter) return false;
      return true;
    });
  }, [appointments, dateFilter, serviceFilter, today]);

  const filteredAttendance = useMemo(() => {
    return attendanceRecords.filter((r) => {
      if (dateFilter === 'today' && r.date !== today) return false;
      if (serviceFilter !== 'all' && r.serviceId !== serviceFilter) return false;
      return true;
    });
  }, [attendanceRecords, dateFilter, serviceFilter, today]);

  const todayAppts = appointments.filter(
    (a) => a.date === today && (serviceFilter === 'all' || a.serviceId === serviceFilter)
  );
  const completedCount = filteredAppts.filter((a) => a.status === 'Completed').length;
  const pendingCount = filteredAppts.filter((a) =>
    ['Pending Approval', 'Scheduled', 'Checked In', 'Waiting', 'Serving'].includes(a.status)
  ).length;
  const walkInsToday = todayAppts.filter((a) => a.type === 'walk_in').length;
  const recoveredCount = filteredAppts.filter((a) => a.recoveredFromWaitlist).length;

  const activeQueueToday = queueEntries.filter((q) => q.date === today);
  const avgWaitMinutes = useMemo(() => {
    const waiting = activeQueueToday.filter(
      (q) => q.status === 'Waiting' || q.status === 'Checked In'
    );
    if (waiting.length === 0) return 0;
    return Math.round(
      waiting.reduce((sum, q) => sum + (q.estimatedWaitMinutes || 0), 0) / waiting.length
    );
  }, [activeQueueToday]);

  const noShowReport = useMemo(
    () => computeNoShowAnalytics(filteredAttendance, today),
    [filteredAttendance, today]
  );

  // Chart 1: Appointments by Day
  const byDayData = useMemo(() => {
    const map = new Map<
      string,
      { date: string; total: number; completed: number; cancelled: number }
    >();
    for (const a of filteredAppts) {
      const row = map.get(a.date) || { date: a.date, total: 0, completed: 0, cancelled: 0 };
      row.total += 1;
      if (a.status === 'Completed') row.completed += 1;
      if (a.status === 'Cancelled') row.cancelled += 1;
      map.set(a.date, row);
    }
    return Array.from(map.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-10);
  }, [filteredAppts]);

  // Chart 2: Hourly Customer Arrivals
  const hourlyArrivalsData = useMemo(() => {
    const map = new Map<number, { hour: string; arrivals: number; avgWait: number; waitSum: number }>();
    for (const a of filteredAppts) {
      const hr = Number(a.startTime.split(':')[0]) || 9;
      const item = map.get(hr) || {
        hour: `${String(hr).padStart(2, '0')}:00`,
        arrivals: 0,
        avgWait: 0,
        waitSum: 0,
      };
      item.arrivals += 1;
      item.waitSum += a.estimatedWaitMinutes || 12;
      item.avgWait = Math.round(item.waitSum / item.arrivals);
      map.set(hr, item);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, val]) => val);
  }, [filteredAppts]);

  // Chart 3: Staff Workload
  const staffWorkloadData = useMemo(() => {
    return staffList.map((st) => {
      const assigned = filteredAppts.filter((a) => a.staffId === st.id);
      const completed = assigned.filter((a) => a.status === 'Completed').length;
      return {
        name: st.name.split(' ').slice(0, 2).join(' '),
        assigned: assigned.length,
        completed: completed + (st.completedCount || 0),
      };
    });
  }, [staffList, filteredAppts]);

  const handleGenerateInsights = async () => {
    setInsightLoading(true);
    setInsightError(null);
    try {
      const res = await apiFetch<GeminiInsightResult>('/api/insights/operational', {
        method: 'POST',
        requireAuth: true,
        body: {
          businessName: business.name,
          category: business.category,
          totalAppointments: filteredAppts.length,
          completedCount,
          cancelledCount: filteredAppts.filter((a) => a.status === 'Cancelled').length,
          noShowRate: noShowReport.overallNoShowRate,
          averageWaitMinutes: avgWaitMinutes,
          walkInCount: walkInsToday,
          recoveredSlots: recoveredCount,
          peakHours: hourlyArrivalsData.map((h) => ({ hour: h.hour, count: h.arrivals })),
        },
      });
      setInsights(res);
    } catch (err) {
      setInsightError(err instanceof Error ? err.message : 'Unable to generate insights.');
    } finally {
      setInsightLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#9E7A31] mb-1">
            {business.name} {business.isDemo ? '· Sample Environment' : ''}
          </p>
          <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
            {mode === 'dashboard'
              ? 'Operations Dashboard'
              : 'Analytics & Explainable No-Show Insights'}
          </h1>
        </div>

        {/* Date & Service Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F3EFE6] rounded-lg">
            <button
              onClick={() => setDateFilter('all')}
              className={`px-3 py-1 text-xs font-medium rounded-md ${
                dateFilter === 'all' ? 'bg-white text-[#1F2421]' : 'text-[#5C635E]'
              }`}
            >
              All Dates
            </button>
            <button
              onClick={() => setDateFilter('today')}
              className={`px-3 py-1 text-xs font-medium rounded-md ${
                dateFilter === 'today' ? 'bg-white text-[#1F2421]' : 'text-[#5C635E]'
              }`}
            >
              Today
            </button>
          </div>

          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-[#E6E0D4] rounded-lg"
          >
            <option value="all">All Services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <button
            onClick={handleGenerateInsights}
            disabled={insightLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1F2421] text-white text-xs font-medium rounded-lg hover:bg-[#323834] disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#C6A25A]" />
            <span>{insightLoading ? 'Analyzing...' : 'Operational Insights'}</span>
          </button>
        </div>
      </div>

      {insightError && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
          {insightError}
        </div>
      )}

      {insights && (
        <div className="bg-white border border-[#B68F40] rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              Gemini Operational Summary
            </h2>
            <button
              onClick={() => setInsights(null)}
              className="text-xs text-[#5C635E] hover:text-[#1F2421]"
            >
              Dismiss
            </button>
          </div>
          <p className="text-sm text-[#1F2421] leading-relaxed">{insights.summary}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-[#E6E0D4] text-xs">
            <div>
              <p className="font-semibold text-[#1F2421] mb-2">Observed Bottlenecks</p>
              <ul className="space-y-1.5 text-[#5C635E] list-disc pl-4">
                {insights.bottlenecks.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-[#1F2421] mb-2">Actionable Recommendations</p>
              <ul className="space-y-1.5 text-[#5C635E] list-disc pl-4">
                {insights.recommendations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-xs text-[#5C635E] pt-2 border-t border-[#E6E0D4]">
            {insights.noShowGuidance}
          </p>
        </div>
      )}

      {/* Real Database KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
        {[
          { label: 'Appointments Today', val: todayAppts.length },
          { label: 'Completed', val: completedCount },
          { label: 'Pending / Active', val: pendingCount },
          { label: 'Walk-Ins Today', val: walkInsToday },
          { label: 'Avg Wait Time', val: `${avgWaitMinutes}m` },
          { label: 'No-Show Rate', val: `${noShowReport.overallNoShowRate}%` },
          { label: 'Recovered Slots', val: recoveredCount },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-[#E6E0D4] rounded-xl p-4">
            <p className="text-xs text-[#5C635E]">{kpi.label}</p>
            <p className="font-display text-2xl font-semibold text-[#1F2421] mt-1 tabular-nums">
              {kpi.val}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              Appointments by Day (Completed vs Cancelled)
            </h2>
            <BarChart3 className="w-4 h-4 text-[#9E7A31]" />
          </div>
          <div className="h-64">
            {byDayData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#5C635E]">
                No appointment records match the active filter.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byDayData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D4" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <Tooltip />
                  <Bar dataKey="total" name="Total" fill="#1F2421" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="completed" name="Completed" fill="#B68F40" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="cancelled" name="Cancelled" fill="#D97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-[#1F2421]">
              Hourly Arrivals &amp; Average Wait (min)
            </h2>
            <Activity className="w-4 h-4 text-[#9E7A31]" />
          </div>
          <div className="h-64">
            {hourlyArrivalsData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#5C635E]">
                No arrival records yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={hourlyArrivalsData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D4" />
                  <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="arrivals"
                    name="Arrivals"
                    stroke="#1F2421"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="avgWait"
                    name="Avg Wait (min)"
                    stroke="#B68F40"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Explainable No-Show Analysis & Staff Workload */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Explainable No-Show Analysis
              </h2>
              <p className="text-xs text-[#5C635E] mt-0.5">
                Formula: (No-Show Appointments / Eligible Appointments) × 100
              </p>
            </div>
            <AlertTriangle className="w-4 h-4 text-[#9E7A31]" />
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2">
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4]">
              <p className="text-xs text-[#5C635E]">Daily Rate</p>
              <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {noShowReport.dailyRate}%
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4]">
              <p className="text-xs text-[#5C635E]">Weekly Rate (7d)</p>
              <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {noShowReport.weeklyRate}%
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4]">
              <p className="text-xs text-[#5C635E]">Monthly Rate (30d)</p>
              <p className="font-display text-xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {noShowReport.monthlyRate}%
              </p>
            </div>
          </div>

          <div className="h-48">
            {noShowReport.hourlyBreakdown.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#5C635E]">
                Complete or mark appointments to build hourly no-show data.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={noShowReport.hourlyBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D4" />
                  <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <Tooltip />
                  <Bar
                    dataKey="rate"
                    name="No-Show Rate (%)"
                    fill="#B68F40"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {noShowReport.repeatRiskCustomers.length > 0 && (
            <div className="pt-3 border-t border-[#E6E0D4]">
              <p className="text-xs font-medium text-[#1F2421] mb-2">
                Repeat Attendance Patterns (Informational Only)
              </p>
              <div className="divide-y divide-[#E6E0D4] text-xs">
                {noShowReport.repeatRiskCustomers.slice(0, 4).map((c) => (
                  <div key={c.customerId} className="py-2 flex items-center justify-between">
                    <span className="font-mono-tabular text-[#5C635E]">
                      {c.customerId.slice(0, 14)}
                    </span>
                    <span className="tabular-nums text-[#1F2421]">
                      {c.noShowCount}/{c.totalVisits} missed ({c.noShowRate}%) · Tier: {c.riskTier}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#5C635E] leading-relaxed">
            {noShowReport.methodologyNote}
          </p>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-[#1F2421]">Staff Workload</h2>
          <div className="h-56">
            {staffWorkloadData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#5C635E]">
                No staff configured yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={staffWorkloadData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E0D4" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C635E' }} />
                  <Tooltip />
                  <Bar dataKey="assigned" name="Assigned" fill="#1F2421" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="completed" name="Completed" fill="#B68F40" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Dashboard-only Live Queue Snapshot & Recent Activity Logs */}
      {mode === 'dashboard' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Live Queue Snapshot ({activeQueueToday.length})
              </h2>
              <button
                onClick={onOpenQueue}
                className="text-xs font-medium text-[#9E7A31] hover:underline"
              >
                Manage Queue
              </button>
            </div>
            {activeQueueToday.length === 0 ? (
              <p className="text-xs text-[#5C635E]">No visitors in today’s active queue yet.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4] text-xs">
                {activeQueueToday.slice(0, 6).map((q) => (
                  <div key={q.id} className="py-3 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-[#1F2421]">
                        {q.customerName} · <span className="font-mono-tabular">{q.tokenNumber}</span>
                      </p>
                      <p className="text-[#5C635E]">
                        {q.serviceName} · {q.type === 'walk_in' ? 'Walk-in' : 'Scheduled'}
                      </p>
                    </div>
                    <span className="font-medium text-[#9E7A31]">
                      {q.status === 'Waiting' ? `#${q.queuePosition} (~${q.estimatedWaitMinutes}m)` : q.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6">
            <h2 className="font-display text-base font-semibold text-[#1F2421] mb-4">
              Recent Operational Activity
            </h2>
            {activityLogs.length === 0 ? (
              <p className="text-xs text-[#5C635E]">No audit logs recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4] text-xs">
                {activityLogs.slice(0, 7).map((log) => (
                  <div key={log.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-[#1F2421]">{log.action.replace(/_/g, ' ')}</p>
                      <p className="text-[#5C635E] mt-0.5">{log.details}</p>
                    </div>
                    <span className="text-[#5C635E] shrink-0">{log.actorRole}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
