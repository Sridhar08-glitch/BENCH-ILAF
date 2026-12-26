"use client";

// The chat button in the bottom corner: Bench, the little animated helper. It is tiny on purpose: the chat itself (ChatPanel) is
// downloaded only when the person opens it, and nothing talks to the server until then.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import type { AssistantProfile } from "@/lib/support/bot";
import { OPEN_CHAT_EVENT } from "@/lib/support/events";
import { BenchCharacter, type BenchExpression } from "./BenchCharacter";
import s from "./support.module.css";

const ChatPanel = dynamic(() => import("./ChatPanel"), { ssr: false });

const GREETING_OFF = "support:greeting-off";
function greetingDismissed(): boolean {
  try {
    return sessionStorage.getItem(GREETING_OFF) === "1";
  } catch {
    return false;
  }
}
function rememberDismissed() {
  try {
    sessionStorage.setItem(GREETING_OFF, "1");
  } catch {
    /* private window: the greeting shows again on the next page */
  }
}

/**
 * `workspaceId`: the company the person is working in, so its chat switch (feature flag) is the one the server applies.
 * `greeting`: show the small "Hi, I'm Bench" bubble beside the helper (the public home page does; the app does not).
 * `large`: the bigger helper of the public pages.
 */
export function ChatLauncher({ workspaceId, profile, greeting = false, large = false }: { workspaceId?: string; profile?: AssistantProfile; greeting?: boolean; large?: boolean }) {
  const { t } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [join, setJoin] = useState<string | null>(null);
  const [hello, setHello] = useState(false);
  const [expr, setExpr] = useState<BenchExpression>("idle");
  const button = useRef<HTMLButtonElement>(null);

  // The greeting is decided after the page is drawn (it reads the browser's session), so the server and browser draw the same first picture.
  useEffect(() => {
    if (!greeting || greetingDismissed()) return;
    setHello(true);
    // The bubble goes away by itself after a while, so it never sits on top of the page for long.
    const id = window.setTimeout(() => setHello(false), 15000);
    return () => window.clearTimeout(id);
  }, [greeting]);

  const openChat = () => {
    setLoaded(true);
    setOpen(true);
    setHello(false);
    rememberDismissed();
  };

  useEffect(() => {
    const onOpen = (e: Event) => {
      setJoin((e as CustomEvent<{ id?: string }>).detail?.id ?? null);
      openChat();
    };
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
  }, []);

  function close() {
    setOpen(false);
    // give the focus back to the button that opened the chat
    window.setTimeout(() => button.current?.focus(), 0);
  }

  return (
    <>
      {loaded && <ChatPanel open={open} onClose={close} joinId={join} workspaceId={workspaceId} profile={profile} />}
      {!open && (
        <div className={s.launchWrap}>
          {hello && (
            <div className={s.hello}>
              <button type="button" className={s.helloX} aria-label={t("support.chat.greetingDismiss")} onClick={() => { setHello(false); rememberDismissed(); }}>×</button>
              {t("support.chat.greeting")}
            </div>
          )}
          <button
            ref={button}
            type="button"
            className={s.launcher}
            aria-label={t("support.chat.open")}
            aria-haspopup="dialog"
            aria-expanded={false}
            onClick={openChat}
            onMouseEnter={() => setExpr("happy")}
            onMouseLeave={() => setExpr("idle")}
            onFocus={() => setExpr("happy")}
            onBlur={() => setExpr("idle")}
          >
            {large ? <BenchCharacter width={92} height={106} expr={expr} /> : <BenchCharacter width={64} height={74} expr={expr} />}
          </button>
        </div>
      )}
    </>
  );
}
