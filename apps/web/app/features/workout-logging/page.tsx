"use client";

import { MotionReveal } from "@/components/motion-reveal";
import { PhoneMockup, WorkoutLoggingMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { SiteCta } from "@/components/site-cta";

const points = [
  { title: "Instant Start", desc: "Begin an empty session or load a routine in one tap" },
  { title: "Smart Auto-Fill", desc: "Previous weights and reps pre-populated for each exercise automatically" },
  { title: "PR Detection", desc: "Instantly celebrate when you hit a personal record" },
  { title: "Optimized for Speed", desc: "Designed for one-handed use between sets in the gym" },
];

export default function WorkoutLoggingPage() {
  return (
    <div className="overflow-x-hidden antialiased">
      <section className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-24 lg:pt-36">
          <div className="grid gap-14 lg:grid-cols-12 lg:items-center lg:gap-16">
            <MotionReveal className="lg:col-span-6">
              <FeatureIntro
                index="01"
                title="Quick Workout Logging"
                body="Log sets, reps, and weights faster than ever. Start from scratch or from a routine, track your progress set by set, and hit new PRs with intelligent auto-fill and instant PR detection."
              />
            </MotionReveal>

            <MotionReveal className="lg:col-span-6 lg:justify-self-end" delay={0.06}>
              <div className="w-full max-w-[360px]">
                <div className="mb-5 flex items-center justify-between border-b-2 border-border-strong pb-3">
                  <span className="type-label">Current Session</span>
                  <span className="type-label">01 / 06</span>
                </div>
                <div className="relative mx-auto w-fit">
                  <div
                    className="absolute -left-3 -top-3 h-full w-full border-[3px] border-border-strong bg-accent-primary"
                    aria-hidden="true"
                  />
                  <PhoneMockup className="relative">
                    <WorkoutLoggingMockup />
                  </PhoneMockup>
                </div>
              </div>
            </MotionReveal>
          </div>
        </div>
      </section>

      <section className="container-editorial py-16 lg:py-24">
        <MotionReveal inView>
          <div className="border-[3px] border-border-strong bg-surface-1 shadow-[6px_6px_0_var(--shadow-color)]">
            <div className="flex items-center justify-between gap-4 border-b-[3px] border-border-strong bg-surface-2 px-5 py-3 sm:px-6">
              <span className="type-label">Workout Logging / Capabilities</span>
              <span className="type-label">04</span>
            </div>
            {points.map((point, index) => (
              <div
                key={point.title}
                className="flex items-start gap-4 border-b-2 border-border-subtle px-5 py-6 last:border-b-0 sm:gap-6 sm:px-6"
              >
                <span
                  className="mt-1 h-4 w-4 flex-shrink-0 border-2 border-border-strong bg-accent-primary"
                  aria-hidden="true"
                />
                <div className="flex-1">
                  <h2 className="type-item">{point.title}</h2>
                  <p className="type-body mt-1 max-w-xl">{point.desc}</p>
                </div>
                <span className="type-label text-text-muted">0{index + 1}</span>
              </div>
            ))}
          </div>
        </MotionReveal>
      </section>

      <SiteCta
        actions={[
          { label: "Download for iOS", href: "/#download" },
          { label: "Download for Android", href: "/#download" },
        ]}
      />
    </div>
  );
}
