"use client";

// The eight small scenes of "Connect and share". Each draws a phone, a screen or an app with a sample person, so people see the result.
// All sample people and pictures come from the design list; every sentence comes from the texts (home.scene.*).
import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { CARD_HOST, IMG_MD, SITE_IMAGE, designImage, portraitImage, sceneCast, type LandingDesign } from "@/lib/landing/designs";
import type { SceneId } from "@/lib/landing/content";
import s from "./share.module.css";

/** A fixed pattern that looks like a QR code (the three corner squares and a repeatable fill). It is a picture, not a code that scans. */
const QR: boolean[] = (() => {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const out: boolean[] = [];
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 15; x++) {
      const finder = (x < 5 && y < 5) || (x > 9 && y < 5) || (x < 5 && y > 9);
      if (finder) {
        const fx = x % 10, fy = y % 10;
        out.push(fx === 0 || fx === 4 || fy === 0 || fy === 4 || (fx === 2 && fy === 2));
      } else out.push(rnd() > 0.5);
    }
  }
  return out;
})();

function Qr({ className }: { className?: string }) {
  return (
    <div className={`${s.q} ${className ?? ""}`} aria-hidden="true">
      {QR.map((on, i) => <i key={i} className={on ? undefined : s.w} />)}
    </div>
  );
}

const first = (p: LandingDesign) => p.name.split(" ")[0];
const rest = (p: LandingDesign) => p.name.split(" ").slice(1).join(" ");
const addr = (p: LandingDesign) => `${CARD_HOST}/${p.slug}`;

