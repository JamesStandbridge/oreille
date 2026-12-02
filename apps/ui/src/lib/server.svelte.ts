/**
 * Link with the local server: the state pushed over the WebSocket (display only), frames
 * sent the other way, and the commands. Reconnects by itself.
 */
import type { Command, CommandResult, ServerMessage, Settings, SettingsResult, UiState } from '@oreille/core';

export const live = $state<{ state: UiState | null; connected: boolean }>({ state: null, connected: false });

let socket: WebSocket | null = null;
let sampleRate: number | null = null;

export function connect(): void {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    live.connected = true;
    if (sampleRate !== null) ws.send(JSON.stringify({ type: 'hello', sampleRate }));
  };
  ws.onmessage = (event) => {
    if (typeof event.data !== 'string') return;
    const message = JSON.parse(event.data) as ServerMessage;
    if (message.type === 'state') live.state = message.state;
  };
  ws.onclose = () => {
    live.connected = false;
    socket = null;
    setTimeout(connect, 1000);
  };
  socket = ws;
}

export function announceSampleRate(rate: number): void {
  sampleRate = rate;
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'hello', sampleRate: rate }));
}

export function sendFrame(frame: Float32Array): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(frame.buffer as ArrayBuffer);
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return (await response.json()) as T;
}

export function command(cmd: Command): Promise<CommandResult> {
  return post<CommandResult>('/api/command', cmd);
}

export function regler(settings: Settings): Promise<SettingsResult> {
  return post<SettingsResult>('/api/settings', settings);
}
