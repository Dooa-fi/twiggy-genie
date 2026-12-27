import { afterEach, expect, test, vi } from "vitest";
import { speak, transcribe, voiceServices } from "@/lib/voice";
import type { AgentMessage } from "@/agent/types";

/** The speech services are paid and remote, so these tests check what we send and how we read the reply. */
function fakeService(reply: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json(reply, { status });
  });
  return calls;
}
vi.mock("@/db", () => ({
  db: { selectDistinct: () => ({ from: () => ({ limit: () => [{ name: "Masala Dosa" }] }) }) },
}));

const recording = new File(["sound"], "speech.webm", { type: "audio/webm" });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("with no keys, voice is disabled", async () => {
  vi.stubEnv("SARVAM_API_KEY", "");
  expect(voiceServices()).toEqual({ transcribe: null, speak: null });
  await expect(speak("hello")).rejects.toMatchObject({ code: "NO_VOICE_KEY" });
});

test("Sarvam hears dish names and speaks Hindi or English", async () => {
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  const heard = fakeService({ transcript: " ek masala dosa " });
  expect(await transcribe(recording)).toBe("ek masala dosa");
  const form = heard[0].init.body as FormData;
  expect(form.get("mode")).toBe("codemix");
  expect(JSON.parse(String(form.get("keyterms"))).length).toBeLessThanOrEqual(50);

  const said = fakeService({ audios: [Buffer.from("mp3").toString("base64")] });
  expect(Buffer.from(await speak("आपका ऑर्डर तैयार है")).toString()).toBe("mp3");
  expect(JSON.parse(String(said[0].init.body)).language_code).toBe("hi-IN");
});

test("Deepgram hears Hinglish with Nova-3 and speaks English, leaving Hindi to Bulbul", async () => {
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.stubEnv("DEEPGRAM_API_KEY", "dg-key");
  expect(voiceServices()).toMatchObject({ deepgramSpeech: true });
  const heard = fakeService({ results: { channels: [{ alternatives: [{ transcript: " दो masala dosa " }] }] } });
  expect(await transcribe(recording, "deepgram")).toBe("दो masala dosa");
  const url = new URL(heard[0].url);
  expect([url.hostname, url.searchParams.get("model"), url.searchParams.get("language"), url.searchParams.get("keyterm")]).toEqual(["api.deepgram.com", "nova-3", "hi", "Masala Dosa"]);
  expect(heard[0].init.body).toBe(recording);

  const said = fakeService({});
  await speak("Your order is ready", "deepgram");
  expect(said[0].url).toContain("api.deepgram.com/v1/speak");
  const hindi = fakeService({ audios: [Buffer.from("mp3").toString("base64")] });
  await speak("आपका ऑर्डर तैयार है", "deepgram");
  expect(hindi[0].url).toContain("api.sarvam.ai");
});

test("each pipeline names its parts and the chains cost a fraction of managed agents", async () => {
  const { availablePipelines, PIPELINES } = await import("@/lib/voice-pipelines");
  const cost = Object.fromEntries(PIPELINES.map((p) => [p.id, p.perMinute]));
  expect(Math.max(cost["chain-deepgram"], cost["chain-sarvam"])).toBeLessThan(cost["agent-sarvam"] / 3);
  expect(availablePipelines({ transcribe: "sarvam", speak: "sarvam" }).map((p) => p.id)).toEqual(["chain-sarvam"]);
  expect(availablePipelines({ transcribe: "sarvam", speak: "sarvam", deepgramSpeech: true, managed: true }).map((p) => p.id))
    .toEqual(["chain-deepgram", "chain-sarvam", "agent-sarvam"]);
});

test("a failing speech service gives a plain message", async () => {
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  fakeService({ error: "quota" }, 429);
  await expect(speak("hello")).rejects.toMatchObject({ code: "VOICE_FAILED", message: expect.stringContaining("type instead") });
});

