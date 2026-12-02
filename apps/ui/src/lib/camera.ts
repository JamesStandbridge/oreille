/** Optional camera (SCOPE §1): a live thumbnail and one photo at a time, kept on this Mac. */
import type { PhotoMeta } from '@oreille/core';

export async function startCamera(video: HTMLVideoElement): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
  video.srcObject = stream;
  await video.play();
  return () => {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };
}

export async function takePhoto(video: HTMLVideoElement): Promise<PhotoMeta> {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d')?.drawImage(video, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Photo impossible'))), 'image/jpeg', 0.85),
  );
  const response = await fetch('/api/photo', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
  if (!response.ok) throw new Error('Photo refusée par le serveur');
  return (await response.json()) as PhotoMeta;
}