export default function Scene({ id }: { id: SceneId }) {
  const { t } = useI18n();
  const cast = sceneCast();
  const [A, B, C, D, E, F, G] = cast;
  const [pop, setPop] = useState(false);

  switch (id) {
    case "scan":
      return (
        <div className={`${s.cs} ${s.xs}`}>
          <div className={s.flyer}>
            <small>{A.company}</small>
            <h5>{t("home.scene.flyerTitle")}</h5>
            <Qr className={s.fq} />
            <p>{addr(A)}</p>
          </div>
          <div className={s.cam}>
            <div className={s.tag2} />
            <div className={s.fqz}><Qr /></div>
            <div className={s.brk} />
            <div className={s.ban}>
              <img src={designImage(A.top, "sm")} alt="" width={36} height={46} />
              <div><b>{A.name}</b><small>{addr(A)}</small></div>
            </div>
          </div>
        </div>
      );
    case "tap":
      return (
        <div className={`${s.nfs} ${s.xs}`}>
          <div className={s.nfcard}>
            <span className={s.nsym}>)))</span>
            <b>bench.</b>
            <span>{B.name} · {B.company}</span>
          </div>
          <div className={s.nrings} aria-hidden="true"><i className={s.nring} /><i className={s.nring} /><i className={s.nring} /></div>
          <div className={s.nph}>
            <div className={s.nban}>
              <img src={designImage(B.top, "sm")} alt="" width={38} height={50} />
              <div><b>{t("home.scene.nfcFound")}</b><small>{t("home.scene.nfcOpen", { address: addr(B) })}</small></div>
            </div>
            <div className={s.nfull}><img src={designImage(B.top)} alt="" width={IMG_MD.width} height={IMG_MD.height} /></div>
          </div>
        </div>
      );
    case "link":
      return (
        <div className={`${s.wa} ${s.xs}`}>
          <div className={s.wah}>
            <img src={portraitImage(C.photo)} alt="" width={34} height={34} />
            <div><b>{C.name}</b><small>{t("home.scene.chatOnline")}</small></div>
          </div>
          <div className={s.wab}>
            <div className={`${s.bb} ${s.bIn}`}>{t("home.scene.chatHi", { name: first(D) })}<time>10:41</time></div>
            <div className={`${s.bb} ${s.bIn}`}>{t("home.scene.chatCard")}<time>10:41</time></div>
            <div className={s.lp2}>
              <div className={s.pv}><img src={designImage(C.top)} alt="" width={IMG_MD.width} height={IMG_MD.height} /></div>
              <div className={s.lptx}><b>{C.name} · {C.role}</b><small>{CARD_HOST}</small></div>
              <div className={s.lnk}>{addr(C)}</div>
            </div>
            <div className={`${s.bb} ${s.bOut}`}>{t("home.scene.chatSaved")}<time>10:43 ✓✓</time></div>
          </div>
        </div>
      );
    case "vcard":
      return (
        <div className={`${s.ios} ${s.xs}`}>
          <div className={s.ib}><span>{t("home.scene.vcCancel")}</span><b>{t("home.scene.vcNew")}</b><span>{t("home.scene.vcDone")}</span></div>
          <div className={s.ia}><img src={portraitImage(D.photo)} alt="" width={84} height={84} /><small>{t("home.scene.vcPhoto")}</small></div>
          <div className={s.ig}>
            <div><em>{t("home.scene.vcFirst")}</em>{first(D)}</div>
            <div><em>{t("home.scene.vcLast")}</em>{rest(D)}</div>
            <div><em>{t("home.scene.vcCompany")}</em>{D.company}</div>
          </div>
          <div className={s.ig}>
            <div><em>{t("home.scene.vcMobile")}</em>{D.tel}</div>
            <div><em>{t("home.scene.vcWork")}</em>{D.email}</div>
            <div><em>{t("home.scene.vcUrl")}</em>{addr(D)}</div>
          </div>
          <div className={s.vf}><i>VCF</i><span>{t("home.scene.vcFile", { file: `${D.slug}.vcf` })}</span></div>
          <div className={s.done}>{t("home.scene.vcSaved")}</div>
        </div>
      );
    case "mail":
      return (
        <div className={`${s.mailc} ${s.xs}`}>
          <div className={s.mside}>
            <div className={s.comp}>✎ {t("home.scene.mailCompose")}</div>
            <span className={s.on}>{t("home.scene.mailInbox")}</span>
            <span>{t("home.scene.mailStarred")}</span>
            <span>{t("home.scene.mailSent")}</span>
            <span>{t("home.scene.mailDrafts")}</span>
          </div>
          <div className={s.mmain}>
            <div className={s.msub}><span>{t("home.scene.mailSubject")}</span><small>{t("home.scene.mailInbox")}</small></div>
            <div className={s.mfrom}>
              <img src={portraitImage(E.photo)} alt="" width={38} height={38} />
              <div><b>{E.name}</b><small>&lt;{E.email}&gt; {t("home.scene.mailToMe")}</small></div>
              <time>{t("home.scene.mailTime")}</time>
            </div>
            <p>{t("home.scene.mailHi")}</p>
            <p>{t("home.scene.mailBody")}</p>
            <p>{t("home.scene.mailRegards")}</p>
            <div className={s.msig}>
              <img className={s.sa} src={portraitImage(E.photo)} alt="" width={76} height={76} />
              <div>
                <b>{E.name}</b>
                <div className={s.sr}>{E.role} · {E.company}</div>
                <div className={s.sbar} />
                <div className={s.sl}><span>{E.tel}</span><span>{E.email}</span><span>{addr(E)}</span></div>
                <div className={s.sb}><i>{t("home.scene.mailView")}</i><i>{t("home.scene.mailBook")}</i></div>
              </div>
              <Qr className={s.mq} />
            </div>
            <div className={s.sent}>{t("home.scene.mailMade")}</div>
          </div>
        </div>
      );
    case "video":
      return (
        <div className={`${s.vc} ${s.xs}`}>
          <div className={s.vtop}><span>{t("home.scene.vidTitle")}</span><span className={s.rec}><i />{t("home.scene.vidRec")}</span></div>
          <div className={s.vstage}>
            <div className={s.vbig}>
              <div className={s.win} />
              <div className={s.plant} /><div className={s.pot} /><div className={s.shelf} />
              <i className={s.bk} style={{ left: "7%", height: "10%", bottom: "42%", background: "#3B82F6" }} />
              <i className={s.bk} style={{ left: "9%", height: "12%", bottom: "42%", background: "#FF6B35" }} />
              <i className={s.bk} style={{ left: "11%", height: "9%", bottom: "42%", background: "#10B981" }} />
              <div className={s.frame}><img src={designImage(F.top, "sm")} alt="" width={64} height={136} /></div>
              <div className={s.sign}><Qr />{F.name}<small>{addr(F)}</small></div>
              <div className={s.me}><img className={s.hd} src={portraitImage(F.photo)} alt="" width={120} height={120} /><div className={s.shd} /></div>
              <span className={s.vname}>{F.name} · {F.role}</span>
            </div>
            <div className={s.vside}>
              {[G, A, C].map((p, i) => (
                <div className={s.vt} key={p.slug}>
                  <img src={portraitImage(p.photo)} alt="" width={150} height={110} />
                  <span>{i === 2 ? first(p) : p.name}</span>
                </div>
              ))}
            </div>
          </div>
          <div className={s.vbar} aria-hidden="true">
            <i title={t("home.scene.vidMic")}><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></svg></i>
            <i title={t("home.scene.vidCam")}><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round"><rect x="3" y="6" width="12" height="12" rx="2" /><path d="M15 10l6-3v10l-6-3z" /></svg></i>
            <i title={t("home.scene.vidShare")}><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg></i>
            <i title={t("home.scene.vidChat")}><svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round"><path d="M4 5h16v11H9l-5 4z" /></svg></i>
            <i className={s.end}>{t("home.scene.vidEnd")}</i>
          </div>
        </div>
      );
    case "paper":
      return (
        <div className={`${s.scn} ${s.xs}`}>
          <div className={s.cam2}>
            <div className={s.pcard}>
              <span className={s.pc2}>{G.company.toUpperCase()}</span>
              <div><b>{G.name}</b><small>{G.role}</small></div>
              <div><small>{G.tel}</small><small>{G.email}</small></div>
            </div>
            <div className={s.det} />
            <div className={s.sl2} />
            <div className={s.hint2}>{t("home.scene.paperHold")}</div>
          </div>
          <div className={s.res}>
            <h6>{t("home.scene.paperFound")}</h6>
            <div><small>{t("home.scene.paperName")}</small>{G.name}</div>
            <div><small>{t("home.scene.paperTitle")}</small>{G.role}</div>
            <div><small>{t("home.scene.paperPhone")}</small>{G.tel}</div>
            <div><small>{t("home.scene.paperMail")}</small>{G.email}</div>
            <div className={s.sv}>{t("home.scene.paperSave")}</div>
          </div>
        </div>
      );
    case "web":
      return (
        <div className={`${s.web} ${s.xs}`}>
          <div className={s.wtabs}><div className={s.wtab}><i />{B.company}</div></div>
          <div className={s.wurl}><span>🔒 www.{B.web}</span></div>
          <div>
            <div className={s.snav}>
              <b>{B.company}</b>
              <span>{t("home.scene.webHome")} <span>{t("home.scene.webServices")}</span> <span>{t("home.scene.webAbout")}</span><em>{t("home.scene.webContact")}</em></span>
            </div>
            <div className={s.shero}>
              <div>
                <h5>{t("home.scene.webHead")}</h5>
                <p>{t("home.scene.webText", { role: B.role })}</p>
                <div className={s.sbtns}><i>{t("home.scene.webCall")}</i><i>{t("home.scene.webWork")}</i></div>
              </div>
              <img src={SITE_IMAGE} alt="" width={600} height={360} />
            </div>
            <div className={s.sgrid}>
              <div><b>{t("home.scene.webA1")}</b><small>{t("home.scene.webA2")}</small></div>
              <div><b>{t("home.scene.webB1")}</b><small>{t("home.scene.webB2")}</small></div>
              <div><b>{t("home.scene.webC1")}</b><small>{t("home.scene.webC2")}</small></div>
            </div>
          </div>
          <div className={`${s.wpop} ${pop ? s.open : ""}`} aria-hidden={!pop}>
            <div className={s.pi}><img src={designImage(B.top)} alt="" width={IMG_MD.width} height={IMG_MD.height} /></div>
            <div className={s.pb}><b>{B.name}</b><span>{t("home.scene.webSave")}</span></div>
          </div>
          <button type="button" className={s.wbadge} aria-expanded={pop} aria-label={t("home.scene.webBadgeAria")} onClick={() => setPop((v) => !v)}>
            <img src={portraitImage(B.photo)} alt="" width={34} height={34} />{t("home.scene.webBadge")}
          </button>
        </div>
      );
  }
}
