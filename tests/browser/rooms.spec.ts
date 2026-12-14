import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import jsQR from "jsqr";
test("landing, occasion and language pickers, appearance, offline-free demo on desktop and mobile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /One Room/ })).toBeVisible();
  await mkdir("test-results/visuals", { recursive: true });
  await page.screenshot({
    path: "test-results/visuals/landing.png",
    fullPage: true,
    caret: "initial",
  });
  await page.getByRole("button", { name: "Road Trip Travel" }).click();
  await expect(
    page.getByRole("button", { name: "Choose occasion" }),
  ).toContainText("Road Trip");
  await page.getByRole("button", { name: "View all" }).click();
  await page.getByRole("button", { name: "Onam", exact: true }).click();
  await page.getByRole("button", { name: "Select music languages" }).click();
  await page.getByRole("button", { name: "Malayalam", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await page.getByRole("link", { name: "Explore demo" }).click();
  await expect(
    page.getByText("Simulation mode", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start music" }).click();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.locator(".player-body h2")).toContainText("Pacific Coast");
  await page.getByRole("button", { name: "Enlarge room QR code" }).click();
  await expect(page.getByRole("dialog").locator("svg").last()).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Room settings" }).click();
  await page.getByRole("button", { name: "Playback", exact: true }).click();
  await expect(
    page.getByRole("switch", { name: "Background Playback" }),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Lock Screen Controls" }),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Keep Screen Awake" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reviews", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  await expect(page.getByText("No requests here yet.")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByText("Explore Playlists")).toBeVisible();
  await expect(page.getByText("✦ Recommended for This Occasion")).toBeVisible();
  await expect(page.getByText("Based on: House Party")).toBeVisible();
  await page.getByRole("button", { name: "See All" }).click();
  await expect(page.getByRole("dialog")).toContainText("Wedding Celebration");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /House Party/ })
    .first()
    .click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Add playlist" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Add Golden Hour" }).click();
  await expect(page.locator(".queue")).toContainText("Golden Hour");
  await page.screenshot({
    path: "test-results/visuals/host.png",
    fullPage: true,
    caret: "initial",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Guest view" }).click();
  await expect(
    page.getByRole("button", { name: "Vote to skip" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/visuals/guest.png",
    fullPage: true,
    caret: "initial",
  });
  await page.getByRole("button", { name: "Vote to skip" }).click();
  await expect(
    page.getByRole("button", { name: "Vote submitted" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Queue", exact: true }).click();
  await expect(page.getByRole("button", { name: /Remove / })).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Search" })
    .click();
  await expect(page.getByText("Explore Playlists")).toBeVisible();
  await expect(page.getByText("✦ Recommended for This Occasion")).toBeVisible();
  await page.getByRole("button", { name: "Add Explicit Afterparty" }).click();
  await expect(page.getByRole("dialog")).toContainText("doesn’t match");
  await page.getByRole("button", { name: "Got it" }).click();
  await page.getByRole("searchbox").fill("Lantern");
  await page.getByRole("button", { name: "Search music" }).click();
  await expect(
    page.getByRole("button", { name: "Add Lantern Waltz" }),
  ).toBeVisible();
  await page.getByRole("searchbox").fill("");
  await expect(page.getByText("Explore Playlists")).toBeVisible();
  await expect(page.locator("iframe,audio,video")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
test("one host and three isolated guest browsers share a database room", async ({
  browser,
}) => {
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () =>
      browser.newContext({ viewport: { width: 390, height: 844 } }),
    ),
  );
  try {
    const [host, ...guests] = await Promise.all(
      contexts.map((c) => c.newPage()),
    );
    await host.setViewportSize({ width: 1340, height: 900 });
    // Exercise the host adapter with a deterministic IFrame API test double.
    await host.route("https://www.youtube.com/iframe_api", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.YT={PlayerState:{PLAYING:1,PAUSED:2,ENDED:0},Player:class{constructor(node,options){this.events=options.events;this.frame=document.createElement('iframe');this.frame.title='Fixture embedded player';this.frame.dataset.instance=crypto.randomUUID();node.replaceWith(this.frame);setTimeout(()=>this.events.onReady(),0)}loadVideoById({videoId}){this.id=videoId;this.playVideo()}cueVideoById({videoId}){this.id=videoId;this.pauseVideo()}playVideo(){this.state=1;this.events.onStateChange({data:1})}pauseVideo(){this.state=2;this.events.onStateChange({data:2})}getVideoData(){return {video_id:this.id}}getPlayerState(){return this.state}getCurrentTime(){return 0}getDuration(){return 192}setVolume(){}destroy(){this.frame.remove()}}};window.onYouTubeIframeAPIReady();`,
      }),
    );
    await host.goto("/");
    await host.getByPlaceholder("Your name").fill("Browser host");
    await host.getByRole("switch", { name: "AI song filter" }).click();
    await host.getByRole("button", { name: "Enter room" }).click();
    await expect(host).toHaveURL(/\/host\/[A-Z0-9]{6}$/, { timeout: 35000 });
    const code = host.url().split("/").pop()!;
    await expect(
      host.getByRole("heading", { name: "Invite guests" }),
    ).toBeVisible();
    await host.getByRole("button", { name: "Enlarge room QR code" }).click();
    const pixels = await host
      .locator(".presentation svg")
      .evaluate(async (node) => {
        const img = new Image();
        img.src =
          "data:image/svg+xml;charset=utf-8," +
          encodeURIComponent(new XMLSerializer().serializeToString(node));
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 360;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 360, 360);
        ctx.drawImage(img, 20, 20, 320, 320);
        return Array.from(ctx.getImageData(0, 0, 360, 360).data);
      });
    const link = jsQR(new Uint8ClampedArray(pixels), 360, 360)?.data;
    expect(link).toBe(await host.locator(".presentation p").textContent());
    await host.getByRole("button", { name: "Close dialog" }).click();
    await Promise.all(
      guests.map(async (p, i) => {
        if (i === 0) {
          await p.goto("/");
          await p.getByRole("button", { name: "Join as guest" }).click();
          await p.getByLabel("Room code character 1").fill(code.toLowerCase());
          await p
            .getByRole("button", { name: "Join room", exact: true })
            .click();
        } else await p.goto(link!);
        await expect(p).toHaveURL(new RegExp("/guest/" + code + "$"));
        await expect(
          p.getByRole("button", { name: "Vote to skip" }),
        ).toBeVisible();
        await expect(p.locator("iframe,audio,video")).toHaveCount(0);
      }),
    );
    await expect(host.getByText("3 connected guests")).toBeVisible({
      timeout: 25000,
    });
    const iframe = host.getByTitle("Fixture embedded player");
    const instance = await iframe.getAttribute("data-instance");
    const find = async (p: Page) => {
      await p
        .getByRole("navigation")
        .getByRole("button", { name: "Search" })
        .click();
      await p.getByRole("searchbox").fill("studio");
      await p.getByRole("button", { name: "Search music" }).click();
    };
    await find(guests[0]);
    await guests[0].getByRole("button", { name: "Add After Hours" }).click();
    await expect(
      guests[0].getByText("Added to Playing Next.", { exact: true }),
    ).toBeVisible();
    await expect(host.locator(".player-body h2")).toHaveText("After Hours", {
      timeout: 35000,
    });
    await guests[0].getByRole("button", { name: "Add Pacific Coast" }).click();
    await expect(
      guests[0].getByText("Added to Playing Next.", { exact: true }),
    ).toBeVisible();
    await guests[0].getByRole("searchbox").fill("longtitle");
    await guests[0].getByRole("button", { name: "Search music" }).click();
    const longAdd = guests[0].getByRole("button", { name: /Add Kesariya/ });
    await expect(longAdd).toBeVisible();
    const addBox = await longAdd.boundingBox();
    expect(addBox).not.toBeNull();
    expect(addBox!.x + addBox!.width).toBeLessThanOrEqual(390);
    await longAdd.click();
    await expect(
      guests[0].getByText("Added to Playing Next.", { exact: true }),
    ).toBeVisible();
    expect(
      await guests[0].evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await guests[0]
      .getByRole("navigation")
      .getByRole("button", { name: "Queue" })
      .click();
    const longVote = guests[0].getByRole("button", { name: /Upvote Kesariya/ });
    await expect(longVote).toBeVisible();
    const voteBox = await longVote.boundingBox();
    expect(voteBox).not.toBeNull();
    expect(voteBox!.x + voteBox!.width).toBeLessThanOrEqual(390);
    expect(
      await guests[0].evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await host.getByRole("searchbox").fill("longtitle");
    await host.getByRole("button", { name: "Search music" }).click();
    const hostAdd = host.getByRole("button", { name: /Add Kesariya/ });
    await expect(hostAdd).toBeVisible();
    const hostAddBox = await hostAdd.boundingBox();
    expect(hostAddBox).not.toBeNull();
    expect(hostAddBox!.x + hostAddBox!.width).toBeLessThanOrEqual(1340);
    expect(
      await host.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await guests[1]
      .getByRole("navigation")
      .getByRole("button", { name: "Queue" })
      .click();
    await guests[1]
      .getByRole("button", { name: "Upvote Pacific Coast" })
      .click({ timeout: 35000 });
    await expect(
      guests[1].getByRole("button", { name: "Upvote Pacific Coast" }),
    ).toBeDisabled();
    await guests[1].reload();
    await guests[1]
      .getByRole("navigation")
      .getByRole("button", { name: "Queue" })
      .click();
    await expect(
      guests[1].getByRole("button", { name: "Upvote Pacific Coast" }),
    ).toBeDisabled();
    await expect(iframe).toHaveAttribute("data-instance", instance!);
    await expect(host.locator(".player-body h2")).toHaveText("After Hours", {
      timeout: 30000,
    });
    await host.getByRole("button", { name: "Skip", exact: true }).click();
    await expect(host.locator(".player-body h2")).toHaveText("Pacific Coast");
    await expect(iframe).toHaveAttribute("data-instance", instance!);
    await host.getByRole("button", { name: "Room settings" }).click();
    await host.getByRole("button", { name: "Moderation", exact: true }).click();
    await host.getByRole("switch", { name: "AI song filter" }).click();
    await host.getByRole("button", { name: "Save settings" }).click();
    await expect(
      host.getByText("Room settings saved.", { exact: true }),
    ).toBeVisible();
    await host.getByRole("searchbox").fill("tum");
    await host.getByRole("button", { name: "Search music" }).click();
    await host.getByRole("button", { name: "Add Tum Kya Kiya (Live)" }).click();
    await expect(
      host.getByText("Added to Playing Next.", { exact: true }),
    ).toBeVisible();
    await expect(host.locator(".queue")).toContainText("Tum Kya Kiya (Live)", {
      timeout: 35000,
    });
    await find(guests[2]);
    await guests[2].getByRole("button", { name: "Add Velvet Echo" }).click();
    await expect(guests[2].locator(".status")).toContainText(
      "Waiting for host approval:",
    );
    const pendingCard = host.getByLabel("Pending approvals");
    const velvetItem = pendingCard.locator(".pending-item", {
      hasText: "Velvet Echo",
    });
    await expect(velvetItem).toBeVisible({ timeout: 35000 });
    await velvetItem.getByRole("button", { name: "Approve" }).click();
    await expect(host.locator(".queue")).toContainText("Velvet Echo", {
      timeout: 35000,
    });
    await expect(velvetItem).toHaveCount(0);
    await expect(
      guests[2].getByText("Host approval received for Velvet Echo.", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 35000 });
    await host.getByRole("button", { name: "Skip", exact: true }).click();
    await expect(host.locator(".player-body h2")).toHaveText(
      "Tum Kya Kiya (Live)",
      { timeout: 30000 },
    );
    await expect(host.getByLabel("AI DJ Up Next")).toHaveCount(0);
    await host.getByRole("button", { name: "Skip", exact: true }).click();
    await expect(host.locator(".player-body h2")).toHaveText("Velvet Echo", {
      timeout: 30000,
    });
    await expect(host.getByLabel("AI DJ Up Next")).toBeVisible();
    await host.reload();
    await expect(
      host.getByRole("heading", { name: "Invite guests" }),
    ).toBeVisible();
    await host.getByRole("button", { name: "End room" }).click();
    await host
      .getByRole("dialog")
      .getByRole("button", { name: "End room" })
      .click();
    await expect(host).toHaveURL(/\/$/);
    await expect(
      guests[2].getByRole("heading", { name: "This room has ended" }),
    ).toBeVisible({ timeout: 30000 });
  } finally {
    for (const context of contexts) await context.close();
  }
});
