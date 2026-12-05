// web-push v4 ships no types. Only the parts this app uses are declared.
declare module "web-push" {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload?: string,
    options?: { TTL?: number; vapidDetails?: { subject: string; publicKey: string; privateKey: string } },
  ): Promise<unknown>;
}
