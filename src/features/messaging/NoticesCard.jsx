import { useEffect, useRef, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../../lib/firebase";
import NoticeItem from "./NoticeItem";
import { logEvent } from "./events";
import { visibleNotices } from "./notices";

////////////////////////////////////////////////////////////////
// The 📌 Notices card on Home (same look and features as the Palouse
// Fellowship app): rich text, buttons, colors, forms/polls, pinned first.
// Members don't have a separate notices page — this card is it.
////////////////////////////////////////////////////////////////

export default function NoticesCard({ user, isAdmin }) {
  const [notices, setNotices] = useState(null);
  const logged = useRef(new Set());

  useEffect(() => onSnapshot(
    collection(db, "notices"),
    (snap) => setNotices(visibleNotices(snap.docs.map((d) => ({ id: d.id, ...d.data() })), { user, isAdmin })),
    (err) => { console.warn("Couldn't load notices", err); setNotices([]); },
  ), [user, isAdmin]);

  // A "read" for each notice the first time it's shown (Admin → Notices → Stats).
  useEffect(() => {
    for (const n of notices || []) {
      if (logged.current.has(n.id)) continue;
      logged.current.add(n.id);
      logEvent("notice_view", { noticeId: n.id, noticeTitle: n.title });
    }
  }, [notices]);

  if (notices === null) {
    return (
      <div style={card} role="status" aria-label="Loading notices" aria-busy="true">
        <div style={cardHeader}><span style={cardIcon}>📌</span><h2 style={cardTitle}>Notices</h2></div>
        {[0, 1].map((row) => (
          <div key={row} style={skeletonNotice}>
            <div style={{ ...skeletonLine, width: "48%" }} />
            <div style={{ ...skeletonLine, width: "92%", marginTop: "12px" }} />
            <div style={{ ...skeletonLine, width: "74%", marginTop: "7px" }} />
          </div>
        ))}
      </div>
    );
  }
  if (!notices.length) return null;
  return (
    <div style={card}>
      <div style={cardHeader}><span style={cardIcon}>📌</span><h2 style={cardTitle}>Notices</h2></div>
      {notices.map((n) => <NoticeItem key={n.id} notice={n} user={user} />)}
    </div>
  );
}

const card = { backgroundColor: "var(--color-fffdf9)", borderRadius: "18px", padding: "24px 24px 20px", border: "1px solid var(--color-eddfc8)", boxShadow: "0 2px 16px rgba(160,100,40,0.07)" };
const skeletonLine = { height: "12px", borderRadius: "999px", background: "var(--color-eddfc8)" };
const skeletonNotice = { background: "var(--color-fffbee)", border: "1px solid var(--color-f0d898)", padding: "14px 16px", borderRadius: "12px", marginBottom: "10px" };
const cardHeader = { display: "flex", alignItems: "center", gap: "10px", marginBottom: "18px", borderBottom: "1px solid var(--color-eddfc8)", paddingBottom: "14px" };
const cardIcon = { fontSize: "20px", lineHeight: 1 };
const cardTitle = { margin: 0, fontSize: "17px", fontWeight: "normal", color: "var(--color-5c3a1e)", fontFamily: "'Georgia', serif", letterSpacing: "0.01em" };
