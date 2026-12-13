import type { Metadata, Viewport } from "next";
import { Shell } from "@/components/Controls";
import "./globals.css";
import "./room.css";
export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  ),
  title: "VibeRoom — One Room. Everyone’s Music.",
  description:
    "A shared music queue for your room. Host, invite friends, and vote on what plays next.",
  applicationName: "VibeRoom",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = {
  themeColor: "#09090b",
  viewportFit: "cover",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{document.documentElement.dataset.theme=localStorage.getItem('vr-theme')||'dark'}catch{}",
          }}
        />
      </head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
