/**
 * Reports what the table is doing to the CMS, for the staff Table Monitor
 * (cms/theme/inc/monitor.php, in the WordPress admin). Fire-and-forget: events
 * queue up and are POSTed in small batches, a failed send is retried later,
 * and nothing here ever throws into the app.
 *
 * Off unless VITE_MONITOR_KEY is set (it must match MAYTABLE_KIOSK_KEY in the
 * CMS's wp-config.php) and the page was opened with `?kiosk` in its URL. The
 * CMS keeps one shared visit, so any other copy of the app reporting (a
 * laptop tab, a phone, an old deployment) would start and end visits over
 * the kiosk's and wipe its list; only the kiosk's launch URL carries the
 * flag. Reloads keep the URL, so the idle content check keeps it too. The
 * endpoint defaults to the content endpoint's sibling, so VITE_MONITOR_URL
 * is only needed if that changes.
 *
 * Every request also carries this page load's diagnostics (see `diagnostics`
 * below) for the CMS's admin-only Tools → Table Diagnostics log: whether a
 * touchscreen was there when the page opened, when the first tap came,
 * when the network dropped and came back, errors, memory. Nothing of it
 * shows on the table or the staff monitor.
 */

import { getContentSource } from "../data/api";

export type MonitorEventType =
  | "session_start"
  | "session_end"
  | "heartbeat"
  | "details"
  | "directions"
  | "trail"
  | "filter"
  | "drawer"
  | "help"
  | "signup"
  | "rotate";

type QueuedEvent = { type: MonitorEventType; label?: string; at: number };

const KEY: string | undefined = import.meta.env.VITE_MONITOR_KEY || undefined;
const ENDPOINT: string | undefined =
  import.meta.env.VITE_MONITOR_URL ||
  (import.meta.env.VITE_CONTENT_URL as string | undefined)?.replace(/\/content\/?$/, "/activity") ||
  undefined;

const IS_KIOSK = new URLSearchParams(window.location.search).has("kiosk");

export const monitorEnabled = Boolean(KEY && ENDPOINT && IS_KIOSK);

const FLUSH_DELAY_MS = 500; // gathers a tap's burst of state changes into one request
// Diagnostics with no event to ride along with wait at least this long
// between sends, so a page throwing an error every frame (or a touchscreen
// flapping) can't run into the CMS's rate limit and silence the monitor.
const DIAGNOSTICS_MIN_GAP_MS = 10_000;
const RETRY_DELAY_MS = 15_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_QUEUE = 50; // the server keeps no more than this per session anyway
const MAX_BATCH = 20; // and takes no more than this per request

let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let inFlight = false;
let sessionActive = false;
let lastTouchAt = 0;
let lastSentAt = 0;

/* ---------------------------------------------------------- diagnostics */

const MAX_ERRORS = 5; // the newest few; the count covers the rest
const MAX_ERROR_LENGTH = 200;
const TOUCH_POLL_MS = 2000;
const MAX_TOUCH_CHANGES = 10;
const MAX_NETWORK_CHANGES = 20;

/** Identifies this page load, so the CMS keeps one diagnostics row per load. */
const BOOT_ID = Math.random().toString(36).slice(2, 12).padEnd(10, "0");
const loadedAt = Date.now() - performance.now();
// As things stood when the page opened: use-gesture reads these once at
// load too (see useMapGestures), so a touchscreen Windows hadn't found yet
// is missing from them for the life of the page.
const touchAtLoad = navigator.maxTouchPoints;
const touchEventsAtLoad = "ontouchstart" in window;
const onlineAtLoad = navigator.onLine;

// Then watched while the page is open, so a touchscreen Windows finds late
// (or loses) is logged with the time. Polled, not read at send time: a send
// as the page closes can see 0 (Chrome's touch emulation already resets).
let touchPoints = touchAtLoad;
const touchChanges: { points: number; at: number }[] = [];

