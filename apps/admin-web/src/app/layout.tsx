import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "TripNavigation",
  description: "Trip navigation companion web app",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}