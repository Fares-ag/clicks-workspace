import React, { useState } from "react";
import { get, put } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  Empty,
  FormModal,
  Input,
  Loaded,
  Notice,
  PageHeader,
  Panel,
  Person,
  Pill,
  Select,
  SummaryCard,
  Tabs,
  cap,
  fmtDay,
  minutesText,
  useLoad,
} from "../components/ui.jsx";
import { LEAVE_NAMES } from "../components/shared.jsx";
import "./Attendance.css";

// Attendance for one day. Technicians are read from their online time in the
// technician app, office staff from the check-in button. Nothing here decides
// an absence by itself: only a day HR marks absent is taken off pay.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SOURCE_NAMES = { hr: "Marked by HR", leave: "Leave", app: "Technician app", check_in: "Check-in button" };
const MARK_NAMES = { present: "Present", late: "Late", absent: "Absent", excused: "Excused" };
const OFF_STATES = ["leave", "holiday", "day_off", "upcoming"];
// The filters, in the order the server lists the day. `always` ones show even at zero.
const FILTERS = [
  { key: "not_seen", label: "Not seen", always: true },
  { key: "absent", label: "Absent" },
  { key: "late", label: "Late", always: true },
  { key: "present", label: "On time", always: true },
  { key: "excused", label: "Excused" },
  { key: "leave", label: "On leave", always: true },
  { key: "holiday", label: "Public holiday" },
  { key: "day_off", label: "Day off" },
  { key: "upcoming", label: "Not yet" },
];

const nameOf = (row) => String(row?.name || "").trim() || "No name";
const isTechnician = (row) => row.kind === "technician";

function addDays(day, count) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
}

function lateText(minutes) {
  return minutes >= 60 ? minutesText(minutes) : `${minutes} min`;
}

/** The pill for a row: what the day looks like for this person. */
function stateOf(row, officeCheckIn) {
  switch (row.state) {
    case "present":
      return { tone: "green", text: row.marked ? "Present" : "On time" };
    case "late":
      return { tone: "amber", text: row.late_by > 0 ? `Late ${lateText(row.late_by)}` : "Late" };
    case "absent":
      return { tone: "red", text: "Absent" };
    case "excused":
      return { tone: "grey", text: "Excused" };
    case "leave":
      return { tone: "blue", text: row.leave_type ? `${LEAVE_NAMES[row.leave_type] || cap(row.leave_type)} leave` : "On leave" };
    case "holiday":
      return { tone: "grey", text: row.holiday || "Public holiday" };
    case "day_off":
      return { tone: "grey", text: "Day off" };
    case "upcoming":
      return { tone: "grey", text: "Not yet" };
    case "not_seen":
      // With office check-in off there is nothing an office person could have done.
      if (!isTechnician(row) && !officeCheckIn) return { tone: "grey", text: "No record" };
      return { tone: "red", text: isTechnician(row) ? "Not online" : "Not checked in" };
    default:
      return { tone: "grey", text: cap(row.state) };
  }
}

function MarkForm({ row, day, onClose, onSaved }) {
  const [mark, setMark] = useState(row.marked && MARK_NAMES[row.state] ? row.state : "");
  const [note, setNote] = useState(row.note || "");
  const save = async () => {
    if (!mark && !note.trim() && !row.marked && !row.note) throw new Error("Pick a mark or write a note");
    await put(`/attendance/${row.employee_id}/${day}`, { mark, note });
    await onSaved();
  };
  return (
    <FormModal title={`${nameOf(row)}, ${fmtDay(day)}`} onClose={onClose} onSubmit={save}>
      <Select
        label="Mark for the day"
        value={mark}
        onChange={setMark}
        span={2}
        options={[
          { value: "", label: row.marked ? "No mark: show what was recorded" : "No mark" },
          ...Object.entries(MARK_NAMES).map(([value, label]) => ({ value, label })),
        ]}
        hint={
          mark === "absent"
            ? "An absent day is taken off the month's pay."
            : "Only a day marked absent is taken off pay."
        }
      />
      <Input label="Note" type="textarea" value={note} onChange={setNote} span={2} maxLength={300} />
      {row.first || row.minutes ? (
        <p className="hr-confirm-text att-wide">
          Recorded: first seen {row.first || "not known"}
          {row.minutes !== null && row.minutes !== undefined ? `, ${minutesText(row.minutes)} in all` : ""}.
        </p>
      ) : null}
    </FormModal>
  );
}

