import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import NavBar from "@/components/NavBar";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "Krishi Konindala — Portfolio",
  description:
    "Portfolio of Krishi Konindala: MS Business Analytics student at Santa Clara University interested in AI",
};

const themeInitScript = `(function () {
  try {
    var theme = localStorage.getItem("theme");
    if (theme !== "light") {
      document.documentElement.classList.add("dark");
    }
  } catch (error) {
    document.documentElement.classList.add("dark");
  }
})();`;

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* NavBar reads usePathname(); on-demand dynamic routes need a
            Suspense boundary around URL data access. */}
        <Suspense fallback={<nav aria-label="Loading navigation" />}>
          <NavBar />
        </Suspense>
        <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
          {children}
        </main>
        <footer className="border-t border-zinc-200 py-4 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          © 2026 Krishi Konindala · Built with Next.js
        </footer>
      </body>
    </html>
  );
}
