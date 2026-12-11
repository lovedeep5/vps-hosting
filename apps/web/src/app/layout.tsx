import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { ClerkBridge } from "@/api/clerk";
import { USE_CLERK } from "@/api/client";
import { themeInitScript } from "@/lib/theme";
import { Providers } from "./providers";
import "./globals.css";

// Self-hosted (offline-safe): same files as the style guide's vendor/fonts, latin subset.
const tasa = localFont({
  src: "./fonts/tasa-orbiter-latin.woff2",
  weight: "400 800",
  variable: "--font-tasa",
  display: "swap",
});
const geistMono = localFont({
  src: "./fonts/geist-mono-latin.woff2",
  weight: "400 600",
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "YourBrand Console", template: "%s · YourBrand" },
  description: "Easy-install apps, each on its own server.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="dark" className={`${tasa.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        {USE_CLERK ? (
          // Our own /login and /signup screens drive Clerk through api/ (ClerkBridge); the theme covers Clerk's own widgets.
          <ClerkProvider signInUrl="/login" signUpUrl="/signup" taskUrls={{ "choose-organization": "/onboarding" }} appearance={{ theme: shadcn }}>
            <ClerkBridge />
            <Providers>{children}</Providers>
          </ClerkProvider>
        ) : (
          <Providers>{children}</Providers>
        )}
      </body>
    </html>
  );
}