// The connection as it went while the page was open. "offline"/"online"
// are the browser's own word, which only knows whether the PC has a network
// at all; "unreachable"/"reachable" are these reports failing to get through
// (no answer, or none within REQUEST_TIMEOUT_MS) and then getting through
// again, which also catches an internet outage beyond a working local
// network, or the CMS being down. A change made offline arrives with the
// first report that gets through afterwards.
type NetworkChange = "offline" | "online" | "unreachable" | "reachable";
const networkChanges: { kind: NetworkChange; at: number }[] = [];
let reachable = true;

const taps = { touch: 0, mouse: 0, pen: 0 };
let firstTap: { at: number; type: string } | null = null;
let errorCount = 0;
const errors: { message: string; at: number }[] = [];
let heapPeakMb = 0;
let closing = false;
// Sent with the next request even if no event is queued: true at load, so
// the row appears without waiting for the first heartbeat, then on a first
// tap or an error.
let diagnosticsDirty = true;

if (monitorEnabled) {
  window.addEventListener(
    "pointerdown",
    (event) => {
      // Pans and zooms aren't worth listing, but "last touched 10s ago" tells
      // staff whether someone is still at the table or walked off.
      lastTouchAt = Date.now();
      const type = event.pointerType;
      if (type === "touch" || type === "mouse" || type === "pen") taps[type]++;
      if (!firstTap) {
        firstTap = { at: lastTouchAt, type: type || "unknown" };
        markDiagnostics();
      }
    },
    { capture: true, passive: true },
  );
  setInterval(() => {
    const points = navigator.maxTouchPoints;
    if (points === touchPoints) return;
    touchPoints = points;
    touchChanges.push({ points, at: Date.now() });
    if (touchChanges.length > MAX_TOUCH_CHANGES) touchChanges.shift();
    markDiagnostics();
  }, TOUCH_POLL_MS);
  window.addEventListener("offline", () => {
    recordNetwork("offline");
    markDiagnostics();
  });
  window.addEventListener("online", () => {
    recordNetwork("online");
    markDiagnostics();
  });
  window.addEventListener("error", (event) => recordError(event.message || String(event.error)));
  window.addEventListener("unhandledrejection", (event) => {
    const reason: unknown = event.reason;
    recordError(`Unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`);
  });
  // Kiosk browser closed or reloaded mid-visit: end the session now rather
  // than leaving the monitor green until it notices the heartbeat stopped.
  window.addEventListener("pagehide", () => {
    closing = true;
    diagnosticsDirty = true;
    endSession();
    flushNow();
  });
}

function recordError(message: string): void {
  errorCount++;
  errors.push({ message: message.slice(0, MAX_ERROR_LENGTH), at: Date.now() });
  if (errors.length > MAX_ERRORS) errors.shift();
  markDiagnostics();
}

function recordNetwork(kind: NetworkChange, at = Date.now()): void {
  networkChanges.push({ kind, at });
  if (networkChanges.length > MAX_NETWORK_CHANGES) networkChanges.shift();
}

function markDiagnostics(): void {
  diagnosticsDirty = true;
  schedule(FLUSH_DELAY_MS);
}

/** Megabytes of JS heap in use; Chromium only, null elsewhere. */
function heapMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  if (!memory) return null;
  const mb = Math.round(memory.usedJSHeapSize / 1048576);
  heapPeakMb = Math.max(heapPeakMb, mb);
  return mb;
}

function browserVersion(): string {
  const ua = navigator.userAgent;
  const match = ua.match(/Edg\/([\d.]+)/) ?? ua.match(/Chrome\/([\d.]+)/);
  if (!match) return ua.slice(0, 80);
  return `${match[0].startsWith("Edg") ? "Edge" : "Chrome"} ${match[1]}`;
}

function navigationType(): string {
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  return entry?.type ?? "unknown";
}

/**
 * This page load as it stands, times as "ms ago" like the events. The CMS
 * keeps the newest copy per BOOT_ID, so every field is the whole picture,
 * not a change since the last send.
 */
