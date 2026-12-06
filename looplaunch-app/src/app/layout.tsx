import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { GeistMono } from "geist/font/mono";
import { getSiteUrl, siteConfig } from "@/lib/seo";
import { Toaster } from "@/components/ui/Toaster";
import { NavProgress } from "@/components/app/NavProgress";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";
import "./globals.css";

// One family for the whole product: landing page, app and the interface fragments on the page.
const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-brand",
  display: "swap",
});

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteConfig.title,
    template: "%s | Loop Launch",
  },
  description: siteConfig.description,
  applicationName: "Loop Launch",
  keywords: siteConfig.keywords,
  authors: [{ name: "Loop Launch", url: siteUrl }],
  creator: "Loop Launch",
  publisher: "Loop Launch",
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [
      { url: "/icon.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: "/apple-icon.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: siteConfig.title,
    description: siteConfig.description,
    url: siteUrl,
    siteName: "Loop Launch",
    images: [
      {
        url: "/logo-black.png",
        width: 1200,
        height: 630,
        alt: siteConfig.title,
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.title,
    description: siteConfig.description,
    images: ["/logo-black.png"],
    creator: "@looplaunch",
  },
  robots: {
    index: true,
    follow: true,
    nocache: false,
    googleBot: {
      index: true,
      follow: true,
      noimageindex: false,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        },
      }
    : {}),
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      "url": siteUrl,
      "name": "Loop Launch | Virtual CMO",
      // The one-word spellings and product names people type into Google.
      "alternateName": ["Loop Launch", "LoopLaunch", "Loopy", "Loopy Virtual CMO", "looplaunch.co"],
      "description": siteConfig.description,
      "publisher": { "@id": `${siteUrl}/#organization` },
      "inLanguage": "en-US",
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      "name": "Loop Launch",
      "url": siteUrl,
      "logo": `${siteUrl}/logo.png`,
      "email": siteConfig.links.contact,
      "sameAs": ["https://www.instagram.com/looplaunch.in/", siteConfig.links.twitter],
      "description":
        "Loop Launch began as a hands-on marketing service for founders and builds Loopy, its virtual CMO software product.",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${siteUrl}/#software`,
      "name": "Loopy by Loop Launch",
      "alternateName": ["Loopy", "Loop Launch Virtual CMO", "Virtual CMO"],
      "url": `${siteUrl}/virtual-cmo`,
      "description":
        "Loopy is the virtual CMO product built by Loop Launch. It crawls your website, studies live Google competitors and ads, diagnoses positioning gaps, and writes a 7-day execution strategy.",
      "applicationCategory": "BusinessApplication",
      "applicationSubCategory": "Virtual CMO",
      "operatingSystem": "Web Browser",
      "creator": { "@id": `${siteUrl}/#organization` },
      "publisher": { "@id": `${siteUrl}/#organization` },
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD",
      },
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // data-scroll-behavior: Next turns the smooth scrolling off while it jumps to the top of a new page.
    <html lang="en" data-scroll-behavior="smooth" className={`${figtree.variable} ${GeistMono.variable} h-full antialiased`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <GoogleAnalytics />
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
