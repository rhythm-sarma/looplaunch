"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import RubberSegment from "@/components/reactbits/RubberSegment";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { SettingsSection } from "@/components/profile/SettingsSection";
import { FIELD, LABEL, PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { SEND_HOURS, hourLabel } from "@/lib/calendar/agenda";
import type { AgendaChannel, CalendarConnection, CalendarSettingsData } from "@/lib/calendar/types";
import { toast, type ToastTone } from "@/lib/toast";
import { cleanWhatsapp } from "@/lib/waitlist/details";

type Note = { tone: "ok" | "error" | "info"; text: string } | null;

const NOTE_COLOR = { ok: "text-ok", error: "text-danger", info: "text-soft" };

/** What /oauth/callback reports back in ?calendar= */
const NOTICES: Record<string, { tone: ToastTone; title: string; description: string }> = {
  connected: { tone: "success", title: "Google Calendar connected", description: "Your agenda arrives every morning. Send a test to see it now." },
  denied: { tone: "info", title: "Google Calendar not connected", description: "You cancelled on Google's page, so nothing changed." },
  permission: {
    tone: "error",
    title: "Calendar access wasn't allowed",
    description: "On Google's page, tick the box that lets Loop Launch see your calendar events, then try again.",
  },
  expired: { tone: "error", title: "That didn't finish", description: "It took too long or started in another tab. Please try again." },
  api_disabled: {
    tone: "error",
    title: "Google Calendar isn't switched on yet",
    description: "The Google Calendar API needs turning on in Google Cloud for this app.",
  },
  unavailable: { tone: "info", title: "Google Calendar is coming soon", description: "You'll be able to connect it here once it's ready." },
  error: { tone: "error", title: "Couldn't connect Google Calendar", description: "Something went wrong. Please try again." },
};

const CONNECT_URL = "/api/calendar/connect";

async function post(path: string, body?: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, json: {} };
  }
}

