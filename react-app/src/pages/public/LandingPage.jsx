import { useState } from 'react';
import {
  Laptop,
  Smartphone,
  Tablet,
  BatteryCharging,
  Monitor,
  Cpu,
  ArrowRight,
  Recycle,
  Truck,
  FileCheck2,
  ClipboardCheck,
  Info,
} from 'lucide-react';
import PublicNavbar from '../../components/layout/PublicNavbar';
import PublicFooter from '../../components/layout/PublicFooter';
import SectionHeading from '../../components/common/SectionHeading';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import {
  ACCEPTED_EWASTE_CATEGORIES,
  ILLUSTRATIVE_IMPACT_METRICS,
} from '../../utils/sampleData';

const CATEGORY_ICONS = {
  Laptop,
  Smartphone,
  Tablet,
  BatteryCharging,
  Monitor,
  Cpu,
};

const HOW_IT_WORKS_STEPS = [
  {
    number: '01.',
    title: 'Submit a pickup request',
    description:
      'Citizens register their discarded electronics, specify estimated weight, and select a convenient pickup window from their dashboard.',
    icon: ClipboardCheck,
  },
  {
    number: '02.',
    title: 'Collection partner collects the device',
    description:
      'An authorized collection partner receives the assignment, verifies device categories on-site, and records the actual collected weight.',
    icon: Truck,
  },
  {
    number: '03.',
    title: 'Recycler processes the e-waste',
    description:
      'Certified recycling facilities safely dismantle components, isolate hazardous materials, and recover valuable metals and polymers.',
    icon: Recycle,
  },
  {
    number: '04.',
    title: 'Recycling records are maintained',
    description:
      'Verified weights and batch outcomes are logged in the Extended Producer Responsibility (EPR) ledger for transparent auditability.',
    icon: FileCheck2,
  },
];

