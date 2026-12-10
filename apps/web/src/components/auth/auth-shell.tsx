import { ParticleGlobe } from "@/components/globe/particle-globe";
import { Reveal } from "@/components/motion";
import { Logo } from "@/components/shell/logo";

/** Login-style page from the style guide: globe on the left, bordered card on the right. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-dvh items-center overflow-hidden px-gut py-12">
      <ParticleGlobe className="absolute top-1/2 left-[2vw] w-[min(760px,55vw)] -translate-y-1/2 max-[980px]:left-0 max-[980px]:w-screen max-[980px]:opacity-30" />
      <Reveal className="relative z-10 mx-auto w-full max-w-[440px] border border-line bg-ink/80 p-10 backdrop-blur-md min-[981px]:mr-[max(0px,4vw)] max-[640px]:p-6">
        <Logo href="/dashboard" />
        <div className="mt-10">{children}</div>
      </Reveal>
    </main>
  );
}

/** Title + subtitle at the top of an auth card. */
export function AuthTitle({ title, sub }: { title: string; sub?: React.ReactNode }) {
  return (
    <>
      <h1 className="text-[34px] tracking-[-.035em]">{title}</h1>
      {sub && <p className="mt-2.5 text-dim">{sub}</p>}
    </>
  );
}
