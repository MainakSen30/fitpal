"use client";

import { MotionReveal } from "@/components/motion-reveal";
import { PhoneMockup, LogbookMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { SiteCta } from "@/components/site-cta";

const points = [
  { title: "Full History", desc: "Access every workout you've ever logged in one place" },
  { title: "Detailed Breakdown", desc: "See all exercises, sets, weights, reps, and notes" },
  { title: "Edit or Delete", desc: "Fix mistakes or remove old sessions anytime" },
  { title: "Automatic PR Tracking", desc: "Personal records detected and celebrated automatically" },
];

const rowStyles = [
  { edge: "border-l-accent-primary", chip: "bg-accent-primary text-on-accent-primary", hover: "hover:bg-accent-primary/10" },
  { edge: "border-l-accent-highlight", chip: "bg-accent-highlight text-on-accent-highlight", hover: "hover:bg-accent-highlight/20" },
  { edge: "border-l-accent-secondary", chip: "bg-accent-secondary text-on-accent-secondary", hover: "hover:bg-accent-secondary/10" },
  { edge: "border-l-accent-tertiary", chip: "bg-accent-tertiary text-on-accent-tertiary", hover: "hover:bg-accent-tertiary/10" },
];

export default function LogbookPage() {
  return (
    <div className="overflow-x-hidden antialiased">
      <section className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-20 lg:pt-36">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-16">
            <MotionReveal className="lg:col-span-7">
              <FeatureIntro
                title={
                  <>
                    Complete{" "}
                    <span className="bg-accent-primary px-2 text-on-accent-primary [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                      Logbook
                    </span>{" "}
                    & PRs
                  </>
                }
                body="Every workout saved forever. Browse your complete history, review past sessions in detail with full exercise breakdowns, and track all your personal records as they happen."
              />
            </MotionReveal>

            <MotionReveal className="lg:col-span-5" delay={0.06}>
              <div className="mx-auto w-full max-w-[360px]">
                <div className="flex justify-center lg:justify-end">
                  <PhoneMockup>
                    <LogbookMockup />
                  </PhoneMockup>
                </div>
              </div>
            </MotionReveal>
          </div>
        </div>
      </section>

      <section className="container-editorial pb-20 pt-16 lg:pb-24 lg:pt-24">
        <MotionReveal inView className="border-[3px] border-border-strong bg-surface-1 shadow-[6px_6px_0_var(--shadow-color)]">
          {points.map((point, index) => (
            <div
              key={point.title}
              className={`grid gap-2 border-b-2 border-b-border-subtle border-l-[6px] px-5 py-5 transition-colors last:border-b-0 sm:grid-cols-[3.5rem_14rem_1fr] sm:items-baseline sm:gap-6 sm:px-8 ${rowStyles[index].edge} ${rowStyles[index].hover}`}
            >
              <span
                className={`type-metric-sm flex h-10 w-10 items-center justify-center border-2 border-border-strong ${rowStyles[index].chip}`}
              >
                0{index + 1}
              </span>
              <h2 className="type-item">{point.title}</h2>
              <p className="type-body">{point.desc}</p>
            </div>
          ))}
        </MotionReveal>
      </section>

      <SiteCta
        actions={[
          { label: "Download FitPal", href: "/#download" },
          { label: "Back to Features", href: "/#features" },
        ]}
      />
    </div>
  );
}
