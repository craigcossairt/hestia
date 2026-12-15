import type { IconName } from "@/components/ds";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}

export const SIDEBAR_PRIMARY_NAV: NavItem[] = [
  { href: "/today", label: "Today", icon: "home" },
  { href: "/plan", label: "Plan", icon: "calendar" },
  { href: "/inventory", label: "Inventory", icon: "fridge" },
  { href: "/shop", label: "Shop", icon: "cart" },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: "/recipes", label: "Recipes", icon: "book" },
  { href: "/coach", label: "Coach", icon: "sparkle" },
  { href: "/programs", label: "Programs", icon: "flag" },
  { href: "/family", label: "Family", icon: "heart" },
  { href: "/stats", label: "Stats", icon: "scale" },
];

// Keep the desktop ordering. Direct access to Recipes while cooking on a phone.
export const PRIMARY_NAV: NavItem[] = [SIDEBAR_PRIMARY_NAV[0], SECONDARY_NAV[0], SIDEBAR_PRIMARY_NAV[1], SIDEBAR_PRIMARY_NAV[3]];
export const MOBILE_MORE = [SIDEBAR_PRIMARY_NAV[2], ...SECONDARY_NAV.slice(1)];
