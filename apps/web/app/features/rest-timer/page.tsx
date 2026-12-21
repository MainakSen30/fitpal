"use client";

import { PhoneMockup, RestTimerMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { SiteCta } from "@/components/site-cta";
import { featureHeroSequence } from "@/lib/feature-motion";
import { useGsap } from "@/lib/use-gsap";

const points = [
  { title: "Auto-Start", desc: "Timer starts automatically after logging a set" },
  { title: "Custom Durations", desc: "Set different rest times per exercise" },
  { title: "Quick Adjust", desc: "Add or subtract time with one tap" },
  { title: "Haptic Alerts", desc: "Gentle vibration when rest is complete" },
];

function PointList({ items }: { items: typeof points }) {
  return (
    <div className="border-t-[3px] border-border-strong">
      {items.map((point) => (
        <div key={point.title} data-reveal className="border-b-[3px] border-border-strong py-6">
          <h2 className="type-title">{point.title}</h2>
          <p className="type-body mt-2">{point.desc}</p>
        </div>
      ))}
    </div>
  );
}

export default function RestTimerPage() {
  const stage = useGsap<HTMLElement>(({ gsap, scope }) => {
    const q = gsap.utils.selector(scope);
    const timeline = featureHeroSequence(scope, { visual: "bottom" });

    timeline
      .from(q("[data-side-left] [data-reveal]"), { x: -18, autoAlpha: 0, stagger: 0.06, duration: 0.5 }, "-=0.55")
      .from(q("[data-side-right] [data-reveal]"), { x: 18, autoAlpha: 0, stagger: 0.06, duration: 0.5 }, "<");
  }, []);

  return (
    <div className="overflow-x-hidden antialiased">
      <section ref={stage} className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-24 lg:pt-36">
        <div className="mx-auto max-w-4xl">
          <FeatureIntro
            title={
              <>
                Smart{" "}
                <span className="bg-accent-primary px-2 text-on-accent-primary [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                  Rest Timer
                </span>
              </>
            }
            body="Stay on track with automatic rest countdowns. Get notified when you're ready for your next set so you maximize efficiency and recovery between sets."
            layout="centered"
          />
        </div>

        <div className="mx-auto mt-14 grid max-w-5xl gap-10 lg:mt-20 lg:grid-cols-[1fr_minmax(0,320px)_1fr] lg:items-start lg:gap-12">
          <div data-side-left className="order-2 lg:order-1 lg:pt-6">
            <PointList items={points.slice(0, 2)} />
          </div>

          <div className="order-1 lg:order-2">
            <div data-hero-visual className="w-full">
              <div className="flex justify-center">
                <PhoneMockup>
                  <RestTimerMockup />
                </PhoneMockup>
              </div>
            </div>
          </div>

          <div data-side-right className="order-3 lg:pt-6">
            <PointList items={points.slice(2)} />
          </div>
        </div>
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