test("the voice demo uses Sarvam MP3 audio for the transcription request", async () => {
  const { synthesize, transcribeClip } = await import("@/components/voice/speech");
  const { signal } = new AbortController();
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response("sample"))
    .mockResolvedValueOnce(Response.json({ text: "Show me my cart." }));
  vi.stubGlobal("fetch", fetcher);
  const audio = await synthesize("Show me my cart.", signal);
  const clip = new File([audio], "sample.mp3", { type: "audio/mpeg" });
  expect(await transcribeClip(clip, signal)).toBe("Show me my cart.");
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/voice/speak", "/api/voice/transcribe"]);
  expect(fetcher.mock.calls[1][1].body.get("file").type).toBe("audio/mpeg");
  expect(fetcher.mock.calls[1][1].signal).toBe(signal);
});

test("ending a call during microphone permission releases the stream without uploading", async () => {
  const { listen } = await import("@/components/voice/speech");
  const stop = vi.fn();
  const upload = vi.fn();
  vi.stubGlobal("fetch", upload);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } });
  const session = new AbortController();
  const pending = listen({ signal: session.signal, finish: new AbortController().signal, onVolume: vi.fn(), onRecorded: vi.fn() });
  session.abort();
  expect(await pending).toBe("");
  expect(stop).toHaveBeenCalledOnce();
  expect(upload).not.toHaveBeenCalled();
});

test.each(["finish", "discard", "long"])("silence does not submit audio before manual %s", async (action) => {
  const { listen } = await import("@/components/voice/speech");
  vi.useFakeTimers();
  const stopTrack = vi.fn();
  const recorded = vi.fn();
  const upload = vi.fn(async () => {
    expect(stopTrack).toHaveBeenCalledOnce();
    return Response.json({ text: "dosa" });
  });
  vi.stubGlobal("fetch", upload);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) } });
  vi.stubGlobal("AudioContext", class {
    createAnalyser() { return { fftSize: 512, getFloatTimeDomainData: (samples: Float32Array) => samples.fill(0.1), disconnect: vi.fn() }; }
    createMediaStreamSource() { return { connect: vi.fn() }; }
    close() {}
  });
  vi.stubGlobal("OfflineAudioContext", class {
    async decodeAudioData() { return { getChannelData: () => new Float32Array(35 * 16000).fill(0.1) }; }
  });
  vi.stubGlobal("MediaRecorder", class {
    state = "inactive";
    ondataavailable: (event: { data: Blob }) => void = () => {};
    onstop = () => {};
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable({ data: new Blob(["audio"]) });
      this.onstop();
    }
  });
  try {
    const session = new AbortController();
    const finish = new AbortController();
    const pending = listen({ onVolume: vi.fn(), onRecorded: recorded, signal: session.signal, finish: finish.signal });
    await vi.advanceTimersByTimeAsync(action === "long" ? 35000 : 11000);
    expect(stopTrack).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    if (action === "discard") session.abort();
    else finish.abort();
    expect(await pending).toBe(action === "discard" ? "" : action === "long" ? "dosa dosa" : "dosa");
    expect(upload).toHaveBeenCalledTimes(action === "discard" ? 0 : action === "long" ? 2 : 1);
    expect(stopTrack).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test("Talk waits through short pauses and ignores isolated noise", async () => {
  const { turnDetector } = await import("@/components/voice/speech");
  const detect = turnDetector(0);
  for (const t of [40, 80]) expect(detect(.12, t)).toBe("listen");
  expect(detect(.12, 120)).toBe("start");
  expect(detect(0, 920)).toBe("listen");
  expect(detect(.1, 940)).toBe("listen");
  expect(detect(0, 1780)).toBe("submit");
  const silent = turnDetector(0);
  for (const t of [40, 700, 10000]) expect(silent(.2, t)).toBe("listen");
  expect(silent(0, 18000)).toBe("idle");
});

test("the spoken preview reads the actual quantity and total", async () => {
  const { spokenAnswer } = await import("@/components/voice/voice-results");
  const cart = { items: [{ quantity: 2, name: "Dosa" }], total: 240 };
  const answer = spokenAnswer({ id: "a", role: "assistant", parts: [{
    type: "dynamic-tool", toolName: "preview_order", toolCallId: "1", state: "output-available",
    input: {}, output: { structuredContent: { cart } },
  }] }, "Order it?");
  expect(answer).toContain("2 Dosa");
  expect(answer).toContain("₹240");
  expect(answer).toContain("Shall I place");
});

test("voice cards follow the spoken order and disambiguate restaurants", async () => {
  const { foodOptions } = await import("@/components/voice/voice-results");
  const restaurants = [
    { name: "Cafe", matching_dishes: [{ name: "Dosa", dish_id: "1", price: 130 }, { name: "Idli", dish_id: "2", price: 90 }] },
    { name: "Kitchen", matching_dishes: [{ name: "Dosa", dish_id: "3", price: 150 }] },
  ];
  const options = foodOptions([{ type: "dynamic-tool", toolName: "search_restaurants", toolCallId: "c",
    input: {}, state: "output-available", output: { structuredContent: { restaurants } } }],
  "Idli from Cafe for ₹90, or Dosa from Kitchen for ₹150?");
  expect(options.map(d => d.dish_id)).toEqual(["2", "3"]);
});

test("Talk interrupts playback, preserves speech onset and never sends a partial yes to chat", async () => {
  const { captureFrames } = await import("@/components/voice/live-input");
  const session = new AbortController();
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ text: "yes" }))
    .mockResolvedValueOnce(Response.json({ text: "yes but change the dish" }));
  vi.stubGlobal("fetch", fetcher);
  const events = {
    signal: session.signal, playing: () => !events.onStart.mock.calls.length,
    onReady: vi.fn(), onStart: vi.fn(), onLevel: vi.fn(), onCaption: vi.fn(),
    onFinal: vi.fn(), onError: vi.fn(), onIdle: vi.fn(),
  };
  const frame = captureFrames(16000, events);
  const feed = (n: number, level: number) => {
    for (let i = 0; i < n; i++) frame(new Float32Array(640).fill(level));
  };
  feed(12, .015);
  expect(events.onStart).not.toHaveBeenCalled();
  feed(30, .06);
  expect(events.onStart).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(events.onCaption).toHaveBeenCalledWith("yes"));
  expect(events.onFinal).not.toHaveBeenCalled();
  feed(33, 0);
  await vi.waitFor(() => expect(events.onFinal).toHaveBeenCalledWith("yes but change the dish"));
  const file = fetcher.mock.calls[1][1].body.get("file");
  expect(file.size).toBeGreaterThan(30 * 640 * 2);
  expect(events.onFinal).toHaveBeenCalledOnce();
  session.abort();
  feed(40, .2);
  expect(events.onStart).toHaveBeenCalledOnce();
});

