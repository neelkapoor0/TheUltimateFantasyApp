import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import type { CSSProperties } from "react";
import { getBranding } from "@/server/branding";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { copy } from "@/copy/en";
import { THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

const body = Geist({ variable: "--font-body", subsets: ["latin"] });
// Bricolage Grotesque: the chunky, characterful face for headlines and scores.
const display = Bricolage_Grotesque({ variable: "--font-display", subsets: ["latin"] });
// Geist Mono: small stat numbers.
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  return {
    title: { default: branding.appName, template: `%s · ${branding.appName}` },
    description: copy.landing.tagline,
    applicationName: branding.appName,
    appleWebApp: { capable: true, title: branding.appName, statusBarStyle: "default" },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fff8f1" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1033" },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Applies the Profile theme choice (cookie `szn-theme`) before first paint; "system" follows the phone. */
const THEME_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/);if(m)document.documentElement.dataset.theme=m[1]}catch(e){}`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const branding = await getBranding();
  const style = { "--accent": branding.accent, "--accent-contrast": branding.accentContrast } as CSSProperties;

  return (
    // The theme script sets data-theme before paint, so React may see a different attribute.
    <html lang="en" className={`${body.variable} ${display.variable} ${mono.variable} h-full antialiased`} style={style} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
