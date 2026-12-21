"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileText,
  MessageCircle,
  PencilLine,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import {
  type MentorSubmissionRecord,
  type SubmissionFilterKey,
  type SubmissionOverviewStats,
  computeSubmissionOverview,
  filterSubmissions,
} from "@/lib/mentor-submissions";

function formatDateTime(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SubmissionSkeletonRow() {
  return (
    <div
      aria-hidden="true"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 0",
        borderBottom: "1px solid #f0f1f5",
      }}
    >
      <div style={{ flex: 1, display: "grid", gap: 6 }}>
        <span
          style={{
            height: 13,
            width: "44%",
            borderRadius: 6,
            background:
              "linear-gradient(90deg, #eceff6 25%, #f5f7fb 50%, #eceff6 75%)",
          }}
        />
        <span
          style={{
            height: 11,
            width: "68%",
            borderRadius: 5,
            background:
              "linear-gradient(90deg, #eceff6 25%, #f5f7fb 50%, #eceff6 75%)",
          }}
        />
      </div>
      <span
        style={{
          height: 28,
          width: 84,
          borderRadius: 8,
          background:
            "linear-gradient(90deg, #eceff6 25%, #f5f7fb 50%, #eceff6 75%)",
        }}
      />
    </div>
  );
}

export default function MentorSubmissionsPanel({
  submissions,
  submissionStats,
  loading,
  fetchError,
  retrying,
  onRetry,
  onFeedbackSaved,
}: {
  submissions: MentorSubmissionRecord[];
  submissionStats?: SubmissionOverviewStats;
  loading: boolean;
  fetchError: string | null;
  retrying: boolean;
  onRetry: () => void;
  onFeedbackSaved: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<SubmissionFilterKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
  const [globalNotice, setGlobalNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [notices, setNotices] = useState<
    Record<string, { type: "success" | "error"; text: string }>
  >({});

  const stats = useMemo(
    () => submissionStats ?? computeSubmissionOverview(submissions),
    [submissionStats, submissions]
  );

  const filtered = useMemo(
    () => filterSubmissions(submissions, { filter, query: searchQuery }),
    [submissions, filter, searchQuery]
  );

  function openOrToggleSubmission(s: MentorSubmissionRecord) {
    setExpandedId((prev) => {
      if (prev === s.submission_id) return null;
      setDrafts((d) => {
        if (Object.prototype.hasOwnProperty.call(d, s.submission_id)) return d;
        return { ...d, [s.submission_id]: s.mentor_feedback ?? "" };
      });
      return s.submission_id;
    });
    setNotices((n) => {
      if (!n[s.submission_id]) return n;
      const next = { ...n };
      delete next[s.submission_id];
      return next;
    });
  }

  async function handleSaveFeedback(
    e: React.FormEvent,
    submission: MentorSubmissionRecord
  ) {
    e.preventDefault();
    const id = submission.submission_id;
    if (savingIds[id]) return;

    const trimmed = (drafts[id] ?? "").trim();
    if (!trimmed) {
      setNotices((prev) => ({
        ...prev,
        [id]: {
          type: "error",
          text: "Please write feedback before saving this review.",
        },
      }));
      return;
    }

    if (
      submission.review_status === "reviewed" &&
      (submission.mentor_feedback ?? "").trim() === trimmed
    ) {
      setNotices((prev) => ({
        ...prev,
        [id]: {
          type: "error",
          text: "No changes detected. Edit your feedback text before saving again.",
        },
      }));
      return;
    }

    setSavingIds((prev) => ({ ...prev, [id]: true }));
    setNotices((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

    try {
      const res = await fetch("/api/mentor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "review_submission",
          submissionId: id,
          feedback: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotices((prev) => ({
          ...prev,
          [id]: {
            type: "error",
            text: data?.error || "Could not save submission feedback.",
          },
        }));
        return;
      }

      setEditingIds((prev) => ({ ...prev, [id]: false }));
      setDrafts((prev) => ({ ...prev, [id]: trimmed }));
      const msgText =
        submission.review_status === "reviewed"
          ? `Updated feedback for ${submission.learner_name} (Day ${submission.day}).`
          : `Marked reviewed and saved feedback for ${submission.learner_name} (Day ${submission.day}).`;
      setGlobalNotice({ type: "success", text: msgText });
      setNotices((prev) => ({
        ...prev,
        [id]: {
          type: "success",
          text: msgText,
        },
      }));
      await onFeedbackSaved();
    } catch {
      setNotices((prev) => ({
        ...prev,
        [id]: {
          type: "error",
          text: "Network error while saving feedback. Please try again.",
        },
      }));
    } finally {
      setSavingIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }

  return (
    <section
      id="submissions"
      aria-label="Submission management"
      className="panel"
      style={{ marginTop: 18, marginBottom: 18, minWidth: 0 }}
    >
      <div className="panel-title" style={{ gap: 10, flexWrap: "wrap" }}>
        <div>
          <h3>Submission management</h3>
          <span style={{ display: "block", marginTop: 4 }}>
            Inspect project deliverables and daily task write-ups, then save or
            edit mentor feedback
          </span>
        </div>
        <span style={{ fontSize: 10, fontWeight: 700, color: "#7358e8" }}>
          {filter !== "all" || searchQuery.trim()
            ? `${filtered.length} OF ${submissions.length} SHOWN`
            : `${stats.total} TOTAL`}
        </span>
      </div>

      {/* A. Submission Overview KPIs */}
      {globalNotice && (
        <div
          role={globalNotice.type === "error" ? "alert" : "status"}
          className="notice"
          style={{
            marginTop: 12,
            ...(globalNotice.type === "error"
              ? { background: "#fff0ef", color: "#a54c4c" }
              : {}),
          }}
        >
          {globalNotice.text}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
          gap: 10,
          marginTop: 14,
        }}
      >
        {[
          {
            label: "Total submissions",
            value: stats.total,
            color: "#7358e8",
            bg: "#f7f5ff",
          },
          {
            label: "Pending reviews",
            value: stats.pending,
            color: "#c7781c",
            bg: "#fff8ec",
          },
          {
            label: "Reviewed submissions",
            value: stats.reviewed,
            color: "#2b7e50",
            bg: "#f2fbf6",
          },
          {
            label: "Project submissions",
            value: stats.projects,
            color: "#5f45d6",
            bg: "#f4f1ff",
          },
          {
            label: "Task submissions",
            value: stats.tasks,
            color: "#457cb8",
            bg: "#f1f7ff",
          },
        ].map((card) => (
          <div
            key={card.label}
            style={{
              padding: "11px 13px",
              borderRadius: 13,
              background: card.bg,
              border: "1px solid var(--line)",
              minWidth: 0,
            }}
          >
            <div style={{ fontSize: 10.5, color: "#66748a", fontWeight: 600 }}>
              {card.label}
            </div>
            <div
              style={{
                fontSize: 20,
                fontWeight: 800,
                color: card.color,
                marginTop: 4,
              }}
            >
              {loading ? "…" : card.value}
            </div>
          </div>
        ))}
      </div>

      {/* B. Search + Filter Pills (All / Pending / Reviewed) */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginTop: 14,
        }}
      >
        <div
          style={{
            position: "relative",
            flex: "1 1 240px",
            minWidth: 190,
          }}
        >
          <Search
            size={14}
            color="#929cad"
            style={{ position: "absolute", top: 11, left: 11 }}
          />
          <input
            className="field"
            style={{ paddingLeft: 33, height: 35, fontSize: 11 }}
            placeholder="Search submissions by student, day, title, type, or text..."
            aria-label="Search submissions"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div
          role="group"
          aria-label="Filter submissions"
          style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
        >
          {(
            [
              { key: "all", label: "All", count: stats.total },
              { key: "pending", label: "Pending", count: stats.pending },
              { key: "reviewed", label: "Reviewed", count: stats.reviewed },
            ] as const
          ).map((pill) => {
            const active = filter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(pill.key)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 10px",
                  borderRadius: 99,
                  border: active
                    ? "1px solid #7358e8"
                    : "1px solid var(--line)",
                  background: active ? "#f0edff" : "#fff",
                  color: active ? "#5f45d6" : "#56637a",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <span>{pill.label}</span>
                <span
                  style={{
                    padding: "1px 6px",
                    borderRadius: 99,
                    background: active ? "#e2dbff" : "#f3f5f9",
                    color: active ? "#4f36c5" : "#6c798f",
                    fontSize: 10,
                  }}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Directory Content */}
      {loading ? (
        <div style={{ marginTop: 12 }}>
          <SubmissionSkeletonRow />
          <SubmissionSkeletonRow />
          <SubmissionSkeletonRow />
        </div>
      ) : fetchError && submissions.length === 0 ? (
        <div
          role="alert"
          style={{
            marginTop: 12,
            padding: "12px 14px",
            borderRadius: 12,
            background: "#fff2f0",
            border: "1px solid #f4c6c0",
            color: "#8f3229",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            fontSize: 12,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <AlertCircle size={15} /> Could not load student submissions.
          </span>
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e3a7a0",
              background: "#fff",
              color: "#8f3229",
              fontSize: 11,
              fontWeight: 700,
              cursor: retrying ? "not-allowed" : "pointer",
            }}
          >
            <RefreshCw size={11} />
            {retrying ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : submissions.length === 0 ? (
        <p
          style={{
            margin: "14px 0 0",
            fontSize: 12,
            color: "#78859a",
            lineHeight: 1.6,
          }}
        >
          No student project or practical task submissions have been recorded
          yet. Once learners submit responses, they will appear here for review.
        </p>
      ) : filtered.length === 0 ? (
        <div
          role="status"
          style={{
            marginTop: 12,
            padding: "14px",
            borderRadius: 12,
            background: "#f8f9fc",
            border: "1px solid #e6eaf2",
            display: "grid",
            gap: 8,
          }}
        >
          <p style={{ margin: 0, fontSize: 12, color: "#5d6a80" }}>
            No submissions match{" "}
            {searchQuery.trim()
              ? `"${searchQuery.trim()}"`
              : "the selected filter"}
            {filter !== "all" ? ` under ${filter}` : ""}.
          </p>
          <div>
            <button
              type="button"
              onClick={() => {
                setFilter("all");
                setSearchQuery("");
              }}
              style={{
                padding: "6px 11px",
                borderRadius: 8,
                border: "1px solid #d7dcef",
                background: "#fff",
                color: "#5f45d6",
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Return to All ({submissions.length})
            </button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          {filtered.map((s) => {
            const isExpanded = expandedId === s.submission_id;
            const isReviewed = s.review_status === "reviewed";
            const isEditing =
              !isReviewed || Boolean(editingIds[s.submission_id]);
            const isSaving = Boolean(savingIds[s.submission_id]);
            const notice = notices[s.submission_id];
            const draftValue = drafts[s.submission_id] ?? s.mentor_feedback ?? "";

            return (
              <div
                key={s.submission_id}
                data-submission-id={s.submission_id}
                style={{
                  borderBottom: "1px solid #f0f1f5",
                  padding: "10px 0",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 6,
                      }}
                    >
                      <b style={{ fontSize: 12.5, color: "#1f2b42" }}>
                        {s.learner_name}
                      </b>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 10,
                          fontWeight: 700,
                          background: s.is_project ? "#f0edff" : "#edf6ff",
                          color: s.is_project ? "#5f45d6" : "#3a71b0",
                        }}
                      >
                        {s.is_project ? "Project" : "Practical task"}
                      </span>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 10,
                          fontWeight: 700,
                          background: isReviewed ? "#eaf8f0" : "#fff4e5",
                          color: isReviewed ? "#2b7e50" : "#b7701d",
                        }}
                      >
                        {isReviewed ? "Reviewed ✓" : "Pending review"}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: 11,
                        color: "#6b788e",
                        marginTop: 4,
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <span>
                        <FileText
                          size={11}
                          style={{ verticalAlign: "-1px", marginRight: 3 }}
                        />
                        Day {s.day}: {s.title}
                      </span>
                      <span>
                        <Clock3
                          size={11}
                          style={{ verticalAlign: "-1px", marginRight: 3 }}
                        />
                        Submitted {formatDateTime(s.updated_at)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openOrToggleSubmission(s)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "7px 11px",
                      borderRadius: 9,
                      border: "1px solid var(--line)",
                      background: isExpanded ? "#f1edff" : "#fff",
                      color: isExpanded ? "#5f45d6" : "#3e4b63",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp size={13} /> Hide
                      </>
                    ) : isReviewed ? (
                      <>
                        <ChevronDown size={13} /> View / Edit feedback
                      </>
                    ) : (
                      <>
                        <ChevronDown size={13} /> Review submission
                      </>
                    )}
                  </button>
                </div>

                {/* C. Original Submission Details + D. Add/Edit Mentor Feedback */}
                {isExpanded && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "14px 15px",
                      borderRadius: 14,
                      background: "#f8f9fd",
                      border: "1px solid #e3e8f3",
                      display: "grid",
                      gap: 12,
                    }}
                  >
                    <div>
                      <div
                        className="eyebrow"
                        style={{ color: "#5f45d6", marginBottom: 5 }}
                      >
                        ORIGINAL STUDENT SUBMISSION ({s.learner_email})
                      </div>
                      <div
                        style={{
                          padding: "10px 12px",
                          borderRadius: 10,
                          background: "#fff",
                          border: "1px solid #e6ebf4",
                          fontSize: 12,
                          lineHeight: 1.65,
                          color: "#2b384e",
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      >
                        {s.task_response}
                      </div>
                    </div>

                    {isReviewed && s.mentor_feedback && !isEditing ? (
                      <div
                        style={{
                          padding: "11px 13px",
                          borderRadius: 11,
                          background: "#eef8f2",
                          border: "1px solid #cbe9d6",
                          display: "grid",
                          gap: 6,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: "#246644",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                            }}
                          >
                            <MessageCircle size={12} /> Saved mentor feedback
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDrafts((prev) => ({
                                ...prev,
                                [s.submission_id]: s.mentor_feedback ?? "",
                              }));
                              setEditingIds((prev) => ({
                                ...prev,
                                [s.submission_id]: true,
                              }));
                            }}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "4px 9px",
                              borderRadius: 8,
                              border: "1px solid #b5ddc5",
                              background: "#fff",
                              color: "#246644",
                              fontSize: 10.5,
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            <PencilLine size={11} /> Edit feedback
                          </button>
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            lineHeight: 1.6,
                            color: "#214e36",
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {s.mentor_feedback}
                        </div>
                        <div style={{ fontSize: 10, color: "#4d785f" }}>
                          Reviewed by {s.reviewed_by || "Mentor"}
                          {s.reviewed_at
                            ? ` · ${formatDateTime(s.reviewed_at)}`
                            : ""}
                        </div>
                      </div>
                    ) : (
                      <form
                        onSubmit={(e) => handleSaveFeedback(e, s)}
                        style={{ display: "grid", gap: 8 }}
                      >
                        <label
                          htmlFor={`submission-feedback-${s.submission_id}`}
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: "#3f4c63",
                          }}
                        >
                          {isReviewed
                            ? "Edit mentor feedback"
                            : "Add mentor feedback & mark reviewed"}
                        </label>
                        <textarea
                          id={`submission-feedback-${s.submission_id}`}
                          className="task-area"
                          rows={3}
                          maxLength={2000}
                          value={draftValue}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [s.submission_id]: e.target.value,
                            }))
                          }
                          placeholder="Write specific, constructive feedback on this student's submission..."
                          style={{ background: "#fff", fontSize: 12 }}
                        />
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <span style={{ fontSize: 10, color: "#78859a" }}>
                            {draftValue.trim().length} / 2000 characters
                          </span>
                          <div style={{ display: "flex", gap: 8 }}>
                            {isReviewed && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingIds((prev) => ({
                                    ...prev,
                                    [s.submission_id]: false,
                                  }))
                                }
                                style={{
                                  padding: "8px 12px",
                                  borderRadius: 10,
                                  border: "1px solid var(--line)",
                                  background: "#fff",
                                  color: "#55637a",
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                Cancel
                              </button>
                            )}
                            <button
                              type="submit"
                              className="primary-btn"
                              disabled={isSaving}
                              style={{ opacity: isSaving ? 0.65 : 1 }}
                            >
                              {isReviewed ? (
                                <Check size={13} />
                              ) : (
                                <Send size={13} />
                              )}
                              {isSaving
                                ? "Saving..."
                                : isReviewed
                                ? "Update feedback"
                                : "Save feedback & mark reviewed"}
                            </button>
                          </div>
                        </div>
                      </form>
                    )}

                    {notice && (
                      <div
                        role={notice.type === "error" ? "alert" : "status"}
                        className="notice"
                        style={{
                          marginTop: 0,
                          ...(notice.type === "error"
                            ? { background: "#fff0ef", color: "#a54c4c" }
                            : {}),
                        }}
                      >
                        {notice.text}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
