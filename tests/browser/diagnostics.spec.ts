import { expect, test } from "@playwright/test";

test("simulation host can switch Playback Mode and inspect System Status diagnostics", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(page.getByText("NOW PLAYING")).toBeVisible();

  await page.getByRole("button", { name: "Room settings" }).click();
  await expect(page.getByText("Room settings")).toBeVisible();

  await page.getByRole("button", { name: "Playback" }).click();
  await expect(page.getByText("Playback Mode")).toBeVisible();
  await expect(page.getByText("Keep Screen Awake")).toBeVisible();

  await page.getByRole("button", { name: "Background Audio Mode" }).click();
  await expect(
    page.getByText(/Add Licensed \/ Local Audio Files/i),
  ).toBeVisible();

  await page.getByRole("button", { name: "System Status" }).click();
  await expect(page.getByText("Groq AI", { exact: true })).toBeVisible();
  await expect(
    page.getByText("YouTube Data API", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Supabase Database", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Supabase Realtime", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();

  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Room settings" }).click();
  await page.getByRole("button", { name: "Playback" }).click();
  await expect(
    page.getByRole("button", { name: "Background Audio Mode" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "YouTube Mode" }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();
});

test("live host opens System Status without leaking secrets and opens Explore Playlists", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByPlaceholder("Your name").fill("DiagHost");
  await page.getByRole("button", { name: "Enter room" }).click();
  await expect(page).toHaveURL(/\/host\/[A-Z0-9]{6}/, { timeout: 45000 });

  await expect(page.getByText("Explore Playlists")).toBeVisible();
  await expect(
    page.getByText("✦ Recommended for This Occasion"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Room settings" }).click();
  await page.getByRole("button", { name: "System Status" }).click();
  await expect(page.getByText("Groq AI", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Supabase Database", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("GROQ_API_KEY is missing.")).toBeVisible();
  await expect(page.getByText("AIza")).toHaveCount(0);
  await expect(page.getByText("gsk_")).toHaveCount(0);

  await page.getByRole("button", { name: "Playback" }).click();
  await page.getByRole("button", { name: "Background Audio Mode" }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByRole("button", { name: /Playback settings/i }),
  ).toBeVisible();
  await expect(page.getByText(/Choose Audio Files/i)).toBeVisible();
});