export default function LandingPage() {
  const [heroImgError, setHeroImgError] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');

  const filteredCategories =
    selectedCategoryId === 'all'
      ? ACCEPTED_EWASTE_CATEGORIES
      : ACCEPTED_EWASTE_CATEGORIES.filter((item) => item.id === selectedCategoryId);

  const handleLearnMoreScroll = () => {
    const el = document.getElementById('how-it-works');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F1F8F7] dark:bg-[#101B20] text-[#25343A] dark:text-[#EAF3F3] transition-colors duration-150">
      <PublicNavbar />

      <main className="flex-1">
        {/* 1. HERO SECTION */}
        <section
          id="hero"
          className="relative bg-white dark:bg-[#16262C] border-b border-[#E2EAE9] dark:border-[#30464C] py-14 sm:py-20 lg:py-24 transition-colors duration-150"
        >
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              {/* Left Column: Value Proposition */}
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE] mb-3">
                  E-Waste Collection &amp; EPR Credit Management Platform
                </p>
                <h1
                  className="font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3] leading-[1.12]"
                  style={{
                    fontSize: 'clamp(2.25rem, 4vw, 3.5rem)',
                    textWrap: 'balance',
                  }}
                >
                  Give Your E-Waste a Second Life.
                </h1>
                <p className="mt-5 text-base sm:text-lg text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed max-w-xl">
                  EcoTrack connects citizens, authorized collection partners,
                  certified recyclers, and administrators on a unified platform to
                  schedule doorstep electronic waste pickups, verify material recovery
                  weights, and maintain transparent EPR compliance records.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <Button to="/dashboard" variant="primary" size="lg">
                    <span>Request a Pickup</span>
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={handleLearnMoreScroll}
                  >
                    Learn More
                  </Button>
                </div>

                {/* Unboxed Metadata Summary */}
                <div className="mt-8 pt-6 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                  <span>Doorstep Citizen Pickups</span>
                  <span aria-hidden="true">·</span>
                  <span>Verified Collection Partners</span>
                  <span aria-hidden="true">·</span>
                  <span>Auditable EPR Ledger</span>
                </div>
              </div>

              {/* Right Column: High-Impact 16:9 Visual Carrier with Resilient Fallback */}
              <div className="lg:col-span-6 flex">
                <div className="w-full rounded-2xl overflow-hidden border border-[#E2EAE9] dark:border-[#30464C] bg-[#123F46] relative flex flex-col justify-end min-h-[320px] sm:min-h-[380px]">
                  {!heroImgError ? (
                    <img
                      src="/src/assets/images/ecotrack_hero_recycling_1794980260721.jpg"
                      alt="Modern electronic waste sorting and material recovery facility with organized laptops, circuit boards, and smartphones"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="w-full h-full object-cover lg:h-full"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#123F46] via-[#087F8C] to-[#123F46] text-white">
                      <Recycle className="w-14 h-14 text-[#35B6A4] dark:text-[#54D6BE] mb-4" />
                      <p className="text-lg font-semibold">
                        EcoTrack Material Recovery &amp; EPR Network
                      </p>
                      <p className="text-xs text-[#F1F8F7]/75 mt-1 max-w-sm">
                        Connecting household and campus electronics with certified
                        recycling facilities.
                      </p>
                    </div>
                  )}

                  {/* Measured Contrast Scrim Overlay */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-6 text-white">
                    <p className="text-xs font-medium text-[#35B6A4] dark:text-[#54D6BE]">
                      Closed-Loop Traceability
                    </p>
                    <p className="text-sm sm:text-base font-semibold mt-0.5">
                      Every collected device is weighed, tracked by batch, and logged
                      for verified recycling.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. HOW IT WORKS SECTION */}
        <section id="how-it-works" className="py-16 sm:py-20">
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
              <SectionHeading
                kicker="Workflow & Traceability"
                title="How EcoTrack Works"
                description="A structured four-stage chain of custody that eliminates informal dumping and tracks electronic waste from citizen handover to material recovery."
              />
              <Button to="/register" variant="secondary" size="md">
                Create Citizen Account
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {HOW_IT_WORKS_STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <Card key={step.number} className="flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-5">
                        <span className="text-sm font-bold font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                          {step.number}
                        </span>
                        <div className="w-10 h-10 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] flex items-center justify-center text-[#123F46] dark:text-[#54D6BE]">
                          <Icon className="w-5 h-5" />
                        </div>
                      </div>
                      <h3 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-2">
                        {step.title}
                      </h3>
                      <p className="text-sm text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
                        {step.description}
                      </p>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. ACCEPTED E-WASTE SECTION */}
        <section
          id="accepted-ewaste"
          className="py-16 sm:py-20 bg-white dark:bg-[#16262C] border-y border-[#E2EAE9] dark:border-[#30464C] transition-colors duration-150"
        >
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
              <SectionHeading
                kicker="Eligible Equipment"
                title="Accepted E-Waste Categories"
                description="We accept functional, damaged, or end-of-life consumer and institutional electronics across six standardized recovery streams."
              />

              {/* Interactive Category Filter Control */}
              <div
                role="group"
                aria-label="Filter accepted e-waste categories"
                className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#F1F8F7] dark:bg-[#101B20] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedCategoryId === 'all'
                      ? 'bg-[#123F46] text-white dark:bg-[#19A7A0] dark:text-[#0B171B] dark:font-semibold'
                      : 'text-[#25343A] dark:text-[#A9BEC0] hover:text-[#123F46] dark:hover:text-[#EAF3F3]'
                  }`}
                >
                  All Categories ({ACCEPTED_EWASTE_CATEGORIES.length})
                </button>
                {ACCEPTED_EWASTE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedCategoryId === cat.id
                        ? 'bg-[#123F46] text-white dark:bg-[#19A7A0] dark:text-[#0B171B] dark:font-semibold'
                        : 'text-[#25343A] dark:text-[#A9BEC0] hover:text-[#123F46] dark:hover:text-[#EAF3F3]'
                    }`}
                  >
                    {cat.title}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCategories.map((category) => {
                const IconComponent = CATEGORY_ICONS[category.iconName] || Cpu;
                return (
                  <div
                    key={category.id}
                    className="bg-[#F1F8F7]/60 dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl p-6 flex flex-col justify-between transition-colors duration-150"
                  >
                    <div>
                      <div className="w-10 h-10 rounded-lg bg-white dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] flex items-center justify-center text-[#087F8C] dark:text-[#54D6BE] mb-4">
                        <IconComponent className="w-5 h-5" />
                      </div>
                      <h3 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        {category.title}
                      </h3>
                      <p className="mt-2 text-sm text-[#25343A] dark:text-[#EAF3F3]/90 font-medium">
                        {category.examples}
                      </p>
                      <p className="mt-2.5 text-xs text-[#25343A]/75 dark:text-[#A9BEC0] leading-relaxed">
                        {category.handlingNote}
                      </p>
                    </div>

                    <div className="mt-5 pt-4 border-t border-[#E2EAE9] dark:border-[#30464C] flex items-center justify-between text-xs text-[#087F8C] dark:text-[#54D6BE] font-medium">
                      <span>Eligible for Citizen Pickup</span>
                      <span>EPR Tracked</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. ENVIRONMENTAL IMPACT SECTION */}
        <section id="about-impact" className="py-16 sm:py-20">
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5 space-y-4">
                <SectionHeading
                  kicker="Environmental Impact & EPR Compliance"
                  title="Why Responsible E-Waste Recycling Matters"
                  description="Electronic waste is the fastest-growing domestic waste stream. Improper disposal releases lead, mercury, and cadmium into soil and groundwater while squandering recoverable copper, aluminum, lithium, and rare earth elements."
                />
                <p className="text-sm text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
                  Through Extended Producer Responsibility (EPR) documentation,
                  EcoTrack ensures that every kilogram of discarded hardware collected
                  from citizens is weighed by authorized partners and processed by
                  certified recyclers—creating verifiable recovery credits rather than
                  unverified landfill diversion claims.
                </p>
                <div className="pt-2">
                  <Button to="/dashboard" variant="deep" size="md">
                    Open EcoTrack Portal
                  </Button>
                </div>
              </div>

              <div className="lg:col-span-7 space-y-4">
                {/* Explicit Illustrative Data Notice */}
                <div className="bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
                  <div className="flex items-center gap-2">
                    <Info className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0" />
                    <span>
                      <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        Illustrative Program Benchmarks:
                      </strong>{' '}
                      The metrics below represent target program benchmarks prior to
                      live PostgreSQL &amp; Express API telemetry.
                    </span>
                  </div>
                  <span className="text-[#087F8C] dark:text-[#54D6BE] font-medium whitespace-nowrap shrink-0">
                    Sample Data
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  {ILLUSTRATIVE_IMPACT_METRICS.map((metric) => (
                    <Card key={metric.id} className="flex flex-col justify-between">
                      <div>
                        <p className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                          Illustrative Benchmark
                        </p>
                        <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                          {metric.value}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                          {metric.unit}
                        </p>
                      </div>
                      <p className="mt-4 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] text-xs text-[#25343A]/75 dark:text-[#A9BEC0] leading-relaxed">
                        {metric.context}
                      </p>
                    </Card>
                  ))}
                </div>

                {/* Role Architecture Summary Card */}
                <Card>
                  <h3 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Unified Four-Role Ecosystem Architecture
                  </h3>
                  <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                    Designed to connect every stakeholder in the electronic waste recovery
                    lifecycle:
                  </p>
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E2EAE9] dark:border-[#30464C] text-xs">
                    <div>
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        01. Citizens
                      </p>
                      <p className="text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                        Request electronics pickups, track collection status, and view
                        verified weights.
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        02. Collection Partners
                      </p>
                      <p className="text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                        Manage assigned routes, verify device handovers, and log
                        collected weight.
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        03. Recyclers
                      </p>
                      <p className="text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                        Process collected batches, record recovery yields, and update
                        recycling status.
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        04. Administrators
                      </p>
                      <p className="text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                        Verify partner records, audit the EPR ledger, and monitor
                        platform analytics.
                      </p>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
