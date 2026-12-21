"use client";

import { MotionReveal } from "@/components/motion-reveal";
import { PhoneMockup, ProgressMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { SiteCta } from "@/components/site-cta";

const points = [
  { title: "Weekly Overview", desc: "Workouts, sets, volume, and time at a glance" },
  { title: "Week Comparison", desc: "See how this week stacks against last week" },
  { title: "Top PRs", desc: "Your biggest lifts all in one place" },
  { title: "Progress Trends", desc: "Data-driven insights to optimize your training" },
];

export default function ProgressPage() {
  return (
    <div className="overflow-x-hidden antialiased">
      <section className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-20 lg:pt-36">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-16">
            <MotionReveal className="lg:col-span-6">
              <FeatureIntro
                index="04"
                title="Weekly Progress & Analytics"
                body="Visualize your gains with comprehensive weekly stats. Track workouts, sets, volume, and time while comparing week-over-week to optimize your training."
              />
            </MotionReveal>

            <MotionReveal className="lg:col-span-6 lg:justify-self-end" delay={0.06}>
              <div className="w-full max-w-[360px]">
                <div className="mb-5 flex items-center justify-between border-b-2 border-border-strong pb-3">
                  <span className="type-label">Weekly Progress</span>
                  <span className="type-label bg-accent-primary px-1.5 text-on-accent-primary">Analytics</span>
                </div>
                <div className="flex justify-center lg:justify-end">
                  <PhoneMockup>
                    <ProgressMockup />
                  </PhoneMockup>
                </div>
              </div>
            </MotionReveal>
          </div>
        </div>
      </section>

      <section className="bg-surface-1">
        <div className="container-editorial">
          <MotionReveal inView className="grid gap-[3px] border-y-[3px] border-border-strong bg-border-strong sm:grid-cols-2 lg:grid-cols-4">
            {points.map((point, index) => (
              <div key={point.title} className="bg-surface-1 px-5 py-8 lg:px-8 lg:py-10">
                <span
                  className={`type-label inline-block border-2 border-border-strong px-1.5 ${
                    index % 2 === 0
                      ? "bg-accent-primary text-on-accent-primary"
                      : "bg-accent-highlight text-on-accent-highlight"
                  }`}
                >
                  0{index + 1}
                </span>
                <h2 className="type-item mt-6">{point.title}</h2>
                <p className="type-body-sm mt-2">{point.desc}</p>
              </div>
            ))}
          </MotionReveal>
        </div>
      </section>

      <div className="pt-20 lg:pt-24">
        <SiteCta
          actions={[
            { label: "Download FitPal", href: "/#download" },
            { label: "Back to Features", href: "/#features" },
          ]}
        />
      </div>
    </div>
  );
}
