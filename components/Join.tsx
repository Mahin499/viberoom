"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Brand } from "./Controls";
import Link from "next/link";
export function Join({ code }: { code: string }) {
  const [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const router = useRouter();
  useEffect(() => {
    let active = true;
    api("rooms/join", { code })
      .then(() => {
        if (active) router.replace("/guest/" + code);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [code, router, retry]);
  return (
    <main className="center-state">
      <Brand />
      <h1>{error ? "Couldn’t join the room" : "Joining room " + code}</h1>
      <p>{error || "Connecting your guest controller…"}</p>
      {error && (
        <>
          <button
            className="primary"
            onClick={() => {
              setError("");
              setRetry((v) => v + 1);
            }}
          >
            Try again
          </button>
          <Link href="/" className="secondary">
            Back to room setup
          </Link>
        </>
      )}
    </main>
  );
}
