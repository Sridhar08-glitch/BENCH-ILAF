// The dev mock's part for the free help assistant: a small keyword matcher over 11 topics (English and Arabic), feedback,
// the staff numbers, and the few account calls its action buttons use. Loaded by mock-extras.mjs.
// Shapes follow API_CONTRACT.md ("Support assistant").

const T = (o) => ({ steps: [], links: [], locked: null, actions: [], quick: [], ...o });

const TOPICS = {
  what_is: T({
    kw: { en: ["what is", "bench", "about", "digital card", "business card"], ar: ["ما هو", "ما هي", "ما هذا", "بطاقة رقمية", "عن bench"] },
    en: { title: "What is Bench?", answer: "Bench makes digital business cards. You design a card, share it with a link or a QR code, and see who looked at it.\n\nCompanies can give every person a card in the same style." },
    ar: { title: "ما هو Bench؟", answer: "يتيح لك Bench إنشاء بطاقات أعمال رقمية. تصمّم بطاقتك وتشاركها برابط أو رمز QR وتعرف من اطّلع عليها.\n\nيمكن للشركات منح كل موظف بطاقة بنفس الأسلوب." },
    links: [{ en: "See pricing", ar: "عرض الأسعار", href: "/pricing" }], quick: ["pricing", "design_card"],
  }),
  pricing: T({
    kw: { en: ["cost", "price", "pricing", "how much", "free", "trial", "pay"], ar: ["تكلفة", "سعر", "أسعار", "كم", "مجاني", "تجربة", "دفع"] },
    en: { title: "What does it cost?", answer: "A personal card is paid per card, once a year. Company plans are paid per seat. You can see every price on the pricing page before you pay." },
    ar: { title: "كم التكلفة؟", answer: "تُدفع البطاقة الشخصية لكل بطاقة مرة في السنة، وخطط الشركات تُدفع لكل مقعد. يمكنك رؤية كل الأسعار في صفحة الأسعار قبل الدفع." },
    links: [{ en: "See pricing", ar: "عرض الأسعار", href: "/pricing" }], quick: ["change_plan"],
  }),
  add_member: T({
    kw: { en: ["add", "invite", "team", "member", "employee", "someone", "staff"], ar: ["إضافة", "اضافة", "دعوة", "فريق", "عضو", "موظف"] },
    en: { title: "Add a team member", answer: "Owners and admins can invite people. They get an e-mail and set up their own card.", steps: ["Open Team.", "Press Invite.", "Type the e-mail address and choose a role.", "Press Send."] },
    ar: { title: "إضافة عضو إلى الفريق", answer: "يستطيع المالك والمسؤولون دعوة الأشخاص. يصلهم بريد إلكتروني ثم ينشئون بطاقاتهم.", steps: ["افتح «الفريق».", "اضغط «دعوة».", "اكتب البريد الإلكتروني واختر الدور.", "اضغط «إرسال»."] },
    links: [{ en: "Open Team", ar: "افتح الفريق", href: "/app/team" }], quick: ["change_plan"],
  }),
  change_plan: T({
    kw: { en: ["plan", "upgrade", "downgrade", "subscription", "billing", "invoice", "card on file", "cancel"], ar: ["خطة", "ترقية", "اشتراك", "باقة", "فاتورة", "فواتير", "إلغاء"] },
    en: { title: "Change my plan", answer: "You can change your plan on the Billing page. Invoices and your payment card are in the billing portal.", steps: ["Open Billing.", "Choose the plan you want.", "Follow the payment steps."] },
    ar: { title: "تغيير خطتي", answer: "يمكنك تغيير خطتك من صفحة الفواتير. الفواتير وبطاقة الدفع موجودة في بوابة الفواتير.", steps: ["افتح «الفواتير».", "اختر الخطة التي تريدها.", "اتبع خطوات الدفع."] },
    links: [{ en: "Open Billing", ar: "افتح الفواتير", href: "/app/billing" }],
    actions: [{ id: "open_billing_portal", en: ["Open the billing portal", "I will open the billing portal in this window. Continue?"], ar: ["افتح بوابة الفواتير", "سأفتح بوابة الفواتير في هذه النافذة. هل تريد المتابعة؟"] }],
  }),
  edit_card: T({
    kw: { en: ["edit", "change my card", "update", "details", "photo", "job title", "phone number"], ar: ["تعديل", "تغيير بطاقتي", "تحديث", "صورة", "المسمى", "رقم"] },
    en: { title: "Edit my card", answer: "Open your card, change what you want and press Save. People who open your link see the new version at once.", steps: ["Open Cards.", "Open your card.", "Change the details.", "Press Save."] },
    ar: { title: "تعديل بطاقتي", answer: "افتح بطاقتك وعدّل ما تشاء ثم اضغط «حفظ». من يفتح رابطك سيرى النسخة الجديدة فورًا.", steps: ["افتح «البطاقات».", "افتح بطاقتك.", "عدّل البيانات.", "اضغط «حفظ»."] },
    links: [{ en: "Open my cards", ar: "افتح بطاقاتي", href: "/app/cards" }], quick: ["share_card"],
  }),
  share_card: T({
    kw: { en: ["share", "send", "qr", "whatsapp", "link", "scan", "nfc"], ar: ["مشاركة", "شارك", "إرسال", "رمز", "qr", "واتساب", "رابط", "مسح"] },
    en: { title: "Share my card", answer: "Every card has its own link and QR code. Show the QR code on your phone, send the link in a message, or save the code as a picture.", steps: ["Open Share.", "Pick your card.", "Show the QR code or copy the link."] },
    ar: { title: "مشاركة بطاقتي", answer: "لكل بطاقة رابط ورمز QR خاص بها. اعرض الرمز على هاتفك أو أرسل الرابط في رسالة أو احفظ الرمز كصورة.", steps: ["افتح «المشاركة».", "اختر بطاقتك.", "اعرض رمز QR أو انسخ الرابط."] },
    links: [{ en: "Open Share", ar: "افتح المشاركة", href: "/app/share" }],
  }),
  design_card: T({
    kw: { en: ["design", "style", "template", "theme", "layout", "look", "colour", "color", "font"], ar: ["تصميم", "صمم", "نمط", "قالب", "شكل", "لون", "خط"] },
    en: { title: "Design my card", answer: "Pick a style from the library, then change the colours, the font and the order of the parts. You see the card change as you work.", steps: ["Open your card.", "Press Design.", "Choose a style.", "Adjust colours and font, then Save."] },
    ar: { title: "تصميم بطاقتي", answer: "اختر نمطًا من المكتبة ثم غيّر الألوان والخط وترتيب الأجزاء. سترى البطاقة تتغيّر أثناء العمل.", steps: ["افتح بطاقتك.", "اضغط «التصميم».", "اختر نمطًا.", "عدّل الألوان والخط ثم احفظ."] },
    links: [{ en: "Open my cards", ar: "افتح بطاقاتي", href: "/app/cards" }], quick: ["share_card"],
  }),
  password: T({
    kw: { en: ["password", "forgot", "reset", "sign in", "log in", "login", "cannot sign", "locked out", "verify", "confirm email"], ar: ["كلمة المرور", "كلمة السر", "نسيت", "تسجيل الدخول", "لا أستطيع الدخول", "تأكيد البريد"] },
    en: { title: "Sign-in help", answer: "If you cannot sign in, I can send a password link to your e-mail. It also confirms your address. The link works for a short time only." },
    ar: { title: "مساعدة في تسجيل الدخول", answer: "إذا لم تستطع تسجيل الدخول فيمكنني إرسال رابط كلمة المرور إلى بريدك. يؤكّد الرابط عنوانك أيضًا ولا يعمل إلا لوقت قصير." },
    actions: [
      { id: "reset_password_email", en: ["E-mail me a password link", "I will send a password link to your e-mail address. Continue?"], ar: ["أرسل لي رابط كلمة المرور", "سأرسل رابط كلمة المرور إلى بريدك الإلكتروني. هل تريد المتابعة؟"] },
      { id: "resend_verification", en: ["Resend the confirmation e-mail", "I will send the confirmation e-mail again. Continue?"], ar: ["أعد إرسال رسالة التأكيد", "سأعيد إرسال رسالة التأكيد. هل تريد المتابعة؟"] },
    ],
  }),
  weekly_report: T({
    kw: { en: ["weekly", "report", "digest", "summary e-mail", "stop e-mails", "unsubscribe"], ar: ["أسبوعي", "تقرير", "ملخص", "إيقاف الرسائل", "إلغاء الاشتراك"] },
    en: { title: "The weekly report", answer: "Every week we e-mail you how many people looked at your card and what they did. You can switch it off or on again here." },
    ar: { title: "التقرير الأسبوعي", answer: "نرسل لك كل أسبوع بريدًا عن عدد من اطّلعوا على بطاقتك وماذا فعلوا. يمكنك إيقافه أو تشغيله من هنا." },
    actions: [
      { id: "weekly_report_off", en: ["Turn the weekly report off", "I will switch your weekly report off. Continue?"], ar: ["أوقف التقرير الأسبوعي", "سأوقف تقريرك الأسبوعي. هل تريد المتابعة؟"] },
      { id: "weekly_report_on", en: ["Turn the weekly report on", "I will switch your weekly report on. Continue?"], ar: ["شغّل التقرير الأسبوعي", "سأشغّل تقريرك الأسبوعي. هل تريد المتابعة؟"] },
    ],
  }),
  sign_in_rules: T({
    kw: { en: ["sso", "sign-in rules", "sign in rules", "domain", "restrict", "two-step", "2fa", "activity log", "audit"], ar: ["قواعد تسجيل الدخول", "نطاق", "تقييد", "التحقق بخطوتين", "سجل النشاط"] },
    en: { title: "Sign-in rules and your own domain", answer: "You can limit who may sign in, require two-step verification and use your own web address for the team's cards." },
    ar: { title: "قواعد تسجيل الدخول والنطاق الخاص", answer: "يمكنك تحديد من يحق له تسجيل الدخول وفرض التحقق بخطوتين واستخدام عنوانك الخاص لبطاقات الفريق." },
    locked: { feature: "sign_in_rules", en: "This is part of the Enterprise plan.", ar: "هذه الميزة ضمن خطة المؤسسات.", href: "/app/billing" },
    links: [{ en: "Open Billing", ar: "افتح الفواتير", href: "/app/billing" }],
  }),
  human: T({
    kw: { en: ["person", "human", "agent", "talk to", "speak", "someone from", "support team", "call me"], ar: ["شخص", "موظف", "إنسان", "أتحدث", "الدعم", "اتصل"] },
    en: { title: "Talk to a person", answer: "Of course. I will pass this conversation to our team so you do not have to repeat yourself." },
    ar: { title: "التحدث مع شخص", answer: "بالطبع. سأحوّل هذه المحادثة إلى فريقنا حتى لا تضطر إلى التكرار." },
    handoff: true,
    actions: [
      { id: "talk_to_human", en: ["Talk to a person", "I will start a chat with our team and share this conversation. Continue?"], ar: ["تحدّث مع شخص", "سأبدأ محادثة مع فريقنا وأشاركهم هذه المحادثة. هل تريد المتابعة؟"] },
      { id: "open_ticket", en: ["Send us a request", "I will open a request form with this conversation filled in. Continue?"], ar: ["أرسل لنا طلبًا", "سأفتح نموذج طلب وأضيف إليه هذه المحادثة. هل تريد المتابعة؟"] },
    ],
  }),
};

