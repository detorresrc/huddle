import "server-only";
import { AccessToken } from "livekit-server-sdk";

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

/** URL the browser uses to reach LiveKit (runtime value, so no rebuild is needed to change it). */
export const livekitPublicUrl = () => env("LIVEKIT_PUBLIC_URL");

export async function createJoinToken(user: { id: string; name: string }, roomName: string) {
  const at = new AccessToken(env("LIVEKIT_API_KEY"), env("LIVEKIT_API_SECRET"), {
    identity: user.id,
    name: user.name,
    ttl: "1h",
  });
  at.addGrant({ room: roomName, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
  return at.toJwt();
}