function Summary({ data, filter, isToday }) {
  const rows = data.rows || [];
  const counts = data.counts || {};
  const count = (key) => counts[key] || 0;
  const onShift = rows.length - OFF_STATES.reduce((sum, key) => sum + count(key), 0);

  const lateBy = rows.filter((r) => r.state === "late" && r.late_by > 0).map((r) => r.late_by);
  const lateLine = lateBy.length
    ? `Average ${lateText(Math.round(lateBy.reduce((a, b) => a + b, 0) / lateBy.length))}`
    : count("late")
    ? "Marked by HR"
    : "Nobody late";

  const notSeen = rows.filter((r) => r.state === "not_seen");
  const technicians = notSeen.filter(isTechnician).length;
  const notSeenLines = [
    notSeen.length
      ? `${technicians} ${technicians === 1 ? "technician" : "technicians"} · ${notSeen.length - technicians} office`
      : "Everyone was seen",
    ...(count("absent") ? [`${count("absent")} marked absent`] : []),
  ];

  return (
    <div className="hr-sums" style={{ "--cols": 5 }}>
      <SummaryCard label={isToday ? "On shift today" : "On shift"} value={onShift} lines={["Leave and days off not counted"]} />
      <SummaryCard
        label="On time"
        value={count("present")}
        tone="green"
        lines={["Online or checked in on time"]}
        active={filter === "present"}
      />
      <SummaryCard label="Late" value={count("late")} tone="amber" lines={[lateLine]} active={filter === "late"} />
      <SummaryCard label="Not seen" value={count("not_seen")} tone="red" lines={notSeenLines} active={filter === "not_seen"} />
      <SummaryCard
        label="On leave"
        value={count("leave")}
        tone="blue"
        lines={["From the leave calendar"]}
        active={filter === "leave"}
      />
    </div>
  );
}

