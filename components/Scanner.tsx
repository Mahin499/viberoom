"use client";
import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Dialog } from "./Controls";
export function Scanner({
  found,
  close,
}: {
  found: (code: string) => void;
  close: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      frame = 0,
      stream: MediaStream | undefined;
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        let last = 0;
        const scan = (now: number) => {
          if (!active) return;
          if (now - last > 180 && v.readyState >= 2) {
            last = now;
            canvas.width = 480;
            canvas.height = Math.round((480 * v.videoHeight) / v.videoWidth);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = jsQR(img.data, img.width, img.height)?.data.trim();
            if (data) {
              const match = data.match(/(?:^|\/join\/)([A-Z0-9]{6})\/?$/i);
              if (match) {
                found(match[1].toUpperCase());
                return;
              }
            }
          }
          frame = requestAnimationFrame(scan);
        };
        frame = requestAnimationFrame(scan);
      } catch {
        if (active)
          setError(
            "Camera unavailable. Allow camera access on HTTPS, or enter the six-character code.",
          );
      }
    }
    void start();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [found]);
  return (
    <Dialog title="Scan room QR code" onClose={close}>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <video className="camera" ref={video} playsInline muted />
          <p>Point your camera at the host’s invitation.</p>
        </>
      )}
    </Dialog>
  );
}