test("early transcription overlaps silence but a resumed phrase invalidates an early yes", async () => {
  const { captureFrames } = await import("@/components/voice/live-input");
  const upload = vi.fn().mockResolvedValueOnce(Response.json({ text: "yes" }))
    .mockResolvedValueOnce(Response.json({ text: "yes but change it" }));
  vi.stubGlobal("fetch", upload);
  const onFinal = vi.fn();
  const frame = captureFrames(16000, {
    signal: new AbortController().signal, playing: () => false, onReady: vi.fn(), onStart: vi.fn(),
    onLevel: vi.fn(), onCaption: vi.fn(), onFinal, onError: vi.fn(), onIdle: vi.fn(),
  });
  const feed = (n: number, level: number) => {
    for (let i = 0; i < n; i++) frame(new Float32Array(640).fill(level));
  };
  feed(6, .12);
  feed(9, 0);
  expect(upload).toHaveBeenCalledOnce();
  expect(onFinal).not.toHaveBeenCalled();
  feed(6, .12);
  expect(upload.mock.calls[0][1].signal.aborted).toBe(true);
  feed(21, 0);
  await vi.waitFor(() => expect(onFinal).toHaveBeenCalledWith("yes but change it"));
  expect(onFinal).toHaveBeenCalledOnce();
});

