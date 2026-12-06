"use client";

import "@livekit/components-styles";
import { LiveKitRoom, PreJoin, VideoConference, type LocalUserChoices } from "@livekit/components-react";
import { DisconnectReason } from "livekit-client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HostControls } from "./host-controls";

type Joined = { choices: LocalUserChoices; token: string; url: string; isHost: boolean };

/** Turns browser media errors into advice. Device problems don't stop anyone from joining. */
function describeDeviceError(e: Error) {
  if (e.name === "NotAllowedError" || /permission|denied/i.test(e.message)) {
    return "Camera or microphone access is blocked. Allow it in your browser's site settings, or join with them off.";
  }
  if (e.name === "NotFoundError" || /not found/i.test(e.message)) {
    return "No camera or microphone was found. You can still join and listen, chat, or share your screen.";
  }
  if (e.name === "NotReadableError" || /in use|could not start/i.test(e.message)) {
    return "Your camera or microphone is in use by another app. Close it, or join with them off.";
  }
  return e.message;
}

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
  const [deviceNote, setDeviceNote] = useState<string>();
  const [joining, setJoining] = useState(false);
  const [ended, setEnded] = useState<string>();

  async function join(choices: LocalUserChoices) {
    setError(undefined);
    setJoining(true);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/token`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { token?: string; url?: string; isHost?: boolean; error?: string };
      if (!res.ok || !data.token || !data.url) throw new Error(data.error ?? "Could not get a meeting token");
      setJoined({ choices, token: data.token, url: data.url, isHost: !!data.isHost });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join the meeting");
    } finally {
      setJoining(false);
    }
  }

  if (ended) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-neutral-950 p-6 text-white">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p role="status">{ended}</p>
        <button onClick={() => router.push(backHref)} className="btn-primary">Back</button>
      </main>
    );
  }

  if (!joined) {
    return (
      // Dark like the call itself. LiveKit's theme sets light text, which was unreadable on white.
      <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-neutral-950 p-6 text-white" data-lk-theme="default">
        <h1 className="text-xl font-semibold">{title}</h1>
        <PreJoin
          defaults={{ username: userName, videoEnabled: true, audioEnabled: true }}
          onSubmit={join}
          onError={(e) => setDeviceNote(describeDeviceError(e))}
          joinLabel={joining ? "Joining…" : "Join meeting"}
          persistUserChoices={false}
        />
        {deviceNote && <p role="status" className="max-w-md text-center text-sm text-amber-300">{deviceNote}</p>}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button onClick={() => router.push(backHref)} className="text-sm text-neutral-300 underline hover:text-white">Back</button>
      </main>
    );
  }

  const { choices, token, url, isHost } = joined;
  return (
    <LiveKitRoom
      data-lk-theme="default"
      className="flex-1"
      serverUrl={url}
      token={token}
      connect
      video={choices.videoEnabled ? { deviceId: choices.videoDeviceId } : false}
      audio={choices.audioEnabled ? { deviceId: choices.audioDeviceId } : false}
      onDisconnected={(reason) => {
        if (reason === DisconnectReason.ROOM_DELETED) setEnded("A host ended the meeting for everyone.");
        else if (reason === DisconnectReason.PARTICIPANT_REMOVED) setEnded("A host removed you from the meeting.");
        else router.push(backHref);
      }}
      onError={(e) => setError(e.message)}
    >
      <div className="relative h-full">
        <VideoConference />
        {isHost && <HostControls meetingId={meetingId} />}
      </div>
    </LiveKitRoom>
  );
}