function Attendance() {
  const auth = useAuth();
  // Empty means today, as the server reads the country's calendar.
  const [day, setDay] = useState("");
  const [filter, setFilter] = useState("all");
  const [find, setFind] = useState("");
  // The row and the day as they were when "Mark" was pressed.
  const [marking, setMarking] = useState(null);
  const state = useLoad(() => get(`/attendance${day ? `?day=${day}` : ""}`), [day, auth.viewing?.code]);
  const data = state.data;
  const isToday = Boolean(data) && data.day === data.today;
  const shownDay = day || data?.day || "";

  const pick = (value) => {
    if (!value || !data || value > data.today) return;
    setDay(value === data.today ? "" : value);
  };

  return (
    <div className="hr-page">
      <PageHeader
        title="Attendance"
        subtitle={
          <>
            {data
              ? `${isToday ? "Today, " : `${WEEKDAYS[new Date(`${data.day}T12:00:00Z`).getUTCDay()]}, `}${fmtDay(data.day)}${
                  data.holiday ? ` · ${data.holiday}` : ""
                } · technicians`
              : "Technicians"}{" "}
            from their online time in the app, office staff from the check-in button.
            {data && !data.office_check_in ? (
              <span className="hr-sub">Office check-in is switched off, so office staff have no times here.</span>
            ) : null}
          </>
        }
      >
        {data ? (
          <div className="att-day">
            <button
              type="button"
              className="settlement-secondary-btn att-step"
              aria-label="Previous day"
              onClick={() => pick(addDays(shownDay, -1))}
            >
              ‹
            </button>
            <input
              type="date"
              aria-label="Day"
              value={shownDay}
              max={data.today}
              onChange={(e) => pick(e.target.value)}
            />
            <button
              type="button"
              className="settlement-secondary-btn att-step"
              aria-label="Next day"
              disabled={shownDay >= data.today}
              onClick={() => pick(addDays(shownDay, 1))}
            >
              ›
            </button>
            {shownDay !== data.today ? (
              <button type="button" className="settlement-secondary-btn" onClick={() => setDay("")}>
                Today
              </button>
            ) : null}
          </div>
        ) : null}
      </PageHeader>

      {state.error && state.data ? (
        <Notice tone="red">
          {state.error.message}{" "}
          <button type="button" className="hr-link" onClick={state.reload}>
            Try again
          </button>
        </Notice>
      ) : null}

      <Loaded state={state}>
        {(d) => {
          const rows = d.rows || [];
          const counts = d.counts || {};
          const words = find.trim().toLowerCase();
          const shown = rows.filter(
            (r) =>
              (filter === "all" || r.state === filter) &&
              (!words ||
                [r.name, r.team, r.job_title, r.staff_no].some((v) => String(v || "").toLowerCase().includes(words)))
          );
          const tabs = [
            { key: "all", label: "Everyone", count: rows.length, onClick: () => setFilter("all") },
            ...FILTERS.filter((f) => f.always || counts[f.key] || filter === f.key).map((f) => ({
              key: f.key,
              label: f.label,
              count: counts[f.key] || 0,
              hot: f.key === "not_seen" && Boolean(counts[f.key]),
              onClick: () => setFilter(f.key),
            })),
          ];
          return (
            <>
              <Summary data={d} filter={filter} isToday={isToday} />

              <div className="hr-toolbar">
                <Tabs active={filter} tabs={tabs} />
                <div className="hr-filters">
                  <div className="hr-filter">
                    <label htmlFor="att-find">Search</label>
                    <input
                      id="att-find"
                      type="search"
                      value={find}
                      onChange={(e) => setFind(e.target.value)}
                      placeholder="Name, team or staff number"
                    />
                  </div>
                </div>
              </div>

              <Panel pad={false} className={state.loading ? "att-busy" : ""}>
                {shown.length ? (
                  <div className="hr-table-wrap">
                    <table className="hr-table">
                      <thead>
                        <tr>
                          <th>Person</th>
                          <th>Shift</th>
                          <th>First seen</th>
                          <th>Last seen</th>
                          <th>{isToday ? "Time so far" : "Time"}</th>
                          <th>{isToday ? "Today" : "Day"}</th>
                          <th>From</th>
                          {auth.canWrite ? <th aria-label="Mark the day" /> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((row) => {
                          const pill = stateOf(row, d.office_check_in);
                          return (
                            <tr key={row.employee_id} className={pill.tone === "red" ? "hr-row-flag" : ""}>
                              <td>
                                <Person name={nameOf(row)} sub={row.team || row.job_title || ""} size={32} />
                              </td>
                              <td className="hr-num">{row.shift || "—"}</td>
                              <td className="hr-num">{row.first || "—"}</td>
                              <td className="hr-num">{row.online_now ? "Now" : row.last || "—"}</td>
                              <td className="hr-num">{minutesText(row.minutes) || "—"}</td>
                              <td>
                                <Pill tone={pill.tone}>{pill.text}</Pill>
                                {row.note ? <span className="hr-sub att-note">{row.note}</span> : null}
                              </td>
                              <td>
                                {SOURCE_NAMES[row.source] ? (
                                  <span className="hr-from">{SOURCE_NAMES[row.source]}</span>
                                ) : (
                                  <span className="hr-muted">—</span>
                                )}
                              </td>
                              {auth.canWrite ? (
                                <td className="att-action">
                                  <button
                                    type="button"
                                    className="settlement-secondary-btn hr-btn-sm"
                                    onClick={() => setMarking({ row, day: d.day })}
                                  >
                                    {row.marked ? "Change mark" : "Mark"}
                                  </button>
                                </td>
                              ) : null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>
                    {rows.length ? "Nobody matches this filter" : `Nobody was on the staff list on ${fmtDay(d.day)}`}
                  </Empty>
                )}
                <div className="hr-table-foot att-foot">
                  <span>
                    Not seen means no sign of the person, nothing more. Only a day HR marks absent is taken off pay.
                  </span>
                  <span>
                    {shown.length} of {rows.length} {rows.length === 1 ? "person" : "people"}
                  </span>
                </div>
              </Panel>
            </>
          );
        }}
      </Loaded>

      {marking ? (
        <MarkForm
          row={marking.row}
          day={marking.day}
          onClose={() => setMarking(null)}
          onSaved={async () => {
            await state.reload();
            setMarking(null);
          }}
        />
      ) : null}
    </div>
  );
}

export default Attendance;
