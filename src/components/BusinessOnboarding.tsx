import React, { useState } from 'react';
import { Building2, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { createBusinessOnboarding, DEMO_IMAGES } from '../lib/firestoreService';
import { DEFAULT_OPERATING_HOURS } from '../shared/scheduling';
import { BUSINESS_CATEGORIES, BusinessCategory, DayKey, OperatingHoursMap } from '../shared/types';

interface BusinessOnboardingProps {
  onComplete: (businessId: string) => void;
  onCancel?: () => void;
}

const DAY_LABELS: { key: DayKey; label: string }[] = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];

export function BusinessOnboarding({ onComplete, onCancel }: BusinessOnboardingProps) {
  const { firebaseUser } = useAuth();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<BusinessCategory>('Clinics');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState(firebaseUser?.email || '');
  const [providerCount, setProviderCount] = useState(2);
  const [averageServiceDuration, setAverageServiceDuration] = useState(30);
  const [operatingHours, setOperatingHours] = useState<OperatingHoursMap>(DEFAULT_OPERATING_HOURS);
  const [services, setServices] = useState([
    {
      name: 'Standard Consultation',
      durationMinutes: 30,
      price: 75,
      description: 'Initial assessment and consultation.',
    },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categoryImage = (cat: BusinessCategory) => {
    if (cat === 'Salons') return DEMO_IMAGES.salon;
    if (cat === 'Diagnostic laboratories') return DEMO_IMAGES.lab;
    if (cat === 'Repair centres') return DEMO_IMAGES.repair;
    return DEMO_IMAGES.clinic;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (services.length === 0) {
      setError('Please add at least one service.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const bizId = await createBusinessOnboarding({
        ownerId: firebaseUser.uid,
        name,
        category,
        description,
        address,
        contactPhone,
        contactEmail,
        operatingHours,
        providerCount,
        averageServiceDuration,
        initialServices: services,
        imageUrl: categoryImage(category),
      });
      onComplete(bizId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create business.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 px-4">
      <div className="bg-white border border-[#E6E0D4] rounded-2xl p-8">
        <div className="flex items-start justify-between gap-4 mb-6 pb-6 border-b border-[#E6E0D4]">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#9E7A31] mb-1">
              <Building2 className="w-4 h-4" />
              <span>Business Onboarding</span>
            </div>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
              Configure your QueueLess workspace
            </h1>
            <p className="text-sm text-[#5C635E] mt-1">
              Define your operating hours, provider capacity, and initial bookable services.
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="text-sm text-[#5C635E] hover:text-[#1F2421] whitespace-nowrap"
            >
              Cancel
            </button>
          )}
        </div>

        {error && (
          <div className="mb-6 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          {/* Basic Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                Business Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Meridian Health Clinic"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as BusinessCategory)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg bg-white focus:outline-none focus:border-[#B68F40]"
              >
                {BUSINESS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                Contact Phone
              </label>
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+1 (555) 200-4400"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                Contact Email
              </label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="desk@business.com"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">Address</label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="120 Oak Avenue, Suite 4"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Briefly describe your services and arrival instructions."
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                Number of Service Providers
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={providerCount}
                onChange={(e) => setProviderCount(Number(e.target.value) || 1)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg tabular-nums focus:outline-none focus:border-[#B68F40]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                Average Service Duration (minutes)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={averageServiceDuration}
                onChange={(e) => setAverageServiceDuration(Number(e.target.value) || 15)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E6E0D4] rounded-lg tabular-nums focus:outline-none focus:border-[#B68F40]"
              />
            </div>
          </div>

          {/* Operating Hours */}
          <div className="pt-6 border-t border-[#E6E0D4]">
            <h2 className="font-display text-base font-semibold text-[#1F2421] mb-3">
              Operating Hours
            </h2>
            <div className="space-y-2">
              {DAY_LABELS.map(({ key, label }) => {
                const day = operatingHours[key];
                return (
                  <div
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-3 py-2 px-3 rounded-lg bg-[#FAF8F4]"
                  >
                    <label className="flex items-center gap-2.5 text-sm font-medium text-[#1F2421] w-32">
                      <input
                        type="checkbox"
                        checked={day.enabled}
                        onChange={(e) =>
                          setOperatingHours((prev) => ({
                            ...prev,
                            [key]: { ...prev[key], enabled: e.target.checked },
                          }))
                        }
                        className="accent-[#1F2421]"
                      />
                      <span>{label}</span>
                    </label>
                    {day.enabled ? (
                      <div className="flex items-center gap-2 text-sm tabular-nums">
                        <input
                          type="time"
                          value={day.open}
                          onChange={(e) =>
                            setOperatingHours((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], open: e.target.value },
                            }))
                          }
                          className="px-2.5 py-1 bg-white border border-[#E6E0D4] rounded-md"
                        />
                        <span className="text-[#5C635E]">to</span>
                        <input
                          type="time"
                          value={day.close}
                          onChange={(e) =>
                            setOperatingHours((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], close: e.target.value },
                            }))
                          }
                          className="px-2.5 py-1 bg-white border border-[#E6E0D4] rounded-md"
                        />
                      </div>
                    ) : (
                      <span className="text-xs text-[#5C635E]">Closed</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Initial Services */}
          <div className="pt-6 border-t border-[#E6E0D4]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-[#1F2421]">
                Available Services
              </h2>
              <button
                type="button"
                onClick={() =>
                  setServices((prev) => [
                    ...prev,
                    { name: '', durationMinutes: 30, price: 50, description: '' },
                  ])
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9E7A31] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Service</span>
              </button>
            </div>

            <div className="space-y-3">
              {services.map((svc, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3 rounded-xl bg-[#FAF8F4] border border-[#E6E0D4]"
                >
                  <div className="md:col-span-5">
                    <input
                      type="text"
                      required
                      value={svc.name}
                      onChange={(e) => {
                        const copy = [...services];
                        copy[idx].name = e.target.value;
                        setServices(copy);
                      }}
                      placeholder="Service name"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#E6E0D4] rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <input
                      type="number"
                      min={5}
                      max={480}
                      required
                      value={svc.durationMinutes}
                      onChange={(e) => {
                        const copy = [...services];
                        copy[idx].durationMinutes = Number(e.target.value) || 15;
                        setServices(copy);
                      }}
                      placeholder="Mins"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#E6E0D4] rounded-lg tabular-nums"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <input
                      type="number"
                      min={0}
                      step="1"
                      required
                      value={svc.price}
                      onChange={(e) => {
                        const copy = [...services];
                        copy[idx].price = Number(e.target.value) || 0;
                        setServices(copy);
                      }}
                      placeholder="Price ($)"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#E6E0D4] rounded-lg tabular-nums"
                    />
                  </div>
                  <div className="md:col-span-1 flex items-center justify-end">
                    {services.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setServices((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-[#5C635E] hover:text-[#991B1B]"
                        aria-label="Remove service"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors disabled:opacity-60"
            >
              {submitting ? 'Creating Business...' : 'Complete Business Setup'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
