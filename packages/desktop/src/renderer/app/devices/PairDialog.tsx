import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Device, PairingOffer } from "@cocoon/shared";
import { Button, Dialog, Field, IconButton, Notice, State, toast } from "@cocoon/kit";
import { client, useDevices, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";
import { fingerprintPairs } from "./format.js";
import { Code, Qr, Reach } from "./parts.js";
import { ARMED_AFTER, holdRequests } from "./requests.js";
import { useAct, useWhy } from "./useAct.js";
import "./Devices.css";

export interface PairDialogProps {
  open: boolean;
  onClose: () => void;
  sessionId: string;
}

export function PairDialog(props: PairDialogProps) {
  // Mounted anew each time: a code never outlives its dialog.
  return props.open ? <Pairing key={props.sessionId} {...props} /> : null;
}

type Offer = { is: "wait" } | { is: "failed"; why: string } | { is: "ready"; offer: PairingOffer };

/** Where the phone stands. A request seen here is followed even when another window answers it. */
function usePhone(sessionId: string) {
  const devices = useDevices();
  const [phone, setPhone] = useState<Device | null>(null);
  const [answer, setAnswer] = useState<"allowed" | "refused" | null>(null);
  const waiting = devices.find((one) => one.kind === "phone" && one.status === "waiting" && (one.asks ?? one.scope).sessionId === sessionId);
  useEffect(() => {
    if (!phone && waiting) setPhone(waiting);
  }, [phone, waiting]);
  const now = phone ? devices.find((one) => one.id === phone.id) : undefined;
  const settled = !phone || answer ? answer
    : !now || now.status === "revoked" ? "refused"
    : now.status === "waiting" ? null
    : "allowed";
  const forget = useCallback(() => {
    setPhone(null);
    setAnswer(null);
  }, []);
  return { phone, settled, setAnswer, forget };
}

/** Settled once the gateway has ended the last code: a new one asked before that would be ended with it. */
let ended: Promise<unknown> = Promise.resolve();
const endCode = (): void => {
  // Unheard, the code still ends by itself after its few minutes.
  ended = client().endPairing().catch(() => undefined);
};

/** A code for a phone. It works only while it is shown: closing the dialog or leaving the page ends it. */
function useOffer(sessionId: string, docId: string | null) {
  const why = useWhy();
  const whyNow = useRef(why);
  whyNow.current = why;
  const [state, setState] = useState<Offer>({ is: "wait" });
  const turn = useRef(0);
  const ask = useCallback(() => {
    const mine = (turn.current += 1);
    setState({ is: "wait" });
    void ended.then(() => client().pairPhone(sessionId, docId)).then(
      (offer) => mine === turn.current && setState({ is: "ready", offer }),
      (error: unknown) => mine === turn.current && setState({ is: "failed", why: whyNow.current(error) }),
    );
  }, [sessionId, docId]);
  useEffect(() => {
    ask();
    window.addEventListener("pagehide", endCode);
    return () => {
      window.removeEventListener("pagehide", endCode);
      turn.current += 1;
      endCode();
    };
  }, [ask]);
  return { state, ask };
}

/** True once the code no longer works. */
function useExpired(expiresAt: string | null): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!expiresAt) return setOver(false);
    const left = new Date(expiresAt).getTime() - Date.now();
    setOver(left <= 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setOver(true), left);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return over;
}

