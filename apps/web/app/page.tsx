"use client";

import Link from "next/link";
import { ArrowUpRight, Trophy } from "lucide-react";
import { PhoneMockup, HeroSessionMockup, WorkoutLoggingMockup } from "@/components/phone-mockup";
import { FlipNumber } from "@/components/flip-number";
import { Magnetic } from "@/components/magnetic";
import { SiteCta } from "@/components/site-cta";
import { flipReveal } from "@/lib/feature-motion";
import { useGsap } from "@/lib/use-gsap";

const glance = [
  { value: "0.4s", label: "Set Logging" },
  { value: "100%", label: "Offline Ready" },
  { value: "Smart", label: "PR Tracking" },
];

const stats = [
  { value: "12.4M+", label: "Sets Logged" },
  { value: "99.8%", label: "Completion Rate" },
  { value: "180+", label: "Smart Routines" },
  { value: "Free", label: "No Ads" },
];

const features = [
  {
    title: "Workout Logging",
    description: "Log every exercise, set, rep, and weight without interrupting your workout.",
    href: "/features/workout-logging",
  },
  {
    title: "Routines",
    description: "Create and reuse your own workout routines to make every training session easier to start.",
    href: "/features/routines",
  },
  {
    title: "Logbook & PRs",
    description: "Look back at previous workouts and keep track of your personal records.",
    href: "/features/logbook",
  },
  {
    title: "Weekly Progress",
    description: "See your weekly training activity and understand how consistently you're progressing.",
    href: "/features/progress",
  },
  {
    title: "Rest Timer",
    description: "Keep your recovery on track with a built-in rest timer between sets.",
    href: "/features/rest-timer",
  },
  {
    title: "Offline Ready",
    description: "Keep logging your workouts even when you don't have an internet connection.",
    href: "/features/offline-sync",
  },
];

