const steps = ["Profile", "Preferences", "Discover"] as const;

export function OnboardingSteps({ current }: { current: (typeof steps)[number] }) {
  const currentIndex = steps.indexOf(current);

  return (
    <nav aria-label="Onboarding progress" className="mb-7">
      <ol className="flex items-center gap-2 text-sm sm:gap-3">
        {steps.map((step, index) => (
          <li key={step} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <span
              aria-current={step === current ? "step" : undefined}
              className={`flex min-h-9 min-w-0 items-center gap-2 rounded-full px-3 ${
                index <= currentIndex
                  ? "bg-[#f5eeeb] font-semibold text-[#873e30]"
                  : "bg-white text-[#806d67]"
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current text-xs">
                {index < currentIndex ? "✓" : index + 1}
              </span>
              <span className="truncate">{step}</span>
            </span>
            {index < steps.length - 1 && (
              <span aria-hidden="true" className="h-px min-w-2 flex-1 bg-[#e6ddda]" />
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
