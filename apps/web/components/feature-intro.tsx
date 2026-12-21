import type { ReactNode } from "react";

type FeatureIntroProps = {
  title: ReactNode;
  body: string;
  layout?: "stacked" | "split" | "centered";
};

export function FeatureIntro({ title, body, layout = "stacked" }: FeatureIntroProps) {
  if (layout === "split") {
    return (
      <div className="grid gap-8 lg:grid-cols-12 lg:items-end lg:gap-16">
        <div className="lg:col-span-8">
          <h1 data-hero-heading className="type-display-xl max-w-4xl">
            {title}
          </h1>
        </div>
        <p data-hero-copy className="type-body-lg max-w-md lg:col-span-4 lg:pb-2">
          {body}
        </p>
      </div>
    );
  }

  if (layout === "centered") {
    return (
      <div className="text-center">
        <h1 data-hero-heading className="type-display-xl mx-auto max-w-5xl">
          {title}
        </h1>
        <p data-hero-copy className="type-body-lg mx-auto mt-7 max-w-xl">
          {body}
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 data-hero-heading className="type-display-xl max-w-3xl">
        {title}
      </h1>
      <p data-hero-copy className="type-body-lg mt-7 max-w-xl">
        {body}
      </p>
    </div>
  );
}
