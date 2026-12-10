import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Geist, Geist_Mono } from "next/font/google";
import type { CSSProperties } from "react";
import { getBranding } from "@/server/branding";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { copy } from "@/copy/en";
import "./globals.css";

const body = Geist({ variable: "--font-body", subsets: ["latin"] });
// Big Shoulders: the condensed, stadium-signage face for headlines and scores.
const display = Big_Shoulders({ variable: "--font-display", subsets: ["latin"] });
// Geist Mono: micro-labels and sticker tags.
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  return {
    title: { default: branding.appName, template: `%s · ${branding.appName}` },
    description: copy.landing.tagline,
    applicationName: branding.appName,
    appleWebApp: { capable: true, title: branding.appName, statusBarStyle: "black-translucent" },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const branding = await getBranding();
  const style = { "--accent": branding.accent, "--accent-contrast": branding.accentContrast } as CSSProperties;

  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${mono.variable} h-full antialiased`} style={style}>
      <body className="min-h-full">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
