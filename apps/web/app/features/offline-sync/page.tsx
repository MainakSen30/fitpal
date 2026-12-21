"use client";

import { WifiOff } from "lucide-react";
import { PhoneMockup, OfflineSyncMockup } from "@/components/phone-mockup";
import { FeatureIntro } from "@/components/feature-intro";
import { FlipNumber } from "@/components/flip-number";
import { SiteCta } from "@/components/site-cta";
import { featureHeroSequence, revealTimeline } from "@/lib/feature-motion";
import { useGsap } from "@/lib/use-gsap";

const points = [
  { title: "Full Offline Support", desc: "Log sets, reps, weights without internet connection" },
  { title: "Local First", desc: "Zero loading delays, works anywhere in the world" },
  { title: "Auto Sync", desc: "Seamlessly syncs when connection is restored" },
  { title: "Never Lose Data", desc: "Everything saved locally until synced to cloud" },
];

export default function OfflineSyncPage() {
  const hero = useGsap<HTMLElement>(({ scope }) => {
    featureHeroSequence(scope, { visual: "left" });
  }, []);

  const details = useGsap<HTMLElement>(({ scope }) => {
    revealTimeline(scope, [
      { target: "[data-status]", from: { x: -12, autoAlpha: 0 } },
      { target: "[data-reveal]", from: { y: 18, autoAlpha: 0, stagger: 0.07 }, position: "-=0.3" },
    ]);
  }, []);

  return (
    <div className="overflow-x-hidden antialiased">
      <section ref={hero} className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-16 pt-28 sm:pt-32 lg:pb-20 lg:pt-36">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-16">
            <div className="flex justify-center lg:order-1 lg:col-span-4 lg:justify-start">
              <div className="w-full max-w-[360px]">
                <div data-hero-visual className="flex justify-center lg:justify-start">
                  <PhoneMockup>
                    <OfflineSyncMockup />
                  </PhoneMockup>
                </div>
              </div>
            </div>

            <div className="lg:order-2 lg:col-span-8">
              <FeatureIntro
                title={
                  <>
                    <span className="bg-accent-highlight px-2 text-on-accent-highlight [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                      100%
                    </span>{" "}
                    Offline Ready
                  </>
                }
                body="Gym basement with no signal? No problem. Log your entire workout offline and it syncs automatically when you're back online. Never miss a rep."
              />
            </div>
          </div>
        </div>
      </section>

      <section ref={details} className="container-editorial pb-20 pt-16 lg:pb-24 lg:pt-24">
        <div className="border-[3px] border-border-strong bg-surface-1 shadow-[6px_6px_0_var(--shadow-color)]">
          <div
            data-status
            className="flex items-center gap-2.5 border-b-[3px] border-border-strong bg-accent-highlight px-5 py-4 sm:px-8"
          >
            <WifiOff className="h-3.5 w-3.5 text-on-accent-highlight" aria-hidden="true" />
            <span className="type-label tracking-[0.1em] text-on-accent-highlight">Offline Mode - Saved Locally</span>
          </div>
          <div className="grid gap-[3px] bg-border-strong sm:grid-cols-2">
            {points.map((point, index) => (
              <div data-reveal key={point.title} className="bg-surface-1 p-6 sm:p-8 lg:p-10">
                <span className="type-label">
                  <FlipNumber small>0{index + 1}</FlipNumber>
                </span>
                <h2 className="type-title mt-5">{point.title}</h2>
                <p className="type-body mt-2">{point.desc}</p>
              </div>
            ))}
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
