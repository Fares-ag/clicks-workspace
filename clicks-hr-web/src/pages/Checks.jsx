import React, { useState } from "react";
import { Link } from "react-router-dom";
import { get } from "../api.js";
import { useAuth } from "../auth.jsx";
import { CheckList } from "../components/checks.jsx";
import { StatusPill } from "../components/shared.jsx";
import { Empty, Loaded, PageHeader, Panel, Person, Tabs, num, useLoad } from "../components/ui.jsx";

// Needs a look: where a staff file and the documents on it do not agree,
// and the days the documents set (end of probation, contract ends, the last
// day a visa allows, a passport running out before the QID). Everything is
// worked out by the server from what was read off each document's scan.

const VIEWS = [
  { key: "open", label: "To look at", empty: "Every staff file agrees with its documents." },
  { key: "coming", label: "Coming up", empty: "Nothing is coming up in the next weeks." },
  { key: "seen", label: "Looked at", empty: "Nothing has been looked at and left as it is." },
];
const partOf = (person, view) => (view === "open" ? person.open : view === "coming" ? person.deadlines : person.seen);

function Checks() {
  const auth = useAuth();
  const state = useLoad(() => get("/checks"), [auth.viewing?.code]);
  const [view, setView] = useState("open");
  return (
    <div className="hr-page">
      <PageHeader
        title="Needs a look"
        subtitle="Where a staff file and its documents do not agree, and the days the documents set. Each one is worked out from the scans HR has read."
      />
      <Loaded state={state}>
        {({ people, counts }) => {
          const seen = people.reduce((sum, p) => sum + p.seen.length, 0);
          const shown = people.filter((p) => partOf(p, view).length);
          const current = VIEWS.find((v) => v.key === view);
          return (
            <>
              <Tabs
                active={view}
                tabs={VIEWS.map((v) => ({
                  key: v.key,
                  label: v.label,
                  count: v.key === "open" ? counts.open : v.key === "coming" ? counts.deadlines : seen,
                  hot: v.key === "open" && counts.open > 0,
                  onClick: () => setView(v.key),
                }))}
              />
              {shown.length ? (
                <div className="hr-stack">
                  {shown.map((person) => (
                    <Panel
                      key={person.id}
                      className="hr-check-person"
                      title={
                        <Link to={`/staff/${person.id}`} className="hr-home-person">
                          <Person name={person.name} sub={[person.job_title, person.staff_no].filter(Boolean).join(" · ")} size={32} />
                        </Link>
                      }
                      action={<StatusPill row={person} />}
                    >
                      <CheckList employeeId={person.id} checks={person} only={view} onChange={() => state.reload()} />
                    </Panel>
                  ))}
                  {view === "open" ? (
                    <p className="hr-hint" style={{ margin: 0 }}>
                      {num(counts.people)} {counts.people === 1 ? "person" : "people"} with {num(counts.open)}{" "}
                      {counts.open === 1 ? "difference" : "differences"}. A difference that is right as it is (a name spelled two ways, say) can be
                      marked as looked at: it stays away until what the documents or the file say changes.
                    </p>
                  ) : null}
                </div>
              ) : (
                <Panel>
                  <Empty>{current.empty}</Empty>
                </Panel>
              )}
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

export default Checks;
