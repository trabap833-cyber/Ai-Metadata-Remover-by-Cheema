import { useEffect } from 'react';

interface IntroScreenProps {
  onComplete: () => void;
}

export function IntroScreen({ onComplete }: IntroScreenProps) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onComplete();
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#04020a] px-6 select-none"
      role="region"
      aria-label="Welcome intro"
    >
      {/* Ambient Purple & Blue Depth Orbs */}
      <div
        aria-hidden="true"
        className="animate-intro-orbit pointer-events-none absolute -top-24 left-1/2 h-[380px] w-[380px] -translate-x-1/2 rounded-full bg-purple-600/25 blur-[110px] sm:h-[540px] sm:w-[540px]"
      />
      <div
        aria-hidden="true"
        className="animate-intro-orbit pointer-events-none absolute -bottom-28 right-1/4 h-[300px] w-[300px] rounded-full bg-blue-600/20 blur-[110px] sm:h-[460px] sm:w-[460px]"
        style={{ animationDelay: '-2s' }}
      />

      {/* Subtle architectural perspective grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 50%, rgba(167, 139, 250, 0.16) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      {/* 3D Animated Metallic Centerpiece */}
      <div className="animate-intro-3d relative z-10 flex max-w-4xl flex-col items-center text-center">
        {/* Back 3D Extrusion Layer for depth */}
        <div className="relative">
          <p
            aria-hidden="true"
            className="font-display pointer-events-none absolute inset-0 translate-x-[2px] translate-y-[4px] text-3xl font-extrabold tracking-tight text-purple-950/80 blur-[1px] sm:text-5xl md:text-6xl"
          >
            Developed by Abdullah Cheema
          </p>
          <p
            aria-hidden="true"
            className="font-display pointer-events-none absolute inset-0 translate-x-[1px] translate-y-[2px] text-3xl font-extrabold tracking-tight text-indigo-400/30 sm:text-5xl md:text-6xl"
          >
            Developed by Abdullah Cheema
          </p>

          <h1 className="font-display metallic-text-3d relative text-balance text-3xl font-extrabold tracking-tight sm:text-5xl md:text-6xl">
            Developed by Abdullah Cheema
          </h1>
        </div>

        {/* 5-second progress bar */}
        <div className="mt-8 h-[2px] w-44 overflow-hidden rounded-full bg-white/10 sm:w-56">
          <div className="animate-intro-progress h-full w-full rounded-full bg-gradient-to-r from-purple-500 via-indigo-400 to-blue-400" />
        </div>
      </div>
    </div>
  );
}