function Pairing({ onClose, sessionId }: PairDialogProps) {
  const t = useT(devicesWords);
  const session = useStore((s) => s.app?.sessions.find((one) => one.id === sessionId));
  // The document of the moment the dialog opened: the code stays the same if the work changes.
  const [docId] = useState(session?.activeDocId ?? null);
  const { state, ask } = useOffer(sessionId, docId);
  const { phone, settled, setAnswer, forget } = usePhone(sessionId);
  const act = useAct();
  const expired = useExpired(state.is === "ready" ? state.offer.expiresAt : null);
  useEffect(() => holdRequests(), []);

  const shownAt = useRef(0);
  useEffect(() => {
    if (phone) shownAt.current = performance.now();
  }, [phone]);
  // Allowed, here or in another window: the document or the list is what comes next.
  const name = phone?.name ?? t("kindPhone");
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (settled !== "allowed") return;
    toast({ text: t("allowed", { name }), tone: "success" });
    close.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  const decide = async (approved: boolean) => {
    if (!phone || performance.now() - shownAt.current < ARMED_AFTER) return;
    const done = await act.run(approved ? "allow" : "refuse", () => client().decideDevice(phone.id, approved));
    if (done) setAnswer(approved ? "allowed" : "refused");
  };
  const again = () => {
    act.clear();
    forget();
    ask();
  };

  const asking = Boolean(phone) && !settled;
  const said = settled === "refused" ? t("pairRefused")
    : asking ? t("askPhone")
    : state.is === "wait" ? t("pairWait")
    : state.is === "failed" ? t("pairFailed")
    : expired ? t("pairExpired")
    : t("pairScan");
  // What had the focus may be gone with the view before: it goes to the new one, never to the page.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) body.current?.focus({ preventScroll: true });
  }, [said]);
  let acts: ReactNode = null;
  if (asking) {
    acts = (
      <>
        <Button onPress={() => void decide(false)} busy={act.busy === "refuse"}>{t("refuse")}</Button>
        <Button kind="solid" onPress={() => void decide(true)} busy={act.busy === "allow"}>{t("allow")}</Button>
      </>
    );
  } else if (settled === "refused" || expired || state.is === "failed") {
    acts = (
      <>
        <Button onPress={onClose}>{t("close")}</Button>
        <Button kind="solid" onPress={again}>{t(state.is === "failed" ? "tryAgain" : "pairNew")}</Button>
      </>
    );
  }

  return (
    <Dialog open onClose={onClose} title={asking ? t("askPhone") : t("pairTitle")} size="s" acts={acts} data-testid="pair-dialog">
      <p className="dv-hidden" role="status">{said}</p>
      <div className="dv-pair" ref={body} tabIndex={-1} data-autofocus="">
        {settled === "refused" ? (
          <State kind="empty" scene="none" title={t("pairRefused")} line={t("pairRefusedLine")} />
        ) : asking && phone ? (
          <div className="dv-ask">
            <p className="dv-strong">{phone.name}</p>
            <Code code={phone.code} />
            <p className="dv-second">{t("askCompare")}</p>
            <Reach scope={phone.asks ?? phone.scope} />
            {act.wrong && <Notice tone="danger">{act.wrong}</Notice>}
          </div>
        ) : state.is === "wait" ? (
          <State kind="wait" title={t("pairWait")} />
        ) : state.is === "failed" ? (
          <State kind="failed" scene="none" title={t("pairFailed")} line={state.why} />
        ) : expired ? (
          <State kind="empty" scene="none" title={t("pairExpired")} line={t("pairExpiredLine")} />
        ) : (
          <OfferView offer={state.offer} />
        )}
      </div>
    </Dialog>
  );
}

function OfferView({ offer }: { offer: PairingOffer }) {
  const t = useT(devicesWords);
  const pairs = fingerprintPairs(offer.fingerprint);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(offer.url);
      toast({ text: t("copied"), tone: "success" });
    } catch {
      toast({ text: t("copyFailed"), tone: "warning" });
    }
  };
  return (
    <>
      <div className="dv-scan">
        <Qr cells={offer.qr} label={t("pairQr")} />
        <p className="dv-strong">{t("pairScan")}</p>
        {/* The phone always warns: said before, with what to compare. */}
        <p className="dv-second">{t("pairWarn")} <code>{pairs.slice(0, 4).join(":")}</code></p>
      </div>
      <details className="dv-more">
        <summary>{t("pairMore")}</summary>
        <Field
          as="area"
          label={t("pairAddress")}
          value={offer.url}
          onChange={() => undefined}
          readOnly
          end={<IconButton icon="copy" label={t("copy")} onPress={() => void copy()} />}
        />
        <p className="dv-second">{t("pairFinger")}</p>
        <code>{pairs.join(":")}</code>
      </details>
    </>
  );
}
