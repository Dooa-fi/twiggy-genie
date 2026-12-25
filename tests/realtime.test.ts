import { afterEach, expect, test, vi } from "vitest";
import { realtimeCall } from "@/components/voice/realtime";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@/components/voice/live-input", () => ({microphone: capture}));

afterEach(() => vi.unstubAllGlobals());

test("Sarvam Live buffers early mic frames, captions both sides and cuts playback on interruption", async () => {
  const sent: Record<string, unknown>[] = [];
  class Socket {
    static OPEN = 1;
    readyState = 1;
    send(text: string) {sent.push(JSON.parse(text));}
    close = vi.fn();
    onopen = vi.fn();
    onmessage = vi.fn();
    receive(type:string, fields={}) {this.onmessage({data: JSON.stringify({type, ...fields})});}
  }
  const socket = new Socket();
  vi.stubGlobal("WebSocket", class extends Socket { constructor() {super();return socket;} });
  const callId = crypto.randomUUID();
  const http = vi.fn(async (_url:string, options:RequestInit) => {
    const event = JSON.parse(String(options.body));
    return Response.json(event.type === "start" ? {callId,url:"wss://example.test"} : {message:{id:"turn"}});
  });
  vi.stubGlobal("fetch", http);
  const source = {connect:vi.fn(),start:vi.fn(),stop:vi.fn()};
  const context = {
    currentTime:0,createBufferSource:()=>source,
    createBuffer:vi.fn(() => ({duration:.04,getChannelData:()=>new Float32Array(640)})),
  };
  const ctrl = new AbortController();
  const events = {signal:ctrl.signal,managed:true,onMessage:vi.fn(),onLevel:vi.fn(),onError:vi.fn(),
    onCaption:vi.fn(),onState:vi.fn(),onHeard:vi.fn()};
  capture.mockResolvedValue(undefined);
  try {
    await realtimeCall(context as unknown as AudioContext, events);
    capture.mock.calls[0][2](new Float32Array(640).fill(.2));
    expect(sent).toHaveLength(0);
    socket.onopen();
    expect(sent[0]).toMatchObject({type:"client.action.interaction_start",agent_variables:{twiggy_call:callId}});
    expect(sent).toHaveLength(2);
    socket.receive("server.action.interaction_connected");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({type:"client.media.audio_chunk",sample_rate:16000});
    socket.receive("server.system.ping",{event_id:"123"});
    expect(sent[2]).toMatchObject({type:"client.system.pong",event_id:"123"});
    socket.receive("server.event.transcription",{role:"user",content:"paneer dikhao"});
    socket.receive("server.event.tool_call");
    socket.receive("server.event.transcription",{role:"bot",content:"Kadai paneer?"});
    socket.receive("server.media.audio_chunk",{audio_base64:sent[1].audio_base64});
    expect(source.start).toHaveBeenCalled();
    expect(events.onHeard).toHaveBeenCalledWith("paneer dikhao");
    expect(events.onCaption).toHaveBeenCalledWith("Kadai paneer?");
    socket.receive("server.event.user_interrupt");
    expect(source.stop).toHaveBeenCalled();
    await vi.waitFor(()=>expect(http).toHaveBeenCalledTimes(4));
    expect(http.mock.calls.map(([,opts])=>JSON.parse(String(opts.body)).type)).toEqual(["start","user","sync","assistant"]);
    expect(events.onError).not.toHaveBeenCalled();
  } finally {ctrl.abort();}
  expect(socket.close).toHaveBeenCalled();
});
