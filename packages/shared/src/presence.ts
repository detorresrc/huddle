/**
 * Teams-style presence: what colour and label someone shows, from whether they're connected,
 * whether they've been idle, the availability they chose and their out of office.
 * Pure functions, shared by the server and the browser.
 */
import type { PersonStatus } from "./events";

/** Availabilities a person can choose. Not choosing one means automatic (Available or Away). */
export const AVAILABILITIES = ["busy", "dnd", "brb", "away", "offline"] as const;
export type Availability = (typeof AVAILABILITIES)[number];

/** What others see. */
export type PresenceState = "available" | "away" | "brb" | "busy" | "dnd" | "offline" | "ooo";

export const PRESENCE_LABELS: Record<PresenceState, string> = {
  available: "Available",
  away: "Away",
  brb: "Be right back",
  busy: "Busy",
  dnd: "Do not disturb",
  offline: "Offline",
  ooo: "Out of office",
};

/** How each choice is named in the status menu. */
export const AVAILABILITY_CHOICES: { value: Availability | null; label: string }[] = [
  { value: null, label: "Available" },
  { value: "busy", label: "Busy" },
  { value: "dnd", label: "Do not disturb" },
  { value: "brb", label: "Be right back" },
  { value: "away", label: "Appear away" },
  { value: "offline", label: "Appear offline" },
];

export const MAX_OUT_OF_OFFICE_LENGTH = 500;

const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);

/** The availability the person chose, unless its "reset after" time has passed. */
export function chosenAvailability(s: Pick<PersonStatus, "availability" | "availabilityUntil"> | null | undefined, now: number) {
  if (!s?.availability) return null;
  const until = ms(s.availabilityUntil);
  return until === null || until > now ? s.availability : null;
}

/** True while out of office is on: turned on, and inside its time period if it has one. */
export function outOfOfficeActive(s: Pick<PersonStatus, "outOfOffice"> | null | undefined, now: number) {
  const o = s?.outOfOffice;
  if (!o) return false;
  const start = ms(o.start);
  const end = ms(o.end);
  return (start === null || start <= now) && (end === null || end > now);
}

/** True while do not disturb is on: no push notifications, and mention emails wait. */
export function isDoNotDisturb(s: Pick<PersonStatus, "availability" | "availabilityUntil"> | null | undefined, now: number) {
  return chosenAvailability(s, now) === "dnd";
}

/**
 * What others see, in Teams' order: out of office first; then offline when no app is open
 * (or "Appear offline"); then a chosen availability; then Away after a while without activity.
 */
export function presenceState(
  { connected, idle, status }: { connected: boolean; idle: boolean; status: PersonStatus | null | undefined },
  now: number,
): PresenceState {
  if (outOfOfficeActive(status, now)) return "ooo";
  const chosen = chosenAvailability(status, now);
  if (!connected || chosen === "offline") return "offline";
  if (chosen) return chosen;
  return idle ? "away" : "available";
}
