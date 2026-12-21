"use client";

import { PhoneMockup, WorkoutLoggingMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { FlipNumber } from "@/components/flip-number";
import { SiteCta } from "@/components/site-cta";
import { featureHeroSequence, revealTimeline } from "@/lib/feature-motion";
import { useGsap } from "@/lib/use-gsap";

const points = [
  { title: "Instant Start", desc: "Begin an empty session or load a routine in one tap" },
  { title: "Smart Auto-Fill", desc: "Previous weights and reps pre-populated for each exercise automatically" },
  { title: "PR Detection", desc: "Instantly celebrate when you hit a personal record" },
  { title: "Optimized for Speed", desc: "Designed for one-handed use between sets in the gym" },
];

const marks = ["bg-accent-primary", "bg-accent-primary/55", "bg-accent-highlight", "bg-accent-highlight/55"];

const rowTints = [
  "hover:bg-accent-primary/15",
  "hover:bg-accent-primary/10",
  "hover:bg-accent-highlight/25",
  "hover:bg-accent-highlight/15",
];

export default function WorkoutLoggingPage() {
  const hero = useGsap<HTMLElement>(({ scope }) => {
    featureHeroSequence(scope, { visual: "right" });
  }, []);

  const capabilities = useGsap<HTMLElement>(({ scope }) => {
    revealTimeline(scope, [
      { target: "[data-reveal]", from: { y: 18, autoAlpha: 0, stagger: 0.08 } },
      { target: "[data-mark]", from: { scale: 0, autoAlpha: 0, stagger: 0.08 }, position: 0.15 },
    ]);
  }, []);

  return (
    <div className="overflow-x-hidden antialiased">
      <section ref={hero} className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-24 lg:pt-36">
          <div className="grid gap-14 lg:grid-cols-12 lg:items-center lg:gap-16">
            <div className="lg:col-span-8">
              <FeatureIntro
                title={
                  <>
                    Quick Workout{" "}
                    <span className="bg-accent-highlight px-2 text-on-accent-highlight [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                      Logging
                    </span>
                  </>
                }
                body="Log sets, reps, and weights faster than ever. Start from scratch or from a routine, track your progress set by set, and hit new PRs with intelligent auto-fill and instant PR detection."
              />
            </div>

            <div className="lg:col-span-4 lg:justify-self-end">
              <div className="w-full max-w-[360px]">
                <div data-hero-visual className="relative mx-auto w-fit">
                  <div
                    data-hero-accent
                    className="absolute -left-3 -top-3 h-full w-full border-[3px] border-border-strong bg-accent-primary"
                    aria-hidden="true"
                  />
                  <PhoneMockup className="relative">
                    <WorkoutLoggingMockup />
                  </PhoneMockup>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section ref={capabilities} className="container-editorial py-16 lg:py-24">
        <div className="border-[3px] border-border-strong bg-surface-1 shadow-[6px_6px_0_var(--shadow-color)]">
          {points.map((point, index) => (
            <div
              data-reveal
              key={point.title}
              className={`flex items-start gap-4 border-b-2 border-border-subtle px-5 py-6 transition-colors last:border-b-0 sm:gap-6 sm:px-6 ${rowTints[index]}`}
            >
              <span
                data-mark
                className={`mt-1 h-4 w-4 flex-shrink-0 border-2 border-border-strong ${marks[index]}`}
                aria-hidden="true"
              />
              <div className="flex-1">
                <h2 className="type-item">{point.title}</h2>
                <p className="type-body mt-1 max-w-xl">{point.desc}</p>
              </div>
              <span className={`type-label px-1.5 text-on-accent-primary ${marks[index]}`}>
                <FlipNumber small>0{index + 1}</FlipNumber>
              </span>
            </div>
          ))}
        </div>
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
