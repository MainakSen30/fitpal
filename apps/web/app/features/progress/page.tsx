"use client";

import { PhoneMockup, ProgressMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { SiteCta } from "@/components/site-cta";
import { featureHeroSequence, revealTimeline } from "@/lib/feature-motion";
import { useGsap } from "@/lib/use-gsap";

const points = [
  { title: "Weekly Overview", desc: "Workouts, sets, volume, and time at a glance" },
  { title: "Week Comparison", desc: "See how this week stacks against last week" },
  { title: "Top PRs", desc: "Your biggest lifts all in one place" },
  { title: "Progress Trends", desc: "Data-driven insights to optimize your training" },
];

const stripStyles = [
  { cell: "bg-accent-primary hover:bg-accent-highlight", text: "text-on-accent-primary" },
  { cell: "bg-surface-1 hover:bg-accent-highlight", text: "group-hover:text-on-accent-highlight" },
  { cell: "bg-surface-1 hover:bg-accent-secondary", text: "group-hover:text-on-accent-secondary" },
  { cell: "bg-surface-1 hover:bg-accent-tertiary", text: "group-hover:text-on-accent-tertiary" },
];

export default function ProgressPage() {
  const hero = useGsap<HTMLElement>(({ scope }) => {
    featureHeroSequence(scope, { visual: "right" });
  }, []);

  const strip = useGsap<HTMLElement>(({ scope }) => {
    revealTimeline(scope, [
      { target: "[data-reveal]", from: { y: 18, scale: 0.98, autoAlpha: 0, stagger: 0.07 } },
    ]);
  }, []);

  return (
    <div className="overflow-x-hidden antialiased">
      <section ref={hero} className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-20 lg:pt-36">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-16">
            <div className="lg:col-span-6">
              <FeatureIntro
                title={
                  <>
                    Weekly Progress{" "}
                    <span className="bg-accent-primary px-2 text-on-accent-primary [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                      & Analytics
                    </span>
                  </>
                }
                body="Visualize your gains with comprehensive weekly stats. Track workouts, sets, volume, and time while comparing week-over-week to optimize your training."
              />
            </div>

            <div className="lg:col-span-6 lg:justify-self-end">
              <div className="w-full max-w-[360px]">
                <div data-hero-visual className="flex justify-center lg:justify-end">
                  <PhoneMockup>
                    <ProgressMockup />
                  </PhoneMockup>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section ref={strip} className="bg-surface-1 pt-16 lg:pt-24">
        <div className="container-editorial">
          <div className="grid gap-[3px] border-y-[3px] border-border-strong bg-border-strong sm:grid-cols-2 lg:grid-cols-4">
            {points.map((point, index) => (
              <div
                data-reveal
                key={point.title}
                className={`group px-5 py-8 transition-colors lg:px-8 lg:py-10 ${stripStyles[index].cell}`}
              >
                <h2 className={`type-title transition-colors ${stripStyles[index].text}`}>{point.title}</h2>
                <p className={`type-body-sm mt-3 transition-colors ${stripStyles[index].text}`}>{point.desc}</p>
              </div>
            ))}
          </div>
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
