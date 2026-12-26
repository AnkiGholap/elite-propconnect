"use client";

import { useMemo, useSyncExternalStore } from "react";

export const COMPARE_MAX = 3;
const WISHLIST_KEY = "epc:wishlist";
const COMPARE_KEY = "epc:compare";
const EVENT = "epc:lists";

function readRaw(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "[]";
  } catch {
    return "[]";
  }
}

function parse(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,100}$/.test(s)).slice(0, 100) : [];
  } catch {
    return [];
  }
}

function write(key: string, list: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage unavailable (private mode or quota): the list simply does not persist */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function useList(key: string): string[] {
  const raw = useSyncExternalStore(subscribe, () => readRaw(key), () => "[]");
  return useMemo(() => parse(raw), [raw]);
}

export const useWishlist = () => useList(WISHLIST_KEY);
export const useCompare = () => useList(COMPARE_KEY);

export function toggleWishlist(slug: string) {
  const list = parse(readRaw(WISHLIST_KEY));
  write(WISHLIST_KEY, list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug]);
}

/** Returns false when the compare tray is full and the slug was not added. */
export function toggleCompare(slug: string): boolean {
  const list = parse(readRaw(COMPARE_KEY));
  if (list.includes(slug)) {
    write(COMPARE_KEY, list.filter((s) => s !== slug));
    return true;
  }
  if (list.length >= COMPARE_MAX) return false;
  write(COMPARE_KEY, [...list, slug]);
  return true;
}

export function clearCompare() {
  write(COMPARE_KEY, []);
}