test("direct voice browsing preserves supported filters and defers complex requests", async () => {
  const { voiceSearch } = await import("@/agent/voice-search");
  expect(voiceSearch("Show me two mild veg dishes under ₹250 in 30 minutes.", 500)).toEqual({
    count: 2, filters: { max_spice: 1, veg_only: true, max_price: 249, max_eta_minutes: 30 },
  });
  expect(voiceSearch("Suggest spicy options up to three hundred rupees", null)?.filters)
    .toEqual({ min_spice: 3, max_price: 300 });
  expect(voiceSearch("Recommend vegetarian food", 400)?.filters.max_price).toBe(400);
  for (const text of ["Show me spicy dishes without peanuts", "Add two veg meals", "Show me options", "Show me mild food under five hundred for two"]) {
    expect(voiceSearch(text, null)).toBeUndefined();
  }
});

test("a call ends on a plain goodbye or once an order is placed", async () => {
  const { isGoodbye, orderPlaced } = await import("@/components/voice/voice-results");
  for (const text of ["Ok done.", "bas", "हो गया", "Thank you!", "ok bye"]) expect(isGoodbye(text)).toBe(true);
  for (const text of ["done, add a dosa", "ok", "yes", "bas ek aur"]) expect(isGoodbye(text)).toBe(false);
  const reply = (output: unknown): AgentMessage => ({ id: "a", role: "assistant", parts: [{
    type: "dynamic-tool", toolName: "place_order", toolCallId: "1", state: "output-available", input: {}, output,
  }] });
  expect(orderPlaced(reply({ structuredContent: { order_id: "ord_1" } }))).toBe(true);
  expect(orderPlaced(reply({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "ASK_AGAIN" } }) }] }))).toBe(false);
});

test("long replies are spoken sentence by sentence and never cut short", async () => {
  const { sentences } = await import("@/components/voice/speech");
  expect(sentences("Rasmalai for 126 rupees. Gulab jamun for 100 rupees। Shall I add one?")).toEqual(["Rasmalai for 126 rupees.", "Gulab jamun for 100 rupees। Shall I add one?"]);
  const long = Array.from({ length: 30 }, (_, i) => `Dish ${i} costs ${100 + i} rupees.`).join(" ");
  const chunks = sentences(long);
  expect(chunks.join(" ")).toBe(long);
  expect(chunks.every((c) => c.length <= 240)).toBe(true);
});

test("silence is never heard as a word, and unreadable audio is the caller's error", async () => {
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  const { wavFile } = await import("@/components/voice/speech");
  const calls = fakeService({ transcript: "yes" });
  expect(await transcribe(wavFile(new Float32Array(32000), 16000))).toBe("");
  expect(calls).toHaveLength(0);
  expect(await transcribe(wavFile(new Float32Array(16000).fill(0.005), 16000))).toBe("yes");

  // ffmpeg writes a LIST chunk before the samples. Its text must not count as sound.
  const silent = new Uint8Array(await wavFile(new Float32Array(16000), 16000).arrayBuffer());
  const list = new Uint8Array([...new TextEncoder().encode("LIST"), 26, 0, 0, 0, ...new TextEncoder().encode("INFOISFT\x0e\0\0\0Lavf61.7.100\0\0")]);
  const ffmpeg = new Uint8Array([...silent.slice(0, 36), ...list, ...silent.slice(36)]);
  expect(await transcribe(new File([ffmpeg], "silence.wav", { type: "audio/wav" }))).toBe("");
  expect(calls).toHaveLength(1);

  fakeService({ transcript: "ஆமாம்." });
  expect(await transcribe(recording)).toBe("");
  fakeService({ transcript: "हाँ, order कर दो" });
  expect(await transcribe(recording)).toBe("हाँ, order कर दो");

  fakeService({ error: "bad audio" }, 400);
  await expect(transcribe(recording)).rejects.toMatchObject({ code: "UNREADABLE_INPUT", status: 400 });
});

test("markup is read as nothing, not spoken", async () => {
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  const said = fakeService({ audios: [Buffer.from("mp3").toString("base64")] });
  await speak("<speak><break time='3s'/>Your total is 2000 rupees</speak>");
  expect(JSON.parse(String(said[0].init.body)).text).toBe("Your total is 2000 rupees");
  await expect(speak("<speak/>")).rejects.toMatchObject({ code: "INVALID_INPUT" });
});
