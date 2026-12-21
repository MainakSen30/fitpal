"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight, Trophy } from "lucide-react";
import { MotionReveal } from "@/components/motion-reveal";
import { PhoneMockup, HeroSessionMockup, WorkoutLoggingMockup } from "@/components/phone-mockup";
import { SiteCta } from "@/components/site-cta";
import { useEditorialMotion } from "@/lib/motion-system";

const MotionLink = motion.create(Link);

const glance = [
  { index: "01", value: "0.4s", label: "Set Logging" },
  { index: "02", value: "100%", label: "Offline Ready" },
  { index: "03", value: "Smart", label: "PR Tracking" },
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
  const { item, section, stagger, viewport } = useEditorialMotion();

  return (
    <div className="overflow-x-hidden antialiased">
      {/* Hero */}
      <section className="border-b-[3px] border-border-strong">
        <div className="container-editorial pb-14 pt-28 sm:pt-32 lg:pb-20 lg:pt-36">
          <div className="grid gap-14 lg:grid-cols-12 lg:items-center lg:gap-10">
            <motion.div variants={stagger} initial="hidden" animate="visible" className="lg:col-span-7">
              <motion.div data-motion-reveal variants={item} className="type-eyebrow">
                <span className="h-[3px] w-6 bg-text-primary" aria-hidden="true" />
                <span>Mobile-First Workout Tracker</span>
              </motion.div>
              <motion.h1 data-motion-reveal variants={item} className="type-display-xl mt-6 max-w-3xl uppercase">
                Track your workouts.
                <br />
                <span className="bg-accent-primary px-2 text-on-accent-primary [-webkit-box-decoration-break:clone] [box-decoration-break:clone]">
                  Own your progress.
                </span>
              </motion.h1>
              <motion.p data-motion-reveal variants={item} className="type-body-lg mt-6 max-w-xl">
                The simplest way to log every set, build your routines, and track your strength progress. Everything you
                need to stay consistent, all in one place.
              </motion.p>
              <motion.div data-motion-reveal variants={item} className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <Link href="#download" className="button-primary px-6 py-3 text-sm">
                  Download FitPal Free
                </Link>
                <Link href="/features/workout-logging" className="text-link text-sm">
                  Explore Features
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </motion.div>
            </motion.div>

            <MotionReveal className="lg:col-span-5" delay={0.06}>
              <div className="relative mx-auto w-fit">
                <div
                  className="absolute -left-3 -top-3 h-full w-full border-[3px] border-border-strong bg-accent-primary"
                  aria-hidden="true"
                />
                <PhoneMockup className="relative">
                  <HeroSessionMockup />
                </PhoneMockup>
                <span className="type-label absolute -bottom-4 -right-3 rotate-[-3deg] border-[3px] border-border-strong bg-accent-highlight px-3 py-1.5 text-on-accent-highlight shadow-[3px_3px_0_var(--shadow-color)]">
                  Free · No Ads
                </span>
              </div>
            </MotionReveal>
          </div>
        </div>

        <div className="container-editorial pb-10 lg:pb-14">
          <MotionReveal delay={0.1}>
            <div className="grid gap-[3px] border-[3px] border-border-strong bg-border-strong sm:grid-cols-3">
              {glance.map((glanceItem) => (
                <div
                  key={glanceItem.label}
                  className="flex items-baseline justify-between gap-4 bg-surface-1 px-5 py-4"
                >
                  <span className="type-label">
                    {glanceItem.index} / {glanceItem.label}
                  </span>
                  <span className="type-metric-sm">{glanceItem.value}</span>
                </div>
              ))}
            </div>
          </MotionReveal>
        </div>
      </section>

      {/* Product showcase */}
      <motion.section
        data-motion-reveal
        variants={section}
        initial="hidden"
        whileInView="visible"
        viewport={viewport}
        className="container-editorial py-16 lg:py-24"
      >
        <div className="border-[3px] border-border-strong bg-surface-1 shadow-[8px_8px_0_var(--shadow-color)]">
          <div className="flex items-center justify-between gap-4 border-b-[3px] border-border-strong bg-accent-primary px-5 py-4 sm:px-8">
            <div className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 bg-text-primary" aria-hidden="true" />
              <span className="type-label text-on-accent-primary">Active Session</span>
            </div>
            <span className="type-label hidden text-on-accent-primary sm:inline">Workout Logging / 01</span>
          </div>

          <div className="grid lg:grid-cols-12">
            <div className="flex flex-col justify-between gap-10 border-b-[3px] border-border-strong p-5 sm:p-8 lg:col-span-5 lg:border-b-0 lg:border-r-[3px]">
              <div className="border-t-[3px] border-border-strong">
                <div className="border-b-[3px] border-border-strong py-5">
                  <div className="flex items-center justify-between gap-4">
                    <span className="type-label text-text-secondary">Weekly Volume</span>
                    <span className="type-label bg-accent-secondary px-1.5 text-on-accent-secondary">+14.2%</span>
                  </div>
                  <div className="type-metric-xl mt-3">
                    14,850 <span className="type-label align-middle text-text-muted">lbs</span>
                  </div>
                </div>
                <div className="border-b-[3px] border-border-strong py-5">
                  <div className="flex items-center gap-2.5">
                    <Trophy className="h-3.5 w-3.5 text-accent-secondary" aria-hidden="true" />
                    <span className="type-label text-text-secondary">New PR</span>
                  </div>
                  <div className="type-title mt-3">Bench 255 lbs</div>
                </div>
              </div>
              <Link href="/features/workout-logging" className="text-link text-sm">
                Learn more
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex items-center justify-center bg-surface-2 p-5 sm:p-10 lg:col-span-7">
              <PhoneMockup>
                <WorkoutLoggingMockup />
              </PhoneMockup>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Stats band */}
      <section className="bg-accent-primary">
        <div className="container-editorial">
          <motion.div
            variants={stagger}
            initial="hidden"
            whileInView="visible"
            viewport={viewport}
            className="grid grid-cols-2 gap-px border-y-[3px] border-border-strong bg-border-strong lg:grid-cols-4"
          >
            {stats.map((stat, index) => (
              <motion.div
                data-motion-reveal
                variants={item}
                key={stat.label}
                className="bg-accent-primary px-5 py-8 lg:px-8 lg:py-10"
              >
                <span className="type-label text-on-accent-primary">0{index + 1}</span>
                <div className="type-metric mt-4 text-on-accent-primary">{stat.value}</div>
                <div className="type-small mt-2 text-on-accent-primary">{stat.label}</div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="container-editorial scroll-mt-24 py-20 lg:py-28">
        <motion.div
          data-motion-reveal
          variants={section}
          initial="hidden"
          whileInView="visible"
          viewport={viewport}
          className="grid gap-8 lg:grid-cols-12 lg:items-end lg:gap-16"
        >
          <div className="lg:col-span-7">
            <span className="type-label">Features / 06</span>
            <h2 className="type-headline mt-4 max-w-md">Everything You Need to Own Your Progress.</h2>
          </div>
          <p className="type-body-lg max-w-sm lg:col-span-5 lg:pb-1">
            From logging every set to tracking personal records, FitPal keeps your training organised and your
            progress visible.
          </p>
        </motion.div>

        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="visible"
          viewport={viewport}
          className="mt-12 border-t-[3px] border-border-strong lg:mt-16"
        >
          {features.map((feature, index) => (
            <MotionLink
              data-motion-reveal
              variants={item}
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
            </MotionLink>
          ))}
        </motion.div>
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