function diagnostics(now: number) {
  const heap = heapMb();
  return {
    boot: BOOT_ID,
    loadedAgo: now - loadedAt,
    nav: navigationType(),
    build: String(import.meta.env.VITE_APP_BUILD ?? ""),
    browser: browserVersion(),
    screen: `${screen.width}x${screen.height}@${window.devicePixelRatio}`,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    touchAtLoad,
    touchNow: touchPoints,
    touchChanges: touchChanges.map((change) => ({ points: change.points, ago: now - change.at })),
    touchEvents: touchEventsAtLoad,
    onlineAtLoad,
    networkChanges: networkChanges.map((change) => ({ kind: change.kind, ago: now - change.at })),
    content: getContentSource(),
    taps,
    firstTapAgo: firstTap ? now - firstTap.at : null,
    firstTapType: firstTap?.type ?? null,
    heapMb: heap,
    heapPeakMb: heap === null ? null : heapPeakMb,
    errorCount,
    errors: errors.map((error) => ({ message: error.message, ago: now - error.at })),
    closing,
  };
}

export function report(type: MonitorEventType, label?: string): void {
  if (!monitorEnabled) return;
  // Only the newest heartbeat matters if a few pile up while offline.
  if (type === "heartbeat") queue = queue.filter((event) => event.type !== "heartbeat");
  queue.push({ type, label, at: Date.now() });
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  schedule(FLUSH_DELAY_MS);
}

/** Idempotent, so StrictMode's double effects and repeat wakes send one start. */
export function startSession(): void {
  if (sessionActive) return;
  sessionActive = true;
  report("session_start");
}

export function endSession(): void {
  if (!sessionActive) return;
  sessionActive = false;
  report("session_end");
}

function schedule(delayMs: number): void {
  if (timer !== undefined) return;
  timer = setTimeout(flush, delayMs);
}

function flushNow(): void {
  clearTimeout(timer);
  timer = undefined;
  void flush();
}

async function flush(): Promise<void> {
  timer = undefined;
  if (inFlight || (queue.length === 0 && !diagnosticsDirty) || !KEY || !ENDPOINT) return;
  // Not as the page closes, though: there's no later to wait for.
  if (queue.length === 0 && !closing) {
    const wait = lastSentAt + DIAGNOSTICS_MIN_GAP_MS - Date.now();
    if (wait > 0) return schedule(wait);
  }

  const batch = queue.splice(0, MAX_BATCH);
  diagnosticsDirty = false;
  const now = Date.now();
  // Times go as "ms ago" rather than timestamps, so the kiosk's clock
  // doesn't have to agree with the server's.
  const body = JSON.stringify({
    key: KEY,
    touchAgo: lastTouchAt ? now - lastTouchAt : null,
    events: batch.map((event) => ({ type: event.type, label: event.label, ago: now - event.at })),
    diag: diagnostics(now),
  });

  inFlight = true;
  lastSentAt = now;
  const retry = () => {
    queue = [...batch, ...queue].slice(-MAX_QUEUE);
    diagnosticsDirty = true;
    inFlight = false;
    schedule(RETRY_DELAY_MS);
  };
  let response: Response;
  try {
    // text/plain keeps this a "simple" cross-origin request: no preflight,
    // which keepalive requests (sent as the page unloads) can't make.
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body,
      keepalive: true,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    // No answer at all. Not markDiagnostics: the retry below is the next send.
    if (reachable) {
      reachable = false;
      recordNetwork("unreachable", now);
    }
    return retry();
  }
  if (!reachable) {
    reachable = true;
    recordNetwork("reachable", now);
    diagnosticsDirty = true;
  }
  // The CMS answered, so the connection's fine, but it wants this again later.
  if (response.status >= 500 || response.status === 429) return retry();
  // Any other refusal (a wrong key) won't fix itself on a retry: drop it.
  if (!response.ok) console.warn(`Monitor: CMS refused activity (${response.status}).`);
  inFlight = false;
  // Anything that arrived mid-request (a flush then found inFlight and quit).
  if (queue.length > 0 || diagnosticsDirty) schedule(FLUSH_DELAY_MS);
}
