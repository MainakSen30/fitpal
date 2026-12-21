"use client";

import { PhoneMockup, RoutinesMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { FlipNumber } from "@/components/flip-number";
import { SiteCta } from "@/components/site-cta";
import { featureHeroSequence, revealTimeline } from "@/lib/feature-motion";
import { useGsap } from "@/lib/use-gsap";

const points = [
  { title: "Flexible Splits", desc: "Design any routine structure that fits your schedule and goals" },
  { title: "Exercise Ordering", desc: "Reorder exercises with drag-and-drop to match your flow" },
  { title: "Targets & Notes", desc: "Set reps, sets, RPE, rest periods, and notes per exercise" },
  { title: "Start Instantly", desc: "Launch any routine into an active workout session in one tap" },
];

const stamps = [
  "bg-accent-primary text-on-accent-primary",
  "bg-accent-highlight text-on-accent-highlight",
  "bg-accent-secondary text-on-accent-secondary",
  "bg-accent-tertiary text-on-accent-tertiary",
];

export default function RoutinesPage() {
  const hero = useGsap<HTMLElement>(({ scope }) => {
    featureHeroSequence(scope);
  }, []);

  const breakdown = useGsap<HTMLElement>(({ scope }) => {
    revealTimeline(scope, [
      { target: "[data-visual]", from: { x: -24, autoAlpha: 0 } },
      { target: "[data-reveal]", from: { x: 16, autoAlpha: 0, stagger: 0.08 }, position: "-=0.5" },
      { target: "[data-stamp]", from: { scale: 0, autoAlpha: 0, stagger: 0.08 }, position: "-=0.45" },
    ]);
  }, []);

  return (
    <div className="overflow-x-hidden antialiased">
      <section ref={hero} className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-14 pt-28 sm:pt-32 lg:pb-16 lg:pt-36">
          <FeatureIntro
            title={
              <>
                Custom{" "}
                <span className="bg-accent-primary px-2 text-on-accent-primary [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                  Routines
                </span>{" "}
                & Splits
              </>
            }
            body="Build your perfect training program. Create Push/Pull/Legs, Upper/Lower, or any custom split tailored to your goals. Start any routine instantly with all your targets pre-loaded."
            layout="split"
          />
        </div>
      </section>

      <section ref={breakdown} className="container-editorial py-16 lg:py-24">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-16">
          <div className="lg:col-span-5">
            <div data-visual className="w-full">
              <div className="flex justify-center lg:justify-start">
                <PhoneMockup>
                  <RoutinesMockup />
                </PhoneMockup>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="border-t-[3px] border-border-strong">
              {points.map((point, index) => (
                <div key={point.title} data-reveal className="flex items-start gap-5 border-b-[3px] border-border-strong py-7">
                  <span
                    data-stamp
                    className={`type-label flex h-11 w-11 flex-shrink-0 items-center justify-center border-[3px] border-border-strong ${stamps[index]}`}
                  >
                    <FlipNumber small>0{index + 1}</FlipNumber>
                  </span>
                  <div>
                    <h2 className="type-title">{point.title}</h2>
                    <p className="type-body mt-2 max-w-lg">{point.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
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
