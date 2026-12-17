import React, { useState } from 'react';
import { Calendar, CheckCircle2, Clock, Users } from 'lucide-react';
import { saveStaffMember } from '../lib/firestoreService';
import { getTodayDateString } from '../shared/scheduling';
import { Appointment, Business, QueueEntry, ServiceItem, StaffMember } from '../shared/types';
import { QueueConsole } from './QueueConsole';

interface StaffConsoleProps {
  business: Business;
  services: ServiceItem[];
  staffList: StaffMember[];
  appointments: Appointment[];
  queueEntries: QueueEntry[];
  currentUserId: string;
}

export function StaffConsole({
  business,
  services,
  staffList,
  appointments,
  queueEntries,
  currentUserId,
}: StaffConsoleProps) {
  const matchedStaff =
    staffList.find((s) => s.userId === currentUserId) || staffList[0] || null;
  const [selectedStaffId, setSelectedStaffId] = useState(matchedStaff?.id || '');
  const [activeTab, setActiveTab] = useState<'overview' | 'queue' | 'schedule'>('overview');
  const [toggling, setToggling] = useState(false);

  const activeStaff = staffList.find((s) => s.id === selectedStaffId) || matchedStaff;
  const today = getTodayDateString();

  const assignedAppointments = appointments.filter((a) => {
    if (!activeStaff) return true;
    return !a.staffId || a.staffId === activeStaff.id;
  });

  const todayAssigned = assignedAppointments.filter((a) => a.date === today);
  const completedToday = todayAssigned.filter((a) => a.status === 'Completed').length;
  const upcomingToday = todayAssigned.filter((a) =>
    ['Scheduled', 'Checked In', 'Waiting', 'Serving'].includes(a.status)
  );

  const handleToggleAvailability = async () => {
    if (!activeStaff) return;
    setToggling(true);
    try {
      await saveStaffMember({ ...activeStaff, isAvailable: !activeStaff.isAvailable }, false);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#9E7A31] mb-1">
            Staff Portal · {business.name}
          </p>
          <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
            {activeStaff ? `${activeStaff.name} (${activeStaff.roleTitle})` : 'Staff Workspace'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {staffList.length > 1 && (
            <select
              value={activeStaff?.id || ''}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-[#E6E0D4] rounded-lg"
            >
              {staffList.map((st) => (
                <option key={st.id} value={st.id}>
                  View as: {st.name}
                </option>
              ))}
            </select>
          )}

          {activeStaff && (
            <button
              onClick={handleToggleAvailability}
              disabled={toggling}
              className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
                activeStaff.isAvailable
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-white border-[#E6E0D4] text-[#5C635E]'
              }`}
            >
              {activeStaff.isAvailable ? 'Status: Available' : 'Status: Off Duty'}
            </button>
          )}
        </div>
      </div>

      {/* Segmented Staff Sub-Navigation */}
      <div className="flex items-center gap-1 p-1 bg-[#F3EFE6] rounded-lg w-fit">
        {[
          { id: 'overview', label: 'Assigned Appointments' },
          { id: 'queue', label: 'Active Queue & Check-In' },
          { id: 'schedule', label: 'Daily Schedule & Services' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-[#1F2421]'
                : 'text-[#5C635E] hover:text-[#1F2421]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E6E0D4] rounded-xl p-5">
              <p className="text-xs text-[#5C635E]">Assigned Today</p>
              <p className="font-display text-2xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {todayAssigned.length}
              </p>
            </div>
            <div className="bg-white border border-[#E6E0D4] rounded-xl p-5">
              <p className="text-xs text-[#5C635E]">Active / Remaining</p>
              <p className="font-display text-2xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {upcomingToday.length}
              </p>
            </div>
            <div className="bg-white border border-[#E6E0D4] rounded-xl p-5">
              <p className="text-xs text-[#5C635E]">Completed Today</p>
              <p className="font-display text-2xl font-semibold text-[#1F2421] mt-1 tabular-nums">
                {completedToday}
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E0D4] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Assigned Appointments
              </h2>
              <button
                onClick={() => setActiveTab('queue')}
                className="text-xs font-medium text-[#9E7A31] hover:underline"
              >
                Process in Active Queue
              </button>
            </div>
            {assignedAppointments.length === 0 ? (
              <p className="p-6 text-sm text-[#5C635E]">No appointments assigned.</p>
            ) : (
              <div className="divide-y divide-[#E6E0D4]">
                {assignedAppointments.slice(0, 20).map((a) => (
                  <div
                    key={a.id}
                    className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#1F2421]">
                        {a.customerName} ·{' '}
                        <span className="font-mono-tabular text-[#5C635E]">
                          {a.appointmentCode}
                        </span>
                      </p>
                      <p className="text-[#5C635E] mt-0.5 tabular-nums">
                        {a.serviceName} ({a.serviceDuration}m) · {a.date} {a.startTime}–{a.endTime}
                      </p>
                    </div>
                    <span className="font-medium text-[#1F2421]">{a.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'queue' && (
        <QueueConsole
          business={business}
          services={services}
          staffList={staffList}
          appointments={appointments}
          queueEntries={queueEntries}
          restrictToStaffId={activeStaff?.id}
        />
      )}

      {activeTab === 'schedule' && activeStaff && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#9E7A31]" />
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Configured Working Hours
              </h2>
            </div>
            <div className="divide-y divide-[#E6E0D4] text-xs">
              {Object.entries(activeStaff.workingHours || {}).map(([day, hrs]) => (
                <div key={day} className="py-2.5 flex items-center justify-between">
                  <span className="uppercase font-medium text-[#1F2421]">{day}</span>
                  <span className="font-mono-tabular text-[#5C635E]">
                    {hrs.enabled ? `${hrs.open} – ${hrs.close}` : 'Off'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E6E0D4] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#9E7A31]" />
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Assigned Services
              </h2>
            </div>
            <div className="divide-y divide-[#E6E0D4]">
              {services
                .filter(
                  (s) =>
                    activeStaff.assignedServiceIds.length === 0 ||
                    activeStaff.assignedServiceIds.includes(s.id)
                )
                .map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#1F2421]">{s.name}</span>
                    <span className="font-mono-tabular text-[#5C635E]">
                      {s.durationMinutes} min · ${s.price}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