function Row({ label, value, action, children }: { label: string; value?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[14px] font-medium text-ink">{label}</p>
          {value && <div className="mt-1 text-[14px] leading-6 text-soft break-words">{value}</div>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/** Settings → Daily agenda: connect Google Calendar, pick when and how the agenda arrives, send a test. */
export function CalendarSettings({ data, notice, accountEmail }: { data: CalendarSettingsData; notice?: string; accountEmail: string }) {
  // Show the result of a connection once, then tidy ?calendar= out of the address bar.
  const shown = useRef(false);
  useEffect(() => {
    if (!notice || shown.current) return;
    shown.current = true;
    const n = NOTICES[notice];
    if (n) toast(n.title, { description: n.description, tone: n.tone });
    window.history.replaceState(null, "", "/profile#settings-calendar");
  }, [notice]);

  // Saving and disconnecting show at once. When it's done (or didn't work) the server's own answer takes over.
  const router = useRouter();
  const [connection, showConnection] = useOptimistic(data.connection);
  const [changing, startChange] = useTransition();
  /** Resolves to what went wrong, or null when it's saved. */
  const change = (next: CalendarConnection | null, path: string, body?: unknown) =>
    new Promise<string | null>((resolve) =>
      startChange(async () => {
        showConnection(next);
        const { ok, json } = await post(path, body);
        resolve(ok ? null : String(json.error || ""));
        if (ok) startChange(() => router.refresh());
      })
    );
  const disconnect = async () => {
    const problem = await change(null, "/api/calendar/disconnect");
    if (problem === null) toast("Google Calendar disconnected", { description: "Your daily agenda has stopped." });
    else toast("Couldn't disconnect", { description: problem || "It's still connected. Please try again.", tone: "error" });
  };

  const via = data.channels.whatsapp ? "by email or WhatsApp" : "by email";

  return (
    <SettingsSection
      id="settings-calendar"
      title="Daily agenda"
      description={`Every morning, what's on your Google Calendar that day, sent to you ${via}.`}
    >
      {!data.available ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 h-10 px-4 rounded-full border border-line bg-tile text-[14px] font-medium text-muted cursor-default select-none">
            <GoogleIcon />
            Connect Google Calendar
          </span>
          <span className="rounded-full bg-field border border-line px-2.5 py-0.5 text-[12px] font-medium text-soft">Coming soon</span>
        </div>
      ) : connection ? (
        <Connected
          connection={connection}
          channels={data.channels}
          accountEmail={accountEmail}
          changing={changing}
          onSave={(prefs) => change({ ...connection, ...prefs }, "/api/calendar/settings", prefs)}
          onDisconnect={disconnect}
        />
      ) : (
        <div>
          <p className="text-[14px] leading-6 text-soft max-w-[60ch]">
            Loop Launch reads today&apos;s events from your Google Calendar and sends you the list at the time you choose. It can
            only read your calendar, never change it, and you can disconnect at any time.
          </p>
          <a href={CONNECT_URL} className={`${PRIMARY_INLINE} mt-4`}>
            <GoogleIcon />
            Connect Google Calendar
          </a>
        </div>
      )}
    </SettingsSection>
  );
}

function Connected({
  connection,
  channels,
  accountEmail,
  changing,
  onSave,
  onDisconnect,
}: {
  connection: CalendarConnection;
  channels: CalendarSettingsData["channels"];
  accountEmail: string;
  /** A save or disconnect is on its way */
  changing: boolean;
  /** Resolves to what went wrong, or null when it's saved */
  onSave: (prefs: Pick<CalendarConnection, "sendHour" | "channel" | "whatsapp">) => Promise<string | null>;
  onDisconnect: () => void;
}) {
  const router = useRouter();
  const [sendHour, setSendHour] = useState(connection.sendHour);
  const [channel, setChannel] = useState<AgendaChannel>(channels.whatsapp ? connection.channel : "email");
  const [whatsapp, setWhatsapp] = useState(connection.whatsapp ?? "");
  const [testing, setTesting] = useState(false);
  const busy = changing || testing;
  const [note, setNote] = useState<Note>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const hours = SEND_HOURS.includes(connection.sendHour) ? SEND_HOURS : [...SEND_HOURS, connection.sendHour].sort((a, b) => a - b);
  const changed =
    sendHour !== connection.sendHour ||
    channel !== connection.channel ||
    (channel === "whatsapp" && (cleanWhatsapp(whatsapp) || whatsapp.trim()) !== (connection.whatsapp ?? ""));
  const zone = connection.timeZone.replace(/_/g, " ");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setNote(null);
    const problem = await onSave({ sendHour, channel, whatsapp: cleanWhatsapp(whatsapp) || whatsapp.trim() || null });
    if (problem !== null) {
      setNote({ tone: "error", text: problem || "Couldn't save. Please try again." });
      return;
    }
    toast("Daily agenda saved", {
      description: `Every day at ${hourLabel(sendHour)}, by ${channel === "whatsapp" ? "WhatsApp" : "email"}.`,
    });
  };

  const sendTest = async () => {
    setTesting(true);
    setNote(null);
    const { ok, json } = await post("/api/calendar/send-now");
    setTesting(false);
    setPreview(typeof json.preview === "string" ? json.preview : null);

    const delivery = json.delivery as { delivered: boolean; to?: string; reason?: string } | undefined;
    if (ok && delivery?.delivered) {
      setNote({ tone: "ok", text: `Sent to ${delivery.to}. Here's what it says:` });
      toast("Test agenda sent", { description: `Check ${delivery.to}.` });
    } else if (ok && delivery?.reason === "not_configured") {
      setNote({
        tone: "info",
        text: `Sending by ${connection.channel === "whatsapp" ? "WhatsApp" : "email"} isn't switched on yet, so nothing was sent. Here's what it will say:`,
      });
    } else if (ok && delivery?.reason === "no_recipient") {
      setNote({ tone: "error", text: "Add your WhatsApp number and save first." });
    } else {
      setNote({ tone: "error", text: String(json.message || json.error || "Couldn't send a test. Please try again.") });
      if (json.error === "reconnect") router.refresh();
    }
  };

  return (
    <div>
      {connection.status === "reconnect" && (
        <div className="mb-6 rounded-[12px] border border-purple-line/50 bg-purple-tint p-4">
          <p className="text-[14px] leading-6 text-purple-mark">
            Google stopped letting Loop Launch read your calendar, so your agenda is paused. Connect it again to restart it.
          </p>
          <a href={CONNECT_URL} className={`${PRIMARY_INLINE} mt-3`}>
            <GoogleIcon />
            Reconnect Google Calendar
          </a>
        </div>
      )}

      <form onSubmit={save} className="divide-y divide-hair">
        <Row
          label="Google Calendar"
          value={
            <>
              Connected{connection.googleEmail ? ` as ${connection.googleEmail}` : ""}. Times follow your calendar&apos;s time zone ({zone}).
            </>
          }
          action={
            <button type="button" onClick={onDisconnect} disabled={busy} className={SECONDARY_INLINE}>
              Disconnect
            </button>
          }
        />

        <Row label="When and how">
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cal-hour" className={LABEL}>
                Send it at
              </label>
              <div className="relative">
                <select
                  id="cal-hour"
                  value={sendHour}
                  onChange={(e) => setSendHour(Number(e.target.value))}
                  className={`${FIELD} pr-10 appearance-none cursor-pointer`}
                >
                  {hours.map((h) => (
                    <option key={h} value={h}>
                      {hourLabel(h)}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" aria-hidden="true" />
              </div>
            </div>

            <div>
              <p className={LABEL}>Send it by</p>
              {channels.whatsapp ? (
                <RubberSegment
                  items={[
                    { value: "email", label: "Email" },
                    { value: "whatsapp", label: "WhatsApp" },
                  ]}
                  value={channel}
                  onChange={(v) => setChannel(v === "whatsapp" ? "whatsapp" : "email")}
                  aria-label="Send it by"
                  size="sm"
                  radius={999}
                  trackColor="var(--c-well)"
                  thumbColor="var(--c-thumb)"
                  textColor="var(--c-soft)"
                  activeTextColor="var(--c-ink)"
                />
              ) : (
                <p className="h-10 flex items-center text-[14px] text-soft break-all">Email to {accountEmail}</p>
              )}
            </div>
          </div>

          {channel === "whatsapp" && (
            <div className="mt-4 max-w-sm">
              <label htmlFor="cal-whatsapp" className={LABEL}>
                WhatsApp number
              </label>
              <input
                id="cal-whatsapp"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                className={`${FIELD} pr-3.5`}
              />
            </div>
          )}
          {channel === "email" && channels.whatsapp && (
            <p className="mt-3 text-[13px] leading-relaxed text-muted">Sent to {accountEmail}, the email you log in with.</p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || !changed} className={PRIMARY_INLINE}>
              Save
            </button>
            <button type="button" onClick={sendTest} disabled={busy || connection.status === "reconnect"} className={SECONDARY_INLINE}>
              {testing ? "Reading your calendar…" : "Send a test now"}
            </button>
          </div>

          {note && <p className={`ll-swap mt-4 text-[13px] leading-relaxed ${NOTE_COLOR[note.tone]}`}>{note.text}</p>}
          {preview && (
            <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-hair bg-page p-4 font-mono text-[13px] leading-6 text-body">
              {preview}
            </pre>
          )}
        </Row>
      </form>
    </div>
  );
}
