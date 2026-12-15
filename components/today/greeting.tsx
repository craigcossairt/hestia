"use client";

import { useEffect, useState } from "react";
import { timeInTimeZone } from "@/lib/dates";

function greeting(time: number, zone: string) {
  const hour = Number(timeInTimeZone(time, zone).slice(0, 2));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

// The initial render shares the household clock with the meal list. Keep the
// greeting up to date without moving the rest of the page after hydration.
export function Greeting({
  name,
  initialTime,
  timeZone,
}: {
  name: string;
  initialTime: number;
  timeZone: string;
}) {
  const [time, setTime] = useState(initialTime);
  useEffect(() => {
    const id = window.setInterval(() => setTime(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      {greeting(time, timeZone)}, {name}.
    </>
  );
}
