"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock3,
  Laptop,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

type TrustedDeviceItem = {
  id: string;
  slot_number: number;
  device_label: string;
  status: "active" | "revoked";
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  active_session_count: number;
};

type SecurityEventItem = {
  id: string;
  event_type: string;
  severity: string;
  device_label: string | null;
  details: Record<string, unknown>;
  acknowledged_at: string | null;
  acknowledged_by_email: string | null;
  acknowledged_by_name: string | null;
  created_at: string;
};

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatEventLabel(eventType: string): string {
  switch (eventType) {
    case "device_revoked_by_operator":
      return "Device revoked by mentor";
    case "device_revoked_by_user":
      return "Device revoked by user";
    case "device_enrolled_initial":
      return "Device enrolled";
    case "device_verified":
      return "Device verified";
    case "device_replaced":
      return "Device replaced";
    default:
      return eventType.replace(/_/g, " ");
  }
}

export default function MentorDevicesPanel({
  learnerEmail,
  learnerName,
}: {
  learnerEmail: string;
  learnerName: string;
}) {
  const [devices, setDevices] = useState<TrustedDeviceItem[]>([]);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [legacySessionCount, setLegacySessionCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const revokingRef = useRef(false);

  const loadDevices = useCallback(
    async (isRefresh = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const res = await fetch(
          `/api/mentor/devices?learnerEmail=${encodeURIComponent(learnerEmail)}`,
          { cache: "no-store", signal: controller.signal }
        );
        const data = await res.json().catch(() => ({}));
        if (!mountedRef.current || controller.signal.aborted) return;
        if (!res.ok) {
          setLoadError(data?.error || "Could not load registered devices.");
          return;
        }
        setDevices(Array.isArray(data.devices) ? data.devices : []);
        setEvents(Array.isArray(data.events) ? data.events : []);
        setLegacySessionCount(
          typeof data.legacySessionCount === "number"
            ? data.legacySessionCount
            : 0
        );
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setLoadError("Network error while loading registered devices.");
      } finally {
        if (mountedRef.current && abortRef.current === controller) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [learnerEmail]
  );

  useEffect(() => {
    mountedRef.current = true;
    loadDevices(false);
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, [loadDevices]);

  async function confirmRevoke(device: TrustedDeviceItem) {
    if (revokingRef.current) return;
    setActionError(null);
    setActionSuccess(null);
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setActionError("Please enter a short reason (at least 3 characters).");
      return;
    }

    revokingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch("/api/mentor/devices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "revoke",
          deviceId: device.id,
          learnerEmail,
          reason: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (!res.ok) {
        setActionError(data?.error || "Could not revoke this device.");
        if (res.status === 409) {
          await loadDevices(true);
        }
        return;
      }

      const sessionsInvalidated =
        typeof data.sessionsRevoked === "number" ? data.sessionsRevoked : 0;
      setActionSuccess(
        `Slot ${device.slot_number} (${device.device_label}) revoked for ${learnerName}. ${sessionsInvalidated} active session${
          sessionsInvalidated === 1 ? "" : "s"
        } signed out.`
      );
      setRevokingId(null);
      setReason("");
      await loadDevices(true);
    } catch {
      if (mountedRef.current) {
        setActionError(
          "Network error while revoking device. Please try again."
        );
      }
    } finally {
      revokingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }

  const activeDevices = devices.filter((d) => d.status === "active");
  const revokedDevices = devices.filter((d) => d.status === "revoked");

  return (
    <div
      style={{
        display: "grid",
        gap: 8,
        paddingTop: 10,
        borderTop: "1px solid #e3e8f3",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div
          className="eyebrow"
          style={{
            color: "#3f5378",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            marginBottom: 0,
          }}
        >
          <Laptop size={12} />
          REGISTERED DEVICES ({activeDevices.length}/2 ACTIVE)
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {legacySessionCount > 0 && (
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 99,
                fontSize: 9.5,
                fontWeight: 700,
                background: "#eef2ff",
                color: "#435585",
              }}
              title="Existing sessions created before device tracking remain active and are not affected when a registered device is revoked."
            >
              {legacySessionCount} legacy session
              {legacySessionCount === 1 ? "" : "s"}
            </span>
          )}
          <button
            type="button"
            onClick={() => loadDevices(true)}
            disabled={loading || refreshing}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 8px",
              borderRadius: 8,
              border: "1px solid #dce2f0",
              background: "#fff",
              color: "#4b5870",
              fontSize: 10,
              fontWeight: 700,
              cursor: loading || refreshing ? "not-allowed" : "pointer",
            }}
          >
            <RefreshCw size={11} />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {actionSuccess && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 10px",
            borderRadius: 9,
            background: "#eaf8f0",
            color: "#246644",
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          <Check size={13} />
          <span>{actionSuccess}</span>
        </div>
      )}

      {loadError && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 10px",
            borderRadius: 9,
            background: "#fff0ef",
            color: "#a54c4c",
            fontSize: 11,
          }}
        >
          <AlertCircle size={13} />
          <span>{loadError}</span>
        </div>
      )}

      {loading ? (
        <p style={{ margin: 0, fontSize: 11, color: "#77849a" }}>
          Loading registered devices...
        </p>
      ) : activeDevices.length === 0 ? (
        <p style={{ margin: 0, fontSize: 11, color: "#77849a" }}>
          No active trusted devices registered yet. Devices are enrolled
          automatically when the student signs in.
        </p>
      ) : (
        <div style={{ display: "grid", gap: 7 }}>
          {activeDevices.map((d) => {
            const isConfirming = revokingId === d.id;
            return (
              <div
                key={d.id}
                style={{
                  padding: "10px 11px",
                  borderRadius: 10,
                  background: "#fff",
                  border: isConfirming
                    ? "1px solid #e7b5b5"
                    : "1px solid #e9edf5",
                  display: "grid",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                        fontSize: 11.5,
                      }}
                    >
                      <b style={{ color: "#27334a" }}>{d.device_label}</b>
                      <span
                        style={{
                          padding: "2px 7px",
                          borderRadius: 99,
                          fontSize: 9.5,
                          fontWeight: 700,
                          background: "#f0edff",
                          color: "#5f45d6",
                        }}
                      >
                        Slot {d.slot_number}
                      </span>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "2px 7px",
                          borderRadius: 99,
                          fontSize: 9.5,
                          fontWeight: 700,
                          background: "#eaf8f0",
                          color: "#2b7e50",
                        }}
                      >
                        <ShieldCheck size={10} /> Active
                      </span>
                    </div>
                    <div
                      style={{
                        color: "#77849a",
                        fontSize: 10,
                        marginTop: 3,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span>Registered {formatDateTime(d.created_at)}</span>
                      <span>
                        <Clock3
                          size={10}
                          style={{ verticalAlign: "-1px", marginRight: 2 }}
                        />
                        Last seen {formatDateTime(d.last_seen_at)}
                      </span>
                      <span>
                        {d.active_session_count} active session
                        {d.active_session_count === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>

                  {!isConfirming && (
                    <button
                      type="button"
                      onClick={() => {
                        setRevokingId(d.id);
                        setReason("");
                        setActionError(null);
                        setActionSuccess(null);
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "5px 9px",
                        borderRadius: 8,
                        border: "1px solid #f0c9c9",
                        background: "#fff5f5",
                        color: "#a54c4c",
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Trash2 size={11} /> Revoke
                    </button>
                  )}
                </div>

                {isConfirming && (
                  <div
                    style={{
                      padding: "9px 10px",
                      borderRadius: 9,
                      background: "#fff8f8",
                      border: "1px solid #f2dada",
                      display: "grid",
                      gap: 7,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10.5,
                        color: "#7b3939",
                        lineHeight: 1.45,
                      }}
                    >
                      Revoking <b>Slot {d.slot_number}</b> signs out only this
                      device immediately and frees the slot for a replacement.
                      The student&apos;s other device remains active.
                    </div>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={500}
                      placeholder="Reason (e.g. Student switched laptops)"
                      disabled={submitting}
                      style={{
                        width: "100%",
                        padding: "7px 9px",
                        borderRadius: 8,
                        border: "1px solid #e2c9c9",
                        background: "#fff",
                        fontSize: 11,
                        color: "#27334a",
                        boxSizing: "border-box",
                      }}
                    />
                    {actionError && (
                      <div style={{ fontSize: 10.5, color: "#a54c4c" }}>
                        {actionError}
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => confirmRevoke(d)}
                        disabled={submitting}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "6px 10px",
                          borderRadius: 8,
                          border: 0,
                          background: "#b54040",
                          color: "#fff",
                          fontSize: 10.5,
                          fontWeight: 700,
                          cursor: submitting ? "not-allowed" : "pointer",
                        }}
                      >
                        <ShieldAlert size={11} />
                        {submitting ? "Revoking..." : "Confirm revoke"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRevokingId(null);
                          setReason("");
                          setActionError(null);
                        }}
                        disabled={submitting}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "6px 10px",
                          borderRadius: 8,
                          border: "1px solid #dce2f0",
                          background: "#fff",
                          color: "#4b5870",
                          fontSize: 10.5,
                          fontWeight: 700,
                          cursor: submitting ? "not-allowed" : "pointer",
                        }}
                      >
                        <X size={11} /> Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && revokedDevices.length > 0 && (
        <div style={{ display: "grid", gap: 5, marginTop: 2 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#6c7a93" }}>
            Previously revoked ({revokedDevices.length})
          </div>
          {revokedDevices.slice(0, 5).map((d) => (
            <div
              key={d.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                padding: "7px 10px",
                borderRadius: 9,
                background: "#f4f6fa",
                border: "1px solid #e6eaf2",
                fontSize: 10.5,
                color: "#606e85",
              }}
            >
              <span>
                <b>{d.device_label}</b> · Slot {d.slot_number}
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <span>Revoked {formatDateTime(d.revoked_at)}</span>
                <span
                  style={{
                    padding: "2px 6px",
                    borderRadius: 99,
                    fontSize: 9,
                    fontWeight: 700,
                    background: "#eceff5",
                    color: "#606e85",
                  }}
                >
                  Revoked
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      {!loading && events.length > 0 && (
        <div style={{ display: "grid", gap: 5, marginTop: 4 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#6c7a93" }}>
            Recent security events ({events.length})
          </div>
          {events.slice(0, 6).map((ev) => {
            const detailReason =
              typeof ev.details?.reason === "string" ? ev.details.reason : null;
            const actorEmail =
              typeof ev.details?.revoked_by_email === "string"
                ? ev.details.revoked_by_email
                : null;
            const acknowledgedBy = ev.acknowledged_at
              ? ev.acknowledged_by_email || "Recorded"
              : null;
            const sessionsRevoked =
              typeof ev.details?.sessions_revoked === "number"
                ? ev.details.sessions_revoked
                : null;
            const metaParts: string[] = [];
            if (actorEmail) metaParts.push(`By ${actorEmail}`);
            if (detailReason) metaParts.push(`Reason: ${detailReason}`);
            if (sessionsRevoked !== null) {
              metaParts.push(
                `${sessionsRevoked} session${
                  sessionsRevoked === 1 ? "" : "s"
                } invalidated`
              );
            }
            if (acknowledgedBy) {
              metaParts.push(`Acknowledged by ${acknowledgedBy}`);
            }
            return (
              <div
                key={ev.id}
                style={{
                  padding: "7px 10px",
                  borderRadius: 9,
                  background: "#fff",
                  border: "1px solid #e9edf5",
                  fontSize: 10.5,
                  color: "#4b5870",
                  display: "grid",
                  gap: 2,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    flexWrap: "wrap",
                  }}
                >
                  <b style={{ color: "#27334a" }}>
                    {formatEventLabel(ev.event_type)}
                    {ev.device_label ? ` · ${ev.device_label}` : ""}
                  </b>
                  <span style={{ fontSize: 9.5, color: "#77849a" }}>
                    {formatDateTime(ev.created_at)}
                  </span>
                </div>
                {metaParts.length > 0 && (
                  <div style={{ fontSize: 10, color: "#65738b" }}>
                    {metaParts.join(" · ")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
