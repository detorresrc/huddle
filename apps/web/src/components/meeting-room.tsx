"use client";

import "@livekit/components-styles";
import { LiveKitRoom, PreJoin, VideoConference, type LocalUserChoices } from "@livekit/components-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Joined = { choices: LocalUserChoices; token: string; url: string };

export function MeetingRoom({
  meetingId,
  title,
  userName,
  backHref,
}: {
  meetingId: string;
  title: string;
  userName: string;
  backHref: string;
}) {
  const router = useRouter();
  const [joined, setJoined] = useState<Joined>();
  const [error, setError] = useState<string>();
  const [joining, setJoining] = useState(false);

  async function join(choices: LocalUserChoices) {
    setError(undefined);
    setJoining(true);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/token`, { method: "POST" });
      if (!res.ok) throw new Error("Could not get a meeting token");
      const { token, url } = (await res.json()) as { token: string; url: string };
      setJoined({ choices, token, url });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join the meeting");
    } finally {
      setJoining(false);
    }
  }

  if (!joined) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6" data-lk-theme="default">
        <h1 className="text-xl font-semibold">{title}</h1>
        <PreJoin
          defaults={{ username: userName, videoEnabled: true, audioEnabled: true }}
          onSubmit={join}
          onError={(e) => setError(e.message)}
          joinLabel={joining ? "Joining…" : "Join meeting"}
          persistUserChoices={false}
        />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button onClick={() => router.push(backHref)} className="text-sm underline opacity-70">Back</button>
      </main>
    );
  }

  const { choices, token, url } = joined;
  return (
    <LiveKitRoom
      data-lk-theme="default"
      className="flex-1"
      serverUrl={url}
      token={token}
      connect
      video={choices.videoEnabled ? { deviceId: choices.videoDeviceId } : false}
      audio={choices.audioEnabled ? { deviceId: choices.audioDeviceId } : false}
      onDisconnected={() => router.push(backHref)}
      onError={(e) => setError(e.message)}
    >
      <VideoConference />
    </LiveKitRoom>
  );
}