export default function Home() {
  const hero = useGsap<HTMLElement>(({ gsap, scope }) => {
    const q = gsap.utils.selector(scope);

    const build = (mobile: boolean) => {
      const dur = mobile ? 0.5 : 0.7;
      const tl = gsap.timeline({ defaults: { ease: "power3.out", duration: dur } });

      tl.from(q("[data-hero-heading]"), { y: mobile ? 24 : 36, autoAlpha: 0, duration: mobile ? 0.6 : 0.8 })
        .from(q("[data-hero-mark]"), { clipPath: "inset(0 100% 0 0)", duration: mobile ? 0.7 : 0.9, ease: "expo.out" }, "-=0.4")
        .from(q("[data-hero-copy]"), { y: 16, autoAlpha: 0 }, "-=0.45")
        .from(q("[data-hero-cta]"), { autoAlpha: 0, stagger: 0.08 }, "-=0.35")
        .from(
          q("[data-hero-phone]"),
          { y: mobile ? 24 : 44, scale: mobile ? 1 : 0.96, autoAlpha: 0, duration: mobile ? 0.6 : 0.85 },
          "-=0.55",
        )
        .from(q("[data-hero-plate]"), { x: -12, y: -12, autoAlpha: 0, duration: 0.5 }, "-=0.6")
        .from(q("[data-hero-stamp]"), { scale: 0.85, rotate: -9, autoAlpha: 0, duration: 0.45 }, "-=0.35")
        .from(q("[data-hero-glance] > *"), { y: 16, autoAlpha: 0, stagger: 0.06, duration: 0.45 }, "-=0.3");

      flipReveal(tl, q("[data-flip]"), "-=0.2");
    };

    const mm = gsap.matchMedia();
    mm.add("(min-width: 1024px)", () => {
      build(false);
    });
    mm.add("(max-width: 1023px)", () => {
      build(true);
    });

    let pointerCleanup: (() => void) | undefined;

    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      const setters = q("[data-hero-parallax]").map((element) => {
        const el = element as HTMLElement;
        return {
          depth: Number(el.dataset.heroParallax) || 10,
          x: gsap.quickTo(el, "x", { duration: 0.5, ease: "power3.out" }),
          y: gsap.quickTo(el, "y", { duration: 0.5, ease: "power3.out" }),
        };
      });

      const phone = q("[data-hero-parallax='14']")[0] as HTMLElement | undefined;
      const tiltX = phone ? gsap.quickTo(phone, "rotationX", { duration: 0.6, ease: "power3.out" }) : undefined;
      const tiltY = phone ? gsap.quickTo(phone, "rotationY", { duration: 0.6, ease: "power3.out" }) : undefined;

      const onMove = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        const rect = scope.getBoundingClientRect();
        const nx = (event.clientX - rect.left) / rect.width - 0.5;
        const ny = (event.clientY - rect.top) / rect.height - 0.5;
        for (const setter of setters) {
          setter.x(nx * setter.depth);
          setter.y(ny * setter.depth);
        }
        tiltX?.(-ny * 5);
        tiltY?.(nx * 5);
      };

      const onLeave = () => {
        for (const setter of setters) {
          setter.x(0);
          setter.y(0);
        }
        tiltX?.(0);
        tiltY?.(0);
      };

      scope.addEventListener("pointermove", onMove);
      scope.addEventListener("pointerleave", onLeave);
      pointerCleanup = () => {
        scope.removeEventListener("pointermove", onMove);
        scope.removeEventListener("pointerleave", onLeave);
      };
    }

    return () => {
      pointerCleanup?.();
      mm.revert();
    };
  }, []);

  const showcase = useGsap<HTMLElement>(({ gsap, scope }) => {
    const q = gsap.utils.selector(scope);
    const tl = gsap.timeline({
      defaults: { ease: "power3.out", duration: 0.7 },
      scrollTrigger: { trigger: scope, start: "top 78%", once: true },
    });

    tl.from(q("[data-console]"), { y: 32, autoAlpha: 0, duration: 0.8 })
      .from(q("[data-console-metric]"), { y: 16, autoAlpha: 0, stagger: 0.1 }, "-=0.45")
      .from(q("[data-console-phone]"), { x: 28, autoAlpha: 0, duration: 0.8 }, "-=0.65")
      .from(q("[data-console-link]"), { y: 8, autoAlpha: 0 }, "-=0.4");

    flipReveal(tl, q("[data-flip]"), "-=0.3");
  }, []);

  const statsBand = useGsap<HTMLElement>(({ gsap, scope }) => {
    const tl = gsap.timeline({
      scrollTrigger: { trigger: scope, start: "top 85%", once: true },
    });

    tl.from(scope.querySelectorAll("[data-stat]"), {
      y: 24,
      autoAlpha: 0,
      stagger: 0.08,
      duration: 0.6,
      ease: "power3.out",
    });

    flipReveal(tl, [...scope.querySelectorAll("[data-flip]")], 0.15);
  }, []);

  const featuresIndex = useGsap<HTMLElement>(({ gsap, scope }) => {
    const q = gsap.utils.selector(scope);
    const tl = gsap.timeline({
      defaults: { ease: "power3.out", duration: 0.6 },
      scrollTrigger: { trigger: scope, start: "top 75%", once: true },
    });

    tl.from(q("[data-features-head]"), { y: 24, autoAlpha: 0 })
      .from(q("[data-feature-row]"), { y: 22, autoAlpha: 0, stagger: 0.07 }, "-=0.2");
  }, []);

  return (
    <div className="overflow-x-hidden antialiased">
      {/* Hero */}
      <section ref={hero} className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-14 pt-28 sm:pt-32 lg:pb-20 lg:pt-36">
          <div className="grid gap-14 lg:grid-cols-12 lg:items-center lg:gap-10">
            <div className="lg:col-span-7">
              <h1 data-hero-heading className="type-display-xl max-w-3xl uppercase">
                Track your workouts.
                <br />
                <span
                  data-hero-mark
                  className="bg-accent-primary px-2 text-on-accent-primary [-webkit-box-decoration-break:clone] [box-decoration-break:clone]"
                >
                  Own your progress.
                </span>
              </h1>
              <p data-hero-copy className="type-body-lg mt-6 max-w-xl">
                The simplest way to log every set, build your routines, and track your strength progress. Everything you
                need to stay consistent, all in one place.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <Magnetic>
                  <Link data-hero-cta href="#download" className="button-primary px-6 py-3 text-sm">
                    Download FitPal Free
                  </Link>
                </Magnetic>
                <Magnetic strength={0.12}>
                  <Link data-hero-cta href="/features/workout-logging" className="text-link text-sm">
                    Explore Features
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Magnetic>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative mx-auto w-fit [perspective:1200px]">
                <div data-hero-parallax="8" className="absolute -left-3 -top-3 h-full w-full">
                  <div
                    data-hero-plate
                    className="h-full w-full border-[3px] border-border-strong bg-accent-primary"
                    aria-hidden="true"
                  />
                </div>
                <div data-hero-parallax="14">
                  <div data-hero-phone className="relative">
                    <PhoneMockup>
                      <HeroSessionMockup />
                    </PhoneMockup>
                  </div>
                </div>
                <div data-hero-parallax="22" className="absolute -bottom-4 -right-3">
                  <span
                    data-hero-stamp
                    className="type-label block rotate-[-3deg] border-[3px] border-border-strong bg-accent-highlight px-3 py-1.5 text-on-accent-highlight shadow-[3px_3px_0_var(--shadow-color)]"
                  >
                    Free · No Ads
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="container-editorial pb-10 lg:pb-14">
          <div data-hero-glance className="grid gap-[3px] border-[3px] border-border-strong bg-border-strong sm:grid-cols-3">
            {glance.map((glanceItem) => (
              <div key={glanceItem.label} className="flex flex-col gap-2 bg-surface-1 px-5 py-5">
                <span className="type-metric">{glanceItem.value}</span>
                <span className="type-label">{glanceItem.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Product showcase */}
      <section ref={showcase} className="container-editorial py-16 lg:py-24">
        <div data-console className="border-[3px] border-border-strong bg-surface-1 shadow-[8px_8px_0_var(--shadow-color)]">
          <div className="flex items-center gap-3 border-b-[3px] border-border-strong bg-accent-primary px-5 py-4 sm:px-8">
            <span className="h-2.5 w-2.5 bg-text-primary" aria-hidden="true" />
            <h2 className="type-title text-on-accent-primary">Active Session</h2>
          </div>

          <div className="grid lg:grid-cols-12">
            <div className="flex flex-col justify-between gap-10 border-b-[3px] border-border-strong p-5 sm:p-8 lg:col-span-5 lg:border-b-0 lg:border-r-[3px]">
              <div className="border-t-[3px] border-border-strong">
                <div data-console-metric className="border-b-[3px] border-border-strong py-5">
                  <div className="flex items-center justify-between gap-4">
                    <span className="type-label text-text-secondary">Weekly Volume</span>
                    <span className="type-label bg-accent-secondary px-1.5 text-on-accent-secondary">+14.2%</span>
                  </div>
                  <div className="type-metric-xl mt-3">
                    14,850 <span className="type-label align-middle text-text-muted">lbs</span>
                  </div>
                </div>
                <div data-console-metric className="border-b-[3px] border-border-strong py-5">
                  <div className="flex items-center gap-2.5">
                    <Trophy className="h-3.5 w-3.5 text-accent-secondary" aria-hidden="true" />
                    <span className="type-label text-text-secondary">New PR</span>
                  </div>
                  <div className="type-title mt-3">Bench 255 lbs</div>
                </div>
              </div>
              <Link data-console-link href="/features/workout-logging" className="text-link text-sm">
                Learn more
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div data-console-phone className="flex items-center justify-center bg-surface-2 p-5 sm:p-10 lg:col-span-7">
              <PhoneMockup>
                <WorkoutLoggingMockup />
              </PhoneMockup>
            </div>
          </div>
        </div>
      </section>

      {/* Stats band */}
      <section ref={statsBand} className="bg-accent-primary">
        <div className="container-editorial">
          <div className="grid grid-cols-2 gap-px border-y-[3px] border-border-strong bg-border-strong lg:grid-cols-4">
            {stats.map((stat) => (
              <div data-stat key={stat.label} className="bg-accent-primary px-5 py-8 lg:px-8 lg:py-10">
                <div className="type-metric-xl text-on-accent-primary">
                  <FlipNumber>{stat.value}</FlipNumber>
                </div>
                <div className="type-small mt-3 text-on-accent-primary">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section ref={featuresIndex} id="features" className="container-editorial scroll-mt-24 py-20 lg:py-28">
        <div data-features-head className="grid gap-8 lg:grid-cols-12 lg:items-end lg:gap-16">
          <div className="lg:col-span-8">
            <h2 className="type-display max-w-3xl">Everything You Need to Own Your Progress.</h2>
          </div>
          <p className="type-body-lg max-w-sm lg:col-span-4 lg:pb-1">
            From logging every set to tracking personal records, FitPal keeps your training organised and your
            progress visible.
          </p>
        </div>

        <div className="mt-12 border-t-[3px] border-border-strong lg:mt-16">
          {features.map((feature, index) => (
            <Link
              data-feature-row
              key={feature.href}
              href={feature.href}
              className="group grid items-start gap-3 border-b-[3px] border-border-strong px-2 py-8 transition-colors hover:bg-accent-primary sm:grid-cols-[4rem_1fr_auto] sm:gap-6 lg:grid-cols-12 lg:items-baseline lg:gap-8 lg:px-4"
            >
              <span className="type-metric-sm text-text-muted transition-colors group-hover:text-on-accent-primary lg:col-span-1">
                0{index + 1}
              </span>
              <h3 className="type-headline transition-colors group-hover:text-on-accent-primary lg:col-span-4">
                {feature.title}
              </h3>
              <p className="type-body max-w-2xl transition-colors group-hover:text-on-accent-primary lg:col-span-6">
                {feature.description}
              </p>
              <span className="type-label flex items-center gap-2 text-text-secondary transition-colors group-hover:text-on-accent-primary sm:justify-self-end lg:col-span-1">
                Open
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <SiteCta
        id="download"
        actions={[
          { label: "Download for iOS", href: "#download" },
          { label: "Download for Android", href: "#download" },
        ]}
      />
    </div>
  );
}
