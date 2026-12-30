"use client";

import React, { useEffect } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "staywise-color-scheme";

function getSystemScheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getCurrentRenderedScheme(): "light" | "dark" {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = meta?.getAttribute("content") ?? "light dark";
  if (content === "light" || content === "dark") return content;
  return getSystemScheme();
}

export function ThemeToggle() {
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (!meta) return;
      if (e.newValue === "light" || e.newValue === "dark") {
        meta.setAttribute("content", e.newValue);
      } else {
        meta.setAttribute("content", "light dark");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const handleToggle = () => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (!meta) return;
    const target = getCurrentRenderedScheme() === "dark" ? "light" : "dark";
    const system = getSystemScheme();

    try {
      if (target === system) {
        // Returning to OS default: remove stored override so future OS switches work naturally
        window.localStorage.removeItem(STORAGE_KEY);
        meta.setAttribute("content", "light dark");
      } else {
        window.localStorage.setItem(STORAGE_KEY, target);
        meta.setAttribute("content", target);
      }
    } catch {
      meta.setAttribute("content", target);
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label="Toggle light or dark appearance"
      title="Switch appearance"
      className="glass-pill inline-flex h-10 w-10 shrink-0 items-center justify-center cursor-pointer transition-colors hover:border-[var(--sw-accent)]"
      style={{ color: "var(--sw-ink)" }}
    >
      <span className="theme-icon-moon items-center justify-center" aria-hidden="true">
        <Moon className="h-[18px] w-[18px]" />
      </span>
      <span className="theme-icon-sun items-center justify-center" aria-hidden="true">
        <Sun className="h-[18px] w-[18px]" />
      </span>
    </button>
  );
}
