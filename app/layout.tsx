import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import PostHogAnalytics from "./components/PostHogAnalytics";
import VercelAnalytics from "./components/VercelAnalytics";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const title = "RunRoutr: running loops from any front door";
const description =
  "Pick an address and a distance. Get up to three running loops to choose from.";

export const metadata: Metadata = {
  metadataBase: new URL("https://run-routr.vercel.app"),
  title,
  description,
  // The preview picture is app/opengraph-image.png.
  openGraph: { title, description, siteName: "RunRoutr", type: "website", url: "/" },
  twitter: { card: "summary_large_image", title, description },
  icons: {
    icon: "/icon.png",
    shortcut: "/icon.png",
    apple: "/apple-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <Suspense fallback={null}>
          <PostHogAnalytics />
        </Suspense>
        <VercelAnalytics />
        {children}
      </body>
    </html>
  );
}
