/**
 * lucky.jsx — Sellvam "Lucky Draw"
 * -------------------------------------------------------------
 * Setup:   npm i gsap
 * Usage:   <Route path="/luck" element={<Lucky />} />
 *
 * Members come from the Sellvam API. Put these in .env (project root,
 * then restart npm start):
 *
 *   REACT_APP_SELLVAM_LOGIN_URL=https://coreapi.sellvam.com/auth/login
 *   REACT_APP_SELLVAM_USERS_URL=https://coreapi.sellvam.com/user-profiles/
 *   REACT_APP_SELLVAM_USERNAME=your_username
 *   REACT_APP_SELLVAM_PASSWORD=your_password
 *
 * The page logs in (POST), takes the token, then loads members (GET).
 * You can also override any of it with props: loginUrl, loginBody, apiUrl,
 * fetchOptions, or pass your own list with users={[...]}.
 *
 * If your member fields are named differently, pass mapUser:
 *   mapUser={(u) => ({ id: u.uid, name: u.profile.name, contact: u.mobileNo })}
 *
 * Rules: every person is counted once (duplicates by id are removed)
 * and a person who has already won can never win again.
 * The logo is embedded at the bottom of this file, so this is the only file you need.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";

/* ---------- API settings (read from .env, can be overridden with props) ---------- */
const ENV = {
  loginUrl: process.env.REACT_APP_SELLVAM_LOGIN_URL,
  apiUrl: process.env.REACT_APP_SELLVAM_USERS_URL,
  loginBody: {
    username: process.env.REACT_APP_SELLVAM_USERNAME,
    password: process.env.REACT_APP_SELLVAM_PASSWORD,
  },
};

/* ---------- helpers ---------- */
const defaultMap = (u) => ({
  id: u.id ?? u._id ?? u.userId ?? u.user_id ?? u.phone ?? u.mobile ?? u.email,
  name: u.name ?? u.fullName ?? u.full_name ?? u.username ?? u.displayName ?? "Member",
  contact: u.phone ?? u.mobile ?? u.email ?? "",
});

const normalise = (list, mapUser) => {
  const seen = new Set();
  const out = [];
  (Array.isArray(list) ? list : []).forEach((raw) => {
    const u = mapUser(raw);
    if (u?.id === undefined || u.id === null || u.id === "") return;
    const key = String(u.id);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: key, name: String(u.name || "Member"), contact: String(u.contact || "") });
  });
  return out;
};

const maskContact = (c) => {
  if (!c) return "";
  if (c.includes("@")) {
    const [a, d] = c.split("@");
    return `${a.slice(0, 2)}•••@${d}`;
  }
  const digits = c.replace(/\D/g, "");
  return digits.length > 4 ? `••••••${digits.slice(-4)}` : c;
};

// cryptographically strong random integer in [0, n)
const randInt = (n) => {
  if (n <= 1) return 0;
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / n) * n;
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % n;
};