const NONE = {
  en: { title: "I am not sure about that", answer: "I could not find an answer to that. You can ask in other words, pick one of these topics, or talk to a person." },
  ar: { title: "لست متأكدًا من ذلك", answer: "لم أجد إجابة لهذا السؤال. يمكنك إعادة صياغته أو اختيار أحد هذه المواضيع أو التحدث مع شخص." },
};

const norm = (s) => String(s || "").toLowerCase().replace(/[ً-ٰٟ]/g, "");

/** The best topic for a question, or null. Words of the other language count too, so a mixed question still works. */
export function matchTopic(text, lang) {
  const q = norm(text);
  let best = null;
  let bestScore = 0;
  for (const [id, t] of Object.entries(TOPICS)) {
    const words = [...(t.kw[lang] || []), ...(t.kw[lang === "ar" ? "en" : "ar"] || [])];
    const score = words.reduce((n, w) => (q.includes(norm(w)) ? n + (w.length > 5 ? 2 : 1) : n), 0);
    if (score > bestScore) { best = id; bestScore = score; }
  }
  return best;
}

export function createBot(core) {
  const { E, send } = core;
  const state = {
    seq: 1, answers: new Map(), stats: new Map(), unanswered: new Map(), misses: 0,
    asked: 128, matched: 101, handed: 9, up: 52, down: 11, prefs: { personal_report: true, company_report: true },
  };
  // a little history so the staff page has something to show
  for (const [k, n] of [["add_member", 24], ["share_card", 21], ["password", 19], ["change_plan", 15], ["design_card", 12], ["edit_card", 10]]) state.stats.set(k, { count: n, up: Math.round(n * 0.5), down: Math.round(n * 0.1) });
  for (const [t, n] of [["how do i export my contacts to excel", 6], ["can i print my card on paper", 4], ["delete my account", 3]]) state.unanswered.set(t, { count: n, last_at: new Date(Date.now() - n * 3600e3).toISOString() });

  const L = (lang) => (lang === "ar" ? "ar" : "en");
  const pick = (o, lang) => o[L(lang)];
  function build(topicId, lang) {
    const t = TOPICS[topicId];
    const x = pick(t, lang);
    return {
      topic: topicId, matched: true, title: x.title, answer: x.answer, steps: x.steps || [],
      links: (t.links || []).map((l) => ({ label: l[L(lang)], href: l.href })),
      locked: t.locked ? { feature: t.locked.feature, message: t.locked[L(lang)], href: t.locked.href } : null,
      actions: (t.actions || []).map((a) => ({ id: a.id, label: a[L(lang)][0], confirm: a[L(lang)][1] })),
      quick_replies: (t.quick || []).map((q) => ({ label: pick(TOPICS[q], lang).title, topic: q })),
      handoff: !!t.handoff,
    };
  }

  async function route(c) {
    const { p, m, body, res, q } = c;
    let r;
    if (p === "support/bot/ask" && m === "POST") {
      const text = String(body.text || "").trim();
      if (!text || text.length > 400) throw E(400, "validation_error", "Write a question of up to 400 characters.", { text: ["Write a question of up to 400 characters."] });
      const lang = L(body.language);
      const topicId = body.topic && TOPICS[body.topic] ? body.topic : matchTopic(text, lang);
      state.asked += 1;
      const mid = state.seq++;
      let out;
      if (topicId) {
        state.matched += 1;
        state.misses = 0;
        const s = state.stats.get(topicId) || { count: 0, up: 0, down: 0 };
        s.count += 1;
        state.stats.set(topicId, s);
        out = build(topicId, lang);
        if (out.handoff) state.handed += 1;
      } else {
        state.misses += 1;
        const key = norm(text).slice(0, 120);
        const u = state.unanswered.get(key) || { count: 0 };
        state.unanswered.set(key, { count: u.count + 1, last_at: new Date().toISOString() });
        const x = pick(NONE, lang);
        const handoff = state.misses >= 2;
        if (handoff) state.handed += 1;
        const ar = lang === "ar";
        out = {
          topic: null, matched: false, title: x.title, answer: x.answer, steps: [], links: [], locked: null,
          actions: [
            { id: "talk_to_human", label: ar ? "تحدّث مع شخص" : "Talk to a person", confirm: ar ? "سأبدأ محادثة مع فريقنا وأشاركهم هذه المحادثة. هل تريد المتابعة؟" : "I will start a chat with our team and share this conversation. Continue?" },
            { id: "open_ticket", label: ar ? "أرسل لنا طلبًا" : "Send us a request", confirm: ar ? "سأفتح نموذج طلب وأضيف إليه هذه المحادثة. هل تريد المتابعة؟" : "I will open a request form with this conversation filled in. Continue?" },
          ],
          quick_replies: ["add_member", "share_card", "password", "change_plan"].map((k) => ({ label: pick(TOPICS[k], lang).title, topic: k })),
          handoff,
        };
      }
      state.answers.set(mid, topicId);
      send(res, 200, { id: mid, ...out });
      return true;
    }
    if ((r = /^support\/bot\/(\d+)\/feedback$/.exec(p)) && m === "POST") {
      if (typeof body.helpful !== "boolean") throw E(400, "validation_error", "Say whether it helped.", { helpful: ["Must be true or false."] });
      const topicId = state.answers.get(Number(r[1]));
      if (body.helpful) state.up += 1; else state.down += 1;
      const s = topicId ? state.stats.get(topicId) : null;
      if (s) s[body.helpful ? "up" : "down"] += 1;
      send(res, 204);
      return true;
    }
    if (p === "staff/support/bot" && m === "GET") {
      const k = Number(q?.days || 30) / 30;
      const f = (n) => Math.max(0, Math.round(n * k));
      send(res, 200, {
        totals: { asked: f(state.asked), matched: f(state.matched), unmatched: f(state.asked - state.matched), handed_off: f(state.handed), helpful: f(state.up), not_helpful: f(state.down) },
        topics: [...state.stats.entries()].sort((a, b) => b[1].count - a[1].count).map(([topic, s]) => ({ topic, title: TOPICS[topic].en.title, count: f(s.count), helpful: f(s.up), not_helpful: f(s.down) })),
        unanswered: [...state.unanswered.entries()].sort((a, b) => b[1].count - a[1].count).map(([text, u]) => ({ text, count: u.count, last_at: u.last_at })),
      });
      return true;
    }
    // account calls used by the action buttons
    if (p === "auth/resend-verification" && m === "POST") { send(res, 204); return true; }
    if (/^workspaces\/[^/]+\/report-preferences$/.test(p)) {
      if (m === "PATCH") for (const key of ["personal_report", "company_report"]) if (typeof body[key] === "boolean") state.prefs[key] = body[key];
      send(res, 200, { personal_report: state.prefs.personal_report, company_report: state.prefs.company_report, can_company_report: true });
      return true;
    }
    if (/^workspaces\/[^/]+\/billing-portal$/.test(p) && m === "POST") {
      send(res, 200, { url: "/app/billing?portal=mock" });
      return true;
    }
    return false;
  }
  return { route };
}
