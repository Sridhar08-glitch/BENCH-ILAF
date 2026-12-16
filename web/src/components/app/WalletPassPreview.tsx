"use client";

// The wallet pass as a card that tilts in 3D following the pointer (and the phone, when the phone allows it), with a
// moving sheen. Nothing moves for people who prefer reduced motion. Only the inner face is transformed, so the layout
// around it never shifts.
import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/useCountUp";
import { FLAT, tiltFromOrientation, tiltFromPoint, type Tilt } from "@/lib/share/tilt";
import { useI18n } from "@/lib/i18n/client";
import s from "./WalletPassPreview.module.css";

export interface PassLook {
  name: string;
  title: string;
  company: string;
  photoUrl: string | null;
  logoUrl: string | null;
  qrUrl: string | null;
  colours: { bg: string; bg2: string; fg: string; acc: string };
}

type Orientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

export function WalletPassPreview({ pass }: { pass: PassLook }) {
  const { t } = useI18n();
  const face = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const [live, setLive] = useState(false);
  const [offer, setOffer] = useState(false);
  const [phone, setPhone] = useState(false);

  const apply = useCallback((tilt: Tilt, active: boolean) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = face.current;
      if (!el) return;
      el.style.setProperty("--rx", `${tilt.rx}deg`);
      el.style.setProperty("--ry", `${tilt.ry}deg`);
      el.style.setProperty("--sx", `${((tilt.x + 1) / 2) * 100}%`);
      el.style.setProperty("--sy", `${((tilt.y + 1) / 2) * 100}%`);
      el.style.setProperty("--sa", active ? "1" : "0");
    });
  }, []);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Phones: some give their movement freely, iOS asks first (a button, because it needs a tap).
  useEffect(() => {
    if (prefersReducedMotion() || typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return;
    if (!window.matchMedia?.("(pointer: coarse)").matches) return;
    if (typeof (DeviceOrientationEvent as Orientation).requestPermission === "function") setOffer(true);
    else setPhone(true);
  }, []);

  useEffect(() => {
    if (!phone) return;
    const on = (e: DeviceOrientationEvent) => {
      if (prefersReducedMotion()) return;
      setLive(true);
      apply(tiltFromOrientation(e.beta, e.gamma), true);
    };
    window.addEventListener("deviceorientation", on);
    return () => window.removeEventListener("deviceorientation", on);
  }, [phone, apply]);

  async function allow() {
    try {
      const answer = await (DeviceOrientationEvent as Orientation).requestPermission?.();
      if (answer === "granted") {
        setPhone(true);
        setOffer(false);
      } else setOffer(false);
    } catch {
      setOffer(false);
    }
  }

  function move(e: React.PointerEvent<HTMLDivElement>) {
    if (prefersReducedMotion() || phone) return;
    setLive(true);
    apply(tiltFromPoint(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()), true);
  }
  function rest() {
    if (phone) return;
    setLive(false);
    apply(FLAT, false);
  }

  const c = pass.colours;
  return (
    <div>
      <div className={s.stage} onPointerMove={move} onPointerLeave={rest} onPointerCancel={rest} onPointerUp={(e) => { if (e.pointerType !== "mouse") rest(); }}>
        <div
          ref={face}
          className={`${s.face} ${live ? s.live : ""}`}
          style={{ ["--p-bg" as string]: c.bg, ["--p-bg2" as string]: c.bg2, ["--p-fg" as string]: c.fg, ["--p-acc" as string]: c.acc }}
          role="img"
          aria-label={t("tools.walletPassAria", { name: pass.name || t("tools.sigMyCardName") })}
          data-testid="wallet-pass"
        >
          <span className={s.bar} aria-hidden="true" />
          <div className={s.top}>
            {pass.logoUrl ? <img className={s.logo} src={pass.logoUrl} alt="" /> : <span className={s.co} dir="auto">{pass.company}</span>}
          </div>
          <div className={s.mid}>
            <div className={s.who}>
              {pass.photoUrl && <img className={s.photo} src={pass.photoUrl} alt="" />}
              <div style={{ minWidth: 0 }}>
                <div className={s.name} dir="auto">{pass.name}</div>
                <div className={s.role} dir="auto">{[pass.title, pass.logoUrl ? pass.company : ""].filter(Boolean).join(" · ")}</div>
              </div>
            </div>
            {pass.qrUrl && <img className={s.qr} src={pass.qrUrl} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />}
          </div>
        </div>
      </div>
      <div className={s.hint}>
        {offer && <button type="button" className="btn ghost sm" onClick={() => void allow()}>{t("tools.walletTiltPhone")}</button>}
      </div>
    </div>
  );
}