/* ---------- component ---------- */
export default function LuckyDraw({
  users,
  apiUrl = ENV.apiUrl,
  fetchOptions,
  loginUrl = ENV.loginUrl,
  loginBody = ENV.loginBody,
  mapUser = defaultMap,
  logoSrc = LOGO,
}) {
  const rootRef = useRef(null);
  const curtainL = useRef(null);
  const curtainR = useRef(null);
  const logoRef = useRef(null);
  const giftRef = useRef(null);
  const titleRef = useRef(null);
  const memberRef = useRef(null);
  const panelRef = useRef(null);
  const winnersRef = useRef(null);
  const listRef = useRef(null);
  const nameRef = useRef(null);
  const flashRef = useRef(null);
  const confettiRef = useRef(null);
  const introRef = useRef({ done: false });

  const [fetched, setFetched] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [winners, setWinners] = useState([]);
  const [phase, setPhase] = useState("idle"); // idle | drawing | done
  const [prize, setPrize] = useState("");
  const [status, setStatus] = useState("");

  /* log in (optional) then load users from the API */
  useEffect(() => {
    if (!apiUrl) return;
    let cancelled = false;
    const run = async () => {
      try {
        const headers = { ...(fetchOptions?.headers || {}) };
        if (loginUrl) {
          const lr = await fetch(loginUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(loginBody),
          });
          if (!lr.ok) throw new Error(`Login failed, HTTP ${lr.status}`);
          const ld = await lr.json();
          const token = ld.access_token ?? ld.accessToken ?? ld.token ?? ld.data?.access_token ?? ld.data?.token;
          if (!token) throw new Error("No token found in the login response");
          headers.Authorization = `Bearer ${token}`;
        }
        const r = await fetch(apiUrl, { ...fetchOptions, headers });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        if (!cancelled) setFetched(Array.isArray(data) ? data : data.users ?? data.data ?? data.results ?? []);
      } catch (e) {
        if (!cancelled) setLoadError(`Could not load members (${e.message}).`);
      }
    };
    run();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl]);

  const allUsers = useMemo(
    () => normalise(users ?? fetched ?? [], mapUser),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users, fetched]
  );
  const wonIds = useMemo(() => new Set(winners.map((w) => w.user.id)), [winners]);
  const pool = useMemo(() => allUsers.filter((u) => !wonIds.has(u.id)), [allUsers, wonIds]);
  const poolRef = useRef(pool);
  poolRef.current = pool;

  /* fonts */
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Lilita+One&family=Nunito:wght@600;700;800&display=swap";
    document.head.appendChild(link);
    return () => { document.head.removeChild(link); };
  }, []);

  /* ---------- intro: curtains open, logo drops, bulbs light up ---------- */
  useLayoutEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const ctx = gsap.context(() => {
      const letters = gsap.utils.toArray(".lk-l");
      gsap.set([logoRef.current, giftRef.current, memberRef.current, panelRef.current, winnersRef.current, ...letters], { autoAlpha: 0 });
      gsap.set(curtainL.current, { transformOrigin: "0% 50%" });
      gsap.set(curtainR.current, { transformOrigin: "100% 50%" });

      const tl = gsap.timeline({ delay: 0.6, onComplete: () => { introRef.current.done = true; } });
      tl.to([curtainL.current, curtainR.current], { scaleX: 0.27, duration: 2.4, ease: "power3.inOut" }, 0)
        .fromTo(logoRef.current, { y: -140, autoAlpha: 0, rotate: -5 }, { y: 0, autoAlpha: 1, rotate: 0, duration: 1.1, ease: "bounce.out" }, 1.1)
        .fromTo(giftRef.current, { y: -50, scale: 0.3, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.7, ease: "back.out(2)" }, 1.7)
        .fromTo(letters, { scale: 0, autoAlpha: 0, rotation: -14, y: 30 }, { scale: 1, autoAlpha: 1, rotation: 0, y: 0, duration: 0.55, ease: "back.out(2.4)", stagger: 0.08 }, 1.9)
        .fromTo(memberRef.current, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: "power2.out" }, 2.9)
        .fromTo(panelRef.current, { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.7, ease: "power3.out" }, 3.1)
        .fromTo(winnersRef.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6 }, 3.5);

      if (reduce) {
        tl.progress(1);
      } else {
        // marquee bulbs twinkle, gift floats
        gsap.to(letters, { filter: "brightness(1.35)", duration: 0.7, repeat: -1, yoyo: true, ease: "sine.inOut", stagger: { each: 0.12, repeat: -1, yoyo: true } });
        gsap.to(giftRef.current, { y: -7, duration: 1.3, repeat: -1, yoyo: true, ease: "sine.inOut", delay: 3 });
      }
    }, rootRef);
    return () => ctx.revert();
  }, []);

  /* newest winner slides into the list */
  useLayoutEffect(() => {
    const first = listRef.current?.firstElementChild;
    if (first && winners.length) {
      gsap.fromTo(first, { x: -40, autoAlpha: 0, scale: 0.92 }, { x: 0, autoAlpha: 1, scale: 1, duration: 0.6, ease: "back.out(1.8)" });
    }
  }, [winners.length]);

  /* ---------- confetti & coupons ---------- */
  const burst = useCallback(() => {
    const layer = confettiRef.current;
    if (!layer) return;
    const colors = ["#ffc21a", "#fff4d6", "#ff4b4b", "#2fbf5b", "#ffffff", "#ffd966"];
    const W = window.innerWidth;
    const H = window.innerHeight;
    const pieces = [];
    for (let i = 0; i < 110; i++) {
      const el = document.createElement("i");
      const ticket = i % 9 === 0;
      el.className = ticket ? "lk-conf lk-ticket" : "lk-conf";
      if (ticket) el.textContent = "COUPON";
      else {
        el.style.background = colors[i % colors.length];
        el.style.width = `${6 + Math.random() * 8}px`;
        el.style.height = `${10 + Math.random() * 12}px`;
      }
      layer.appendChild(el);
      pieces.push(el);
    }
    gsap.fromTo(
      pieces,
      { x: () => W / 2 + (Math.random() - 0.5) * 120, y: H * 0.42, rotation: () => Math.random() * 360, scale: 0, autoAlpha: 1 },
      {
        x: () => Math.random() * W,
        y: () => H * (0.55 + Math.random() * 0.5),
        rotation: () => `+=${360 + Math.random() * 540}`,
        scale: () => 0.8 + Math.random() * 0.7,
        duration: () => 2.4 + Math.random() * 1.6,
        ease: "power2.out",
        stagger: 0.004,
        onComplete: () => pieces.forEach((p) => p.remove()),
      }
    );
    gsap.to(pieces, { autoAlpha: 0, delay: 2.6, duration: 1.2, stagger: 0.004, overwrite: false });
  }, []);

  /* ---------- the draw ---------- */
  const draw = useCallback(() => {
    const snapshot = poolRef.current;
    if (phase === "drawing" || snapshot.length === 0 || !introRef.current.done) return;

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const winner = snapshot[randInt(snapshot.length)];
    const steps = reduce ? 1 : 60;

    // build the reel: random names that always ends on the winner
    const seq = [];
    for (let i = 0; i < steps - 1; i++) {
      let pick;
      do { pick = snapshot[randInt(snapshot.length)]; } while (snapshot.length > 1 && seq.length && pick.id === seq[seq.length - 1].id);
      seq.push(pick);
    }
    if (snapshot.length > 1 && seq.length && seq[seq.length - 1].id === winner.id) seq.pop();
    seq.push(winner);

    setPhase("drawing");
    setStatus("Drawing…");
    const nameEl = nameRef.current;
    const subEl = nameEl.nextElementSibling;
    panelRef.current.classList.remove("lk-won");
    gsap.set(nameEl, { scale: 1, color: "#fff4d6" });

    const proxy = { v: 0 };
    let last = -1;
    gsap.to(proxy, {
      v: seq.length - 1,
      duration: reduce ? 0.2 : 6,
      ease: "power3.out",
      onUpdate: () => {
        const i = Math.round(proxy.v);
        if (i === last) return;
        last = i;
        nameEl.textContent = seq[i].name;
        subEl.textContent = "";
        if (!reduce) gsap.fromTo(nameEl, { y: -16, opacity: 0.5 }, { y: 0, opacity: 1, duration: 0.09, overwrite: true });
      },
      onComplete: () => {
        nameEl.textContent = winner.name;
        subEl.textContent = maskContact(winner.contact);
        panelRef.current.classList.add("lk-won");
        gsap.fromTo(flashRef.current, { opacity: 0.85 }, { opacity: 0, duration: 0.9, ease: "power2.out" });
        gsap.fromTo(nameEl, { scale: 1.35, y: 0, opacity: 1, color: "#ffffff" }, { scale: 1, color: "#ffd34d", duration: 1.1, ease: "elastic.out(1, 0.45)" });
        burst();
        setWinners((w) => [{ user: winner, prize: prize.trim(), n: w.length + 1 }, ...w]);
        setPhase("done");
        setStatus(`Winner: ${winner.name}`);
      },
    });
  }, [phase, prize, burst]);

  const reset = () => {
    if (phase === "drawing") return;
    if (winners.length && !window.confirm("Clear all winners and start over? Everyone goes back into the draw.")) return;
    setWinners([]);
    setPhase("idle");
    setStatus("");
    panelRef.current.classList.remove("lk-won");
    nameRef.current.textContent = "Ready?";
    nameRef.current.nextElementSibling.textContent = "";
    gsap.set(nameRef.current, { color: "#fff4d6", scale: 1 });
  };

  const noPool = pool.length === 0 && allUsers.length > 0;
  const buttonLabel =
    phase === "drawing" ? "Drawing…"
    : allUsers.length === 0 ? "No members loaded"
    : noPool ? "Everyone has been drawn"
    : winners.length ? "Draw next winner"
    : "Draw winner";

  return (
    <div className="lk-root" ref={rootRef}>
      <style>{CSS}</style>

      <div className="lk-stage">
        <header className="lk-logo-wrap">
          <div className="lk-logo" ref={logoRef}>
            <img src={logoSrc} alt="Sellvam — enlarge the place of your tent" />
          </div>
        </header>

        <main className="lk-main">
          <svg ref={giftRef} className="lk-gift" viewBox="0 0 120 90" aria-hidden="true">
            <path d="M60 30 C 40 2, 8 8, 26 30 Z" fill="none" stroke="#ffc21a" strokeWidth="6" strokeLinejoin="round" />
            <path d="M60 30 C 80 2, 112 8, 94 30 Z" fill="none" stroke="#ffc21a" strokeWidth="6" strokeLinejoin="round" />
            <rect x="14" y="30" width="92" height="20" rx="2" fill="#ffc21a" />
            <rect x="20" y="50" width="80" height="38" fill="#ffc21a" />
            <rect x="54" y="30" width="12" height="58" fill="#c47f00" opacity=".55" />
          </svg>

          <h1 className="lk-title" ref={titleRef} aria-label="Lucky Draw">
            <span className="lk-row" aria-hidden="true">{"LUCKY".split("").map((c, i) => <span className="lk-l" key={i}>{c}</span>)}</span>
            <span className="lk-row" aria-hidden="true">{"DRAW".split("").map((c, i) => <span className="lk-l" key={i}>{c}</span>)}</span>
          </h1>

          <p className="lk-member" ref={memberRef}>For member only</p>

          <section className="lk-panel" ref={panelRef} aria-label="Draw">
            <div className="lk-reel">
              <div className="lk-reel-inner">
                <div className="lk-name" ref={nameRef}>Ready?</div>
                <div className="lk-contact" />
              </div>
              <div className="lk-flash" ref={flashRef} />
            </div>

            <p className="lk-count">
              {loadError ? loadError
                : (!users && !apiUrl) ? "No API address set. Add the REACT_APP_SELLVAM_ values to .env and restart npm start."
                : (!users && fetched === null) ? "Loading members…"
                : `${pool.length} of ${allUsers.length} members still in the draw`}
            </p>

            <div className="lk-controls">
              <input
                className="lk-input"
                type="text"
                value={prize}
                onChange={(e) => setPrize(e.target.value)}
                placeholder="Prize for this draw (optional)"
                aria-label="Prize for this draw"
                disabled={phase === "drawing"}
                maxLength={60}
              />
              <button className="lk-btn" onClick={draw} disabled={phase === "drawing" || pool.length === 0}>
                {buttonLabel}
              </button>
            </div>
            <div className="lk-sr" aria-live="polite">{status}</div>
          </section>

          <section className="lk-winners" ref={winnersRef} aria-label="Winners">
            <div className="lk-winners-head">
              <h2>Winners</h2>
              {winners.length > 0 && <button className="lk-link" onClick={reset} disabled={phase === "drawing"}>Start over</button>}
            </div>
            {winners.length === 0 ? (
              <p className="lk-empty">Winners appear here. Each member can win only once.</p>
            ) : (
              <ol className="lk-list" ref={listRef} reversed>
                {winners.map((w) => (
                  <li key={w.user.id} value={w.n}>
                    <span className="lk-badge">{w.n}</span>
                    <span className="lk-wname">{w.user.name}<small>{maskContact(w.user.contact)}</small></span>
                    {w.prize && <span className="lk-prize">{w.prize}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </main>
      </div>

      {/* red curtains: close the screen, then open and gather at the sides */}
      <div className="lk-curtain lk-cl" ref={curtainL} />
      <div className="lk-curtain lk-cr" ref={curtainR} />
      <div className="lk-confetti" ref={confettiRef} aria-hidden="true" />
    </div>
  );
}

/* ---------- styles ---------- */
const CSS = `
.lk-root{position:relative;min-height:100vh;overflow-x:hidden;color:#fff4d6;font-family:'Nunito',system-ui,sans-serif;
  background:radial-gradient(ellipse 70% 60% at 50% 38%,#d4141f 0%,#8f0a14 45%,#3d0309 100%);}
.lk-root *{box-sizing:border-box}
.lk-stage{position:relative;min-height:100vh;padding:28px 16px 56px;display:flex;flex-direction:column;align-items:center}
.lk-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}

.lk-logo-wrap{width:100%;display:flex;justify-content:center;z-index:2}
.lk-logo{width:min(300px,62vw);aspect-ratio:480/236;overflow:hidden;background:#fff;border-radius:18px;
  box-shadow:0 0 0 4px #ffc21a,0 0 0 8px rgba(255,194,26,.25),0 14px 40px rgba(0,0,0,.45)}
.lk-logo img{display:block;width:100%;margin-top:-26%}

.lk-main{width:min(780px,100%);display:flex;flex-direction:column;align-items:center;z-index:2}
.lk-gift{width:62px;margin-top:18px;filter:drop-shadow(0 0 12px rgba(255,194,26,.6))}

.lk-title{margin:4px 0 0;font-family:'Lilita One','Baloo 2',Impact,sans-serif;font-weight:400;text-align:center;
  font-size:clamp(68px,15vw,150px);line-height:.92;letter-spacing:.02em;
  filter:drop-shadow(0 .05em 0 #7a1700) drop-shadow(0 0 .3em rgba(255,190,40,.5))}
.lk-row{display:block;white-space:nowrap}
.lk-l{display:inline-block;color:transparent;-webkit-text-stroke:.025em #b84a00;
  background:radial-gradient(circle at 50% 50%,#fffdf0 0 14%,#ffe45c 30%,#ffb800 54%,rgba(255,184,0,0) 58%) 0 0/.17em .17em,linear-gradient(180deg,#ffd23a,#e58a00);
  -webkit-background-clip:text;background-clip:text}

.lk-member{margin:14px 0 18px;font-family:'Lilita One',sans-serif;font-size:clamp(20px,4vw,30px);letter-spacing:.08em;color:#ffc21a;
  text-transform:uppercase;text-shadow:0 0 14px rgba(255,194,26,.5)}

.lk-panel{width:min(620px,100%);display:flex;flex-direction:column;align-items:center;gap:14px}
.lk-reel{position:relative;width:100%;border-radius:22px;padding:10px;border:9px dotted #ffc21a;
  background:linear-gradient(#2a0207,#4d050d);box-shadow:0 0 30px rgba(255,194,26,.35),inset 0 0 40px rgba(0,0,0,.6);overflow:hidden}
.lk-reel-inner{min-height:150px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:14px 10px;overflow:hidden}
.lk-name{font-family:'Lilita One',sans-serif;font-size:clamp(32px,7vw,58px);line-height:1.1;color:#fff4d6;overflow-wrap:anywhere}
.lk-contact{min-height:1.5em;margin-top:6px;font-weight:700;font-size:18px;letter-spacing:.06em;color:#ffd9a0}
.lk-won .lk-reel{box-shadow:0 0 60px rgba(255,210,60,.8),inset 0 0 40px rgba(0,0,0,.4);border-color:#fff0a0}
.lk-flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}

.lk-count{margin:0;font-weight:700;font-size:15px;color:#ffd9a0;text-align:center}
.lk-controls{display:flex;gap:10px;width:100%;flex-wrap:wrap}
.lk-input{flex:1 1 220px;min-width:0;height:54px;padding:0 16px;border-radius:14px;border:2px solid rgba(255,194,26,.55);
  background:rgba(40,2,6,.6);color:#fff4d6;font:700 16px 'Nunito',sans-serif}
.lk-input::placeholder{color:rgba(255,230,190,.6)}
.lk-input:focus-visible,.lk-btn:focus-visible,.lk-link:focus-visible{outline:3px solid #fff;outline-offset:3px}
.lk-btn{flex:1 1 220px;height:54px;padding:0 26px;border:0;border-radius:14px;cursor:pointer;
  font:400 24px 'Lilita One',sans-serif;letter-spacing:.03em;color:#5a0710;
  background:linear-gradient(180deg,#ffe066,#ffb300);box-shadow:0 5px 0 #a86400,0 12px 24px rgba(0,0,0,.4);
  transition:transform .12s ease,box-shadow .12s ease}
.lk-btn:hover:not(:disabled){transform:translateY(-2px)}
.lk-btn:active:not(:disabled){transform:translateY(4px);box-shadow:0 1px 0 #a86400}
.lk-btn:disabled{cursor:not-allowed;filter:grayscale(.5) brightness(.8)}

.lk-winners{width:min(620px,100%);margin-top:34px;padding:18px;border-radius:18px;background:rgba(30,2,6,.55);border:1px solid rgba(255,194,26,.35)}
.lk-winners-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}
.lk-winners h2{margin:0;font:400 26px 'Lilita One',sans-serif;color:#ffc21a;letter-spacing:.03em}
.lk-link{background:none;border:0;color:#ffd9a0;font:700 15px 'Nunito',sans-serif;text-decoration:underline;cursor:pointer;padding:6px}
.lk-link:disabled{opacity:.4;cursor:not-allowed}
.lk-empty{margin:0;color:#ffd9a0;font-weight:600}
.lk-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto}
.lk-list li{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;background:rgba(255,244,214,.08)}
.lk-badge{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#ffc21a;color:#5a0710;font:400 18px 'Lilita One',sans-serif}
.lk-wname{flex:1;min-width:0;font-weight:800;font-size:18px;display:flex;flex-direction:column}
.lk-wname small{font-weight:700;font-size:13px;color:#ffd9a0}
.lk-prize{flex:none;max-width:40%;padding:4px 10px;border-radius:999px;background:#2fbf5b;color:#06240f;font-weight:800;font-size:13px;text-align:center}

.lk-curtain{position:fixed;top:0;bottom:0;width:52%;z-index:20;pointer-events:none;
  background:
    linear-gradient(180deg,rgba(0,0,0,.35) 0,rgba(0,0,0,0) 18%,rgba(0,0,0,0) 70%,rgba(0,0,0,.5) 100%),
    repeating-linear-gradient(90deg,#4f040b 0,#9c0e1a 2.5%,#dd2431 5%,#9c0e1a 7.5%,#4f040b 10%)}
.lk-cl{left:0;box-shadow:6px 0 30px rgba(0,0,0,.5)}
.lk-cr{right:0;box-shadow:-6px 0 30px rgba(0,0,0,.5)}

.lk-confetti{position:fixed;inset:0;z-index:30;pointer-events:none;overflow:hidden}
.lk-conf{position:absolute;left:0;top:0;display:block;opacity:0;border-radius:2px}
.lk-ticket{width:auto!important;height:auto!important;padding:2px 6px;background:#2fbf5b;color:#06240f;font:800 10px 'Nunito',sans-serif;font-style:normal;border-radius:3px}
.lk-ticket:nth-child(3n){background:#ff4b2b;color:#fff}
.lk-ticket:nth-child(3n+1){background:#d8f24a}

@media (max-width:520px){.lk-stage{padding-top:20px}.lk-reel{border-width:7px}.lk-curtain{width:56%}}
@media (prefers-reduced-motion:reduce){.lk-btn{transition:none}}
`;

/* ---------- embedded Sellvam logo ---------- */
const LOGO = "data:image/webp;base64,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";
