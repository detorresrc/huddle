import { createChannel, expect, fixture, openChannel, pageAs, send, sentMails, test, unique } from "./helpers";

// The test servers email mentions that stay unread for 1 minute (15 in production).
test("unread mentions are emailed; mentions you read are not", async ({ browser }) => {
  test.setTimeout(180_000);
  const { slug, run, alice: aliceName } = fixture();
  const aliceEmail = `alice-${run}@e2e.test`;

  const bob = await pageAs(browser, "bob");
  await bob.goto(`/t/${slug}`);
  // Alice never opens this channel, so the mention stays unread.
  await createChannel(bob, unique("mail-"));
  const unread = unique("unread");
  await send(bob, `@${aliceName} can you review ${unread}`);
  const unreadUrl = bob.url();

  await openChannel(bob, slug, "general");
  const seen = unique("seen");
  await send(bob, `@${aliceName} quick one ${seen}`);

  // Alice reads general right away, well before the email is due.
  const alice = await pageAs(browser, "alice");
  await openChannel(alice, slug, "general");
  await expect(alice.getByText(`quick one ${seen}`)).toBeVisible();
  await alice.waitForTimeout(1500); // the read marker is saved shortly after viewing

  await expect
    .poll(async () => (await sentMails()).filter((m) => m.to.includes(aliceEmail) && m.body.includes(unread)).length, {
      timeout: 150_000,
      intervals: [5_000],
    })
    .toBe(1);

  const mail = (await sentMails()).find((m) => m.to.includes(aliceEmail) && m.body.includes(unread))!;
  expect(mail.subject).toContain("mentioned you");
  expect(mail.body).not.toContain(seen);
  // The link opens the channel at the message.
  expect(mail.body).toContain(`${new URL(unreadUrl).pathname}?m=`);
});

test("mention emails can be turned off in the profile", async ({ browser }) => {
  const alice = await pageAs(browser, "alice");
  await alice.goto("/profile");
  const section = alice.getByRole("region", { name: "Email notifications" });
  const box = section.getByRole("checkbox");
  await expect(box).toBeChecked();
  await box.uncheck();
  await section.getByRole("button", { name: "Save" }).click();
  await expect(section.getByRole("status")).toHaveText("Saved");
  await alice.reload();
  await expect(alice.getByRole("region", { name: "Email notifications" }).getByRole("checkbox")).not.toBeChecked();
  // Leave it on for other runs against the same database.
  await alice.getByRole("region", { name: "Email notifications" }).getByRole("checkbox").check();
  await alice.getByRole("region", { name: "Email notifications" }).getByRole("button", { name: "Save" }).click();
  await expect(alice.getByRole("region", { name: "Email notifications" }).getByRole("status")).toHaveText("Saved");
});
