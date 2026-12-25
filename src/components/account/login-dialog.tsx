"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import type { ProfileChanges } from "./profile-dialog";
import { DeliveryFields, FoodFields, readDelivery, readFood } from "./profile-fields";

const DEMO_LOGIN = { email: "asha@twiggy.test", password: "twiggy-demo" };
const LOG_IN = { title: "Log in to order", about: "We'll pick up right where you left off." };
const SIGN_UP_STEPS = [
  { title: "Create your account", about: "It takes three short steps." },
  { title: "What do you eat?", about: "Say it once. Every order follows it." },
  { title: "Where should we deliver?", about: "You can change this any time." },
];

/** Log in, or sign up in three steps. Better Auth creates the account and its food profile together at the end. */
export function LoginDialog({ chosen, onClose }: { /** What they picked before having an account. */ chosen: ProfileChanges; onClose: () => void }) {
  const router = useRouter();
  const [isNew, setIsNew] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function finish(attempt: Promise<{ error: { message?: string } | null }>) {
    setBusy(true);
    setError("");
    const result = await attempt.catch(() => ({ error: { message: "Can't reach the server. Check your connection and try again." } }));
    if (!result.error) return router.refresh(); // the page comes back logged in and sends the waiting message
    setError(result.error.message ?? "That didn't work. Try again.");
    setStep(0); // the email and password are here, and they are nearly always the reason
    setBusy(false);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The browser would also check the steps that are out of sight, so check only this one.
    const wrong = event.currentTarget.querySelector<HTMLInputElement>("[data-step]:not([hidden]) input:invalid");
    if (wrong) return void wrong.reportValidity();
    if (isNew && step < SIGN_UP_STEPS.length - 1) return setStep(step + 1);

    const form = new FormData(event.currentTarget);
    const login = { email: String(form.get("email")), password: String(form.get("password")) };
    if (!isNew) return void finish(authClient.signIn.email(login));
    // The server works out lat and lng from the area, so any number will do here.
    void finish(authClient.signUp.email({ ...login, name: String(form.get("name")), ...readFood(form), ...readDelivery(form), lat: 0, lng: 0 }));
  }

  const lastStep = !isNew || step === SIGN_UP_STEPS.length - 1;
  return (
    <Dialog {...(isNew ? SIGN_UP_STEPS[step] : LOG_IN)} onClose={onClose}>
      {isNew && (
        <ol aria-label={`Step ${step + 1} of ${SIGN_UP_STEPS.length}`} className="mt-4 flex gap-1.5">
          {SIGN_UP_STEPS.map(({ title }, i) => <li key={title} className={`h-2 flex-1 ${i <= step ? "bg-tomato" : "bg-line"}`} />)}
        </ol>
      )}
      <form noValidate onSubmit={onSubmit} className="mt-5">
        <div data-step hidden={step !== 0} className="space-y-4">
          {isNew && (
            <label className="block">
              <span className="font-semibold">Your name</span>
              <input name="name" required maxLength={60} autoComplete="given-name" className="field mt-1" />
            </label>
          )}
          <label className="block">
            <span className="font-semibold">Email</span>
            <input name="email" type="email" required autoComplete="email" className="field mt-1" />
          </label>
          <label className="block">
            <span className="font-semibold">Password</span>
            <input name="password" type="password" required pattern={isNew ? ".{8,}" : undefined} title={isNew ? "At least 8 characters" : undefined} maxLength={72} autoComplete={isNew ? "new-password" : "current-password"} className="field mt-1" />
            {isNew && <span className="text-[15px] text-muted">At least 8 characters.</span>}
          </label>
        </div>
        {isNew && (
          <>
            <div data-step hidden={step !== 1}><FoodFields saved={chosen} /></div>
            <div data-step hidden={step !== 2}><DeliveryFields saved={chosen} /></div>
          </>
        )}
        <p role="alert" className="mt-4 font-semibold text-tomato empty:hidden">{error}</p>
        <div className="mt-5 flex gap-2">
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="btn-quiet">Back</button>}
          <button disabled={busy} className="btn-primary flex-1">{isNew ? (lastStep ? "Create account" : "Continue") : "Log in"}</button>
        </div>
      </form>

      {step === 0 && (
        <div className="mt-3 flex flex-wrap justify-between gap-x-4 text-[15px] font-semibold">
          <button type="button" onClick={() => { setIsNew(!isNew); setError(""); }} className="link">{isNew ? "I have an account" : "Create an account"}</button>
          {process.env.NODE_ENV === "development" && (
            <button type="button" disabled={busy} onClick={() => finish(authClient.signIn.email(DEMO_LOGIN))} className="link">Use a demo account</button>
          )}
        </div>
      )}
    </Dialog>
  );
}
