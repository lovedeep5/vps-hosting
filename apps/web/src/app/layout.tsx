import type { Metadata } from "next";
import localFont from "next/font/local";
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
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
