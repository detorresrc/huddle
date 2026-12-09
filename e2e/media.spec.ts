import { createRequire } from "node:module";
import { createChannel, expect, fixture, mediaPermissions, pageAs, test, unique } from "./helpers";

// sharp comes with the web app; the tests use it to make a real camera-like photo.
const sharp = createRequire(`${__dirname}/../apps/web/package.json`)("sharp") as typeof import("sharp").default;

/** A 2000×1500 JPEG whose EXIF says "rotate 90°", like a phone photo taken upright. */
async function phonePhoto() {
  return sharp({ create: { width: 2000, height: 1500, channels: 3, background: { r: 70, g: 120, b: 200 } } })
    .jpeg({ quality: 90 })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

test("photos get thumbnails, open full screen, and appear in Photos & files", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  const channel = unique("pics-");
  await createChannel(alice, channel);

  const jpeg = await phonePhoto();
  await alice.locator('input[type="file"]').setInputFiles([
    { name: "beach.jpg", mimeType: "image/jpeg", buffer: jpeg },
    { name: "sunset.jpg", mimeType: "image/jpeg", buffer: jpeg },
  ]);
  await expect(alice.getByRole("list", { name: "Attachments" }).getByRole("listitem")).toHaveCount(2);
  // Pressing Enter mid-upload sends once the uploads finish.
  const box = alice.getByPlaceholder(`Message #${channel}`);
  await box.fill("Holiday pics");
  await box.press("Enter");
  await expect(box).toHaveValue("", { timeout: 20_000 });

  const photos = alice.getByRole("list", { name: "Messages" }).getByRole("list", { name: "Photos" });
  await expect(photos.getByRole("button")).toHaveCount(2);
  const thumbSrc = await photos.locator("img").first().getAttribute("src");
  expect(thumbSrc).toContain("variant=thumb");

  // The thumbnail is a smaller, upright WebP.
  const thumb = await alice.request.get(thumbSrc!);
  expect(thumb.headers()["content-type"]).toBe("image/webp");
  const meta = await sharp(await thumb.body()).metadata();
  expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(800);
  expect(meta.height!).toBeGreaterThan(meta.width!); // rotated by the camera's orientation

  // Full-screen viewer: next, then Escape.
  await photos.getByRole("button").first().click();
  const viewer = alice.getByRole("dialog", { name: /Photo 1 of 2/ });
  await expect(viewer).toBeVisible();
  await alice.keyboard.press("ArrowRight");
  await expect(alice.getByRole("dialog", { name: /Photo 2 of 2: (beach|sunset)\.jpg/ })).toBeVisible();
  await alice.keyboard.press("Escape");
  await expect(alice.getByRole("dialog", { name: /Photo/ })).toHaveCount(0);

  // Photos & files tab.
  await alice.getByRole("link", { name: "Photos and files" }).click();
  await alice.waitForURL(/\/files$/);
  await expect(alice.getByRole("list", { name: "Photos" }).getByRole("button")).toHaveCount(2);
  await alice.getByRole("link", { name: "Files and audio" }).click();
  await expect(alice.getByText("No files or voice messages shared here yet.")).toBeVisible();
});

test("voice messages record, send and play, with byte ranges for Safari", async ({ browser }) => {
  test.setTimeout(90_000);
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice", mediaPermissions);
  await alice.goto(`/t/${slug}`);
  const channel = unique("voice-");
  await createChannel(alice, channel);

  await alice.getByRole("button", { name: "Record a voice message" }).click();
  const recording = alice.getByRole("group", { name: "Recording a voice message" });
  await expect(recording.getByRole("timer")).toHaveText("0:02", { timeout: 10_000 });
  await recording.getByRole("button", { name: "Send" }).click();

  const voice = alice.getByRole("list", { name: "Messages" }).locator("[data-voice]");
  await expect(voice).toContainText("Voice message");
  await expect(voice).toContainText(/0:0[23]/);

  // Served as audio, and in pieces on request.
  const src = await voice.locator("audio").getAttribute("src");
  const part = await alice.request.get(src!, { headers: { range: "bytes=0-99" } });
  expect(part.status()).toBe(206);
  expect(part.headers()["content-type"]).toMatch(/^audio\//);
  expect(part.headers()["content-range"]).toMatch(/^bytes 0-99\/\d+$/);
  expect((await part.body()).length).toBe(100);

  // It plays.
  await voice.getByRole("button", { name: "Play voice message" }).click();
  await expect(voice.getByRole("button", { name: "Pause" })).toBeVisible();

  // And it's listed with the channel's files.
  await alice.goto(`${new URL(alice.url()).pathname}/files?tab=files`);
  await expect(alice.getByRole("list", { name: "Files and audio" }).locator("[data-voice]")).toHaveCount(1);
});

test("Huddle can be installed and has an offline page", async ({ browser }) => {
  const alice = await pageAs(browser, "alice");
  const manifest = await (await alice.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "Huddle", display: "standalone", start_url: "/teams" });
  expect(manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`)).toEqual(
    expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]),
  );
  for (const icon of manifest.icons) expect((await alice.request.get(icon.src)).status()).toBe(200);

  await alice.goto("/teams");
  await alice.evaluate(() => navigator.serviceWorker.ready);
  await alice.context().setOffline(true);
  await alice.goto("/teams").catch(() => {});
  await expect(alice.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await alice.context().setOffline(false);
});
